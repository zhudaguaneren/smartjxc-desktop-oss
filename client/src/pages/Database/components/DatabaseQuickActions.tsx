import { Button, Collapse, Space } from "antd";
import {
  CloudUploadOutlined,
  ExclamationCircleOutlined,
  ImportOutlined,
  SettingOutlined,
} from "@ant-design/icons";

type Props = {
  onOpenBackup: () => void;
  onOpenImport: () => void;
  onOpenSettings: () => void;
  onOpenReset: () => void;
};

export default function DatabaseQuickActions({
  onOpenBackup,
  onOpenImport,
  onOpenSettings,
  onOpenReset,
}: Props) {
  return (
    <section className="database-quickActions" aria-label="数据库维护操作" style={{ flexWrap: "wrap" }}>
      <div className="database-actionGroup">
        <Button type="primary" icon={<CloudUploadOutlined />} onClick={onOpenBackup}>
          立即备份
        </Button>
        <Button icon={<SettingOutlined />} onClick={onOpenSettings}>备份设置</Button>
      </div>
      <Collapse ghost style={{ flexBasis: "100%" }} items={[{
        key: "advanced", label: "导入与高级维护", children: <Space wrap>
          <Button icon={<ImportOutlined />} onClick={onOpenImport}>导入数据</Button>
          <Button danger icon={<ExclamationCircleOutlined />} onClick={onOpenReset}>重置数据库</Button>
        </Space>,
      }]} />
    </section>
  );
}
