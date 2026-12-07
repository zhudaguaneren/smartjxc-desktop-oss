import { createHash } from 'node:crypto';
import { lstat, readFile, realpath } from 'node:fs/promises';
import path from 'node:path';
import type { Database } from 'sqlite3';

const applicationId = 0x534a5843; // SJXC
const resourcePattern = /^(\d{4})-[a-z0-9]+(?:-[a-z0-9]+)*\.json$/u;
const identifier = '[a-z_][a-z0-9_]*';
const schemaStatement = new RegExp(
  `^CREATE (?:TABLE ${identifier}\\s*\\(|(?:UNIQUE )?INDEX ${identifier} ON ${identifier}\\s*\\()`,
  'iu',
);
const digest = (value: string | Buffer) => createHash('sha256').update(value).digest('hex');

export interface StandaloneSqliteMigration {
  version: number;
  file: string;
  sha256: string;
  schemaSha256?: string;
}

type LedgerRow = StandaloneSqliteMigration & { schema_sha256: string };
type SchemaRow = { type: string; name: string; tbl_name: string; sql: string };
type QueryRows = (sql: string) => Promise<[Array<Record<string, unknown>>, unknown?]>;
const orderedSchema = `SELECT type, name, tbl_name, sql FROM sqlite_schema
  WHERE name NOT GLOB 'sqlite_*' ORDER BY type, name`;
const orderedLedger =
  'SELECT version, file, sha256, schema_sha256 FROM standalone_schema_migrations ORDER BY version';

function run(database: Database, sql: string, values: Array<string | number> = []): Promise<void> {
  return new Promise((resolve, reject) => {
    database.run(sql, values, (error) => (error ? reject(error) : resolve()));
  });
}

function all<T>(database: Database, sql: string): Promise<T[]> {
  return new Promise((resolve, reject) => {
    database.all<T>(sql, (error, rows) => (error ? reject(error) : resolve(rows)));
  });
}

async function loadResources(directory: string, manifest: readonly StandaloneSqliteMigration[]) {
  if (
    !path.isAbsolute(directory) ||
    (await realpath(directory)) !== directory ||
    manifest.length === 0
  ) {
    throw new Error('SQLite 迁移需要真实资源目录和非空清单');
  }
  return Promise.all(
    manifest.map(async ({ version, file, sha256, schemaSha256 }, index) => {
      if (
        version !== index + 1 ||
        Number(resourcePattern.exec(file)?.[1]) !== version ||
        !/^[a-f0-9]{64}$/u.test(sha256) ||
        (schemaSha256 !== undefined && !/^[a-f0-9]{64}$/u.test(schemaSha256))
      ) {
        throw new Error('SQLite 迁移清单无效');
      }
      const filename = path.join(directory, file);
      const info = await lstat(filename);
      if (!info.isFile() || info.nlink !== 1 || info.size > 1024 * 1024) {
        throw new Error('SQLite 迁移资源不是受限普通文件');
      }
      const bytes = await readFile(filename);
      if (digest(bytes) !== sha256) throw new Error('SQLite 迁移资源摘要不符');
      const statements: unknown = JSON.parse(bytes.toString('utf8'));
      if (
        !Array.isArray(statements) ||
        statements.length === 0 ||
        statements.some(
          (sql) =>
            typeof sql !== 'string' ||
            !schemaStatement.test(sql) ||
            sql.includes(';') ||
            sql.includes(String.fromCharCode(0)),
        )
      ) {
        throw new Error('SQLite 迁移资源只接受独立的建表和建索引语句');
      }
      return { version, file, sha256, schemaSha256, statements: statements as string[] };
    }),
  );
}

function readSchema(database: Database): Promise<SchemaRow[]> {
  return all<SchemaRow>(database, orderedSchema);
}

function schemaDigest(schema: readonly SchemaRow[]): string {
  return digest(
    JSON.stringify(schema.map(({ type, name, tbl_name, sql }) => [type, name, tbl_name, sql])),
  );
}

function assertKnownSchema(
  manifest: readonly StandaloneSqliteMigration[],
  identity: unknown,
  version: unknown,
): asserts version is number {
  if (
    identity !== applicationId ||
    typeof version !== 'number' ||
    !Number.isInteger(version) ||
    version < 1 ||
    version > manifest.length
  ) {
    throw new Error('SQLite 文件身份或结构版本不受支持');
  }
}

