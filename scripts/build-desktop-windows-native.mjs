import { constants, promises as fs } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { NATIVE_BUILD_SPEC, NATIVE_RUNTIME_FILES } from './standalone-sqlite-native-probe.mjs';
import { readVerifiedFile, runNativeCommand, validateNativeHeaders } from './standalone-sqlite-native-build.mjs';

const root = path.resolve(import.meta.dirname, '..');
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const nativeRelative = 'node_modules/sqlite3/build/Release/node_sqlite3.node';
const cppNames = ['async.h', 'backup.cc', 'backup.h', 'database.cc', 'database.h', 'gcc-preinclude.h', 'macros.h', 'node_sqlite3.cc', 'statement.cc', 'statement.h', 'threading.h'];
const addonNames = ['napi-inl.deprecated.h', 'napi-inl.h', 'napi.h'];
const noticeInputs = Object.freeze({
  'licenses/LLVM-LICENSE.TXT': { source: 'LICENSE.TXT', sha256: '8d85c1057d742e597985c7d4e6320b015a9139385cff4cbae06ffc0ebe89afee' },
  'licenses/MinGW-COPYING.txt': { source: 'x86_64-w64-mingw32/share/mingw32/COPYING', sha256: '99a69660981156c21336fdb5661f89341b013c94e4bf9e1c7467b4745718397f' },
  'licenses/COPYING.MinGW-w64-runtime.txt': { source: 'x86_64-w64-mingw32/share/mingw32/COPYING.MinGW-w64-runtime.txt', sha256: '1db8da07b436c68833c0673ffee3d9fcb2526047f3820b81661865dfedc79a1f' },
  'licenses/COPYING.winpthreads.txt': { source: 'x86_64-w64-mingw32/share/mingw32/COPYING.winpthreads.txt', sha256: '63263614cdd29f2f93cba85e992f041b31f9fc7b4033692f31269489a8a1b177' },
  'licenses/COPYING.MinGW-w64.txt': { source: 'x86_64-w64-mingw32/share/mingw32/COPYING.MinGW-w64.txt', sha256: 'f38e6194bd3bfa1b654f118e5acefe0aead437bbe669eee43957ccc65a7127f1' },
  'licenses/node-addon-api-LICENSE.md': { source: 'node_modules/node-addon-api/LICENSE.md', project: true, sha256: '89024017b88a9f2b763f79b941a4f2db3b4428edfcacdc0b23866b2da633ad0c' },
});
export const WINDOWS_NATIVE_NOTICE_FILES = Object.freeze(Object.keys(noticeInputs));
export const WINDOWS_NATIVE_SPEC = Object.freeze({
  format: 'smartjxc-windows-native-v1', platform: 'win32', arch: 'x64', driver: '6.0.1', napi: 6,
  nodeAddonApi: '8.9.2', nodeHeaders: '24.18.0', sqlite: '3.54.1', sourceId: NATIVE_BUILD_SPEC.sourceId,
  llvmVersion: '20261104', clang: '23.1.5',
  llvmUrl: 'https://github.com/mstorsjo/llvm-mingw/releases/download/20261104/llvm-mingw-20261104-ucrt-macos-universal.tar.xz',
  llvmBytes: 125261696, llvmSha256: '66cbd5178c4a71b0d473e68ede172f8eb7d15d023e67f39201d0a69e21f6bf3c',
  importLibraryElectron: '45.2.1',
  importLibraryUrl: 'https://artifacts.electronjs.org/headers/dist/v45.2.1/win-x64/node.lib', importLibraryBytes: 1338352,
  importLibrarySha256: 'c4ba898a42b8e5e37eeecae6e89c9831d59e0e2d9a279b4189fc2b349ac63156',
  cppSha256: '9c9d31d62fd6f8461ffb61dbf30a0906e3e355e713a7e701fb57c1326f501a55',
  addonHeadersSha256: 'e4ed2da757d9e257e15cbcda7274ed66349bd93a32e941f31a80be46bbf8053f',
  runtimeSourceSha256: '1113037e1bea1ac566b6c2a54a88d7bbca3c36ff6b8e4dfedd047c6f4bf0aca8',
  buildTimeoutMs: 300000,
});
const fail = message => { throw new Error('Windows原生构建失败：' + message); };
export function parseWindowsNativeArguments(argv) {
  const names = { '--root': 'root', '--commit': 'commit', '--llvm-archive': 'llvmArchive', '--sqlite-archive': 'sqliteArchive', '--node-import-library': 'nodeImportLibrary', '--headers-directory': 'headersDirectory', '--output': 'output' };
  const result = {};
  if (!Array.isArray(argv) || argv.length !== 14) fail('需要完整的显式输入');
  for (let i = 0; i < argv.length; i += 2) {
    const key = Object.hasOwn(names, argv[i]) && names[argv[i]];
    if (!key || Object.hasOwn(result, key) || typeof argv[i + 1] !== 'string') fail('参数未知或重复');
    result[key] = argv[i + 1];
  }
  if (!/^[a-f0-9]{40}$/.test(result.commit)) fail('来源提交无效');
  for (const [key, value] of Object.entries(result)) {
    if (key !== 'commit' && (!path.isAbsolute(value) || path.normalize(value) !== value || /[\x00-\x1f\x7f]/.test(value))) fail('路径必须为规范绝对路径');
  }
  return Object.freeze(result);
}
export function inspectWindowsNativePE(text) {
  if (typeof text !== 'string' || text.length > 2 * 1024 * 1024 || !text.includes('Machine: IMAGE_FILE_MACHINE_AMD64 (0x8664)') || !text.includes('Magic: 0x20B')) fail('不是Windows x64 PE32+');
  const imports = [...text.matchAll(/^Import \{\n([\s\S]*?)^\}/gm)].map(match => match[1].match(/Name: (\S+)/)?.[1]);
  const delayed = [...text.matchAll(/^DelayImport \{\n([\s\S]*?)^\}/gm)];
  const exports = [...text.matchAll(/^Export \{\n[\s\S]*?Name: (\S+)[\s\S]*?^\}/gm)].map(match => match[1]);
  if (imports.length === 0 || imports.some(name => name !== 'KERNEL32.dll' && !/^api-ms-win-crt-[a-z]+-l1-1-0\.dll$/.test(name || '')) ||
      delayed.length !== 1 || !/^\s*Name: node\.exe$/m.test(delayed[0][1]) ||
      !delayed[0][1].includes('Symbol: napi_get_uv_event_loop') || !delayed[0][1].includes('Symbol: uv_async_init') ||
      !exports.includes('napi_register_module_v1') || !exports.includes('node_api_module_get_api_version_v1')) fail('PE导入或N-API导出不符');
  return Object.freeze({ machine: 'AMD64', format: 'PE32+', importedLibraries: imports, delayImportedLibraries: ['node.exe'], napiExports: true });
}
export function makeWindowsNativeManifest(report, runtimeFiles, thirdPartyNotices) {
  if (!runtimeFiles || JSON.stringify(Object.keys(runtimeFiles).sort()) !== JSON.stringify([...NATIVE_RUNTIME_FILES].sort()) || Object.values(runtimeFiles).some(value => !/^[a-f0-9]{64}$/.test(value))) fail('运行文件清单不完整');
  if (!thirdPartyNotices || JSON.stringify(Object.keys(thirdPartyNotices).sort()) !== JSON.stringify([...WINDOWS_NATIVE_NOTICE_FILES].sort()) || Object.values(thirdPartyNotices).some(value => typeof value !== 'string' || !/^[a-f0-9]{64}$/.test(value))) fail('第三方许可清单不完整');
  return {
    ...report, spec: WINDOWS_NATIVE_SPEC, status: 'cross-compiled-unverified-runtime',
    platform: 'win32', arch: 'x64', sqlite: WINDOWS_NATIVE_SPEC.sqlite,
    driver: WINDOWS_NATIVE_SPEC.driver, napi: WINDOWS_NATIVE_SPEC.napi, sourceId: WINDOWS_NATIVE_SPEC.sourceId,
    native: nativeRelative, nativeSha256: runtimeFiles[nativeRelative], runtimeFiles, thirdPartyNotices,
    qualification: { windowsRuntime: false, electronRuntime: false, business: false },
    finishedAt: new Date().toISOString(),
  };
}
async function ordinary(filename, maxBytes = 16 * 1024 * 1024) {
  const before = await fs.lstat(filename);
  if (!before.isFile() || before.isSymbolicLink() || before.nlink !== 1 || before.size > maxBytes || await fs.realpath(filename) !== filename) fail('输入文件身份无效');
  const handle = await fs.open(filename, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const opened = await handle.stat(); const bytes = await handle.readFile(); const after = await handle.stat();
    if (opened.dev !== before.dev || opened.ino !== before.ino || opened.nlink !== 1 || bytes.length !== before.size || after.size !== before.size || after.mtimeMs !== before.mtimeMs || after.ctimeMs !== before.ctimeMs) fail('读取期间输入改变');
    return bytes;
  } finally { await handle.close(); }
}
async function checkedFiles(project, relatives, expected) {
  const files = {};
  for (const relative of relatives) files[relative] = await ordinary(path.join(project, relative));
  if (hash(JSON.stringify(Object.entries(files).map(([name, bytes]) => [name, hash(bytes)]))) !== expected) fail('依赖源码摘要不符');
  return files;
}
async function writeNew(filename, bytes) {
  await fs.mkdir(path.dirname(filename), { recursive: true, mode: 0o700 });
  await fs.writeFile(filename, bytes, { flag: 'wx', mode: 0o600 });
}
export async function buildWindowsNative(options) {
  if (process.platform !== 'darwin' || process.arch !== 'arm64' || options.root !== root || await fs.realpath(root) !== root) fail('仅支持本项目Mac ARM交叉编译');
  const git = (...args) => execFileSync('/usr/bin/git', ['-c', 'core.fsmonitor=false', ...args], { cwd: root, encoding: 'utf8', timeout: 10000 }).trim();
  const assertSource = () => { if (git('rev-parse', 'HEAD') !== options.commit || git('status', '--porcelain')) fail('需要同一洁净提交'); };
  assertSource();
  const llvm = await readVerifiedFile(options.llvmArchive, WINDOWS_NATIVE_SPEC.llvmSha256, WINDOWS_NATIVE_SPEC.llvmBytes);
  const sqliteArchive = await readVerifiedFile(options.sqliteArchive, NATIVE_BUILD_SPEC.archiveSha256, NATIVE_BUILD_SPEC.archiveBytes);
  const nodeLibrary = await readVerifiedFile(options.nodeImportLibrary, WINDOWS_NATIVE_SPEC.importLibrarySha256, WINDOWS_NATIVE_SPEC.importLibraryBytes);
  if (llvm.length !== WINDOWS_NATIVE_SPEC.llvmBytes || sqliteArchive.length !== NATIVE_BUILD_SPEC.archiveBytes || nodeLibrary.length !== WINDOWS_NATIVE_SPEC.importLibraryBytes) fail('归档大小不符');
  const headers = await validateNativeHeaders(options.headersDirectory);
  for (const [name, version] of Object.entries({ sqlite3: WINDOWS_NATIVE_SPEC.driver, 'node-addon-api': WINDOWS_NATIVE_SPEC.nodeAddonApi, electron: WINDOWS_NATIVE_SPEC.importLibraryElectron, bindings: '1.5.0', 'file-uri-to-path': '1.0.0' })) {
    if (JSON.parse((await ordinary(path.join(root, 'node_modules', name, 'package.json'))).toString()).version !== version) fail('依赖版本不符');
  }
  const cpp = await checkedFiles(root, cppNames.map(name => 'node_modules/sqlite3/src/' + name), WINDOWS_NATIVE_SPEC.cppSha256);
  const addon = await checkedFiles(root, addonNames.map(name => 'node_modules/node-addon-api/' + name), WINDOWS_NATIVE_SPEC.addonHeadersSha256);
  const runtime = await checkedFiles(root, NATIVE_RUNTIME_FILES.filter(name => name !== nativeRelative), WINDOWS_NATIVE_SPEC.runtimeSourceSha256);
  const parent = path.dirname(options.output);
  if (await fs.realpath(parent) !== parent || options.output === root || root.startsWith(options.output + path.sep)) fail('输出父目录无效');
  await fs.mkdir(options.output, { mode: 0o700 });
  const owner = randomUUID(); const outputIdentity = await fs.lstat(options.output);
  await writeNew(path.join(options.output, '.native-build-owner.json'), JSON.stringify({ owner }));
  const working = path.join(options.output, 'build'); await fs.mkdir(working, { mode: 0o700 });
  const report = { edition: WINDOWS_NATIVE_SPEC.format, owner, status: 'building', source: { commit: options.commit, tree: git('rev-parse', 'HEAD^{tree}'), lockSha256: hash(await ordinary(path.join(root, 'package-lock.json'))) }, spec: WINDOWS_NATIVE_SPEC, headers: headers.identity, commands: [], qualification: { windowsRuntime: false, electronRuntime: false, business: false }, startedAt: new Date().toISOString() };
  const save = () => fs.writeFile(path.join(options.output, 'build-report.json'), JSON.stringify(report, null, 2), { mode: 0o600 });
  const env = { PATH: path.dirname(process.execPath) + ':/usr/bin:/bin', HOME: working, TMPDIR: working, LANG: 'en_US.UTF-8', TZ: 'UTC' };
  const deadline = Date.now() + WINDOWS_NATIVE_SPEC.buildTimeoutMs;
  const run = async (command, args) => {
    const timeoutMs = deadline - Date.now(); if (timeoutMs < 1) fail('总构建时间超限');
    const log = path.join(options.output, 'command-' + String(report.commands.length).padStart(2, '0') + '.log');
    const entry = { command, args, cwd: working, timeoutMs, log: path.basename(log) }; report.commands.push(entry); await save();
    try { await runNativeCommand({ command, args, cwd: working, env, log, timeoutMs }); entry.exitCode = 0; }
    catch (error) { entry.exitCode = error.exitCode || 1; await save(); throw error; }
    await save(); return (await ordinary(log, 4 * 1024 * 1024)).toString();
  };
  try {
    await save();
    await writeNew(path.join(working, 'llvm.tar.xz'), llvm); await writeNew(path.join(working, 'sqlite.tar.gz'), sqliteArchive); await writeNew(path.join(working, 'node.lib'), nodeLibrary);
    await run('/usr/bin/tar', ['-xf', path.join(working, 'llvm.tar.xz'), '-C', working]);
    await run('/usr/bin/tar', ['-xf', path.join(working, 'sqlite.tar.gz'), '-C', working]);
    const llvmRoot = path.join(working, 'llvm-mingw-20261104-ucrt-macos-universal');
    const tool = path.join(llvmRoot, 'bin'); const thirdPartyNotices = {};
    for (const [relative, entry] of Object.entries(noticeInputs)) {
      const bytes = await ordinary(path.join(entry.project ? root : llvmRoot, entry.source));
      if (hash(bytes) !== entry.sha256) fail('第三方许可来源摘要不符');
      await writeNew(path.join(options.output, relative), bytes); thirdPartyNotices[relative] = hash(bytes);
    }
    const cc = path.join(tool, 'x86_64-w64-mingw32-clang'); const cxx = path.join(tool, 'x86_64-w64-mingw32-clang++');
    const compilerVersion = await run(cc, ['--version']);
    if (!compilerVersion.startsWith('clang version ' + WINDOWS_NATIVE_SPEC.clang + ' ') || !compilerVersion.includes('Target: x86_64-w64-windows-gnu')) fail('编译器版本不符');
    report.compilerVersion = compilerVersion;
    const sqlite = path.join(working, 'sqlite-autoconf-3540100');
    const amalgamation = await ordinary(path.join(sqlite, 'sqlite3.c'));
    if (createHash('sha3-256').update(amalgamation).digest('hex') !== NATIVE_BUILD_SPEC.cSha3_256 || !amalgamation.includes(Buffer.from(NATIVE_BUILD_SPEC.sourceId))) fail('SQLite引擎来源不符');
    report.cSha3_256 = NATIVE_BUILD_SPEC.cSha3_256;
    // autoconf根含名为version的文本文件，不能遮蔽C++标准库的<version>。
    const sqliteInclude = path.join(working, 'sqlite-include'); await writeNew(path.join(sqliteInclude, 'sqlite3.h'), await ordinary(path.join(sqlite, 'sqlite3.h')));
    for (const [relative, bytes] of Object.entries({ ...cpp, ...addon, ...runtime })) await writeNew(path.join(working, relative), bytes);
    for (const [relative, bytes] of Object.entries(headers.files)) await writeNew(path.join(working, 'headers', relative), bytes);
    const hook = await ordinary(path.join(root, 'scripts/windows-delay-load-hook.cc')); await writeNew(path.join(working, 'delay-hook.cc'), hook); report.delayHookSha256 = hash(hook);
    const objects = path.join(working, 'objects'); await fs.mkdir(objects);
    const flags = ['-O2', '-DNDEBUG', '-DSQLITE_THREADSAFE=1', '-DSQLITE_ENABLE_FTS3', '-DSQLITE_ENABLE_FTS4', '-DSQLITE_ENABLE_FTS5', '-DSQLITE_ENABLE_RTREE', '-DSQLITE_ENABLE_DBSTAT_VTAB=1', '-DSQLITE_ENABLE_MATH_FUNCTIONS', '-ffile-prefix-map=' + working + '=/build'];
    const allObjects = [path.join(objects, 'sqlite3.o')];
    await run(cc, ['-c', path.join(sqlite, 'sqlite3.c'), '-o', allObjects[0], '-std=c99', ...flags]);
    for (const name of ['backup.cc', 'database.cc', 'node_sqlite3.cc', 'statement.cc']) {
      const object = path.join(objects, name + '.o'); allObjects.push(object);
      await run(cxx, ['-c', path.join(working, 'node_modules/sqlite3/src', name), '-o', object, '-std=c++17', ...flags, '-DNAPI_VERSION=6', '-DNAPI_DISABLE_CPP_EXCEPTIONS=1', '-I' + sqliteInclude, '-I' + path.join(working, 'headers'), '-I' + path.join(working, 'node_modules/node-addon-api')]);
    }
    allObjects.push(path.join(objects, 'delay-hook.o'));
    await run(cxx, ['-c', path.join(working, 'delay-hook.cc'), '-o', allObjects.at(-1), '-O2']);
    const native = path.join(working, 'node_sqlite3.node');
    await run(cxx, ['-shared', '-o', native, ...allObjects, path.join(working, 'node.lib'), '-Wl,--delayload=node.exe', '-static', '-ldelayimp', '-Wl,--strip-all', '-Wl,--no-insert-timestamp']);
    const pe = await run(path.join(tool, 'llvm-readobj'), ['--file-headers', '--coff-imports', '--coff-exports', native]);
    report.peInspection = inspectWindowsNativePE(pe); report.peInspectionSha256 = hash(pe);
    runtime[nativeRelative] = await ordinary(native); const runtimeFiles = {};
    for (const relative of NATIVE_RUNTIME_FILES) { await writeNew(path.join(options.output, relative), runtime[relative]); runtimeFiles[relative] = hash(runtime[relative]); }
    assertSource();
    const currentIdentity = await fs.lstat(options.output);
    if (currentIdentity.dev !== outputIdentity.dev || currentIdentity.ino !== outputIdentity.ino || currentIdentity.isSymbolicLink()) fail('输出身份改变');
    const manifest = makeWindowsNativeManifest(report, runtimeFiles, thirdPartyNotices);
    await writeNew(path.join(options.output, 'native-artifact.json'), JSON.stringify(manifest, null, 2));
    report.status = manifest.status; report.nativeSha256 = manifest.nativeSha256; report.finishedAt = manifest.finishedAt; await save(); return manifest;
  } catch (error) { report.status = 'failed'; report.finishedAt = new Date().toISOString(); await save(); throw error; }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  buildWindowsNative(parseWindowsNativeArguments(process.argv.slice(2))).then(result => console.log(JSON.stringify({ output: process.argv.at(-1), status: result.status, nativeSha256: result.nativeSha256 }))).catch(error => { console.error(error.message); process.exitCode = 1; });
}
