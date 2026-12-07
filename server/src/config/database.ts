import { createRestoreForeignKeyConnectionOwner } from '../services/restoreForeignKeyConnectionOwner';
import { getBoundStandaloneSqliteSequelize } from './standaloneSqliteSequelize';

const sqlite = getBoundStandaloneSqliteSequelize();
if (!sqlite) {
  throw new Error('单机 API 必须由 SQLite 启动入口绑定文件库');
}

const sequelize = sqlite;

export const DATABASE_TIMEZONE = '+08:00';

export const restoreForeignKeyConnectionOwner = createRestoreForeignKeyConnectionOwner(sequelize);

export const testConnection = async (): Promise<void> => {
  try {
    await sequelize.authenticate();
    console.log(
      JSON.stringify({
        time: new Date().toISOString(),
        level: 'info',
        message: 'database_connected',
      }),
    );
  } catch (error) {
    console.error(
      JSON.stringify({
        time: new Date().toISOString(),
        level: 'error',
        message: 'database_connection_failed',
        meta: {
          error:
            error instanceof Error
              ? { name: error.name, message: error.message, stack: error.stack }
              : String(error),
        },
      }),
    );
    throw error;
  }
};

export default sequelize;
