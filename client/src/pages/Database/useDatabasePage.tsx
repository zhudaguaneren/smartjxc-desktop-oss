import { useDatabaseBackupManager } from "./useDatabaseBackupManager";
import { useDatabaseImportManager } from "./useDatabaseImportManager";

export function useDatabasePage() {
  const backupManager = useDatabaseBackupManager();
  const importManager = useDatabaseImportManager({
    setLoading: backupManager.setLoading,
    refreshOverview: backupManager.fetchOverview,
    refreshBackups: backupManager.fetchBackups,
    openRestoreForBackup: backupManager.openRestoreForBackup,
  });

  return {
    overview: backupManager.overview,
    quickActionProps: {
      onOpenBackup: backupManager.openBackupModal,
      onOpenImport: importManager.openImportModal,
      onOpenSettings: backupManager.openSettingsModal,
      onOpenReset: backupManager.openResetModal,
    },
    backupTableProps: backupManager.backupTableProps,
    managementModalProps: backupManager.managementModalProps,
    importModalProps: importManager.importModalProps,
  };
}
