import { constants, promises as fs } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { types } from 'node:util';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NATIVE_BUILD_SPEC, NATIVE_RUNTIME_FILES } from './standalone-sqlite-native-probe.mjs';

const workspaceRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const controllers = ['standalone-sqlite-native-build.mjs', 'standalone-sqlite-native-probe.mjs', 'native-build-source.mjs', 'native-build-process.mjs'];
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const reject = stage => { throw new Error('Electron候选校验失败：' + stage); };
const controls = text => [...text].some(character => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127);
function inputFields(input) {
  try {
    if (!input || typeof input !== 'object' || types.isProxy(input) || ![Object.prototype, null].includes(Object.getPrototypeOf(input))) throw 0;
    const descriptors = Object.getOwnPropertyDescriptors(input);
    const names = ['artifactDirectory', 'nativeSource', 'nativeSha256'];
    if (Reflect.ownKeys(descriptors).length !== 3 || names.some(name => !Object.hasOwn(descriptors[name] || {}, 'value') || typeof descriptors[name].value !== 'string')) throw 0;
    const value = Object.fromEntries(names.map(name => [name, descriptors[name].value]));
    if (!path.isAbsolute(value.artifactDirectory) || path.normalize(value.artifactDirectory) !== value.artifactDirectory || controls(value.artifactDirectory) ||
      !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(value.nativeSource) || !/^[a-f0-9]{64}$/.test(value.nativeSha256)) throw 0;
    return Object.freeze(value);
  } catch { reject('input'); }
}
export function parseNativeArtifactIdentity(manifestBytes, ownerBytes, input) {
  try {
    const expected = inputFields(input);
    if (types.isProxy(manifestBytes) || types.isProxy(ownerBytes) || !Buffer.isBuffer(manifestBytes) || !Buffer.isBuffer(ownerBytes) || manifestBytes.length > 1024 * 1024 || ownerBytes.length > 1024) throw 0;
    const manifest = JSON.parse(manifestBytes.toString()); const owner = JSON.parse(ownerBytes.toString());
    if (!owner || Object.keys(owner).length !== 1 || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(owner.owner || '') || manifest.owner !== owner.owner) throw 0;
    if (manifest.edition !== NATIVE_BUILD_SPEC.edition || manifest.status !== 'node-candidate-verified' || manifest.commit !== expected.nativeSource ||
      manifest.source?.commit !== expected.nativeSource || !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(manifest.source?.tree || '')) throw 0;
    if (!manifest.spec || Object.keys(manifest.spec).length !== Object.keys(NATIVE_BUILD_SPEC).length || Object.entries(NATIVE_BUILD_SPEC).some(([key, value]) => manifest.spec[key] !== value)) throw 0;
    if (JSON.stringify(manifest.qualification) !== JSON.stringify({ node: true, electron: false, windows: false, business: false })) throw 0;
    const runtimeFiles = manifest.runtimeFiles;
    if (!runtimeFiles || JSON.stringify(Object.keys(runtimeFiles).sort()) !== JSON.stringify([...NATIVE_RUNTIME_FILES].sort()) ||
      Object.values(runtimeFiles).some(value => typeof value !== 'string' || !/^[a-f0-9]{64}$/.test(value)) ||
      manifest.native !== 'node_modules/sqlite3/build/Release/node_sqlite3.node' || runtimeFiles[manifest.native] !== expected.nativeSha256) throw 0;
    if (!manifest.controllerSha256 || JSON.stringify(Object.keys(manifest.controllerSha256).sort()) !== JSON.stringify([...controllers].sort()) ||
      Object.values(manifest.controllerSha256).some(value => typeof value !== 'string' || !/^[a-f0-9]{64}$/.test(value))) throw 0;
    const probe = manifest.probe;
    if (probe?.result !== 'passed' || !Array.isArray(probe.checks) || probe.checks.length !== 5 || probe.checks.some(check => check?.result !== 'passed') ||
      !Array.isArray(probe.cleanupErrors) || probe.cleanupErrors.length !== 0 || probe.temporaryDatabaseRemoved !== true || probe.nativeSha256 !== expected.nativeSha256 ||
      probe.engine?.version !== NATIVE_BUILD_SPEC.sqlite || probe.engine?.sourceId !== NATIVE_BUILD_SPEC.sourceId) throw 0;
    return Object.freeze({ ...expected, owner: owner.owner, native: manifest.native, sourceTree: manifest.source.tree, manifestSha256: digest(manifestBytes),
      controllerSha256: Object.freeze({ ...manifest.controllerSha256 }), runtimeFiles: Object.freeze({ ...runtimeFiles }),
      sqlite: NATIVE_BUILD_SPEC.sqlite, sourceId: NATIVE_BUILD_SPEC.sourceId, napiBuild: NATIVE_BUILD_SPEC.napi });
  } catch { reject('manifest'); }
}

