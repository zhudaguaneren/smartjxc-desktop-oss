import { Alert, Button, Modal, Space, Tabs, Upload } from "antd";
import { CloudDownloadOutlined, CloudUploadOutlined } from "@ant-design/icons";

import { getDatabaseImportAccept } from "../excelUtils";
import type { ImportDataType } from "../types";

type Props = {
  open: boolean;
  onClose: () => void;
  onUploadBackupFile: (file: File) => Promise<void>;
  onDownloadTemplate: (type: ImportDataType) => Promise<void>;
  onImportFile: (file: File, type: ImportDataType) => Promise<void>;
};

const IMPORT_TABS: Array<{ key: ImportDataType; title: string }> = [
  { key: "products", title: "商品导入" },
  { key: "suppliers", title: "供应商导入" },
  { key: "customers", title: "客户导入" },
];

export default function DatabaseImportModal({
  open,
  onClose,
  onUploadBackupFile,
  onDownloadTemplate,
  onImportFile,
}: Props) {
  return (
    <Modal
      title="导入数据"
      open={open}
      onCancel={onClose}
      footer={null}
      width={600}
      className="database-modal"
    >
      <Tabs defaultActiveKey="backup">
        <Tabs.TabPane tab="恢复备份文件" key="backup">
          <Alert
            message="上传备份文件"
            description="上传之前导出的JSON格式备份文件，系统将自动解析并创建备份记录。"
            type="info"
            showIcon
            style={{ marginBottom: 16 }}
          />
          <Upload.Dragger
            name="backupFile"
            accept=".json"
            showUploadList={false}
            customRequest={async (options) => {
              const { file, onSuccess, onError } = options as {
                file: File;
                onSuccess?: (body: unknown) => void;
                onError?: (error: Error) => void;
              };

              try {
                await onUploadBackupFile(file);
                onSuccess?.({ success: true });
              } catch (error) {
                onError?.(error as Error);
              }
            }}
          >
            <p className="ant-upload-drag-icon">
              <CloudUploadOutlined />
            </p>
            <p className="ant-upload-text">点击或拖拽备份文件到此处上传</p>
            <p className="ant-upload-hint">
              支持 .json 格式的备份文件，最大100MB
            </p>
          </Upload.Dragger>
        </Tabs.TabPane>

        {IMPORT_TABS.map((tab) => (
          <Tabs.TabPane tab={tab.title} key={tab.key}>
            <Alert
              message="导入说明"
              description="请下载模板，按格式填写后上传。仅支持 .xlsx 格式。"
              type="info"
              showIcon
              style={{ marginBottom: 16 }}
            />
            <Space direction="vertical" style={{ width: "100%" }}>
              <Button
                icon={<CloudDownloadOutlined />}
                onClick={() => {
                  void onDownloadTemplate(tab.key);
                }}
              >
                下载{tab.title.replace("导入", "")}导入模板
              </Button>
              <Upload.Dragger
                name="file"
                accept={getDatabaseImportAccept()}
                showUploadList={false}
                beforeUpload={(file) => {
                  void onImportFile(file as File, tab.key);
                  return false;
                }}
              >
                <p className="ant-upload-drag-icon">
                  <CloudUploadOutlined />
                </p>
                <p className="ant-upload-text">点击或拖拽文件到此处上传</p>
                <p className="ant-upload-hint">仅支持 .xlsx 格式</p>
              </Upload.Dragger>
            </Space>
          </Tabs.TabPane>
        ))}
      </Tabs>
    </Modal>
  );
}
