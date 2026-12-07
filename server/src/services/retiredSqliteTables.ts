import { QueryTypes, type Sequelize, type Transaction } from 'sequelize';
import { standaloneSqliteBusinessManifest } from '../config/standaloneSqliteBusinessCatalog';
import { readStandaloneSqliteMigrationNames } from '../config/standaloneSqliteMigrations';
import { conflict } from '../utils/errors';

export async function assertRetiredSqliteTables(
  sequelize: Sequelize,
  transaction: Transaction,
  tables: readonly string[],
  message: string,
  code: string,
): Promise<void> {
  try {
    const applied = await readStandaloneSqliteMigrationNames(async (sql) => {
      const [rows] = await sequelize.query(sql, { transaction, logging: false });
      return [rows as Record<string, unknown>[]];
    }, standaloneSqliteBusinessManifest);
    if (applied.length === standaloneSqliteBusinessManifest.length) {
      const residues = await sequelize.query<{ name: string }>(
        'SELECT name FROM sqlite_schema WHERE name COLLATE NOCASE IN (:tables)',
        {
          replacements: { tables: [...tables] },
          type: QueryTypes.SELECT,
          transaction,
          logging: false,
        },
      );
      if (residues.length === 0) return;
    }
  } catch {
    throw conflict(message, code);
  }
  throw conflict(message, code);
}
