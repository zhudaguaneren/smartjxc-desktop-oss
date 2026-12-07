import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cp, lstat, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { createRequire } from 'node:module';
import { verifyLocalNativeBuild } from './standalone-electron-native-artifact.mjs';
import { applyDesktopBranding, desktopBranding } from './desktop-branding.mjs';

const root = path.resolve(import.meta.dirname, '..');
const require = createRequire(import.meta.url);
const output = process.argv[2];
const artifact = process.argv[3];
if (process.platform !== 'darwin' || process.arch !== 'arm64' || !output || !artifact ||
    !path.isAbsolute(output) || !path.isAbsolute(artifact)) throw new Error('需要 Mac ARM 与显式输出和原生候选绝对目录');
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
const frozenSource = git('rev-parse', 'HEAD');
const tree = git('rev-parse', 'HEAD^{tree}');
const assertFrozen = () => {
  if (git('status', '--porcelain') || git('rev-parse', 'HEAD') !== frozenSource) throw new Error('目录构建要求同一洁净提交');
};
assertFrozen();
const verifiedNative = await verifyLocalNativeBuild(artifact);
await mkdir(output, { recursive: false, mode: 0o700 });
const working = await mkdtemp(path.join(os.tmpdir(), 'smartjxc-desktop-build-'));
const run = (command, args, cwd = root, env = process.env) =>
  execFileSync(command, args, { cwd, env, stdio: 'inherit' });
run('npm', ['run', 'build']);
const source = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
const application = path.join(output, desktopBranding.productName + '.app');
const electronRoot = path.dirname(require.resolve('electron/package.json'));
const electronVersion = require('electron/package.json').version;
const lock = JSON.parse(await readFile(path.join(root, 'package-lock.json'), 'utf8'));
if (lock.packages['node_modules/electron']?.version !== electronVersion) throw new Error('Electron 包与锁文件版本不符');
const electronDistribution = path.join(electronRoot, 'dist');
const electronApplication = path.join(electronDistribution, 'Electron.app');
const installed = await lstat(electronApplication).catch(error => {
  if (error.code === 'ENOENT') return undefined;
  throw error;
});
if (!installed) run(process.execPath, [path.join(electronRoot, 'install.js')], electronRoot);
if (!(await lstat(electronApplication)).isDirectory() ||
    (await readFile(path.join(electronDistribution, 'version'), 'utf8')).trim() !== electronVersion) {
  throw new Error('Electron 桌面分发与锁文件版本不符');
}
run('/usr/bin/ditto', [electronApplication, application]);
const notices = path.join(application, 'Contents/Resources/THIRD-PARTY-LICENSES');
await mkdir(notices);
await cp(path.join(electronDistribution, 'LICENSE'), path.join(notices, 'Electron-LICENSE.txt'));
await cp(path.join(electronDistribution, 'LICENSES.chromium.html'), path.join(notices, 'LICENSES.chromium.html'));
const resources = path.join(application, 'Contents/Resources/app');
await mkdir(resources);
const archive = execFileSync('git', ['archive', 'HEAD'], { cwd: root, maxBuffer: 100 * 1024 * 1024 });
execFileSync('tar', ['-xf', '-', '-C', working], { input: archive });
await writeFile(path.join(working, 'user.ini'), '');
await writeFile(path.join(working, 'global.ini'), '');
run('npm', ['ci', '--omit=dev', '--ignore-scripts', '--prefer-offline'], working, {
  PATH: process.env.PATH, HOME: working, TMPDIR: working,
  NPM_CONFIG_CACHE: path.join(os.homedir(), '.npm'),
  NPM_CONFIG_USERCONFIG: path.join(working, 'user.ini'),
  NPM_CONFIG_GLOBALCONFIG: path.join(working, 'global.ini'),
});
for (const name of ['mysql2', 'sequelize-cli', 'dotenv']) {
  const prod = createRequire(path.join(working, 'server/package.json'));
  try { prod.resolve(name); throw new Error('生产依赖包含 ' + name); }
  catch (error) { if (error.code !== 'MODULE_NOT_FOUND') throw error; }
}
await cp(path.join(working, 'node_modules'), path.join(resources, 'node_modules'), { recursive: true, verbatimSymlinks: true });
await mkdir(path.join(resources, 'client'));
await cp(path.join(root, 'client/package.json'), path.join(resources, 'client/package.json'));
await mkdir(path.join(resources, 'server'));
await cp(path.join(root, 'server/package.json'), path.join(resources, 'server/package.json'));
await cp(path.join(root, 'server/dist'), path.join(resources, 'server/dist'), { recursive: true });
await cp(path.join(root, 'client/dist'), path.join(resources, 'server/dist/public'), { recursive: true });
await cp(path.join(root, 'server/sqlite-migrations'), path.join(resources, 'server/sqlite-migrations'), { recursive: true });
await cp(path.join(root, 'shared'), path.join(resources, 'shared'), { recursive: true });
await cp(path.join(root, 'desktop'), path.join(resources, 'desktop'), { recursive: true });
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
if (!(await readFile(path.join(resources, 'server/dist/public/COPYING.txt'))).equals(await readFile(path.join(root, 'LICENSE')))) {
  throw new Error('Mac 应用所附项目许可证与源码不一致');
}
for (const [name, expected] of Object.entries(verifiedNative.runtimeFiles)) {
  const bytes = await readFile(path.join(artifact, name));
  if (hash(bytes) !== expected) throw new Error('原生文件不符');
  const target = path.join(resources, 'native', name);
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, bytes, { flag: 'wx' });
}
await writeFile(path.join(resources, 'native/manifest.json'), JSON.stringify(verifiedNative.runtimeFiles, null, 2));
await writeFile(path.join(resources, 'package.json'), JSON.stringify({
  name: 'smartjxc-desktop', version: desktopBranding.version, main: 'desktop/main.cjs', private: true,
}, null, 2));
const branding = await applyDesktopBranding(application, working);
run('/usr/bin/codesign', ['--force', '--deep', '--sign', '-', application]);
run('/usr/bin/codesign', ['--verify', '--deep', '--strict', application]);
await writeFile(path.join(output, 'build.json'), JSON.stringify({
  signature: 'local-ad-hoc', notarized: false,
  source, tree, lockSha256: hash(await readFile(path.join(root, 'package-lock.json'))), platform: process.platform, arch: process.arch, electron: require('electron/package.json').version,
  nativeBinarySha256: verifiedNative.nativeSha256, application, working, branding,
}, null, 2));
assertFrozen();
console.log(application);
