import { prepareStandaloneSqliteRuntimeConfig } from './config/standaloneSqliteRuntimeConfig';
import {
  assertStandaloneSqliteRestoreIdle,
  claimStandaloneSqliteRestoreTrial,
} from './config/standaloneSqlitePhysicalRestore';
import {
  bindStandaloneSqliteSequelize,
  createStandaloneSqliteSequelize,
} from './config/standaloneSqliteSequelize';

type Options = Parameters<typeof createStandaloneSqliteSequelize>[0] & {
  configurationDirectory: string;
  restoreVerificationJournal?: string;
};

/** 可信启动方提供原生驱动和路径；每个 API 进程只绑定一个文件库。 */
export async function startStandaloneSqliteApi(options: Options): Promise<void> {
  if (Object.keys(process.env).some((key) => /^(DB_|MYSQL_|CONFIG_DIR$|JWT_SECRET$)/u.test(key))) {
    throw new Error('SQLite API 进程环境包含其他数据库或配置来源');
  }
  const { configurationDirectory, restoreVerificationJournal, ...database } = options;
  if (restoreVerificationJournal !== undefined) {
    if (database.mode !== 'open') throw new Error('SQLite 物理恢复试启动要求已有数据库');
    await claimStandaloneSqliteRestoreTrial(
      database.filename,
      restoreVerificationJournal,
      database.driver,
    );
  } else {
    await assertStandaloneSqliteRestoreIdle(database.filename);
  }
  const config = await prepareStandaloneSqliteRuntimeConfig({
    configurationDirectory,
    databaseFile: database.filename,
    mode: database.mode,
  });
  const sequelize = await createStandaloneSqliteSequelize(database);
  try {
    bindStandaloneSqliteSequelize(sequelize);
    process.env.CONFIG_DIR = configurationDirectory;
    process.env.JWT_SECRET = config.jwtSecret;
    await import('./index');
  } catch (error) {
    delete process.env.CONFIG_DIR;
    delete process.env.JWT_SECRET;
    try {
      await sequelize.close();
    } catch (closeError) {
      throw Object.assign(new Error('SQLite API 启动失败且数据库关闭未确认'), {
        cause: error,
        closeError,
      });
    }
    throw error;
  }
}