// 加载驱动前逐项核对普通文件、目录和字节摘要。
export async function verifyElectronRuntimeFiles(snapshot) {
  try {
    const [{ constants, promises: fs }, { createHash }, path, { types }] = await Promise.all([
      import('node:fs'), import('node:crypto'), import('node:path'), import('node:util'),
    ]);
    const data = value => {
      if (!value || typeof value !== 'object' || types.isProxy(value) || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) throw 0;
      const fields = Object.getOwnPropertyDescriptors(value);
      if (Reflect.ownKeys(fields).some(key => typeof key !== 'string' || !Object.hasOwn(fields[key], 'value'))) throw 0;
      return Object.fromEntries(Object.entries(fields).map(([key, field]) => [key, field.value]));
    };
    const settings = data(snapshot); const root = settings.artifactDirectory; const files = data(settings.runtimeFiles);
    const expectedFiles = [
      ...['package.json', 'LICENSE', 'lib/sqlite3.js', 'lib/sqlite3-binding.js', 'lib/trace.js', 'build/Release/node_sqlite3.node'].map(name => 'node_modules/sqlite3/' + name),
      ...['package.json', 'LICENSE.md', 'bindings.js'].map(name => 'node_modules/bindings/' + name),
      ...['package.json', 'LICENSE', 'index.js'].map(name => 'node_modules/file-uri-to-path/' + name),
    ];
    if (typeof root !== 'string' || !path.isAbsolute(root) || JSON.stringify(Object.keys(files).sort()) !== JSON.stringify(expectedFiles.sort()) ||
      settings.native !== 'node_modules/sqlite3/build/Release/node_sqlite3.node' || files[settings.native] !== settings.nativeSha256 || typeof constants.O_NOFOLLOW !== 'number') throw 0;
    const rootStat = await fs.lstat(root);
    if (!rootStat.isDirectory() || rootStat.isSymbolicLink() || await fs.realpath(root) !== root) throw 0;
    let total = 0;
    for (const [relative, expected] of Object.entries(files)) {
      if (!/^node_modules\/(sqlite3|bindings|file-uri-to-path)\//.test(relative) || path.posix.normalize(relative) !== relative || relative.includes('\\') || relative.split('/').includes('..') ||
        typeof expected !== 'string' || !/^[a-f0-9]{64}$/.test(expected)) throw 0;
      let directory = root;
      for (const part of relative.split('/').slice(0, -1)) {
        directory = path.join(directory, part); const stat = await fs.lstat(directory);
        if (!stat.isDirectory() || stat.isSymbolicLink() || await fs.realpath(directory) !== directory) throw 0;
      }
      const filename = path.join(root, relative); const before = await fs.lstat(filename);
      if (!before.isFile() || before.isSymbolicLink() || before.nlink !== 1 || before.size > 16 * 1024 * 1024 || (total += before.size) > 64 * 1024 * 1024) throw 0;
      const handle = await fs.open(filename, constants.O_RDONLY | constants.O_NOFOLLOW);
      try {
        const opened = await handle.stat();
        if (opened.dev !== before.dev || opened.ino !== before.ino || opened.nlink !== 1 || opened.size !== before.size) throw 0;
        const bytes = await handle.readFile(); const after = await handle.stat();
        if (bytes.length !== before.size || after.size !== before.size || after.mtimeMs !== before.mtimeMs || after.ctimeMs !== before.ctimeMs || createHash('sha256').update(bytes).digest('hex') !== expected) throw 0;
      } finally { await handle.close(); }
    }
    return Object.freeze({ nativePath: path.join(root, settings.native), nativeSha256: settings.nativeSha256,
      sqliteEntry: path.join(root, 'node_modules/sqlite3/lib/sqlite3.js') });
  } catch { throw new Error('Electron候选校验失败：runtime'); }
}
async function directory(filename) {
  const stat = await fs.lstat(filename);
  if (!stat.isDirectory() || stat.isSymbolicLink() || await fs.realpath(filename) !== filename) throw 0;
}
async function readOrdinary(filename, maxBytes) {
  const before = await fs.lstat(filename);
  if (!before.isFile() || before.isSymbolicLink() || before.nlink !== 1 || before.size > maxBytes) throw 0;
  const handle = await fs.open(filename, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const opened = await handle.stat();
    if (opened.dev !== before.dev || opened.ino !== before.ino || opened.nlink !== 1 || opened.size !== before.size) throw 0;
    const bytes = await handle.readFile(); const after = await handle.stat();
    if (bytes.length !== before.size || after.size !== before.size || after.mtimeMs !== before.mtimeMs || after.ctimeMs !== before.ctimeMs) throw 0;
    return bytes;
  } finally { await handle.close(); }
}
function git(root, args) {
  return execFileSync('/usr/bin/git', ['-c', 'core.hooksPath=/dev/null', '-c', 'core.fsmonitor=false', ...args], {
    cwd: root, timeout: 10000, maxBuffer: 4 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'],
    env: { PATH: path.dirname(process.execPath) + ':/usr/bin:/bin', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_NO_REPLACE_OBJECTS: '1' },
  });
}
/** 入口只信任构建方单独保管的清单摘要；完整来源与运行文件仍由原生校验器核对。 */
export async function verifyLocalNativeBuild(artifact, expectedManifest = process.env.SMARTJXC_SQLITE_NATIVE_MANIFEST_SHA256) {
  if (typeof artifact !== 'string' || !path.isAbsolute(artifact) ||
      typeof expectedManifest !== 'string' || !/^[a-f0-9]{64}$/.test(expectedManifest)) {
    throw new Error('请指定原生构建的绝对目录和构建输出的 SMARTJXC_SQLITE_NATIVE_MANIFEST_SHA256');
  }
  await directory(artifact);
  const bytes = await readOrdinary(path.join(artifact, 'native-artifact.json'), 1024 * 1024);
  if (digest(bytes) !== expectedManifest) reject('manifest');
  const manifest = JSON.parse(bytes.toString());
  const verified = await verifyElectronNativeArtifact({
    artifactDirectory: artifact,
    nativeSource: manifest.commit,
    nativeSha256: manifest.runtimeFiles?.['node_modules/sqlite3/build/Release/node_sqlite3.node'],
  });
  if (verified.manifestSha256 !== expectedManifest) reject('manifest');
  return verified;
}

