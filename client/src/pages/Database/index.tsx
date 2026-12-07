import React, { Suspense } from "react";
import dayjs from "dayjs";
import { Alert, Collapse } from "antd";
import relativeTime from "dayjs/plugin/relativeTime";
import "dayjs/locale/zh-cn";

import BackupTableSection from "./components/BackupTableSection";
import DatabaseManagementModals from "./components/DatabaseManagementModals";
import DatabaseOverviewCards from "./components/DatabaseOverviewCards";
import DatabaseQuickActions from "./components/DatabaseQuickActions";
import { useDatabasePage } from "./useDatabasePage";
import { lazyWithRetry } from "../../utils/lazyWithRetry";
import "./Database.css";

const DatabaseImportModal = lazyWithRetry(
  () => import("./components/DatabaseImportModal"),
  "./components/DatabaseImportModal",
);

dayjs.extend(relativeTime);
dayjs.locale("zh-cn");

const DatabasePage: React.FC = () => {
  const {
    overview,
    quickActionProps,
    backupTableProps,
    managementModalProps,
    importModalProps,
  } = useDatabasePage();

  return (
    <div className="database-page">
      <header className="management-page-heading">
        <h1>备份与恢复</h1>
        <p>创建和保存本机备份，需要时校验并恢复。</p>
      </header>

      <div className="database-content">
        {overview && overview.databaseStatus !== "normal" && <Alert type="error" showIcon message="数据状态异常，请先核对状态后再操作" />}
        <p role="status">{overview ? `数据库状态：${overview.databaseStatus === "normal" ? "正常" : "异常"}；最近备份：${overview.backup.lastBackup ? dayjs(overview.backup.lastBackup.createdAt).format("YYYY-MM-DD HH:mm") : "尚无备份"}` : "正在读取数据状态"}</p>
        <DatabaseQuickActions {...quickActionProps} />
        <BackupTableSection {...backupTableProps} />
        <Collapse items={[{ key: "status", label: "查看数据状态与统计", children: <DatabaseOverviewCards overview={overview} /> }]} />
        <aside className="database-maintenanceNote" aria-label="维护提醒">
          <h2>维护提醒</h2>
          <p>高风险操作建议先执行一次完整备份，再进行恢复、导入或重置，方便在异常情况下快速回滚。</p>
        </aside>
      </div>

      <DatabaseManagementModals {...managementModalProps} />

      <Suspense fallback={null}>
        <DatabaseImportModal {...importModalProps} />
      </Suspense>
    </div>
  );
};

export default DatabasePage;
