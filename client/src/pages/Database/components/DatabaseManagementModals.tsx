import dayjs from "dayjs";
import {
  Alert,
  Descriptions,
  Form,
  Input,
  InputNumber,
  Modal,
  Select,
  Switch,
  TimePicker,
} from "antd";
import type { FormInstance } from "antd";

import { FACTORY_RESET_CONTROLLED_ENTRY_MESSAGE } from "../../../services/database";

import type {
  AutoBackupSettingsFormValues,
  BackupFormValues,
  BackupItem,
  ResetFormValues,
  RestoreFormValues,
} from "../types";

type Props = {
  loading: boolean;
  backupModalVisible: boolean;
  restoreModalVisible: boolean;
  resetModalVisible: boolean;
  settingsModalVisible: boolean;
  selectedBackup: BackupItem | null;
  backupForm: FormInstance<BackupFormValues>;
  restoreForm: FormInstance<RestoreFormValues>;
  resetForm: FormInstance<ResetFormValues>;
  settingsForm: FormInstance<AutoBackupSettingsFormValues>;
  onCloseBackup: () => void;
  onCloseRestore: () => void;
  onCloseReset: () => void;
  onCloseSettings: () => void;
  onSubmitBackup: (values: BackupFormValues) => void | Promise<void>;
  onSubmitRestore: (values: RestoreFormValues) => void | Promise<void>;
  onSubmitReset: (values: ResetFormValues) => void | Promise<void>;
  onSubmitSettings: (
    values: AutoBackupSettingsFormValues,
  ) => void | Promise<void>;
};

export default function DatabaseManagementModals({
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
  onCloseBackup,
  onCloseRestore,
  onCloseReset,
  onCloseSettings,
  onSubmitBackup,
  onSubmitRestore,
  onSubmitReset,
  onSubmitSettings,
}: Props) {
  const factoryReset = Form.useWatch("type", resetForm) === "factory";

  return (
    <>
      <Modal
        title="创建备份"
        open={backupModalVisible}
        onCancel={onCloseBackup}
        onOk={() => backupForm.submit()}
        confirmLoading={loading}
        className="database-modal"
      >
        <Form
          form={backupForm}
          layout="vertical"
          onFinish={onSubmitBackup}
          initialValues={{ dataScope: "full", format: "json" }}
        >
          <Form.Item
            name="dataScope"
            label="备份范围"
            rules={[{ required: true }]}
          >
            <Select>
              <Select.Option value="full">完整备份（所有数据）</Select.Option>
              <Select.Option value="basic">
                基础数据（商品、分类、供应商、客户）
              </Select.Option>
              <Select.Option value="business">
                业务数据（采购、销售、库存、财务）
              </Select.Option>
            </Select>
          </Form.Item>
          <Form.Item
            name="format"
            label="备份格式"
            rules={[{ required: true }]}
          >
            <Select>
              <Select.Option value="json">JSON 格式</Select.Option>
            </Select>
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title="恢复数据"
        open={restoreModalVisible}
        onCancel={onCloseRestore}
        onOk={() => restoreForm.submit()}
        confirmLoading={loading}
        className="database-modal"
      >
        <Alert
          message="警告"
          description="恢复数据将覆盖当前数据，此操作不可逆！请确认后再执行。"
          type="warning"
          showIcon
          style={{ marginBottom: 16 }}
        />
        {selectedBackup && (
          <Descriptions column={1} size="small" style={{ marginBottom: 16 }}>
            <Descriptions.Item label="备份文件">
              {selectedBackup.filename}
            </Descriptions.Item>
            <Descriptions.Item label="文件大小">
              {selectedBackup.filesize}
            </Descriptions.Item>
            <Descriptions.Item label="创建时间">
              {dayjs(selectedBackup.createdAt).format("YYYY-MM-DD HH:mm:ss")}
            </Descriptions.Item>
          </Descriptions>
        )}
        <Form
          form={restoreForm}
          layout="vertical"
          onFinish={onSubmitRestore}
          initialValues={{ mode: "full" }}
        >
          <Form.Item name="mode" label="恢复模式" rules={[{ required: true }]}>
            <Select>
              <Select.Option value="full">
                完全覆盖（清空现有数据）
              </Select.Option>
              <Select.Option value="merge">
                合并数据（保留现有，仅添加缺失）
              </Select.Option>
            </Select>
          </Form.Item>
          <Form.Item
            name="password"
            label="管理员密码"
            rules={[{ required: true, message: "请输入管理员密码" }]}
          >
            <Input.Password placeholder="请输入管理员密码确认操作" />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title="重置数据库"
        open={resetModalVisible}
        onCancel={onCloseReset}
        onOk={() => resetForm.submit()}
        confirmLoading={loading}
        okButtonProps={{ danger: true, disabled: factoryReset }}
        okText="确认重置"
        className="database-modal"
      >
        <Alert
          message="危险操作"
          description="重置数据库将删除数据，此操作不可逆！请谨慎操作。"
          type="error"
          showIcon
          style={{ marginBottom: 16 }}
        />
        <Form
          form={resetForm}
          layout="vertical"
          onFinish={onSubmitReset}
          initialValues={{ type: "business" }}
        >
          <Form.Item name="type" label="重置类型" rules={[{ required: true }]}>
            <Select>
              <Select.Option value="business">
                重置业务数据（保留商品、分类等基础数据）
              </Select.Option>
              <Select.Option value="factory">
                恢复出厂设置（需受控入口）
              </Select.Option>
            </Select>
          </Form.Item>
          {factoryReset ? (
            <Alert
              message={FACTORY_RESET_CONTROLLED_ENTRY_MESSAGE}
              description="当前页面无法执行。仅在桌面应用的受控入口核对“确认恢复出厂设置”后操作。"
              type="info"
              showIcon
            />
          ) : (
            <Form.Item
              name="password"
              label="管理员密码"
              rules={[{ required: true, message: "请输入管理员密码" }]}
            >
              <Input.Password placeholder="请输入管理员密码确认操作" />
            </Form.Item>
          )}
        </Form>
      </Modal>

      <Modal
        title="自动备份设置"
        open={settingsModalVisible}
        onCancel={onCloseSettings}
        onOk={() => settingsForm.submit()}
        className="database-modal"
      >
        <Form form={settingsForm} layout="vertical" onFinish={onSubmitSettings}>
          <Form.Item
            name="enabled"
            label="启用自动备份"
            valuePropName="checked"
          >
            <Switch />
          </Form.Item>
          <Form.Item
            name="frequency"
            label="备份频率"
            rules={[{ required: true }]}
          >
            <Select>
              <Select.Option value="daily">每天</Select.Option>
              <Select.Option value="weekly">每周</Select.Option>
              <Select.Option value="monthly">每月</Select.Option>
            </Select>
          </Form.Item>
          <Form.Item name="time" label="备份时间" rules={[{ required: true }]}>
            <TimePicker format="HH:mm" style={{ width: "100%" }} />
          </Form.Item>
          <Form.Item
            name="retention"
            label="保留数量"
            rules={[{ required: true }]}
            extra="自动清理超过此数量的旧备份"
          >
            <InputNumber min={1} max={100} style={{ width: "100%" }} />
          </Form.Item>
        </Form>
      </Modal>
    </>
  );
}
