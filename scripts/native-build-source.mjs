import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

function git(cwd, args) {
  return execFileSync('/usr/bin/git', [
    '-c', 'core.hooksPath=/dev/null', '-c', 'core.fsmonitor=false',
    '-c', 'protocol.allow=never', '-c', 'protocol.file.allow=always', ...args,
  ], {
    cwd, encoding: 'utf8', timeout: 10000, maxBuffer: 32 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { PATH: '/usr/bin:/bin', GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', GIT_NO_REPLACE_OBJECTS: '1', GIT_TERMINAL_PROMPT: '0' },
  });
}

async function verifySource(root, commit) {
  if (!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(commit) || git(root, ['cat-file', '-t', commit]).trim() !== 'commit' ||
      git(root, ['rev-parse', '--show-toplevel']).trim() !== root || await fs.realpath(root) !== root) {
    throw new Error('需要本仓库完整的已提交源码身份');
  }
  const common = git(root, ['rev-parse', '--path-format=absolute', '--git-common-dir']).trim();
  if (git(root, ['for-each-ref', '--format=%(refname)', 'refs/replace']).trim()) throw new Error('构建来源包含 Git 替换引用');
  try { await fs.lstat(path.join(common, 'info/grafts')); throw new Error('构建来源包含 Git grafts'); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  for (const entry of git(root, ['ls-tree', '-r', '-z', '--full-tree', commit]).split('\0').filter(Boolean)) {
    const parsed = /^(?:100644|100755) blob [a-f0-9]+\t(.+)$/u.exec(entry);
    if (!parsed || /[\\\x00-\x1f]/u.test(parsed[1]) ||
        parsed[1].split('/').some(part => !part || ['.', '..', '.git', 'node_modules', '.env'].includes(part) ||
          (part.startsWith('.env.') && part !== '.env.example'))) {
      throw new Error('提交包含不适合原生构建的文件或路径');
    }
  }
  return git(root, ['rev-parse', commit + '^{tree}']).trim();
}

/** 从显式提交创建私有构建目录，npm 按该提交的锁文件独立安装。 */
export async function withNativeBuildSource(run, { root, commit, canRelease }) {
  const tree = await verifySource(root, commit);
  const temp = await fs.realpath(await fs.mkdtemp(path.join(tmpdir(), 'smartjxc-native-build-')));
  const identity = await fs.lstat(temp);
  const owner = randomUUID();
  const marker = path.join(temp, '.native-source-owner');
  const location = Object.freeze({ temp, root: path.join(temp, 'source'), commit, tree });
  const runtime = Object.freeze({
    ...location, home: path.join(temp, 'home'), tmpDir: path.join(temp, 'tmp'), npmCache: path.join(temp, 'npm-cache'),
    npmUserConfig: path.join(temp, 'npm-user.ini'), npmGlobalConfig: path.join(temp, 'npm-global.ini'),
    gitGlobalConfig: path.join(temp, 'gitconfig'),
  });
  try {
    await fs.writeFile(marker, owner, { mode: 0o600, flag: 'wx' });
    for (const directory of [runtime.root, runtime.home, runtime.tmpDir, runtime.npmCache]) await fs.mkdir(directory, { mode: 0o700 });
    for (const file of [runtime.npmUserConfig, runtime.npmGlobalConfig, runtime.gitGlobalConfig]) await fs.writeFile(file, '', { mode: 0o600, flag: 'wx' });
    git(runtime.root, ['init', '--quiet', '--template=']);
    git(runtime.root, ['fetch', '--quiet', '--depth=1', '--no-tags', '--no-recurse-submodules', root, commit]);
    git(runtime.root, ['checkout', '--quiet', '--detach', commit]);
    const gitDirectory = path.join(runtime.root, '.git');
    const checkout = await fs.lstat(gitDirectory);
    const verifyCheckout = async () => {
      const current = await fs.lstat(gitDirectory);
      if (!current.isDirectory() || current.dev !== checkout.dev || current.ino !== checkout.ino ||
          git(runtime.root, ['rev-parse', '--absolute-git-dir']).trim() !== gitDirectory ||
          git(runtime.root, ['rev-parse', 'HEAD']).trim() !== commit ||
          git(runtime.root, ['rev-parse', 'HEAD^{tree}']).trim() !== tree) throw new Error('临时构建源树身份不一致');
    };
    await verifyCheckout();
    const result = await run(runtime);
    const current = await fs.lstat(temp);
    const token = await fs.lstat(marker);
    if (canRelease() !== true || !current.isDirectory() || current.dev !== identity.dev || current.ino !== identity.ino ||
        await fs.realpath(temp) !== temp || !token.isFile() || token.nlink !== 1 || await fs.readFile(marker, 'utf8') !== owner) {
      throw new Error('无法确认临时目录拥有权或进程退出，保留构建现场');
    }
    await verifyCheckout();
    await fs.rm(temp, { recursive: true });
    return result;
  } catch (cause) {
    throw Object.assign(new Error('原生源码构建或清理未完成', { cause }), {
      resourcesRetained: true, location,
      ...(cause?.unconfirmedProcesses || canRelease() !== true ? { unconfirmedProcesses: true } : {}),
      ...(Number.isInteger(cause?.exitCode) ? { exitCode: cause.exitCode } : {}),
    });
  }
}
