export interface ReadinessSequelize {
  query(sql: string): Promise<[Array<Record<string, unknown>>, unknown?]>;
}

type CheckStatus = 'ok' | 'error' | 'skipped';

interface DatabaseReadinessCheck {
  status: CheckStatus;
  message?: string;
}

interface MigrationReadinessCheck {
  status: CheckStatus;
  expected: number;
  executed: number;
  pending: string[];
  message?: string;
}

export interface ReadinessResult {
  ready: boolean;
  status: 'ready' | 'not_ready';
  timestamp: string;
  uptime: number;
  version: string;
  checks: {
    database: DatabaseReadinessCheck;
    migrations: MigrationReadinessCheck;
  };
}

interface CheckReadinessOptions {
  sequelize: ReadinessSequelize;
  expectedMigrations: string[];
  readAppliedMigrations: () => Promise<string[]>;
}

export const checkReadiness = async ({
  sequelize,
  expectedMigrations: migrations,
  readAppliedMigrations,
}: CheckReadinessOptions): Promise<ReadinessResult> => {
  const baseResult = {
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
    version: process.env.APP_VERSION || process.env.npm_package_version || 'unknown',
  };

  try {
    await sequelize.query('SELECT 1 AS ok');
  } catch {
    return {
      ...baseResult,
      ready: false,
      status: 'not_ready',
      checks: {
        database: {
          status: 'error',
          message: '数据库不可用',
        },
        migrations: {
          status: 'skipped',
          expected: 0,
          executed: 0,
          pending: [],
          message: '数据库不可用，跳过迁移状态检查',
        },
      },
    };
  }

  try {
    const executedMigrations = new Set(await readAppliedMigrations());
    const pending = migrations.filter((migration) => !executedMigrations.has(migration));
    const ready = pending.length === 0;

    return {
      ...baseResult,
      ready,
      status: ready ? 'ready' : 'not_ready',
      checks: {
        database: {
          status: 'ok',
        },
        migrations: {
          status: ready ? 'ok' : 'error',
          expected: migrations.length,
          executed: executedMigrations.size,
          pending,
          ...(ready ? {} : { message: '存在未执行的数据库迁移' }),
        },
      },
    };
  } catch {
    return {
      ...baseResult,
      ready: false,
      status: 'not_ready',
      checks: {
        database: {
          status: 'ok',
        },
        migrations: {
          status: 'error',
          expected: migrations.length,
          executed: 0,
          pending: migrations,
          message: '无法读取迁移状态表',
        },
      },
    };
  }
};