function assertAppliedSchema(
  manifest: readonly StandaloneSqliteMigration[],
  version: number,
  schema: readonly SchemaRow[],
  applied: readonly LedgerRow[],
): void {
  if (
    applied.length !== version ||
    applied.some((row, index) => {
      const expected = manifest[index];
      return (
        row.version !== expected.version ||
        row.file !== expected.file ||
        row.sha256 !== expected.sha256 ||
        (expected.schemaSha256 !== undefined && row.schema_sha256 !== expected.schemaSha256)
      );
    }) ||
    applied[version - 1].schema_sha256 !== schemaDigest(schema)
  ) {
    throw new Error('SQLite 已登记迁移或实际结构发生漂移');
  }
}

export async function readStandaloneSqliteMigrationNames(
  query: QueryRows,
  manifest: readonly StandaloneSqliteMigration[],
): Promise<string[]> {
  // 在同一条 SQL 的读快照内读取物理结构和登记，避免逐条查询看到不同版本。
  const [[state]] = await query(`SELECT
    (SELECT application_id FROM pragma_application_id) AS identity,
    (SELECT user_version FROM pragma_user_version) AS version,
    (SELECT json_group_array(json_object('type', type, 'name', name, 'tbl_name', tbl_name, 'sql', sql))
      FROM (${orderedSchema})) AS schema_rows,
    (SELECT json_group_array(json_object('version', version, 'file', file, 'sha256', sha256, 'schema_sha256', schema_sha256))
      FROM (${orderedLedger})) AS ledger_rows`);
  assertKnownSchema(manifest, state.identity, state.version);
  const schema: SchemaRow[] = JSON.parse(String(state.schema_rows));
  const applied: LedgerRow[] = JSON.parse(String(state.ledger_rows));
  assertAppliedSchema(manifest, state.version, schema, applied);
  return applied.map((row) => row.file);
}

export async function migrateStandaloneSqlite(
  database: Database,
  directory: string,
  manifest: readonly StandaloneSqliteMigration[],
  mode: 'create' | 'open',
): Promise<number> {
  const resources = await loadResources(directory, manifest);
  await run(database, 'BEGIN IMMEDIATE');
  try {
    const [{ application_id: identity }] = await all<{ application_id: number }>(
      database,
      'PRAGMA application_id',
    );
    const [{ user_version: version }] = await all<{ user_version: number }>(
      database,
      'PRAGMA user_version',
    );
    const schema = await readSchema(database);
    if (mode === 'create') {
      if (identity !== 0 || version !== 0 || schema.length !== 0) {
        throw new Error('SQLite 基线只能初始化空文件');
      }
      await run(
        database,
        `CREATE TABLE standalone_schema_migrations (
          version INTEGER PRIMARY KEY,
          file TEXT NOT NULL UNIQUE,
          sha256 TEXT NOT NULL,
          schema_sha256 TEXT NOT NULL
        ) STRICT`,
      );
      await run(database, `PRAGMA application_id = ${applicationId}`);
    } else {
      assertKnownSchema(resources, identity, version);
      const applied = await all<LedgerRow>(database, orderedLedger);
      assertAppliedSchema(resources, version, schema, applied);
    }
    for (const resource of resources.slice(version)) {
      for (const statement of resource.statements) await run(database, statement);
      const physicalDigest = schemaDigest(await readSchema(database));
      if (resource.schemaSha256 !== undefined && physicalDigest !== resource.schemaSha256) {
        throw new Error('SQLite 迁移物理结构与源码清单摘要不符');
      }
      await run(database, 'INSERT INTO standalone_schema_migrations VALUES (?, ?, ?, ?)', [
        resource.version,
        resource.file,
        resource.sha256,
        physicalDigest,
      ]);
      await run(database, `PRAGMA user_version = ${resource.version}`);
    }
    await run(database, 'COMMIT');
    return resources.length;
  } catch (error) {
    try {
      await run(database, 'ROLLBACK');
    } catch (rollbackError) {
      throw Object.assign(new Error('SQLite 迁移失败且回滚未确认'), {
        cause: error,
        rollbackError,
      });
    }
    throw error;
  }
}
