import { Router } from 'express';
import type { SendStreamWorkOwner } from '../services/sendStreamWorkOwner';
import { registerDatabaseOverviewRoutes } from './database/overviewRoutes';
import {
  registerDatabaseBackupRoutes,
  type BackupDownloadWorkOwnerSelector,
  type BackupUploadWorkOwnerSelector,
} from './database/backupRoutes';
import { registerDatabaseRestoreRoutes } from './database/restoreRoutes';
import { registerDatabaseResetRoutes } from './database/resetRoutes';
import { registerDatabaseSettingsRoutes } from './database/settingsRoutes';
import { registerDatabaseImportRoutes } from './database/importRoutes';

export const createDatabaseRouter = (
  backupWorkOwner?: SendStreamWorkOwner,
  selectDownloadWorkOwner: BackupDownloadWorkOwnerSelector | undefined = undefined,
  selectUploadWorkOwner: BackupUploadWorkOwnerSelector | undefined = undefined,
): Router => {
  const router = Router();
  registerDatabaseOverviewRoutes(router);
  registerDatabaseBackupRoutes(
    router,
    backupWorkOwner,
    selectDownloadWorkOwner,
    selectUploadWorkOwner,
  );
  registerDatabaseRestoreRoutes(router);
  registerDatabaseResetRoutes(router);
  registerDatabaseSettingsRoutes(router);
  registerDatabaseImportRoutes(router);
  return router;
};

const router = createDatabaseRouter();

export {
  buildUploadedBackupFilename,
  filterImportRecord,
  resolveBackupFilePath,
  restoreRecordsForModel,
} from './database/databaseRouteSupport';

export default router;
