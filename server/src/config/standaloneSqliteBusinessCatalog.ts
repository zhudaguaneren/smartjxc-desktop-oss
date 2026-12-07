import type { StandaloneSqliteMigration } from './standaloneSqliteMigrations';

// 启动时校验迁移文件摘要与数据库结构摘要。
export const standaloneSqliteBusinessManifest = [
  {
    version: 1,
    file: '0001-business-baseline.json',
    sha256: 'ab4ec10df39b659bdf7fb757215053d5bbf237fe882da347d69e43395898000c',
    schemaSha256: '7c1733d81441b33baa32a6fac5fa17e9e18b3175c9edc8f5fda738e7f6a5afff',
  },
] as const satisfies readonly (StandaloneSqliteMigration & { schemaSha256: string })[];
