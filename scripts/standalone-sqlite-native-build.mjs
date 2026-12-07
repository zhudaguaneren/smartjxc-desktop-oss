import { constants, promises as fs } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import path from 'node:path';
import { types } from 'node:util';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { withNativeBuildSource } from './native-build-source.mjs';
import { runBuildProcess } from './native-build-process.mjs';
import { NATIVE_BUILD_SPEC, NATIVE_RUNTIME_FILES, inspectNativeMakeConfiguration } from './standalone-sqlite-native-probe.mjs';
export { NATIVE_BUILD_SPEC };

const sha256 = value => createHash('sha256').update(value).digest('hex');
const ownOutputs = new WeakMap();
const stageNames = new Set(['input', 'source', 'toolchain', 'install', 'patch', 'configure', 'build', 'inspect', 'probe', 'publish', 'cleanup', 'command']);
function fields(error) {
  if ((typeof error !== 'object' || error === null) && typeof error !== 'function') return { exitCode: 1, unconfirmedProcesses: false };
  try {
    const code = Object.getOwnPropertyDescriptor(error, 'exitCode');
    const unknown = Object.getOwnPropertyDescriptor(error, 'unconfirmedProcesses');
    return {
      exitCode: Number.isInteger(code?.value) && code.value > 0 && code.value <= 255 ? code.value : 1,
      unconfirmedProcesses: unknown?.value === true || !!(code && !Object.hasOwn(code, 'value')) || !!(unknown && !Object.hasOwn(unknown, 'value')),
    };
  } catch { return { exitCode: 1, unconfirmedProcesses: true }; }
}
function failure(stage, error, unknown = false) {
  const safe = fields(error);
  return Object.assign(new Error('原生构建失败：' + (stageNames.has(stage) ? stage : 'input')), {
    exitCode: safe.exitCode,
    ...(unknown || safe.unconfirmedProcesses ? { unconfirmedProcesses: true } : {}),
  });
}
const bad = stage => failure(stage);
const hasControlCharacters = value => [...value].some(character => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127);
function plainData(value, keys) {
  try {
    if (!value || typeof value !== 'object' || types.isProxy(value) || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) throw 0;
    const descriptors = Object.getOwnPropertyDescriptors(value);
    if (Reflect.ownKeys(descriptors).some(key => !keys.includes(key))) throw 0;
    if (Object.values(descriptors).some(item => !Object.hasOwn(item, 'value'))) throw 0;
    return Object.fromEntries(Object.entries(descriptors).map(([key, item]) => [key, item.value]));
  } catch { throw bad('input'); }
}
function optionsFrom(value) {
  const result = plainData(value, ['root', 'commit', 'sqliteArchive', 'headersDirectory', 'python', 'output', 'installDependencies', 'signal']);
  for (const key of ['root', 'sqliteArchive', 'headersDirectory', 'python', 'output']) {
    if (typeof result[key] !== 'string' || !path.isAbsolute(result[key]) || path.normalize(result[key]) !== result[key] || hasControlCharacters(result[key])) throw bad('input');
  }
  if (typeof result.commit !== 'string' || !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(result.commit) || result.installDependencies !== true) throw bad('input');
  if (result.signal !== undefined && (types.isProxy(result.signal) || !(result.signal instanceof AbortSignal))) throw bad('input');
  return Object.freeze(result);
}
export function parseNativeBuildArguments(argv) {
  if (!Array.isArray(argv) || types.isProxy(argv)) throw bad('input');
  const descriptors = Object.getOwnPropertyDescriptors(argv);
  if (argv.length > 13 || Reflect.ownKeys(descriptors).length !== argv.length + 1 ||
    Object.entries(descriptors).some(([key, item]) => key !== 'length' && (!/^(0|[1-9]\d*)$/.test(key) || !Object.hasOwn(item, 'value') || typeof item.value !== 'string'))) throw bad('input');
  const names = { '--root': 'root', '--commit': 'commit', '--sqlite-archive': 'sqliteArchive', '--headers-directory': 'headersDirectory', '--python': 'python', '--output': 'output' };
  const result = {};
  for (let index = 0; index < argv.length; index++) {
    const name = argv[index];
    const key = name === '--install-dependencies' ? 'installDependencies' : names[name];
    if (!key || Object.hasOwn(result, key)) throw bad('input');
    if (key === 'installDependencies') result[key] = true;
    else {
      const next = argv[++index];
      if (typeof next !== 'string' || next.startsWith('--')) throw bad('input');
      result[key] = next;
    }
  }
  return optionsFrom(result);
}
async function directory(filename) {
  const stat = await fs.lstat(filename);
  if (!stat.isDirectory() || stat.isSymbolicLink() || await fs.realpath(filename) !== filename) throw bad('input');
  return stat;
}
async function ordinary(filename, maxBytes = 16 * 1024 * 1024) {
  if (typeof constants.O_NOFOLLOW !== 'number') throw bad('input');
  const before = await fs.lstat(filename);
  if (!before.isFile() || before.isSymbolicLink() || before.nlink !== 1 || before.size > maxBytes) throw bad('input');
  const handle = await fs.open(filename, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const opened = await handle.stat();
    if (opened.dev !== before.dev || opened.ino !== before.ino || opened.size !== before.size || opened.nlink !== 1) throw bad('input');
    const bytes = await handle.readFile();
    const after = await handle.stat();
    if (after.size !== before.size || after.mtimeMs !== before.mtimeMs || after.ctimeMs !== before.ctimeMs || bytes.length !== before.size) throw bad('input');
    return bytes;
  } finally { await handle.close(); }
}
export async function readVerifiedFile(filename, expectedSha256, maxBytes) {
  if (!/^[a-f0-9]{64}$/.test(expectedSha256) || !Number.isSafeInteger(maxBytes) || maxBytes < 1) throw bad('input');
  const bytes = await ordinary(filename, maxBytes);
  if (sha256(bytes) !== expectedSha256) throw bad('input');
  return bytes;
}
const originalGypHashes = Object.freeze({
  'binding.gyp': '82c0fffccc54ef10231be8c7e190feb8feea44efc01b4ecfe12e4d8a0ecfb20d',
  'deps/common-sqlite.gypi': 'bb3226848acc6c3b872330dd5bd361276189e1187f5fc4b121a456058902e8bd',
  'deps/sqlite3.gyp': '8793f62b1133892ba376d18a15f552ef12b1e016f7e5df32ffb7279b760c11bd',
});
export function planSqliteGypPatch(input) {
  const source = plainData(input, Object.keys(originalGypHashes));
  const result = {};
  for (const [name, expected] of Object.entries(originalGypHashes)) {
    if (!Buffer.isBuffer(source[name]) || sha256(source[name]) !== expected) throw bad('patch');
    result[name] = Buffer.from(source[name]);
  }
  const replaceOnce = (text, before, after) => {
    if (text.split(before).length !== 2) throw bad('patch');
    return text.replace(before, after);
  };
  let binding = replaceOnce(result['binding.gyp'].toString(), '"MACOSX_DEPLOYMENT_TARGET": "10.7"', '"MACOSX_DEPLOYMENT_TARGET": "13.5"');
  binding = replaceOnce(binding, '"CLANG_CXX_LIBRARY": "libc++",', '"CLANG_CXX_LIBRARY": "libc++",\n        "CLANG_CXX_LANGUAGE_STANDARD": "c++17",');
  result['binding.gyp'] = Buffer.from(binding);
  let common = replaceOnce(result['deps/common-sqlite.gypi'].toString(), "'sqlite_version%':'3520000'", "'sqlite_version%':'3540100'");
  common = replaceOnce(common, "'target_defaults': {", "'target_defaults': {\n    'xcode_settings': { 'MACOSX_DEPLOYMENT_TARGET': '13.5' },");
  result['deps/common-sqlite.gypi'] = Buffer.from(common);
  return Object.freeze(result);
}
export async function reserveOutputDirectory(root, output) {
  await directory(root);
  const base = path.join(root, '.tmp/native-builds');
  if (path.dirname(output) !== base || !/^[\p{L}\p{N}][\p{L}\p{N}._#% -]{0,100}$/u.test(path.basename(output))) throw bad('input');
  let current = root;
  for (const part of ['.tmp', 'native-builds']) {
    current = path.join(current, part);
    try { await directory(current); }
    catch (error) { if (error.code !== 'ENOENT') throw error; await fs.mkdir(current, { mode: 0o700 }); await directory(current); }
  }
  await fs.mkdir(output, { mode: 0o700 });
  const identity = await directory(output); const owner = randomUUID();
  await fs.writeFile(path.join(output, '.native-build-owner.json'), JSON.stringify({ owner }), { flag: 'wx', mode: 0o600 });
  const receipt = Object.freeze({ output });
  ownOutputs.set(receipt, { output, owner, dev: identity.dev, ino: identity.ino, files: new Map() });
  return receipt;
}
async function assertOutput(receipt) {
  const owned = ownOutputs.get(receipt);
  if (!owned) throw bad('publish');
  const stat = await directory(owned.output);
  const marker = JSON.parse((await ordinary(path.join(owned.output, '.native-build-owner.json'), 1024)).toString());
  if (stat.dev !== owned.dev || stat.ino !== owned.ino || marker.owner !== owned.owner) throw bad('publish');
  return owned;
}
// 更新仅限本轮首次创建的原 inode；先核身份再截断，拒绝替换、软链和硬链。
export async function writeNativeBuildReport(receipt, report) {
  const owned = await assertOutput(receipt);
  const filename = path.join(owned.output, 'build-report.json');
  const bytes = Buffer.from(JSON.stringify(report, null, 2));
  if (bytes.length > 2 * 1024 * 1024) throw bad('publish');
  const previous = owned.files.get(filename);
  const handle = await fs.open(filename, previous ? constants.O_WRONLY | constants.O_NOFOLLOW : 'wx', 0o600);
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.nlink !== 1 || (previous && (stat.dev !== previous.dev || stat.ino !== previous.ino))) throw bad('publish');
    if (!previous) owned.files.set(filename, { dev: stat.dev, ino: stat.ino });
    await handle.truncate(0); await handle.writeFile(bytes); await handle.sync();
    const current = await fs.lstat(filename);
    if (current.dev !== stat.dev || current.ino !== stat.ino || current.nlink !== 1 || current.isSymbolicLink()) throw bad('publish');
  } finally { await handle.close(); }
}
export async function runNativeCommand({ command, args, cwd, env, log, signal, timeoutMs = 300000 }) {
  if (signal?.aborted) throw failure('command', signal.reason);
  if (!path.isAbsolute(command) || !Array.isArray(args) || !Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 300000) throw bad('input');
  await directory(cwd); await directory(path.dirname(log));
  const deadline = new AbortController();
  const combined = signal ? AbortSignal.any([signal, deadline.signal]) : deadline.signal;
  const output = await fs.open(log, 'wx', 0o600);
  const timer = setTimeout(() => deadline.abort(bad('command')), timeoutMs);
  let first; let unknown = false;
  try { await runBuildProcess(command, args, { cwd, env, stdio: ['ignore', output.fd, output.fd] }, combined); }
  catch (error) { first = error; unknown ||= fields(error).unconfirmedProcesses; }
  finally {
    clearTimeout(timer);
    try { await output.close(); } catch (error) { first ||= error; }
  }
  if (!first && combined.aborted) first = combined.reason;
  if (first) throw failure('command', first, unknown);
}
async function treeFiles(source, limits = {}) {
  await directory(source);
  const found = {}; let bytesRead = 0; let fileCount = 0;
  // 仅官方完整headers使用其精确预算，C++及其余调用仍受原2000/32MiB限制。
  const maxFiles = limits.headers ? NATIVE_BUILD_SPEC.headerFiles : 2000;
  const maxBytes = limits.headers ? NATIVE_BUILD_SPEC.headerBytes : 32 * 1024 * 1024;
  const walk = async (base, relative) => {
    await directory(base);
    for (const name of (await fs.readdir(base)).sort()) {
      if (hasControlCharacters(name)) throw bad('input');
      const next = path.join(base, name); const rel = relative ? relative + '/' + name : name;
      const stat = await fs.lstat(next);
      if (stat.isSymbolicLink()) throw bad('input');
      if (stat.isDirectory()) await walk(next, rel);
      else {
        if (limits.headers && !/\.(?:h|gypi)$/.test(name)) throw bad('input');
        if (++fileCount > maxFiles || stat.size > maxBytes - bytesRead) throw bad('input');
        const bytes = await ordinary(next); bytesRead += bytes.length;
        found[rel] = bytes;
      }
    }
  };
  await walk(source, '');
  return found;
}
export async function validateNativeHeaders(headersDirectory) {
  try {
    if (typeof headersDirectory !== 'string' || !path.isAbsolute(headersDirectory) || path.normalize(headersDirectory) !== headersDirectory || hasControlCharacters(headersDirectory)) throw bad('input');
    await directory(headersDirectory); await directory(path.join(headersDirectory, 'uv'));
    const required = ['node_version.h', 'config.gypi', 'common.gypi', 'node.h', 'node_api.h', 'node_api_types.h', 'js_native_api.h', 'js_native_api_types.h', 'v8.h', 'v8config.h', 'uv.h', 'uv/errno.h', 'uv/unix.h', 'uv/darwin.h', 'uv/version.h'];
    for (const name of required) await ordinary(path.join(headersDirectory, name));
    const files = await treeFiles(headersDirectory, { headers: true });
    const headerVersion = files['node_version.h'].toString();
    for (const [key, value] of NATIVE_BUILD_SPEC.node.split('.').map((value, index) => [['MAJOR', 'MINOR', 'PATCH'][index], value])) {
      if (!new RegExp('#define NODE_' + key + '_VERSION\\s+' + value + '(?:\\s|$)').test(headerVersion)) throw bad('input');
    }
    const entries = Object.entries(files).map(([name, bytes]) => [name, sha256(bytes)]);
    const bytes = Object.values(files).reduce((total, value) => total + value.length, 0);
    const aggregateSha256 = sha256(JSON.stringify(entries));
    if (entries.length !== NATIVE_BUILD_SPEC.headerFiles || bytes !== NATIVE_BUILD_SPEC.headerBytes || aggregateSha256 !== NATIVE_BUILD_SPEC.headersSha256) throw bad('input');
    return Object.freeze({ files: Object.freeze(files), identity: Object.freeze({ kind: 'verified-directory', files: entries.length, bytes, aggregateSha256,
      archiveVerifiedByBuilder: false,
      archiveReference: Object.freeze({ url: NATIVE_BUILD_SPEC.headersArchiveUrl, bytes: NATIVE_BUILD_SPEC.headersArchiveBytes, sha256: NATIVE_BUILD_SPEC.headersArchiveSha256 }),
    }) });
  } catch (error) { throw failure('input', error); }
}
async function writeFiles(base, files) {
  await directory(base);
  for (const [relative, bytes] of Object.entries(files)) {
    if (path.posix.normalize(relative) !== relative || path.isAbsolute(relative) || relative.includes('\\') || relative.split('/').some(part => !part || part === '..')) throw bad('publish');
    let current = base;
    for (const part of relative.split('/').slice(0, -1)) {
      current = path.join(current, part);
      try { await directory(current); }
      catch (error) { if (error.code !== 'ENOENT') throw error; await fs.mkdir(current, { mode: 0o700 }); await directory(current); }
    }
    const filename = path.join(base, relative);
    await fs.writeFile(filename, bytes, { flag: 'wx', mode: 0o600 });
  }
}
async function replaceVerifiedFile(filename, before, bytes) {
  const original = await fs.lstat(filename);
  const handle = await fs.open(filename, constants.O_RDWR | constants.O_NOFOLLOW);
  try {
    const opened = await handle.stat();
    if (!opened.isFile() || opened.nlink !== 1 || original.dev !== opened.dev || original.ino !== opened.ino || sha256(await handle.readFile()) !== sha256(before)) throw bad('patch');
    await handle.truncate(0); await handle.write(bytes, 0, bytes.length, 0); await handle.sync();
  } finally { await handle.close(); }
}
async function packageVersion(root, name, expected) {
  const meta = JSON.parse((await ordinary(path.join(root, 'node_modules', name, 'package.json'), 1024 * 1024)).toString());
  if (meta.version !== expected) throw bad('install');
}
function makeEnv(runtime, python) {
  return {
    PATH: path.dirname(process.execPath) + ':/usr/bin:/bin',
    HOME: runtime.home, TMPDIR: runtime.tmpDir,
    NPM_CONFIG_USERCONFIG: runtime.npmUserConfig, NPM_CONFIG_GLOBALCONFIG: runtime.npmGlobalConfig,
    NPM_CONFIG_CACHE: runtime.npmCache, NPM_CONFIG_UPDATE_NOTIFIER: 'false', NPM_CONFIG_FUND: 'false',
    GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: runtime.gitGlobalConfig,
    LANG: 'en_US.UTF-8', TZ: 'UTC', MACOSX_DEPLOYMENT_TARGET: NATIVE_BUILD_SPEC.macosTarget,
    ...(python ? { PYTHON: python } : {}),
  };
}
async function copyRuntime(driver, project, output) {
  const result = {};
  for (const destination of NATIVE_RUNTIME_FILES) {
    const [, name, ...parts] = destination.split('/'); const relative = parts.join('/');
    const source = path.join(name === 'sqlite3' ? driver : path.join(project, 'node_modules', name), relative);
    const bytes = await ordinary(source);
    await writeFiles(output, { [destination]: bytes }); result[destination] = sha256(bytes);
  }
  return result;
}
const sourceVerifier = [
  'import sys,tarfile,hashlib,json',
  'with tarfile.open(sys.argv[1],"r:gz") as tar:',
  ' c=tar.extractfile("sqlite-autoconf-3540100/sqlite3.c").read()',
  'assert hashlib.sha3_256(c).hexdigest()==sys.argv[2]',
  'assert sys.argv[3].encode() in c',
  'print(json.dumps({"sha3_256":hashlib.sha3_256(c).hexdigest(),"sourceId":sys.argv[3]}))',
].join('\n');
export async function buildSqliteNative(input) {
  let stage = 'input'; let receipt; let report; let unknown = false;
  try {
    const options = optionsFrom(input);
    options.signal?.throwIfAborted();
    if (process.platform !== NATIVE_BUILD_SPEC.platform || process.arch !== NATIVE_BUILD_SPEC.arch || process.versions.node !== NATIVE_BUILD_SPEC.node) throw bad(stage);
    await directory(options.root);
    const archive = await readVerifiedFile(options.sqliteArchive, NATIVE_BUILD_SPEC.archiveSha256, NATIVE_BUILD_SPEC.archiveBytes);
    const verifiedHeaders = await validateNativeHeaders(options.headersDirectory);
    const headers = verifiedHeaders.files;
    const python = await fs.realpath(options.python);
    await ordinary(python, 64 * 1024 * 1024); await fs.access(python, constants.X_OK);
    if (sha256(await ordinary(path.join(options.root, 'package-lock.json'), 4 * 1024 * 1024)) !== NATIVE_BUILD_SPEC.lockSha256) throw bad(stage);
    receipt = await reserveOutputDirectory(options.root, options.output);
    report = { edition: NATIVE_BUILD_SPEC.edition, owner: (await assertOutput(receipt)).owner, status: 'building', commit: options.commit, spec: NATIVE_BUILD_SPEC,
      headers: verifiedHeaders.identity, commands: [], startedAt: new Date().toISOString() };
    const save = () => writeNativeBuildReport(receipt, report);
    await save(); stage = 'source';
    let candidate;
    await withNativeBuildSource(async runtime => {
      const project = runtime.root;
      report.source = { commit: runtime.commit, tree: runtime.tree, projectRoot: project };
      const sourceFiles = ['standalone-sqlite-native-build.mjs', 'standalone-sqlite-native-probe.mjs', 'native-build-source.mjs', 'native-build-process.mjs'];
      report.controllerSha256 = {};
      for (const name of sourceFiles) {
        const current = await ordinary(fileURLToPath(new URL('./' + name, import.meta.url)));
        const committed = await ordinary(path.join(project, 'scripts', name));
        if (!current.equals(committed)) throw bad('source');
        report.controllerSha256[name] = sha256(committed);
      }
      for (const relative of ['', 'client', 'server']) {
        try { await fs.lstat(path.join(project, relative, '.npmrc')); throw bad('source'); }
        catch (error) { if (error.code !== 'ENOENT') throw error; }
      }
      const env = makeEnv(runtime, python); report.environmentKeys = Object.keys(env).sort();
      const run = async (name, command, args, timeoutMs = 300000, signal = options.signal) => {
        stage = name;
        const log = path.join(receipt.output, String(report.commands.length).padStart(2, '0') + '-' + name + '.log');
        const entry = { stage: name, command, args, cwd: project, environmentKeys: Object.keys(env).sort(), timeoutMs };
        report.commands.push(entry); await save();
        let first;
        try { await runNativeCommand({ command, args, cwd: project, env, log, signal, timeoutMs }); entry.exitCode = 0; }
        catch (error) { entry.exitCode = fields(error).exitCode; unknown ||= fields(error).unconfirmedProcesses; first = error; }
        try { await save(); }
        catch (error) { first ||= error; report.reportUpdateFailed = true; }
        if (first) throw first;
        const stat = await fs.stat(log); if (stat.size > 1024 * 1024) return null;
        return (await fs.readFile(log, 'utf8')).trim();
      };
      const npmRoot = path.resolve(path.dirname(process.execPath), '../lib/node_modules/npm');
      const npmMeta = JSON.parse((await ordinary(path.join(npmRoot, 'package.json'), 1024 * 1024)).toString());
      if (npmMeta.version !== NATIVE_BUILD_SPEC.npm) throw bad('toolchain');
      const pythonVersion = await run('toolchain', python, ['-I', '--version'], 10000);
      if (pythonVersion !== 'Python ' + NATIVE_BUILD_SPEC.python) throw bad('toolchain');
      const clang = await run('toolchain', '/usr/bin/xcrun', ['--find', 'clang'], 10000);
      const clangVersion = await run('toolchain', clang, ['--version'], 10000);
      if (!clangVersion?.startsWith('Apple clang version ' + NATIVE_BUILD_SPEC.clang + ' ')) throw bad('toolchain');
      const clangxx = await run('toolchain', '/usr/bin/xcrun', ['--find', 'clang++'], 10000);
      const clangxxVersion = await run('toolchain', clangxx, ['--version'], 10000);
      if (!clangxxVersion?.startsWith('Apple clang version ' + NATIVE_BUILD_SPEC.clang + ' ')) throw bad('toolchain');
      const sdk = await run('toolchain', '/usr/bin/xcrun', ['--sdk', 'macosx', '--show-sdk-version'], 10000);
      if (sdk !== NATIVE_BUILD_SPEC.sdk) throw bad('toolchain');
      const selectedSdk = await run('toolchain', '/usr/bin/xcrun', ['--sdk', 'macosx', '--show-sdk-path'], 10000);
      const sdkRoot = await fs.realpath(selectedSdk);
      await directory(sdkRoot);
      Object.assign(env, { CC: clang, CXX: clangxx, SDKROOT: sdkRoot }); report.environmentKeys = Object.keys(env).sort();
      const archivePath = path.join(runtime.temp, 'sqlite-autoconf-3540100.tar.gz');
      await fs.writeFile(archivePath, archive, { flag: 'wx', mode: 0o600 });
      await run('source', python, ['-I', '-c', sourceVerifier, archivePath, NATIVE_BUILD_SPEC.cSha3_256, NATIVE_BUILD_SPEC.sourceId], 10000);
      if (!headers['common.gypi'] || !headers['config.gypi'] || !headers['node_api.h']) throw bad('input');
      const headersRoot = path.join(runtime.temp, 'native-headers');
      await writeFiles(runtime.temp, Object.fromEntries(Object.entries(headers).map(([name, bytes]) => ['native-headers/include/node/' + name, bytes])));
      report.headersSha256 = Object.fromEntries(Object.entries(headers).map(([name, bytes]) => [name, sha256(bytes)]));
      report.toolchain = { node: process.version, modules: process.versions.modules, napi: process.versions.napi, napiBuild: NATIVE_BUILD_SPEC.napi,
        npm: npmMeta.version, python: pythonVersion, clang: clangVersion, clangxx: clangxxVersion, cc: clang, cxx: clangxx, sdk, sdkRoot };
      await run('install', process.execPath, [path.join(npmRoot, 'bin/npm-cli.js'), 'ci', '--ignore-scripts', '--no-audit', '--no-fund']);
      if (sha256(await ordinary(path.join(project, 'package-lock.json'), 4 * 1024 * 1024)) !== NATIVE_BUILD_SPEC.lockSha256) throw bad('install');
      for (const [name, version] of [['sqlite3', NATIVE_BUILD_SPEC.driver], ['node-gyp', NATIVE_BUILD_SPEC.nodeGyp], ['node-addon-api', NATIVE_BUILD_SPEC.nodeAddonApi], ['bindings', '1.5.0'], ['file-uri-to-path', '1.0.0']]) await packageVersion(project, name, version);
      stage = 'patch';
      const driver = path.join(project, 'node_modules/sqlite3');
      const cpp = await treeFiles(path.join(driver, 'src'));
      const cppEntries = Object.entries(cpp).map(([name, bytes]) => ['src/' + name, sha256(bytes)]);
      if (cppEntries.length !== NATIVE_BUILD_SPEC.cppFiles || sha256(JSON.stringify(cppEntries)) !== NATIVE_BUILD_SPEC.cppSha256) throw bad(stage);
      const gyp = Object.fromEntries(await Promise.all(Object.keys(originalGypHashes).map(async name => [name, await ordinary(path.join(driver, name))])));
      const patched = planSqliteGypPatch(gyp);
      report.gypPatch = {};
      for (const [name, bytes] of Object.entries(patched)) {
        report.gypPatch[name] = { before: sha256(gyp[name]), after: sha256(bytes) };
        await replaceVerifiedFile(path.join(driver, name), gyp[name], bytes);
      }
      await fs.writeFile(path.join(driver, 'deps/sqlite-autoconf-3540100.tar.gz'), archive, { flag: 'wx', mode: 0o600 });
      // configure、配置核验和build共享原300000ms预算，不拆成两个五分钟。
      const buildStarted = performance.now();
      const buildDeadline = new AbortController();
      const buildSignal = options.signal ? AbortSignal.any([options.signal, buildDeadline.signal]) : buildDeadline.signal;
      const buildTimer = setTimeout(() => buildDeadline.abort(bad('build')), NATIVE_BUILD_SPEC.buildTimeoutMs);
      const remainingBuildTime = () => {
        buildSignal.throwIfAborted();
        const remaining = NATIVE_BUILD_SPEC.buildTimeoutMs - Math.ceil(performance.now() - buildStarted);
        if (remaining < 1) throw bad('build');
        return remaining;
      };
      const gypEntry = path.join(project, 'node_modules/node-gyp/bin/node-gyp.js');
      const gypOptions = ['--directory', driver, '--napi_build_version=6', '--jobs=2', '--arch=arm64', '--sqlite=internal', '--nodedir=' + headersRoot, '--python=' + python, '--release'];
      try {
        await run('configure', process.execPath, [gypEntry, 'configure', ...gypOptions], remainingBuildTime(), buildSignal);
        stage = 'inspect';
        const generatedMakeFile = 'node_modules/sqlite3/build/node_sqlite3.target.mk';
        const generatedMake = await ordinary(path.join(project, generatedMakeFile), 1024 * 1024);
        const makeEvidence = inspectNativeMakeConfiguration(generatedMake);
        report.compileConfiguration = { file: generatedMakeFile, sha256: sha256(generatedMake), cxxStandard: NATIVE_BUILD_SPEC.cxxStandard, evidence: makeEvidence };
        report.buildBudget = { totalMs: NATIVE_BUILD_SPEC.buildTimeoutMs, scope: 'configure+inspection+build', elapsedBeforeBuildMs: Math.ceil(performance.now() - buildStarted) };
        await save(); stage = 'build';
        await run('build', process.execPath, [gypEntry, 'build', ...gypOptions], remainingBuildTime(), buildSignal);
        if (!generatedMake.equals(await ordinary(path.join(project, generatedMakeFile), 1024 * 1024))) throw bad('inspect');
        remainingBuildTime();
        report.buildBudget.elapsedAfterBuildMs = Math.ceil(performance.now() - buildStarted);
      } finally { clearTimeout(buildTimer); }
      const compiled = await ordinary(path.join(driver, 'build/Release/obj/gen/sqlite-autoconf-3540100/sqlite3.c'), 16 * 1024 * 1024);
      if (createHash('sha3-256').update(compiled).digest('hex') !== NATIVE_BUILD_SPEC.cSha3_256) throw bad('inspect');
      const cppAfter = await treeFiles(path.join(driver, 'src'));
      if (sha256(JSON.stringify(Object.entries(cppAfter).map(([name, bytes]) => ['src/' + name, sha256(bytes)]))) !== NATIVE_BUILD_SPEC.cppSha256) throw bad('inspect');
      const runtimeFiles = await copyRuntime(driver, project, receipt.output);
      const staticLibrary = 'node_modules/sqlite3/build/Release/sqlite3.a';
      candidate = { ...report, status: 'candidate', runtimeFiles, native: 'node_modules/sqlite3/build/Release/node_sqlite3.node', staticLibrary,
        staticLibrarySha256: sha256(await ordinary(path.join(project, staticLibrary))), qualification: { node: false, electron: false, windows: false, business: false } };
      await fs.writeFile(path.join(receipt.output, '.native-candidate.json'), JSON.stringify(candidate, null, 2), { flag: 'wx', mode: 0o600 });
      await run('probe', process.execPath, [path.join(project, 'scripts/standalone-sqlite-native-probe.mjs'), '--artifact', receipt.output, '--project-root', project, '--report', path.join(receipt.output, 'probe-result.json')], 30000);
      const probe = JSON.parse((await ordinary(path.join(receipt.output, 'probe-result.json'), 1024 * 1024)).toString());
      if (probe.result !== 'passed' || probe.checks?.length !== 5 || probe.temporaryDatabaseRemoved !== true || probe.cleanupErrors?.length !== 0) throw bad('probe');
      candidate.probe = probe;
      options.signal?.throwIfAborted();
    }, { root: options.root, commit: options.commit, canRelease: () => !unknown });
    stage = 'publish'; options.signal?.throwIfAborted(); await assertOutput(receipt);
    for (const [relative, expected] of Object.entries(candidate.runtimeFiles)) await readVerifiedFile(path.join(receipt.output, relative), expected, 16 * 1024 * 1024);
    const manifest = { ...candidate, status: 'node-candidate-verified', qualification: { node: true, electron: false, windows: false, business: false }, finishedAt: new Date().toISOString() };
    const partial = path.join(receipt.output, '.native-artifact-' + randomUUID() + '.partial');
    const manifestBytes = Buffer.from(JSON.stringify(manifest, null, 2));
    await fs.writeFile(partial, manifestBytes, { flag: 'wx', mode: 0o600 });
    report.status = 'node-candidate-verified'; report.finishedAt = manifest.finishedAt; await save();
    options.signal?.throwIfAborted();
    const published = path.join(receipt.output, 'native-artifact.json');
    const publication = await fs.lstat(partial);
    await fs.link(partial, published);
    try { await fs.unlink(partial); options.signal?.throwIfAborted(); }
    catch (error) {
      // 取消/发布清理失败只撤回本轮新建的原 inode，不覆盖或删除后来替换的文件。
      const actual = await fs.lstat(published).catch(() => null);
      if (actual?.dev === publication.dev && actual?.ino === publication.ino && !actual.isSymbolicLink()) await fs.unlink(published).catch(() => {});
      throw error;
    }
    return Object.freeze({ output: receipt.output, manifest: published, manifestSha256: sha256(manifestBytes) });
  } catch (error) {
    const safe = failure(stage, error, unknown);
    if (receipt) {
      const owned = await assertOutput(receipt).catch(() => null);
      if (owned) {
        let location;
        try { if (Object.getOwnPropertyDescriptor(error, 'resourcesRetained')?.value === true) location = Object.getOwnPropertyDescriptor(error, 'location')?.value; } catch { /* 保留首错，不执行错误对象访问器。 */ }
        report = { ...report, status: 'failed', stage, exitCode: safe.exitCode, unconfirmedProcesses: safe.unconfirmedProcesses === true,
          ...(location ? { sourceLocation: location } : {}),
          finishedAt: new Date().toISOString() };
        try { await writeNativeBuildReport(receipt, report); } catch { safe.reportUpdateFailed = true; }
        Object.assign(safe, { resourcesRetained: true, output: owned.output });
      }
    }
    throw safe;
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const controller = new AbortController();
  const interrupt = () => controller.abort(Object.assign(new Error('取消'), { exitCode: 130 }));
  const terminate = () => controller.abort(Object.assign(new Error('取消'), { exitCode: 143 }));
  process.on('SIGINT', interrupt); process.on('SIGTERM', terminate);
  try {
    const result = await buildSqliteNative({ ...parseNativeBuildArguments(process.argv.slice(2)), signal: controller.signal });
    console.log(JSON.stringify(result));
  } catch (error) {
    console.error(error.message);
    if (error.resourcesRetained === true) console.error(JSON.stringify({ retainedOutput: error.output }));
    process.exitCode = fields(error).exitCode;
  } finally { process.removeListener('SIGINT', interrupt); process.removeListener('SIGTERM', terminate); }
}
