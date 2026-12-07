import { useCallback, useEffect, useState } from "react";
import { Alert, Descriptions, Form, Modal, message } from "antd";
import type { MenuProps } from "antd";
import {
  CloudDownloadOutlined,
  DeleteOutlined,
  ReloadOutlined,
  SafetyOutlined,
} from "@ant-design/icons";
import dayjs from "dayjs";

import {
  databaseService,
  FACTORY_RESET_CONTROLLED_ENTRY_MESSAGE,
} from "../../services/database";
import {
  LEGACY_USER_STORAGE_KEYS,
  USER_STORAGE_KEY,
  removeStorageEntries,
} from "../../lib/storageKeys";
import { useUserStore } from "../../stores/userStore";
import { getRequestErrorMessage } from "../../utils/requestError";
import { clientLogger } from "../../utils/logger";
import type {
  AutoBackupSettingsFormValues,
  BackupFormValues,
  BackupItem,
  BackupTypeFilter,
  Overview,
  ResetFormValues,
  RestoreFormValues,
} from "./types";

type RestoreResultPayload = {
  restored?: Record<string, number>;
  skipped?: Record<string, number>;
  errors?: Record<string, string>;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const getCountEntries = (value: unknown): Array<[string, number]> => {
  if (!isRecord(value)) {
    return [];
  }

  return Object.entries(value).filter(
    (entry): entry is [string, number] =>
      typeof entry[1] === "number" && Number.isFinite(entry[1]),
  );
};

const getErrorEntries = (value: unknown): Array<[string, string]> => {
  if (!isRecord(value)) {
    return [];
  }

  return Object.entries(value).filter(
    (entry): entry is [string, string] => typeof entry[1] === "string",
  );
};

const sumCountEntries = (entries: Array<[string, number]>) =>
  entries.reduce((total, [, count]) => total + count, 0);

const buildRestoreResultContent = (result: unknown) => {
  const payload = isRecord(result) ? (result as RestoreResultPayload) : {};
  const restoredEntries = getCountEntries(payload.restored);
  const skippedEntries = getCountEntries(payload.skipped);
  const errorEntries = getErrorEntries(payload.errors);
  const rawResultText = JSON.stringify(result ?? {}, null, 2);

  return (
    <div>
      <p>恢复完成，请确认本次处理结果：</p>
      <Descriptions column={1} size="small" bordered>
        <Descriptions.Item label="已恢复">
          {sumCountEntries(restoredEntries)} 条
        </Descriptions.Item>
        <Descriptions.Item label="已跳过">
          {sumCountEntries(skippedEntries)} 条
        </Descriptions.Item>
        <Descriptions.Item label="错误">{errorEntries.length} 项</Descriptions.Item>
      </Descriptions>

      {(restoredEntries.length > 0 || skippedEntries.length > 0) && (
        <Descriptions
          column={1}
          size="small"
          bordered
          style={{ marginTop: 12 }}
        >
          {restoredEntries.map(([key, count]) => (
            <Descriptions.Item key={`restored-${key}`} label={`${key} 已恢复`}>
              {count} 条
            </Descriptions.Item>
          ))}
          {skippedEntries.map(([key, count]) => (
            <Descriptions.Item key={`skipped-${key}`} label={`${key} 已跳过`}>
              {count} 条
            </Descriptions.Item>
          ))}
        </Descriptions>
      )}

      {errorEntries.length > 0 ? (
        <Alert
          showIcon
          type="warning"
          message="部分数据未恢复"
          style={{ marginTop: 12 }}
          description={
            <ul style={{ margin: 0, paddingLeft: 20 }}>
              {errorEntries.map(([key, errorMessage]) => (
                <li key={key}>
                  {key}: {errorMessage}
                </li>
              ))}
            </ul>
          }
        />
      ) : (
        <Alert
          showIcon
          type="success"
          message="未发现恢复错误"
          style={{ marginTop: 12 }}
        />
      )}

      <details style={{ marginTop: 12 }}>
        <summary>查看原始结果</summary>
        <pre
          style={{
            marginTop: 8,
            maxHeight: 240,
            overflow: "auto",
            whiteSpace: "pre-wrap",
            wordBreak: "break-all",
          }}
        >
          {rawResultText}
        </pre>
      </details>
    </div>
  );
};

export function useDatabaseBackupManager() {
  const [loading, setLoading] = useState(false);
  const [overview, setOverview] = useState<Overview | null>(null);
  const [backups, setBackups] = useState<BackupItem[]>([]);
  const [backupTotal, setBackupTotal] = useState(0);
  const [backupPage, setBackupPage] = useState(1);
  const [searchKeyword, setSearchKeyword] = useState("");
  const [filterType, setFilterType] = useState<BackupTypeFilter>("all");
  const [backupModalVisible, setBackupModalVisible] = useState(false);
  const [restoreModalVisible, setRestoreModalVisible] = useState(false);
  const [resetModalVisible, setResetModalVisible] = useState(false);
  const [settingsModalVisible, setSettingsModalVisible] = useState(false);
  const [selectedBackup, setSelectedBackup] = useState<BackupItem | null>(null);

  const [backupForm] = Form.useForm<BackupFormValues>();
  const [restoreForm] = Form.useForm<RestoreFormValues>();
  const [resetForm] = Form.useForm<ResetFormValues>();
  const [settingsForm] = Form.useForm<AutoBackupSettingsFormValues>();

  const fetchOverview = useCallback(async () => {
    try {
      const res = await databaseService.getOverview();
      if (res.success && res.data) {
        setOverview(res.data);
      }
    } catch (error) {
      clientLogger.error("加载概览失败:", error);
    }
  }, []);

  const fetchBackups = useCallback(async (page = 1) => {
    setLoading(true);
    try {
      const res = await databaseService.getBackups({
        page,
        pageSize: 10,
      });
      if (res.success && res.data) {
        setBackups(res.data.list);
        setBackupTotal(res.data.total);
      }
    } catch (error) {
      clientLogger.error("加载备份列表失败:", error);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchOverview();
    void fetchBackups();
  }, [fetchBackups, fetchOverview]);

  const handleBackup = async (values: BackupFormValues) => {
    try {
      setLoading(true);
      const res = await databaseService.createBackup(values);
      if (res.success) {
        message.success("备份创建成功");
        setBackupModalVisible(false);
        backupForm.resetFields();
        void fetchOverview();
        void fetchBackups();
      } else {
        message.error(res.message);
      }
    } catch {
      message.error("备份失败");
    } finally {
      setLoading(false);
    }
  };

  const handleDownload = async (record: BackupItem) => {
    try {
      const backupFile = await databaseService.downloadBackup(record.id);
      const url = window.URL.createObjectURL(new Blob([backupFile]));
      const link = document.createElement("a");
      link.href = url;
      link.setAttribute("download", record.filename);
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
      message.success("下载成功");
    } catch (error: unknown) {
      const err = error as { message?: string };
      clientLogger.error("下载失败:", error);
      message.error(`下载失败: ${err.message || "未知错误"}`);
    }
  };

  const handleDelete = async (record: BackupItem) => {
    try {
      const res = await databaseService.deleteBackup(record.id);
      if (res.success) {
        message.success("删除成功");
        void fetchBackups(backupPage);
        void fetchOverview();
      } else {
        message.error(res.message);
      }
    } catch {
      message.error("删除失败");
    }
  };

  const handleVerify = async (record: BackupItem) => {
    const hide = message.loading("正在验证备份文件...", 0);
    try {
      const res = await databaseService.verifyBackup(record.id);
      hide();
      if (res.success && res.data) {
        const { valid, message: resultMessage, info } = res.data;
        if (valid) {
          Modal.success({
            title: "备份验证通过",
            content: (
              <div>
                <p>{resultMessage}</p>
                {info && (
                  <Descriptions column={1} size="small">
                    <Descriptions.Item label="版本">
                      {info.version}
                    </Descriptions.Item>
                    <Descriptions.Item label="创建时间">
                      {info.createdAt}
                    </Descriptions.Item>
                    <Descriptions.Item label="数据范围">
                      {info.dataScope}
                    </Descriptions.Item>
                    <Descriptions.Item label="包含表">
                      {info.tables?.join(", ")}
                    </Descriptions.Item>
                  </Descriptions>
                )}
              </div>
            ),
          });
        } else {
          Modal.error({
            title: "备份验证失败",
            content: resultMessage,
          });
        }
      } else {
        message.error(res.message || "验证失败");
      }
    } catch (error) {
      hide();
      clientLogger.error("验证备份失败:", error);
      message.error("验证失败");
    }
  };

  const openRestoreForBackup = (backup: BackupItem) => {
    setSelectedBackup(backup);
    setRestoreModalVisible(true);
  };

  const handleRestore = async (values: RestoreFormValues) => {
    if (!selectedBackup) {
      message.error("请选择需要恢复的备份");
      return;
    }

    try {
      setLoading(true);
      const res = await databaseService.restoreBackup({
        backupId: selectedBackup.id,
        mode: values.mode,
        password: values.password,
      });
      if (res.success) {
        message.success("数据恢复成功");
        setRestoreModalVisible(false);
        setSelectedBackup(null);
        restoreForm.resetFields();
        void fetchOverview();
        Modal.info({
          title: "恢复结果",
          width: 680,
          content: buildRestoreResultContent(res.data),
        });
      } else {
        message.error(res.message);
      }
    } catch (error: unknown) {
      message.error(getRequestErrorMessage(error, "恢复失败"));
    } finally {
      setLoading(false);
    }
  };

  const handleReset = async (values: ResetFormValues) => {
    if (values.type !== "business") {
      message.warning(FACTORY_RESET_CONTROLLED_ENTRY_MESSAGE);
      return;
    }

    try {
      setLoading(true);
      const res = await databaseService.resetData(
        values.type,
        values.password,
        values.confirmText,
      );

      if (res.success) {
        setResetModalVisible(false);
        resetForm.resetFields();
        useUserStore.getState().logout();
        removeStorageEntries(localStorage, USER_STORAGE_KEY, LEGACY_USER_STORAGE_KEYS);
        message.success("重置成功，正在跳转到登录页面...");
        window.location.replace("/login?reset=1");
        return;
      }

      message.error(res.message);
    } catch (error: unknown) {
      message.error(getRequestErrorMessage(error, "重置失败"));
    } finally {
      setLoading(false);
    }
  };

  const handleSettingsSave = async (values: AutoBackupSettingsFormValues) => {
    try {
      const res = await databaseService.updateAutoBackupSettings({
        ...values,
        time: values.time?.format("HH:mm"),
      });
      if (res.success) {
        message.success("设置已保存");
        setSettingsModalVisible(false);
        void fetchOverview();
      } else {
        message.error(res.message);
      }
    } catch {
      message.error("保存失败");
    }
  };

  const openSettingsModal = () => {
    settingsForm.setFieldsValue({
      ...overview?.autoBackupSettings,
      time: overview?.autoBackupSettings.time
        ? dayjs(overview.autoBackupSettings.time, "HH:mm")
        : null,
    });
    setSettingsModalVisible(true);
  };

  const getActionMenuItems = (record: BackupItem): MenuProps["items"] => [
    {
      key: "download",
      icon: <CloudDownloadOutlined />,
      label: "下载备份",
      onClick: () => {
        void handleDownload(record);
      },
    },
    {
      key: "verify",
      icon: <SafetyOutlined />,
      label: "验证备份",
      onClick: () => {
        void handleVerify(record);
      },
    },
    {
      key: "restore",
      icon: <ReloadOutlined />,
      label: "恢复数据",
      onClick: () => {
        openRestoreForBackup(record);
      },
    },
    {
      type: "divider",
    },
    {
      key: "delete",
      icon: <DeleteOutlined />,
      label: "删除备份",
      danger: true,
      onClick: () => {
        Modal.confirm({
          title: "确认删除",
          content: `确定要删除备份文件 "${record.filename}" 吗？此操作不可恢复。`,
          okText: "删除",
          okButtonProps: { danger: true },
          onOk: () => handleDelete(record),
        });
      },
    },
  ];

  return {
    overview,
    fetchOverview,
    fetchBackups,
    setLoading,
    openBackupModal: () => setBackupModalVisible(true),
    openResetModal: () => setResetModalVisible(true),
    openSettingsModal,
    openRestoreForBackup,
    backupTableProps: {
      backups,
      backupTotal,
      backupPage,
      loading,
      searchKeyword,
      filterType,
      onSearchKeywordChange: setSearchKeyword,
      onFilterTypeChange: setFilterType,
      onRefresh: () => {
        void fetchBackups(backupPage);
      },
      onPageChange: (page: number) => {
        setBackupPage(page);
        void fetchBackups(page);
      },
      getActionMenuItems,
    },
    managementModalProps: {
      loading,
      backupModalVisible,
      restoreModalVisible,
      resetModalVisible,
      settingsModalVisible,
      selectedBackup,
      backupForm,
      restoreForm,
      resetForm,
      settingsForm,
      onCloseBackup: () => setBackupModalVisible(false),
      onCloseRestore: () => {
        setRestoreModalVisible(false);
        setSelectedBackup(null);
      },
      onCloseReset: () => setResetModalVisible(false),
      onCloseSettings: () => setSettingsModalVisible(false),
      onSubmitBackup: handleBackup,
      onSubmitRestore: handleRestore,
      onSubmitReset: handleReset,
      onSubmitSettings: handleSettingsSave,
    },
  };
}