export async function verifyElectronNativeArtifact(input) {
  const expected = inputFields(input);
  try {
    const artifact = expected.artifactDirectory;
    const providerRoot = path.resolve(artifact, '../../..');
    if (path.dirname(artifact) !== path.join(providerRoot, '.tmp/native-builds')) throw 0;
    for (const directoryPath of [providerRoot, path.join(providerRoot, '.tmp'), path.dirname(artifact), artifact]) await directory(directoryPath);
    const common = root => git(root, ['rev-parse', '--path-format=absolute', '--git-common-dir']).toString().trim();
    if (git(providerRoot, ['rev-parse', '--show-toplevel']).toString().trim() !== providerRoot || common(providerRoot) !== common(workspaceRoot)) throw 0;
    if (git(workspaceRoot, ['for-each-ref', '--format=%(refname)', 'refs/replace']).toString().trim()) throw 0;
    try { await fs.lstat(path.join(common(workspaceRoot), 'info/grafts')); throw 0; } catch (error) { if (error.code !== 'ENOENT') throw error; }
    const manifestBytes = await readOrdinary(path.join(artifact, 'native-artifact.json'), 1024 * 1024);
    const ownerBytes = await readOrdinary(path.join(artifact, '.native-build-owner.json'), 1024);
    const identity = parseNativeArtifactIdentity(manifestBytes, ownerBytes, expected);
    if (git(workspaceRoot, ['cat-file', '-t', expected.nativeSource]).toString().trim() !== 'commit' ||
      git(workspaceRoot, ['rev-parse', expected.nativeSource + '^{tree}']).toString().trim() !== identity.sourceTree) throw 0;
    git(workspaceRoot, ['merge-base', '--is-ancestor', expected.nativeSource, 'HEAD']);
    if (digest(git(workspaceRoot, ['show', expected.nativeSource + ':package-lock.json'])) !== NATIVE_BUILD_SPEC.lockSha256 ||
      digest(await readOrdinary(path.join(workspaceRoot, 'package-lock.json'), 4 * 1024 * 1024)) !== NATIVE_BUILD_SPEC.lockSha256) throw 0;
    for (const name of controllers) if (digest(git(workspaceRoot, ['show', expected.nativeSource + ':scripts/' + name])) !== identity.controllerSha256[name]) throw 0;
    const runtime = await verifyElectronRuntimeFiles(identity);
    return Object.freeze({ ...identity, ...runtime });
  } catch { reject('source'); }
}
