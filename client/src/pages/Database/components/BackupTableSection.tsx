import dayjs from "dayjs";
import {
  Button,
  Card,
  Dropdown,
  Input,
  Select,
  Table,
  Tag,
  Tooltip,
} from "antd";
import type { MenuProps } from "antd";
import {
  DownOutlined,
  FileOutlined,
  HistoryOutlined,
  ReloadOutlined,
  SearchOutlined,
} from "@ant-design/icons";

import { filterBackupItems, getDataScopeLabel } from "../importUtils";
import type { BackupItem, BackupTypeFilter } from "../types";

type Props = {
  backups: BackupItem[];
  backupTotal: number;
  backupPage: number;
  loading: boolean;
  searchKeyword: string;
  filterType: BackupTypeFilter;
  onSearchKeywordChange: (value: string) => void;
  onFilterTypeChange: (value: BackupTypeFilter) => void;
  onRefresh: () => void;
  onPageChange: (page: number) => void;
  getActionMenuItems: (record: BackupItem) => MenuProps["items"];
};

export default function BackupTableSection({
  backups,
  backupTotal,
  backupPage,
  loading,
  searchKeyword,
  filterType,
  onSearchKeywordChange,
  onFilterTypeChange,
  onRefresh,
  onPageChange,
  getActionMenuItems,
}: Props) {
  const filteredBackups = filterBackupItems(backups, searchKeyword, filterType);

  const backupColumns = [
    {
      title: "文件名",
      dataIndex: "filename",
      key: "filename",
      render: (text: string) => (
        <Tooltip title={text}>
          <div className="backup-filename">
            <FileOutlined />
            <span className="backup-filename-text">{text}</span>
          </div>
        </Tooltip>
      ),
    },
    {
      title: "大小",
      dataIndex: "filesize",
      key: "filesize",
      width: 100,
    },
    {
      title: "类型",
      dataIndex: "backupType",
      key: "backupType",
      width: 100,
      render: (type: string) => (
        <Tag className={`backup-type-tag backup-type-tag-${type}`}>
          {type === "auto" ? "自动" : "手动"}
        </Tag>
      ),
    },
    {
      title: "范围",
      dataIndex: "dataScope",
      key: "dataScope",
      width: 100,
      render: (scope: string) => getDataScopeLabel(scope),
    },
    {
      title: "创建时间",
      dataIndex: "createdAt",
      key: "createdAt",
      width: 120,
      render: (time: string) => (
        <Tooltip title={dayjs(time).format("YYYY-MM-DD HH:mm:ss")}>
          <span>{dayjs(time).fromNow()}</span>
        </Tooltip>
      ),
    },
    {
      title: "操作",
      key: "action",
      width: 100,
      render: (_: unknown, record: BackupItem) => (
        <Dropdown
          menu={{ items: getActionMenuItems(record) }}
          trigger={["click"]}
          overlayClassName="backup-actions-dropdown"
        >
          <Button type="text" className="backup-actions-btn">
            操作 <DownOutlined />
          </Button>
        </Dropdown>
      ),
    },
  ];

  return (
    <Card
      className="backup-table-card backup-table-section"
      title={
        <div className="backup-table-header">
          <HistoryOutlined />
          <span className="backup-table-title">备份记录</span>
          <Tag className="backup-table-count">{backupTotal} 个文件</Tag>
        </div>
      }
      extra={
        <Button icon={<ReloadOutlined />} onClick={onRefresh} loading={loading}>
          刷新
        </Button>
      }
    >
      <div className="backup-table-toolbar">
        <Input
          placeholder="搜索备份文件..."
          aria-label="搜索备份文件"
          prefix={<SearchOutlined />}
          className="backup-table-search"
          value={searchKeyword}
          onChange={(event) => onSearchKeywordChange(event.target.value)}
          allowClear
        />
        <Select
          aria-label="备份类型"
          value={filterType}
          onChange={onFilterTypeChange}
          className="backup-table-filter"
        >
          <Select.Option value="all">全部类型</Select.Option>
          <Select.Option value="manual">手动备份</Select.Option>
          <Select.Option value="auto">自动备份</Select.Option>
        </Select>
      </div>

      <Table
        columns={backupColumns}
        dataSource={filteredBackups}
        rowKey="id"
        loading={loading}
        scroll={{ x: 820 }}
        pagination={{
          current: backupPage,
          total: backupTotal,
          pageSize: 10,
          showSizeChanger: false,
          showQuickJumper: true,
          showTotal: (total) => `共 ${total} 条记录`,
          onChange: onPageChange,
        }}
      />
    </Card>
  );
}
