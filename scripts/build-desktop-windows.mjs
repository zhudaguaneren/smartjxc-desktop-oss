import { execFileSync } from 'node:child_process';
import { constants } from 'node:fs';
import { createHash } from 'node:crypto';
import { cp, lstat, mkdir, mkdtemp, open, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { WINDOWS_NATIVE_NOTICE_FILES } from './build-desktop-windows-native.mjs';

const repository = path.resolve(import.meta.dirname, '..');
const toolsDirectory = path.join(repository, 'tools/windows-builder');
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const sqliteSourceId = '2026-10-16 14:45:20 555e07ef33f69a0957d24d8e555b702464a131d6f1607f4c3c1e4551e8e6ca76';
const runtimeFiles = [
  ...['package.json', 'LICENSE', 'lib/sqlite3.js', 'lib/sqlite3-binding.js', 'lib/trace.js', 'build/Release/node_sqlite3.node'].map(name => 'node_modules/sqlite3/' + name),
  ...['package.json', 'LICENSE.md', 'bindings.js'].map(name => 'node_modules/bindings/' + name),
  ...['package.json', 'LICENSE', 'index.js'].map(name => 'node_modules/file-uri-to-path/' + name),
].sort();

export function parseWindowsBuildArguments(argv) {
  const result = {};
  if (!Array.isArray(argv) || argv.length !== 4) throw new Error('需要 --output 和 --native-artifact 绝对目录');
  for (let index = 0; index < argv.length; index += 2) {
    const name = { '--output': 'output', '--native-artifact': 'nativeArtifact' }[argv[index]];
    const value = argv[index + 1];
    if (!name || result[name] || typeof value !== 'string' || !path.isAbsolute(value) || path.normalize(value) !== value || /[\x00-\x1f]/.test(value)) throw new Error('Windows 构建参数无效');
    result[name] = value;
  }
  return result;
}

async function ordinary(filename) {
  const info = await lstat(filename);
  if (!info.isFile() || info.isSymbolicLink() || info.size > 32 * 1024 * 1024) throw new Error('原生输入必须是普通文件');
  return readFile(filename);
}

function nativeNotices(manifest) {
  const notices = manifest.thirdPartyNotices;
  if (!notices || JSON.stringify(Object.keys(notices).sort()) !== JSON.stringify([...WINDOWS_NATIVE_NOTICE_FILES].sort()) || Object.values(notices).some(value => typeof value !== 'string' || !/^[a-f0-9]{64}$/.test(value))) throw new Error('原生第三方许可清单不符');
  return notices;
}

function inspectWindowsImage(bytes, dll) {
  if (!Buffer.isBuffer(bytes) || bytes.length < 128 || bytes.toString('ascii', 0, 2) !== 'MZ') throw new Error('原生模块不是 Windows PE');
  const offset = bytes.readUInt32LE(0x3c);
  if (offset > bytes.length - 26 || bytes.toString('binary', offset, offset + 4) !== 'PE\0\0' ||
      bytes.readUInt16LE(offset + 4) !== 0x8664 || bytes.readUInt16LE(offset + 24) !== 0x20b || !!(bytes.readUInt16LE(offset + 22) & 0x2000) !== dll) throw new Error('Windows 文件必须为 x64 PE32+ ' + (dll ? 'DLL' : 'EXE'));
  return { format: 'PE32+', machine: 'AMD64', dll };
}

export function inspectWindowsNative(bytes) {
  return inspectWindowsImage(bytes, true);
}

export async function verifyWindowsNativeArtifact(directory) {
  if (!path.isAbsolute(directory) || (await lstat(directory)).isSymbolicLink() || !(await lstat(directory)).isDirectory()) throw new Error('原生候选目录无效');
  const manifestBytes = await ordinary(path.join(directory, 'native-artifact.json'));
  const manifest = JSON.parse(manifestBytes);
  if (manifest.platform !== 'win32' || manifest.arch !== 'x64' || manifest.sqlite !== '3.54.1' || manifest.sourceId !== sqliteSourceId || manifest.driver !== '6.0.1' || manifest.napi !== 6 ||
      !manifest.runtimeFiles || JSON.stringify(Object.keys(manifest.runtimeFiles).sort()) !== JSON.stringify(runtimeFiles)) throw new Error('Windows 原生候选身份或文件清单不符');
  for (const [relative, expected] of Object.entries(manifest.runtimeFiles)) {
    if (typeof expected !== 'string' || !/^[a-f0-9]{64}$/.test(expected)) throw new Error('原生摘要无效');
    let parent = directory;
    for (const part of relative.split('/').slice(0, -1)) {
      parent = path.join(parent, part);
      if (!(await lstat(parent)).isDirectory() || (await lstat(parent)).isSymbolicLink()) throw new Error('原生候选不能跨越目录链接');
    }
    if (sha256(await ordinary(path.join(directory, relative))) !== expected) throw new Error('原生候选文件摘要不符');
  }
  const noticeDirectory = await lstat(path.join(directory, 'licenses'));
  if (!noticeDirectory.isDirectory() || noticeDirectory.isSymbolicLink()) throw new Error('原生许可目录无效');
  for (const [relative, expected] of Object.entries(nativeNotices(manifest))) {
    if (sha256(await ordinary(path.join(directory, relative))) !== expected) throw new Error('原生第三方许可摘要不符');
  }
  const native = 'node_modules/sqlite3/build/Release/node_sqlite3.node';
  const inspection = inspectWindowsNative(await ordinary(path.join(directory, native)));
  return { manifest, manifestSha256: sha256(manifestBytes), inspection };
}

export function windowsBuilderConfiguration({ application, output, icon, brand, electron, nativeArtifact, dependencyNames = [] }) {
  return {
    appId: brand.appId, productName: brand.productName, electronVersion: electron,
    toolsets: { nsis: '1.2.1' },
    directories: { app: application, output, buildResources: path.dirname(icon) },
    // 显式恢复此目录；builder 会在普通通配前排除所有 node_modules。
    files: ['**/*', 'native/node_modules/**/*'], asar: false, npmRebuild: false, nodeGypRebuild: false,
    buildDependenciesFromSource: false, forceCodeSigning: false, compression: 'normal',
    artifactName: 'SmartJXC-' + brand.version + '-${arch}-${target}.${ext}',
    win: { target: [{ target: 'nsis', arch: ['x64'] }, { target: 'portable', arch: ['x64'] }], executableName: 'SmartJXC', icon, signExecutable: false },
    nsis: {
      artifactName: 'SmartJXC-' + brand.version + '-${arch}-setup.${ext}',
      oneClick: false, perMachine: false, allowElevation: false, allowToChangeInstallationDirectory: true,
      deleteAppDataOnUninstall: false, createDesktopShortcut: true, createStartMenuShortcut: true,
      runAfterFinish: false, installerLanguages: ['zh_CN', 'en_US'], displayLanguageSelector: false,
    },
    portable: {
      artifactName: 'SmartJXC-' + brand.version + '-${arch}-portable.${ext}', requestExecutionLevel: 'user',
      // 锁定26.18.0中useZip走NSIS逐文件载荷，避免7z-out暂存后再次复制整包。
      useZip: true,
      // 此版本true才省略UNPACK_DIR_NAME并采用每次启动独占的$PLUGINSDIR。
      unpackDirName: true,
    },
    afterPack: nativeArtifact ? context => restorePackagedWindowsNative({ appOutDir: context.appOutDir, nativeArtifact, dependencyNames, brand, sourceApplication: application }) : undefined,
  };
}

// 26.18.0 的 portable 忽略 script/include，silent 又跳过 .onGUIInit。
// 通过公开目标工厂只适配本次 portable 实例，不改依赖或其他安装目标。
export function windowsPlatformPackagerFactory(info, platform) {
  const toolRequire = createRequire(path.join(toolsDirectory, 'package.json'));
  if (toolRequire('app-builder-lib/package.json').version !== '26.18.0') throw new Error('便携包适配要求锁定构建器26.18.0');
  const { Platform, WinPackager } = toolRequire('app-builder-lib');
  if (platform !== Platform.WINDOWS) throw new Error('便携包适配仅支持Windows构建');
  return new class extends WinPackager {
    createTargets(targets, mapper) {
      super.createTargets(targets, (name, factory) => mapper(name, outDir => {
        const target = factory(outDir);
        if (name !== 'portable') return target;
        if (target.name !== 'portable' || target.options.useZip !== true || target.options.unpackDirName !== true) throw new Error('便携包适配选项不符');
        const original = target.computeFinalScript.bind(target);
        target.computeFinalScript = async (...args) => {
          const script = await original(...args);
          const anchor = '  StrCpy $INSTDIR "$PLUGINSDIR\\app"';
          const start = script.indexOf('\nSection\n');
          const end = script.indexOf('\nSectionEnd', start);
          const offset = script.indexOf(anchor);
          if (start < 0 || end < start || offset < start || offset >= end || script.indexOf(anchor, offset + anchor.length) !== -1 || /\bInitPluginsDir\b/.test(script.slice(start, offset))) throw new Error('便携包最终NSIS结构变化，停止构建');
          return script.slice(0, offset) + '  InitPluginsDir\n' + script.slice(offset);
        };
        const executeMakensis = target.executeMakensis.bind(target);
        target.executeMakensis = (defines, commands, script, options) => {
          if (target.options.useZip !== true || target.options.unpackDirName !== true || typeof defines?.APP_DIR_64 !== 'string' || !defines.APP_DIR_64 ||
              ['APP_64', 'APP_32', 'APP_ARM64', 'APP_DIR_32', 'APP_DIR_ARM64', 'UNPACK_DIR_NAME', 'SPLASH_IMAGE'].some(name => Object.hasOwn(defines, name)) ||
              defines.COMPRESS !== 'auto' || commands?.SetCompressor !== 'zlib' || Object.hasOwn(commands, 'SetCompress')) throw new Error('便携包编译定义或压缩命令变化，停止构建');
          const start = typeof script === 'string' ? script.indexOf('\nSection\n') : -1;
          const end = start < 0 ? -1 : script.indexOf('\nSectionEnd', start);
          const section = start < 0 || end < start ? '' : script.slice(start, end);
          if (!/\bInitPluginsDir\s+StrCpy \$INSTDIR "\$PLUGINSDIR\\app"/.test(section) || (section.match(/\bInitPluginsDir\b/g) || []).length !== 1 ||
              (section.match(/File \/r "\$\{APP_DIR_64\}\\\*\.\*"/g) || []).length !== 4 || /^\s*SetCompress(?:or)?\b/m.test(script)) throw new Error('便携包编译脚本结构变化，停止构建');
          // 只关闭本portable逐文件载荷的压缩；Setup沿用normal，原命令对象不变。
          return executeMakensis(defines, { ...commands, SetCompress: 'off' }, script, options);
        };
        return target;
      }));
    }
  }(info);
}

export async function applicationInventory(application) {
  const records = [];
  const visit = async (directory, prefix) => {
    for (const name of (await readdir(directory)).sort()) {
      const relative = prefix ? prefix + '/' + name : name;
      const filename = path.join(directory, name);
      const info = await lstat(filename);
      if (info.isSymbolicLink()) throw new Error('Windows 应用资源不能包含符号链接：' + relative);
      if (/(?:^|\/)\.env(?:\.|$)|(?:^|\/)(?:backups|userData|runtime-data|\.git)(?:\/|$)|\.(?:sqlite3?|db)(?:[-.]|$)/i.test(relative)) throw new Error('Windows 应用混入运行数据或配置：' + relative);
      if (info.isDirectory()) await visit(filename, relative);
      else if (info.isFile()) records.push({ path: relative, bytes: info.size, sha256: sha256(await readFile(filename)) });
      else throw new Error('Windows 应用包含非常规文件');
    }
  };
  await visit(application, '');
  const natives = records.filter(item => item.path.endsWith('.node'));
  if (natives.length !== 1 || natives[0].path !== 'native/node_modules/sqlite3/build/Release/node_sqlite3.node') throw new Error('Windows 应用原生模块清单不唯一');
  return records;
}

export async function verifyPackagedWindowsApplication({ application, executable, nativeManifest, dependencyNames }) {
  const inventory = await applicationInventory(application);
  const installed = JSON.parse(await readFile(path.join(application, 'native/manifest.json'), 'utf8'));
  if (JSON.stringify(Object.keys(installed).sort()) !== JSON.stringify(runtimeFiles) || runtimeFiles.some(name => installed[name] !== nativeManifest.runtimeFiles[name])) throw new Error('最终包原生文件清单不符');
  for (const relative of runtimeFiles) {
    if (sha256(await ordinary(path.join(application, 'native', relative))) !== installed[relative]) throw new Error('最终包原生文件摘要不符');
  }
  inspectWindowsNative(await ordinary(path.join(application, 'native/node_modules/sqlite3/build/Release/node_sqlite3.node')));
  for (const [relative, expected] of Object.entries(nativeNotices(nativeManifest))) {
    if (sha256(await ordinary(path.join(application, 'THIRD-PARTY-LICENSES', path.basename(relative)))) !== expected) throw new Error('最终包第三方许可摘要不符');
  }
  const notices = JSON.parse(await readFile(path.join(application, 'THIRD-PARTY-NOTICES.json'), 'utf8'));
  const actualLicences = inventory.filter(item => item.path.startsWith('THIRD-PARTY-LICENSES/') || /(?:^|\/)(?:licen[cs]e|copying|notice)(?:[.-]|$)/i.test(item.path));
  if (JSON.stringify(notices.licences) !== JSON.stringify(actualLicences)) throw new Error('最终包第三方许可盘点不符');
  const require = createRequire(path.join(application, 'server/package.json'));
  const resolvedDependencies = {};
  const physicalRoot = await realpath(application);
  for (const name of dependencyNames) {
    const resolved = await realpath(require.resolve(name));
    const relative = path.relative(physicalRoot, resolved);
    if (relative.startsWith('..' + path.sep) || relative === '..' || path.isAbsolute(relative)) throw new Error('最终包依赖解析逃逸：' + name);
    resolvedDependencies[name] = relative.split(path.sep).join('/');
  }
  const executableInspection = inspectWindowsImage(await readFile(executable), false);
  return { inventory, resolvedDependencies, executableInspection };
}

async function writeThirdPartyNotices(application) {
  const filename = path.join(application, 'THIRD-PARTY-NOTICES.json');
  let before;
  try {
    before = await lstat(filename, { bigint: true });
    if (!before.isFile() || before.isSymbolicLink() || before.nlink !== 1n) throw new Error('许可清单必须是独占普通文件');
  } catch (error) { if (error.code !== 'ENOENT') throw error; }
  const inventory = await applicationInventory(application);
  const licences = inventory.filter(item => item.path.startsWith('THIRD-PARTY-LICENSES/') || /(?:^|\/)(?:licen[cs]e|copying|notice)(?:[.-]|$)/i.test(item.path));
  if (licences.length < WINDOWS_NATIVE_NOTICE_FILES.length) throw new Error('应用缺少第三方许可证');
  const bytes = Buffer.from(JSON.stringify({ licences, note: '本清单列出当前应用实际包含的许可原文、路径和摘要；Electron 与 Chromium 声明另随运行时根目录分发。' }, null, 2) + '\n');
  const handle = await open(filename, constants.O_RDWR | constants.O_NOFOLLOW | (before ? 0 : constants.O_CREAT | constants.O_EXCL), 0o644);
  try {
    const opened = await handle.stat({ bigint: true });
    const proof = info => [info.dev, info.ino, info.nlink, info.size, info.mtimeNs, info.ctimeNs].join(':');
    if (!opened.isFile() || opened.nlink !== 1n || before && proof(before) !== proof(opened)) throw new Error('许可清单写入前身份改变');
    await handle.truncate(0); await handle.writeFile(bytes); await handle.sync();
    const written = await handle.stat({ bigint: true }), verified = Buffer.alloc(bytes.length);
    let offset = 0;
    while (offset < verified.length) { const read = await handle.read(verified, offset, verified.length - offset, offset); if (!read.bytesRead) throw new Error('许可清单写后读取不完整'); offset += read.bytesRead; }
    const closed = await handle.stat({ bigint: true });
    if (written.dev !== opened.dev || written.ino !== opened.ino || written.nlink !== 1n || written.size !== BigInt(bytes.length) || proof(written) !== proof(closed) || !verified.equals(bytes)) throw new Error('许可清单写后身份或字节不符');
  } finally { await handle.close(); }
}

async function restorePackagedWindowsNative({ appOutDir, nativeArtifact, dependencyNames, brand, sourceApplication }) {
  // builder 会规范化嵌套 package.json；必须在两个安装目标封装前恢复原生清单的原始字节。
  const verified = await verifyWindowsNativeArtifact(nativeArtifact);
  const application = path.join(appOutDir, 'resources/app');
  const rootInfo = await lstat(application);
  if (!rootInfo.isDirectory() || rootInfo.isSymbolicLink()) throw new Error('最终包应用目录无效');
  for (const relative of runtimeFiles) {
    const bytes = await ordinary(path.join(nativeArtifact, relative));
    if (sha256(bytes) !== verified.manifest.runtimeFiles[relative]) throw new Error('恢复原生资源前来源摘要改变');
    let directory = application;
    for (const component of ['native', ...relative.split('/').slice(0, -1)]) {
      directory = path.join(directory, component);
      try { await mkdir(directory); } catch (error) { if (error.code !== 'EEXIST') throw error; }
      const info = await lstat(directory);
      if (!info.isDirectory() || info.isSymbolicLink()) throw new Error('最终包原生目录不能包含链接');
    }
    const target = path.join(application, 'native', relative);
    try {
      const info = await lstat(target);
      if (!info.isFile() || info.isSymbolicLink() || info.nlink !== 1) throw new Error('最终包原生文件身份无效');
    } catch (error) { if (error.code !== 'ENOENT') throw error; }
    await writeFile(target, bytes);
  }
  const metadata = JSON.parse(await readFile(path.join(application, 'package.json'), 'utf8'));
  if (metadata.name !== 'smartjxc-desktop' || metadata.main !== 'desktop/main.cjs' || metadata.productName !== brand.productName || metadata.version !== brand.version) throw new Error('最终包应用元数据不符');
  for (const relative of ['client/package.json', 'server/package.json']) {
    if (JSON.parse(await readFile(path.join(application, relative), 'utf8')).version !== brand.version) throw new Error('最终包工作区版本不符');
  }
  // builder 会过滤部分说明文件并规范化包元数据，封装前补齐 npm ci 安装的完整上游包。
  await applicationInventory(application);
  const lodashDirectory = path.join(application, 'node_modules/lodash');
  await cp(path.join(sourceApplication, 'node_modules/lodash'), lodashDirectory, { recursive: true, verbatimSymlinks: true });
  await writeThirdPartyNotices(application);
  return verifyPackagedWindowsApplication({ application, executable: path.join(appOutDir, 'SmartJXC.exe'), nativeManifest: verified.manifest, dependencyNames });
}

export async function copyWindowsApplication({ source, compiled, nativeArtifact, application, brand }) {
  await mkdir(application);
  const rootPackage = JSON.parse(await readFile(path.join(source, 'package.json'), 'utf8'));
  const serverPackage = JSON.parse(await readFile(path.join(source, 'server/package.json'), 'utf8'));
  const clientPackage = JSON.parse(await readFile(path.join(source, 'client/package.json'), 'utf8'));
  const dependencyNames = Object.keys({ ...rootPackage.dependencies, ...serverPackage.dependencies }).sort();
  const dependencies = {};
  const dependencyRoot = path.join(source, 'node_modules');
  await mkdir(path.join(application, 'node_modules'));
  for (const name of (await readdir(dependencyRoot)).sort()) {
    if (name === '.bin' || name === '.package-lock.json' || name === 'client' || name === 'server' || name === rootPackage.name || name === clientPackage.name || name === serverPackage.name) continue;
    const from = path.join(dependencyRoot, name);
    if ((await lstat(from)).isSymbolicLink()) throw new Error('生产依赖存在未处理的符号链接：' + name);
    await cp(from, path.join(application, 'node_modules', name), { recursive: true, verbatimSymlinks: true });
  }
  const require = createRequire(path.join(source, 'package.json'));
  for (const name of dependencyNames) dependencies[name] = JSON.parse(await readFile(path.join(dependencyRoot, name, 'package.json'), 'utf8')).version;
  for (const name of ['mysql2', 'sequelize-cli', 'dotenv']) {
    try { require.resolve(name); throw new Error('Windows 生产依赖包含服务器开发模块：' + name); }
    catch (error) { if (error.code !== 'MODULE_NOT_FOUND') throw error; }
  }
  for (const [from, to] of [['server/dist', 'server/dist'], ['client/dist', 'server/dist/public']]) {
    await mkdir(path.dirname(path.join(application, to)), { recursive: true });
    await cp(path.join(compiled, from), path.join(application, to), { recursive: true });
  }
  for (const relative of ['shared', 'desktop', 'server/sqlite-migrations']) {
    await mkdir(path.dirname(path.join(application, relative)), { recursive: true });
    await cp(path.join(source, relative), path.join(application, relative), { recursive: true });
  }
  await mkdir(path.join(application, 'client'));
  for (const [relative, metadata] of [['client/package.json', clientPackage], ['server/package.json', serverPackage]]) {
    await writeFile(path.join(application, relative), JSON.stringify({ ...metadata, version: brand.version }, null, 2) + '\n');
  }
  const native = await verifyWindowsNativeArtifact(nativeArtifact);
  for (const relative of runtimeFiles) {
    const target = path.join(application, 'native', relative);
    await mkdir(path.dirname(target), { recursive: true });
    await cp(path.join(nativeArtifact, relative), target);
  }
  await mkdir(path.join(application, 'THIRD-PARTY-LICENSES'));
  for (const [relative, expected] of Object.entries(native.manifest.thirdPartyNotices)) {
    const bytes = await ordinary(path.join(nativeArtifact, relative));
    if (sha256(bytes) !== expected) throw new Error('复制原生许可前来源摘要改变');
    await writeFile(path.join(application, 'THIRD-PARTY-LICENSES', path.basename(relative)), bytes);
  }
  await writeFile(path.join(application, 'native/manifest.json'), JSON.stringify(native.manifest.runtimeFiles, null, 2) + '\n');
  await writeFile(path.join(application, 'package.json'), JSON.stringify({ name: 'smartjxc-desktop', productName: brand.productName, version: brand.version, main: 'desktop/main.cjs', private: true, description: '离线单机进销存', author: 'SmartJXC', dependencies }, null, 2) + '\n');
  const htmlFile = path.join(application, 'server/dist/public/index.html');
  const html = await readFile(htmlFile, 'utf8');
  if ((html.match(/<title>/g) || []).length !== 1 || !html.includes('</head>')) throw new Error('前端入口缺少唯一标题或头部');
  const escaped = brand.productName.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
  const favicon = '<link rel="icon" type="image/svg+xml" href="/app-icon.svg">';
  const iconLink = /<link\b[^>]*rel=["'](?:shortcut )?icon["'][^>]*>/gi;
  let branded = html.replace(/<title>[\s\S]*?<\/title>/, '<title>' + escaped + '</title>');
  branded = iconLink.test(branded) ? branded.replace(iconLink, favicon) : branded.replace('</head>', favicon + '\n</head>');
  branded = branded.replace('</head>', `<meta name="application-name" content="${escaped}"><meta name="application-version" content="${brand.version}">\n</head>`);
  await writeFile(htmlFile, branded);
  await cp(path.join(source, brand.iconSource), path.join(application, 'server/dist/public/app-icon.svg'));
  await writeThirdPartyNotices(application);
  return native;
}

async function npmCli() {
  const executable = await realpath(process.execPath);
  const candidates = [process.env.npm_execpath, path.join(path.dirname(executable), 'node_modules/npm/bin/npm-cli.js'), path.resolve(path.dirname(executable), '../lib/node_modules/npm/bin/npm-cli.js')];
  for (const candidate of candidates) {
    if (!candidate || !candidate.endsWith('.js')) continue;
    try { if ((await lstat(candidate)).isFile()) return candidate; } catch {}
  }
  throw new Error('找不到当前 Node 工具链的 npm CLI，请通过 npm run build:desktop:windows 调用');
}

export async function buildWindowsDesktop(options) {
  const { output, nativeArtifact } = parseWindowsBuildArguments(['--output', options.output, '--native-artifact', options.nativeArtifact]);
  await verifyWindowsNativeArtifact(nativeArtifact);
  const git = (...args) => execFileSync('git', args, { cwd: repository, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 }).trim();
  const source = git('rev-parse', 'HEAD');
  const tree = git('rev-parse', 'HEAD^{tree}');
  const frozen = () => { if (git('status', '--porcelain') || git('rev-parse', 'HEAD') !== source) throw new Error('Windows 打包要求同一洁净提交'); };
  frozen();
  const toolRequire = createRequire(path.join(toolsDirectory, 'package.json'));
  if (toolRequire('electron-builder/package.json').version !== '26.18.0' || toolRequire('@resvg/resvg-js/package.json').version !== '2.6.2') throw new Error('Windows 打包工具版本不符，请先按工具锁文件安装');
  const brand = JSON.parse(await readFile(path.join(repository, 'shared/desktop-branding.json'), 'utf8'));
  const electron = JSON.parse(await readFile(path.join(repository, 'package.json'), 'utf8')).devDependencies.electron;
  if (await realpath(path.dirname(output)) !== path.dirname(output)) throw new Error('输出父目录必须是真实路径');
  await mkdir(output, { mode: 0o700 });
  const working = await mkdtemp(path.join(os.tmpdir(), 'smartjxc-windows-build-'));
  const stage = path.join(working, 'source');
  await mkdir(stage);
  const run = (command, args, cwd = repository, env = process.env) => execFileSync(command, args, { cwd, env, stdio: 'inherit' });
  const npm = await npmCli();
  if ((await readdir(path.join(repository, 'client'))).some(name => name === '.env' || name.startsWith('.env.') && !name.endsWith('.example'))) throw new Error('客户端存在真实环境文件，停止隔离构建');
  const buildEnvironment = { PATH: process.env.PATH, HOME: working, TMPDIR: working, TEMP: working, TMP: working };
  for (const key of ['SystemRoot', 'WINDIR', 'ComSpec', 'PATHEXT', 'USERPROFILE']) if (process.env[key]) buildEnvironment[key] = process.env[key];
  run(process.execPath, [npm, 'run', 'build'], repository, buildEnvironment);
  const archive = execFileSync('git', ['archive', source], { cwd: repository, maxBuffer: 100 * 1024 * 1024 });
  execFileSync('tar', ['-xf', '-', '-C', stage], { input: archive });
  const userConfig = path.join(working, 'user.ini');
  const globalConfig = path.join(working, 'global.ini');
  await writeFile(userConfig, '');
  await writeFile(globalConfig, '');
  const installationEnvironment = {
    PATH: process.env.PATH, HOME: working, TMPDIR: working, TEMP: working, TMP: working,
    NPM_CONFIG_CACHE: path.join(os.homedir(), '.npm'), NPM_CONFIG_USERCONFIG: userConfig, NPM_CONFIG_GLOBALCONFIG: globalConfig,
  };
  for (const key of ['SystemRoot', 'WINDIR', 'ComSpec', 'PATHEXT', 'USERPROFILE']) if (process.env[key]) installationEnvironment[key] = process.env[key];
  run(process.execPath, [npm, 'ci', '--omit=dev', '--ignore-scripts', '--prefer-offline', '--no-audit', '--no-fund'], stage, installationEnvironment);
  const application = path.join(working, 'app');
  const native = await copyWindowsApplication({ source: stage, compiled: repository, nativeArtifact, application, brand });
  const dependencyNames = Object.keys(JSON.parse(await readFile(path.join(application, 'package.json'), 'utf8')).dependencies);
  const { Resvg } = toolRequire('@resvg/resvg-js');
  const icon = path.join(working, 'SmartJXC.png');
  const iconBytes = new Resvg(await readFile(path.join(stage, brand.iconSource)), { fitTo: { mode: 'width', value: 512 } }).render().asPng();
  await writeFile(icon, iconBytes);
  frozen();
  const builder = toolRequire('electron-builder');
  const configuration = windowsBuilderConfiguration({ application, output, icon, brand, electron, nativeArtifact, dependencyNames });
  process.env.CSC_IDENTITY_AUTO_DISCOVERY = 'false';
  await builder.build({ projectDir: application, config: configuration, targets: builder.Platform.WINDOWS.createTarget(['nsis', 'portable'], builder.Arch.x64), platformPackagerFactory: windowsPlatformPackagerFactory, publish: 'never' });
  frozen();
  const packagedRoot = path.join(output, 'win-unpacked');
  const packaged = await verifyPackagedWindowsApplication({ application: path.join(packagedRoot, 'resources/app'), executable: path.join(packagedRoot, 'SmartJXC.exe'), nativeManifest: native.manifest, dependencyNames });
  const packagedLicence = await ordinary(path.join(packagedRoot, 'resources/app/server/dist/public/COPYING.txt'));
  if (!packagedLicence.equals(await ordinary(path.join(repository, 'LICENSE')))) {
    throw new Error('Windows 应用所附项目许可证与源码不一致');
  }
  const artifacts = [];
  for (const kind of ['setup', 'portable']) {
    const name = `SmartJXC-${brand.version}-x64-${kind}.exe`;
    const bytes = await readFile(path.join(output, name));
    if (bytes.toString('ascii', 0, 2) !== 'MZ') throw new Error('打包输出不是 Windows 可执行文件');
    artifacts.push({ filename: name, bytes: bytes.length, sha256: sha256(bytes) });
  }
  await writeFile(path.join(output, 'SHA256SUMS'), artifacts.map(item => item.sha256 + '  ' + item.filename).join('\n') + '\n');
  await writeFile(path.join(output, 'application-inventory.json'), JSON.stringify(packaged.inventory, null, 2) + '\n');
  await writeFile(path.join(output, 'build.json'), JSON.stringify({
    formatVersion: 1, status: 'cross-built-windows-runtime-pending', source, tree, builtAt: new Date().toISOString(),
    platform: 'win32', arch: 'x64', buildHost: { platform: process.platform, arch: process.arch },
    branding: brand, electron, builder: '26.18.0', resvg: '2.6.2', signed: false, windowsAcceptance: false,
    lockSha256: sha256(await readFile(path.join(repository, 'package-lock.json'))),
    toolLockSha256: sha256(await readFile(path.join(toolsDirectory, 'package-lock.json'))),
    native: { manifestSha256: native.manifestSha256, inspection: native.inspection, ...native.manifest },
    configuration, artifacts, working, packaged: { resolvedDependencies: packaged.resolvedDependencies, executableInspection: packaged.executableInspection },
  }, null, 2) + '\n');
  await rm(stage, { recursive: true });
  return { output, artifacts };
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  buildWindowsDesktop(parseWindowsBuildArguments(process.argv.slice(2))).then(result => console.log(JSON.stringify(result, null, 2))).catch(error => {
    console.error(error.message);
    // 沿 builder CLI 的失败模式，防止其退出清理覆盖最终验真结果。
    process.exitCode = 1;
    process.on('exit', () => { process.exitCode = 1; });
  });
}
