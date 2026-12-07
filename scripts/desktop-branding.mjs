import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile, writeFile, mkdir, mkdtemp, lstat } from 'node:fs/promises';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
export const desktopBranding = Object.freeze(JSON.parse(await readFile(path.join(root, 'shared/desktop-branding.json'), 'utf8')));
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const run = (command, args) => execFileSync(command, args, { stdio: 'pipe' });

/** 只在调用方独占的目录产物中编译现有SVG、同步版本；不处理运行数据。 */
export async function applyDesktopBranding(application, working) {
  if (process.platform !== 'darwin' || !path.isAbsolute(application) || !path.isAbsolute(working)) throw new Error('Mac品牌处理要求显式绝对目录');
  const brand = desktopBranding;
  if (!/^\d+\.\d+\.\d+$/.test(brand.version)) throw new Error('Mac版本必须是三段数字');
  const iconSource = path.join(root, brand.iconSource);
  if (!(await lstat(iconSource)).isFile()) throw new Error('品牌图标必须是源码中的普通文件');
  const svg = await readFile(iconSource);
  const temporary = await mkdtemp(path.join(working, 'brand-'));
  const iconset = path.join(temporary, 'SmartJXC.iconset');
  await mkdir(iconset);
  const vector = path.join(temporary, 'brand.svg');
  // 保持原viewBox及图形，只为系统矢量解码器明确输出像素大小。
  await writeFile(vector, svg.toString().replace(/<svg\b([^>]*)>/, (_match, attributes) => `<svg${attributes.replace(/\s(?:width|height)="[^"]*"/g, '')} width="1024" height="1024">`));
  const large = path.join(temporary, 'brand-1024.png');
  run('/usr/bin/sips', ['-s', 'format', 'png', vector, '--out', large]);
  for (const size of [16, 32, 128, 256, 512]) {
    for (const scale of [1, 2]) {
      run('/usr/bin/sips', ['-z', String(size * scale), String(size * scale), large, '--out', path.join(iconset, `icon_${size}x${size}${scale === 2 ? '@2x' : ''}.png`)]);
    }
  }
  const contents = path.join(application, 'Contents');
  const resources = path.join(contents, 'Resources');
  const app = path.join(resources, 'app');
  const icon = path.join(resources, 'SmartJXC.icns');
  run('/usr/bin/iconutil', ['-c', 'icns', iconset, '-o', icon]);
  const plist = path.join(contents, 'Info.plist');
  for (const [key, value] of Object.entries({
    CFBundleIdentifier: brand.appId,
    CFBundleName: brand.productName,
    CFBundleDisplayName: brand.productName,
    CFBundleShortVersionString: brand.version,
    CFBundleVersion: brand.version,
    CFBundleIconFile: 'SmartJXC.icns',
  })) run('/usr/libexec/PlistBuddy', ['-c', `Set :${key} ${value}`, plist]);
  const packageVersions = {};
  for (const relative of ['package.json', 'client/package.json', 'server/package.json']) {
    const target = path.join(app, relative);
    const metadata = JSON.parse(await readFile(target, 'utf8'));
    metadata.version = brand.version;
    if (relative === 'package.json') metadata.productName = brand.productName;
    await writeFile(target, JSON.stringify(metadata, null, 2) + '\n');
    packageVersions[relative] = metadata.version;
  }
  const publicDirectory = path.join(app, 'server/dist/public');
  const entry = path.join(publicDirectory, 'index.html');
  const original = await readFile(entry, 'utf8');
  if ((original.match(/<title>/g) || []).length !== 1 || !original.includes('</head>')) throw new Error('前端入口缺少唯一标题或头部');
  const escapedName = brand.productName.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
  const favicon = '<link rel="icon" type="image/svg+xml" href="/app-icon.svg">';
  let html = original.replace(/<title>[\s\S]*?<\/title>/, `<title>${escapedName}</title>`);
  const iconLink = /<link\b[^>]*rel=["'](?:shortcut )?icon["'][^>]*>/gi;
  html = iconLink.test(html) ? html.replace(iconLink, favicon) : html.replace('</head>', favicon + '\n</head>');
  html = html.replace('</head>', `<meta name="application-name" content="${escapedName}"><meta name="application-version" content="${brand.version}">\n</head>`);
  await writeFile(entry, html);
  await writeFile(path.join(publicDirectory, 'app-icon.svg'), svg);
  return { ...brand, packageVersions, iconSourceSha256: hash(svg), iconSha256: hash(await readFile(icon)), htmlSha256: hash(Buffer.from(html)), temporary };
}
