import { useState } from "react";
import type { Dispatch, SetStateAction } from "react";
import { Alert, Descriptions, Modal, message } from "antd";
import axios from "axios";
import {
  CheckCircleOutlined,
  ExclamationCircleOutlined,
} from "@ant-design/icons";

import { databaseService } from "../../services/database";
import {
  buildImportPreviewErrorText,
  filterValidImportRows,
  getImportTypeLabel,
} from "./importUtils";
import {
  downloadImportTemplate,
  isSupportedDatabaseImportFile,
  mapImportRowsByType,
  parseImportWorkbook,
} from "./excelUtils";
import type { BackupItem, ImportDataType } from "./types";

type Props = {
  setLoading: Dispatch<SetStateAction<boolean>>;
  refreshOverview: () => Promise<void>;
  refreshBackups: (page?: number) => Promise<void>;
  openRestoreForBackup: (backup: BackupItem) => void;
};

const getRequestErrorMessage = (error: unknown, fallbackMessage: string) => {
  if (axios.isAxiosError<{ message?: string }>(error)) {
    return error.response?.data?.message || error.message || fallbackMessage;
  }

  if (error instanceof Error && error.message) {
    return error.message;
  }

  return fallbackMessage;
};

export function useDatabaseImportManager({
  setLoading,
  refreshOverview,
  refreshBackups,
  openRestoreForBackup,
}: Props) {
  const [importModalVisible, setImportModalVisible] = useState(false);

  const executeImport = async (
    type: ImportDataType,
    data: Record<string, unknown>[],
  ) => {
    try {
      setLoading(true);
      const res = await databaseService.importExecute(type, data);
      if (res.success && res.data) {
        const { success: imported, failed } = res.data;
        message.success(
          `导入完成：成功 ${imported} 条${failed > 0 ? `，失败 ${failed} 条` : ""}`,
        );
        setImportModalVisible(false);
        void refreshOverview();
      } else {
        message.error(res.message || "导入失败");
      }
    } catch (error: unknown) {
      message.error(getRequestErrorMessage(error, "导入失败"));
    } finally {
      setLoading(false);
    }
  };

  const handleDownloadTemplate = async (type: ImportDataType) => {
    try {
      const res = await databaseService.getImportTemplate(type);
      if (res.success && res.data) {
        const { headers, example } = res.data;
        await downloadImportTemplate(
          headers,
          example,
          `${getImportTypeLabel(type)}导入模板.xlsx`,
        );
        message.success("模板下载成功");
      } else {
        message.error(res.message || "获取模板失败");
      }
    } catch (error: unknown) {
      message.error(getRequestErrorMessage(error, "下载模板失败"));
    }
  };

  const handleImportUpload = async (file: File, type: ImportDataType) => {
    try {
      if (!isSupportedDatabaseImportFile(file.name)) {
        message.error("仅支持 .xlsx 格式");
        return;
      }

      const jsonData = await parseImportWorkbook(file);

      if (jsonData.length === 0) {
        message.error("文件中没有数据");
        return;
      }

      const mappedData = mapImportRowsByType(type, jsonData);
      const previewRes = await databaseService.importPreview(
        type,
        mappedData,
      );
      if (!previewRes.success || !previewRes.data) {
        message.error(previewRes.message || "数据预览失败");
        return;
      }

      const { total, valid, invalid, errors: previewErrors } = previewRes.data;

      if (invalid > 0) {
        Modal.confirm({
          title: "数据验证结果",
          content: (
            <div>
              <p>
                共 {total} 条数据，有效 {valid} 条，无效 {invalid} 条
              </p>
              {invalid > 0 && (
                <Alert
                  type="warning"
                  message="部分数据有误"
                  description={
                    <pre
                      style={{
                        fontSize: 12,
                        maxHeight: 200,
                        overflow: "auto",
                      }}
                    >
                      {buildImportPreviewErrorText(previewErrors)}
                    </pre>
                  }
                  style={{ marginTop: 8 }}
                />
              )}
              <p style={{ marginTop: 12 }}>
                是否跳过错误数据，继续导入有效数据？
              </p>
            </div>
          ),
          okText: "继续导入",
          cancelText: "取消",
          onOk: async () => {
            await executeImport(
              type,
              filterValidImportRows(mappedData, previewErrors),
            );
          },
        });
        return;
      }

      await executeImport(type, mappedData);
    } catch {
      message.error("文件读取失败");
    }
  };

  const handleUploadBackupFile = async (file: File) => {
    try {
      const res = await databaseService.uploadBackup(file);
      if (!res.success || !res.data) {
        const error = new Error(res.message || "上传失败");
        message.error(res.message || "上传失败");
        throw error;
      }

      const uploadedBackup = res.data;

      message.success("备份文件上传成功");
      void refreshBackups();
      void refreshOverview();
      setImportModalVisible(false);

      Modal.confirm({
        title: "备份文件上传成功",
        icon: <CheckCircleOutlined style={{ color: "#52c41a" }} />,
        content: (
          <div>
            <p style={{ marginBottom: 12 }}>备份文件已成功上传并验证：</p>
            <Descriptions column={1} size="small" bordered>
              <Descriptions.Item label="文件名">
                {uploadedBackup.filename}
              </Descriptions.Item>
              <Descriptions.Item label="文件大小">
                {uploadedBackup.filesize}
              </Descriptions.Item>
              <Descriptions.Item label="数据范围">
                {uploadedBackup.dataScope}
              </Descriptions.Item>
              {uploadedBackup.info && (
                <>
                  <Descriptions.Item label="包含表">
                    {uploadedBackup.info.tables?.join(", ")}
                  </Descriptions.Item>
                  <Descriptions.Item label="记录数">
                    {Object.entries(uploadedBackup.info.recordCounts || {}).map(
                      ([key, value]) => (
                        <div key={key}>
                          {key}: {value as number} 条
                        </div>
                      ),
                    )}
                  </Descriptions.Item>
                </>
              )}
            </Descriptions>
            <p style={{ marginTop: 16, color: "#ff4d4f" }}>
              <ExclamationCircleOutlined />{" "}
              是否立即恢复此备份？恢复操作将覆盖当前数据！
            </p>
          </div>
        ),
        okText: "立即恢复",
        cancelText: "稍后恢复",
        okButtonProps: { danger: true },
        width: 600,
        onOk: () => {
          openRestoreForBackup({
            id: uploadedBackup.id,
            filename: uploadedBackup.filename,
            filesize: uploadedBackup.filesize,
            filesizeBytes: 0,
            backupType: "manual",
            dataScope: uploadedBackup.dataScope,
            format: "json",
            createdAt: new Date().toISOString(),
          });
        },
      });
    } catch (error: unknown) {
      message.error(getRequestErrorMessage(error, "上传失败"));
      throw error;
    }
  };

  return {
    openImportModal: () => setImportModalVisible(true),
    importModalProps: {
      open: importModalVisible,
      onClose: () => setImportModalVisible(false),
      onUploadBackupFile: handleUploadBackupFile,
      onDownloadTemplate: handleDownloadTemplate,
      onImportFile: handleImportUpload,
    },
  };
}
