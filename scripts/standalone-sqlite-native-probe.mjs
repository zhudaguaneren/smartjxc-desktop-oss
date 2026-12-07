import assert from 'node:assert/strict';
import { constants, promises as fs, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

// 单一冻结输入规格；导入本模块不加载原生绑定，也不启动探针。
export const NATIVE_BUILD_SPEC = Object.freeze({
  edition: 'smartjxc-macos-native-v1',
  platform: 'darwin', arch: 'arm64', node: '24.18.0', npm: '11.16.0',
  driver: '6.0.1', nodeGyp: '12.4.0', nodeAddonApi: '8.9.2', sequelize: '6.37.8', electron: '45.2.1', napi: 6,
  python: '3.14.2', clang: '21.0.0', sdk: '27.2', macosTarget: '13.5', cxxStandard: 'c++17', buildTimeoutMs: 300000,
  sqlite: '3.54.1', sqliteNumber: '3540100',
  sqliteUrl: 'https://sqlite.org/2026/sqlite-autoconf-3540100.tar.gz',
  archiveBytes: 3332984,
  archiveSha256: '926ef8d3eab93fbf6e06011901273eec076b25594a4e1cdadd50c987f4f6d64e',
  cSha3_256: 'e2b869d3003b33c942b7dd7063604fbc53553e1b66609570df39b9b7b558ee81',
  sourceId: '2026-10-16 14:45:20 555e07ef33f69a0957d24d8e555b702464a131d6f1607f4c3c1e4551e8e6ca76',
  lockSha256: createHash('sha256').update(readFileSync(new URL('../package-lock.json', import.meta.url))).digest('hex'),
  headersArchiveUrl: 'https://nodejs.org/download/release/v24.18.0/node-v24.18.0-headers.tar.gz',
  headersArchiveBytes: 9951449,
  headersArchiveSha256: '6c7d41d83c3481d2301115b8ce4a44b7d4fbfa52859b1aac14f445d460137887',
  headerFiles: 2726,
  headerBytes: 58969198,
  headersSha256: '39c83e55ade234be5e340187701e03500e2632095d35cc715bd02b10ce8e5536',
  cppFiles: 11,
  cppSha256: 'f1b522ffb9ff96e1ef817018f3c3c598325efbafa88a3dece8a2498da4ac3805',
});
export const NATIVE_RUNTIME_FILES = Object.freeze([
  ...['package.json', 'LICENSE', 'lib/sqlite3.js', 'lib/sqlite3-binding.js', 'lib/trace.js', 'build/Release/node_sqlite3.node'].map(name => 'node_modules/sqlite3/' + name),
  ...['package.json', 'LICENSE.md', 'bindings.js'].map(name => 'node_modules/bindings/' + name),
  ...['package.json', 'LICENSE', 'index.js'].map(name => 'node_modules/file-uri-to-path/' + name),
]);

const digest = value => createHash('sha256').update(value).digest('hex');
function reject() { throw new Error('原生候选探针失败'); }
// 仅解析固定node-gyp生成器的Release配置，不求值make表达式或启动编译器。
export function inspectNativeMakeConfiguration(bytes) {
  try {
    if (!Buffer.isBuffer(bytes) || bytes.length > 1024 * 1024) throw 0;
    const text = bytes.toString('utf8');
    if (!Buffer.from(text).equals(bytes) || text.includes('\0')) throw 0;
    const lines = text.replace(/\\\r?\n[ \t]*/g, ' ').split(/\r?\n/).map(line => line.trim()).filter(line => line && !line.startsWith('#'));
    const assignment = name => {
      // 包括+=、?=、override或target-local追加在内的同名可见改写一律拒绝。
      const found = lines.filter(line => new RegExp('\\b' + name + '\\b').test(line));
      if (found.length !== 1 || !found[0].startsWith(name + ' :=') || found[0].includes('#')) throw 0;
      const value = found[0].slice((name + ' :=').length).trim();
      if (!value || /[$`;]/.test(value)) throw 0;
      return value.split(/\s+/).map(token => token.startsWith("'") && token.endsWith("'") ? token.slice(1, -1) : token);
    };
    const commonFlags = assignment('CFLAGS_Release'); const cxxFlags = assignment('CFLAGS_CC_Release'); const defines = assignment('DEFS_Release');
    const standard = [...commonFlags, ...cxxFlags].filter(flag => flag === '-std' || flag.startsWith('-std='));
    if (standard.length !== 1 || standard[0] !== '-std=' + NATIVE_BUILD_SPEC.cxxStandard) throw 0;
    const deployment = commonFlags.filter(flag => flag.startsWith('-mmacosx-version-min='));
    if (deployment.length !== 1 || deployment[0] !== '-mmacosx-version-min=' + NATIVE_BUILD_SPEC.macosTarget) throw 0;
    const napi = defines.filter(flag => flag.startsWith('-DNAPI_VERSION='));
    if (napi.length !== 1 || napi[0] !== '-DNAPI_VERSION=' + NATIVE_BUILD_SPEC.napi) throw 0;
    const wiring = lines.filter(line => /GYP_CXXFLAGS\s*[:+?!=]/.test(line));
    if (wiring.length !== 1 || wiring[0].replace(/\s+/g, ' ') !== '$(OBJS): GYP_CXXFLAGS := $(DEFS_$(BUILDTYPE)) $(INCS_$(BUILDTYPE)) $(CFLAGS_$(BUILDTYPE)) $(CFLAGS_CC_$(BUILDTYPE))') throw 0;
    return Object.freeze({ cxxStandard: NATIVE_BUILD_SPEC.cxxStandard, napiBuild: NATIVE_BUILD_SPEC.napi,
      commonFlags: Object.freeze(commonFlags), cxxFlags: Object.freeze(cxxFlags) });
  } catch { throw new Error('原生候选编译配置无效'); }
}
async function directory(filename) {
  const stat = await fs.lstat(filename);
  if (!stat.isDirectory() || stat.isSymbolicLink() || await fs.realpath(filename) !== filename) reject();
  return stat;
}
async function regular(filename, maxBytes = 16 * 1024 * 1024) {
  const before = await fs.lstat(filename);
  if (!before.isFile() || before.isSymbolicLink() || before.nlink !== 1 || before.size > maxBytes || typeof constants.O_NOFOLLOW !== 'number') reject();
  const handle = await fs.open(filename, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const opened = await handle.stat();
    if (opened.dev !== before.dev || opened.ino !== before.ino || opened.size !== before.size || opened.nlink !== 1) reject();
    const bytes = await handle.readFile(); const after = await handle.stat();
    if (bytes.length !== before.size || after.size !== before.size || after.mtimeMs !== before.mtimeMs || after.ctimeMs !== before.ctimeMs) reject();
    return bytes;
  } finally { await handle.close(); }
}
async function inside(root, relative) {
  if (typeof relative !== 'string' || relative.includes('\\') || relative.includes('\0') || path.posix.normalize(relative) !== relative || relative.startsWith('/') || relative.split('/').includes('..')) reject();
  const parts = relative.split('/');
  let current = root;
  for (const part of parts.slice(0, -1)) { current = path.join(current, part); await directory(current); }
  const filename = path.join(root, ...parts);
  if (await fs.realpath(filename) !== filename) reject();
  return filename;
}
function command(program, args, cwd) {
  return execFileSync(program, args, { cwd, encoding: 'utf8', timeout: 10000, maxBuffer: 4 * 1024 * 1024,
    env: { PATH: path.dirname(process.execPath) + ':/usr/bin:/bin', HOME: process.env.HOME, TMPDIR: process.env.TMPDIR, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' } }).trim();
}
function macosVersions(output) {
  const lines = output.split('\n'); const found = []; let wanted;
  for (const line of lines) {
    const match = line.trim().match(/^cmd (LC_BUILD_VERSION|LC_VERSION_MIN_MACOSX)$/);
    if (match) { wanted = match[1] === 'LC_BUILD_VERSION' ? 'minos' : 'version'; continue; }
    if (wanted) {
      const value = line.trim().match(new RegExp('^' + wanted + '\\s+(\\d+(?:\\.\\d+){1,2})$'));
      if (value) { found.push(value[1].replace(/\.0$/, '')); wanted = undefined; }
    }
  }
  if (found.length === 0 || found.some(value => value !== NATIVE_BUILD_SPEC.macosTarget)) reject();
  return found;
}
function inspectMachO(native, archive, cwd) {
  const architectures = [native, archive].map(filename => command('/usr/bin/lipo', ['-archs', filename], cwd));
  if (architectures.some(value => value !== NATIVE_BUILD_SPEC.arch)) reject();
  const minimumVersions = [native, archive].map(filename => macosVersions(command('/usr/bin/otool', ['-l', filename], cwd)));
  const linked = command('/usr/bin/otool', ['-L', native], cwd).split('\n').slice(1).map(line => line.trim()).filter(Boolean);
  const allowed = new Set(['/usr/lib/libc++.1.dylib', '/usr/lib/libSystem.B.dylib']);
  if (!linked.length || linked.some(line => !allowed.has(line.split(' (')[0]))) reject();
  const symbols = command('/usr/bin/nm', ['-gU', native], cwd);
  if (!/\b_napi_register_module_v1\b/.test(symbols) || !/\b_node_api_module_get_api_version_v1\b/.test(symbols)) reject();
  return { architectures, minimumVersions, linkedLibraries: linked, napiExports: true };
}
export async function probeNativeArtifact({ artifact, projectRoot, reportFile }) {
  const report = { scope: '仅本轮原生候选与合成SQLite，不读取业务配置', startedAt: new Date().toISOString(), checks: [], cleanupErrors: [] };
  const connections = []; let orm; let temporary; let identity; let failure; let reportOwner;
  const passed = (name, evidence) => report.checks.push({ name, result: 'passed', evidence });
  const run = (db, sql, parameters = []) => new Promise((resolve, no) => db.run(sql, parameters, error => error ? no(error) : resolve()));
  const all = (db, sql, parameters = []) => new Promise((resolve, no) => db.all(sql, parameters, (error, rows) => error ? no(error) : resolve(rows)));
  const close = db => new Promise((resolve, no) => db.close(error => error ? no(error) : resolve()));
  try {
    if (process.platform !== NATIVE_BUILD_SPEC.platform || process.arch !== NATIVE_BUILD_SPEC.arch || process.versions.node !== NATIVE_BUILD_SPEC.node ||
      !path.isAbsolute(artifact) || !path.isAbsolute(projectRoot) || reportFile !== path.join(artifact, 'probe-result.json')) reject();
    const artifactIdentity = await directory(artifact); await directory(projectRoot);
    try { await fs.lstat(reportFile); reject(); } catch (error) { if (error.code !== 'ENOENT') throw error; }
    const owner = JSON.parse((await regular(path.join(artifact, '.native-build-owner.json'), 1024)).toString());
    if (!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(owner.owner)) reject();
    const candidate = JSON.parse((await regular(path.join(artifact, '.native-candidate.json'), 1024 * 1024)).toString());
    if (candidate.edition !== NATIVE_BUILD_SPEC.edition || candidate.owner !== owner.owner || candidate.status !== 'candidate' || candidate.source?.projectRoot !== projectRoot ||
      JSON.stringify(candidate.spec) !== JSON.stringify(NATIVE_BUILD_SPEC) || !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(candidate.commit || '')) reject();
    if (candidate.headers?.kind !== 'verified-directory' || candidate.headers.files !== NATIVE_BUILD_SPEC.headerFiles || candidate.headers.bytes !== NATIVE_BUILD_SPEC.headerBytes ||
      candidate.headers.aggregateSha256 !== NATIVE_BUILD_SPEC.headersSha256 || candidate.headers.archiveVerifiedByBuilder !== false ||
      candidate.headers.archiveReference?.url !== NATIVE_BUILD_SPEC.headersArchiveUrl || candidate.headers.archiveReference.bytes !== NATIVE_BUILD_SPEC.headersArchiveBytes ||
      candidate.headers.archiveReference.sha256 !== NATIVE_BUILD_SPEC.headersArchiveSha256) reject();
    if (command('/usr/bin/git', ['-c', 'core.hooksPath=/dev/null', 'rev-parse', 'HEAD'], projectRoot) !== candidate.commit) reject();
    reportOwner = { dev: artifactIdentity.dev, ino: artifactIdentity.ino, owner: owner.owner };
    if (!candidate.runtimeFiles || JSON.stringify(Object.keys(candidate.runtimeFiles).sort()) !== JSON.stringify([...NATIVE_RUNTIME_FILES].sort())) reject();
    for (const [name, expected] of Object.entries(candidate.runtimeFiles || {})) {
      if (!/^node_modules\/(?:sqlite3|bindings|file-uri-to-path)\//.test(name) || !/^[a-f0-9]{64}$/.test(expected)) reject();
      if (digest(await regular(await inside(artifact, name))) !== expected) reject();
    }
    if (candidate.native !== 'node_modules/sqlite3/build/Release/node_sqlite3.node' ||
      candidate.staticLibrary !== 'node_modules/sqlite3/build/Release/sqlite3.a') reject();
    const native = await inside(artifact, candidate.native);
    const staticLibrary = await inside(projectRoot, candidate.staticLibrary);
    if (!/^[a-f0-9]{64}$/.test(candidate.staticLibrarySha256 || '') || digest(await regular(staticLibrary)) !== candidate.staticLibrarySha256) reject();
    const buildConfig = JSON.parse((await regular(await inside(projectRoot, 'node_modules/sqlite3/build/config.gypi'), 1024 * 1024)).toString().replace(/^#.*$/gm, ''));
    if (Number(buildConfig.variables?.napi_build_version) !== NATIVE_BUILD_SPEC.napi) reject();
    if (candidate.compileConfiguration?.file !== 'node_modules/sqlite3/build/node_sqlite3.target.mk' || candidate.compileConfiguration.cxxStandard !== NATIVE_BUILD_SPEC.cxxStandard) reject();
    if (candidate.buildBudget?.totalMs !== NATIVE_BUILD_SPEC.buildTimeoutMs || candidate.buildBudget.scope !== 'configure+inspection+build' ||
      !Number.isInteger(candidate.buildBudget.elapsedAfterBuildMs) || candidate.buildBudget.elapsedAfterBuildMs < 0 || candidate.buildBudget.elapsedAfterBuildMs >= NATIVE_BUILD_SPEC.buildTimeoutMs) reject();
    const generatedMake = await regular(await inside(projectRoot, candidate.compileConfiguration.file), 1024 * 1024);
    if (digest(generatedMake) !== candidate.compileConfiguration.sha256 || JSON.stringify(inspectNativeMakeConfiguration(generatedMake)) !== JSON.stringify(candidate.compileConfiguration.evidence)) reject();
    const inspection = inspectMachO(native, staticLibrary, projectRoot);
    const candidateRequire = createRequire(path.join(artifact, 'node_modules/sqlite3/package.json'));
    for (const name of ['bindings', 'file-uri-to-path']) {
      const resolved = await fs.realpath(candidateRequire.resolve(name));
      if (!resolved.startsWith(artifact + path.sep)) reject();
    }
    const sqlite3 = candidateRequire(path.join(artifact, 'node_modules/sqlite3/lib/sqlite3.js'));
    if (!Object.hasOwn(candidateRequire.cache, native)) reject();
    const projectRequire = createRequire(path.join(projectRoot, 'package.json'));
    const { Sequelize, DataTypes, Transaction } = projectRequire('sequelize');
    if (Sequelize.version !== NATIVE_BUILD_SPEC.sequelize) reject();
    if (await fs.realpath(projectRequire.resolve('sequelize')) !== projectRequire.resolve('sequelize') || !projectRequire.resolve('sequelize').startsWith(projectRoot + path.sep)) reject();
    temporary = await fs.realpath(await fs.mkdtemp(path.join(artifact, 'probe-合成库 #100%-')));
    identity = await fs.lstat(temporary);
    const databaseFile = path.join(temporary, 'source.sqlite');
    const open = async filename => {
      const db = await new Promise((resolve, no) => {
        const value = new sqlite3.Database(filename, sqlite3.OPEN_READWRITE | sqlite3.OPEN_CREATE | sqlite3.OPEN_FULLMUTEX, error => error ? no(error) : resolve(value));
      });
      connections.push(db); return db;
    };
    const first = await open(databaseFile); const second = await open(databaseFile);
    const [engine] = await all(first, 'SELECT sqlite_version() AS version,sqlite_source_id() AS sourceId');
    if (engine.version !== NATIVE_BUILD_SPEC.sqlite || engine.sourceId !== NATIVE_BUILD_SPEC.sourceId) reject();
    const compileOptions = (await all(first, 'PRAGMA compile_options')).map(row => row.compile_options);
    assert.equal(compileOptions.includes('THREADSAFE=1'), true);
    passed('固定引擎身份与线程安全编译', { ...engine, compileOptions });
    passed('同一候选哈希、ARM64静态链接和统一macOS最低目标', { nativeSha256: digest(await regular(native)), ...inspection });
    for (const db of [first, second]) {
      await all(db, 'PRAGMA journal_mode=WAL'); await run(db, 'PRAGMA synchronous=FULL');
      await run(db, 'PRAGMA wal_autocheckpoint=0'); await run(db, 'PRAGMA foreign_keys=ON'); await run(db, 'PRAGMA busy_timeout=75');
      assert.equal((await all(db, 'PRAGMA journal_mode'))[0].journal_mode, 'wal');
      assert.equal((await all(db, 'PRAGMA foreign_keys'))[0].foreign_keys, 1);
    }
    await run(first, 'CREATE TABLE parent(id INTEGER PRIMARY KEY)');
    await run(first, "CREATE TABLE ledger(id INTEGER PRIMARY KEY,parent_id INTEGER NOT NULL REFERENCES parent(id),amount TEXT NOT NULL CHECK(typeof(amount)='text'))");
    await run(first, 'INSERT INTO parent VALUES (?)', [1]);
    const statements = [];
    orm = new Sequelize({ dialect: 'sqlite', dialectModule: sqlite3, storage: databaseFile, logging: sql => statements.push(sql), retry: { max: 0 } });
    await orm.authenticate();
    const Ledger = orm.define('NativeProbeLedger', { id: { type: DataTypes.INTEGER, primaryKey: true }, parentId: { type: DataTypes.INTEGER, field: 'parent_id' }, amount: DataTypes.TEXT }, { tableName: 'ledger', timestamps: false });
    await orm.transaction({ type: Transaction.TYPES.IMMEDIATE }, async transaction => { await Ledger.create({ id: 1, parentId: 1, amount: '9999999999999999999999.99' }, { transaction }); });
    await assert.rejects(orm.transaction({ type: Transaction.TYPES.IMMEDIATE }, async transaction => {
      await Ledger.create({ id: 2, parentId: 1, amount: '1.23' }, { transaction }); throw new Error('合成回滚');
    }), /合成回滚/);
    assert.equal((await Ledger.findByPk(1, { raw: true })).amount, '9999999999999999999999.99');
    assert.equal(await Ledger.findByPk(2), null); assert.equal(statements.some(sql => sql.includes('BEGIN IMMEDIATE TRANSACTION')), true);
    await assert.rejects(run(second, 'INSERT INTO ledger VALUES(?,?,?)', [99, 999, '1.00']), { code: 'SQLITE_CONSTRAINT' });
    passed('真实Sequelize精确TEXT、IMMEDIATE提交回滚与外键', { amount: '9999999999999999999999.99', rollbackAbsent: true });
    await run(first, 'BEGIN IMMEDIATE');
    try {
      await run(first, 'UPDATE ledger SET amount=? WHERE id=1', ['42.00']);
      assert.equal((await all(second, 'SELECT amount FROM ledger WHERE id=1'))[0].amount, '9999999999999999999999.99');
      await assert.rejects(run(second, 'BEGIN IMMEDIATE'), { code: 'SQLITE_BUSY' });
    } finally { await run(first, 'ROLLBACK'); }
    passed('双连接WAL隔离与写竞争', { busy: true, uncommittedInvisible: true });
    await all(first, 'PRAGMA wal_checkpoint(TRUNCATE)'); await run(first, 'INSERT INTO ledger VALUES(?,?,?)', [3, 1, '123.45']);
    const walBytes = (await fs.stat(databaseFile + '-wal')).size; assert.equal(walBytes > 0, true);
    const snapshot = path.join(temporary, "快照 ' 中文.sqlite");
    await run(first, 'VACUUM INTO ?', [snapshot]);
    const recovery = path.join(temporary, '独立恢复'); await fs.mkdir(recovery);
    const recoveryFile = path.join(recovery, 'recovered.sqlite'); await fs.copyFile(snapshot, recoveryFile);
    const recovered = await open(recoveryFile);
    assert.equal((await all(recovered, 'PRAGMA integrity_check'))[0].integrity_check, 'ok');
    assert.deepEqual(await all(recovered, 'PRAGMA foreign_key_check'), []);
    assert.equal((await all(recovered, 'SELECT amount FROM ledger WHERE id=3'))[0].amount, '123.45');
    await run(first, 'INSERT INTO ledger VALUES(?,?,?)', [4, 1, '999.99']);
    assert.equal((await all(recovered, 'SELECT count(*) AS count FROM ledger WHERE id=4'))[0].count, 0);
    passed('含未检查点提交的一致快照、独立恢复与快照时点', { walBytes, integrity: 'ok', foreignKeyViolations: 0 });
    report.engine = engine; report.nativeSha256 = digest(await regular(native));
    report.runtime = { node: process.version, modules: process.versions.modules, napi: process.versions.napi, napiBuild: NATIVE_BUILD_SPEC.napi,
      electron: { version: NATIVE_BUILD_SPEC.electron, modules: null, tested: false }, windowsTested: false };
    if (report.nativeSha256 !== candidate.runtimeFiles[candidate.native]) reject();
  } catch { failure = true; }
  finally {
    if (orm) try { await orm.close(); } catch { report.cleanupErrors.push('ORM关闭失败'); }
    for (const db of connections.reverse()) try { await close(db); } catch { report.cleanupErrors.push('SQLite连接关闭失败'); }
    if (temporary && report.cleanupErrors.length === 0) try {
      const current = await fs.lstat(temporary);
      if (!current.isDirectory() || current.isSymbolicLink() || current.dev !== identity.dev || current.ino !== identity.ino || await fs.realpath(temporary) !== temporary) reject();
      await fs.rm(temporary, { recursive: true }); report.temporaryDatabaseRemoved = true;
    } catch { report.cleanupErrors.push('合成库目录清理失败'); }
    report.result = !failure && report.checks.length === 5 && report.cleanupErrors.length === 0 && report.temporaryDatabaseRemoved === true ? 'passed' : 'failed';
    report.finishedAt = new Date().toISOString();
    if (reportOwner) {
      const current = await directory(artifact);
      const marker = JSON.parse((await regular(path.join(artifact, '.native-build-owner.json'), 1024)).toString());
      if (current.dev !== reportOwner.dev || current.ino !== reportOwner.ino || marker.owner !== reportOwner.owner) reject();
      await fs.writeFile(reportFile, JSON.stringify(report, null, 2), { flag: 'wx', mode: 0o600 });
    }
  }
  if (report.result !== 'passed') reject();
  return report;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const argv = process.argv.slice(2);
  try {
    if (argv.length !== 6 || argv[0] !== '--artifact' || argv[2] !== '--project-root' || argv[4] !== '--report') reject();
    const report = await probeNativeArtifact({ artifact: argv[1], projectRoot: argv[3], reportFile: argv[5] });
    console.log(JSON.stringify({ result: report.result, checks: report.checks.length }));
  } catch { console.error('原生候选探针失败'); process.exitCode = 1; }
}
