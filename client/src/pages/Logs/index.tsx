import React, { useCallback, useEffect, useMemo, useState } from 'react';
import dayjs from 'dayjs';
import {
  Alert,
  Button,
  Card,
  Collapse,
  DatePicker,
  Modal,
  Select,
  Space,
  Statistic,
  Table,
  Tag,
  message,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import {
  DeleteOutlined,
  ReloadOutlined,
  SearchOutlined,
} from '@ant-design/icons';
import { clientLogger } from '../../utils/logger';
import { logService, type SystemLogFilterOptions, type SystemLogItem } from '../../services/logs';
import {
  EMPTY_FILTER_OPTIONS,
  applyActionFilterDraft,
  applyModuleFilterDraft,
  buildAppliedFilterChips,
  buildFilterHintText,
  buildLogQueryParams,
  cloneLogFilters,
  createDefaultLogFilters,
  getNarrowedActionOptions,
  getNarrowedModuleOptions,
  hasPendingLogFilterChanges,
  type LogDateRange,
  type LogFilters,
} from './logFilterState';
import './Logs.css';

const { RangePicker } = DatePicker;

const normalizeRange = (nextRange: LogDateRange | null): LogDateRange => {
  if (!nextRange?.[0] || !nextRange?.[1]) {
    return null;
  }

  return [nextRange[0], nextRange[1]];
};

const formatTimestamp = (value?: string) => {
  if (!value) {
    return '-';
  }

  return dayjs(value).format('YYYY-MM-DD HH:mm:ss');
};

const statusColorMap: Record<SystemLogItem['status'], string> = {
  success: 'success',
  failure: 'error',
};

const statusLabelMap: Record<SystemLogItem['status'], string> = {
  success: '成功',
  failure: '失败',
};

const LogsPage: React.FC = () => {
  const [loading, setLoading] = useState(false);
  const [cleanupLoading, setCleanupLoading] = useState(false);
  const [logs, setLogs] = useState<SystemLogItem[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [draftFilters, setDraftFilters] = useState<LogFilters>(createDefaultLogFilters);
  const [appliedFilters, setAppliedFilters] = useState<LogFilters>(createDefaultLogFilters);
  const [filterOptions, setFilterOptions] = useState<SystemLogFilterOptions>(EMPTY_FILTER_OPTIONS);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    try {
      const response = await logService.getLogs(buildLogQueryParams(appliedFilters, page, pageSize));

      if (!response.success || !response.data) {
        message.error(response.message || '获取系统日志失败');
        return;
      }

      setLogs(response.data.list);
      setTotal(response.data.total);
    } catch (error) {
      clientLogger.error('获取系统日志失败:', error);
      message.error('获取系统日志失败');
    } finally {
      setLoading(false);
    }
  }, [appliedFilters, page, pageSize]);

  const loadFilterOptions = useCallback(async () => {
    try {
      const response = await logService.getFilterOptions();

      if (!response.success || !response.data) {
        setFilterOptions(EMPTY_FILTER_OPTIONS);
        return;
      }

      setFilterOptions(response.data);
    } catch (error) {
      clientLogger.error('获取日志筛选项失败:', error);
      setFilterOptions(EMPTY_FILTER_OPTIONS);
    }
  }, []);

  useEffect(() => {
    void loadLogs();
  }, [loadLogs]);

  useEffect(() => {
    void loadFilterOptions();
  }, [loadFilterOptions]);

  const narrowedModuleOptions = useMemo(() => {
    return getNarrowedModuleOptions(filterOptions, draftFilters.actionKeyword);
  }, [draftFilters.actionKeyword, filterOptions]);

  const narrowedActionOptions = useMemo(() => {
    return getNarrowedActionOptions(filterOptions, draftFilters.moduleKeyword);
  }, [draftFilters.moduleKeyword, filterOptions]);

  const statistics = useMemo(() => {
    const successCount = logs.filter((item) => item.status === 'success').length;
    const failureCount = logs.filter((item) => item.status === 'failure').length;

    return {
      successCount,
      failureCount,
      pageCount: logs.length,
    };
  }, [logs]);

  const hasPendingFilterChanges = useMemo(
    () => hasPendingLogFilterChanges(draftFilters, appliedFilters),
    [draftFilters, appliedFilters],
  );

  const appliedFilterChips = useMemo(
    () => buildAppliedFilterChips(appliedFilters),
    [appliedFilters],
  );

  const refreshPage = useCallback(async () => {
    await Promise.all([
      loadLogs(),
      loadFilterOptions(),
    ]);
  }, [loadFilterOptions, loadLogs]);

  const handleModuleChange = (value?: string) => {
    setDraftFilters((current) => applyModuleFilterDraft(current, value, filterOptions));
  };

  const handleActionChange = (value?: string) => {
    setDraftFilters((current) => applyActionFilterDraft(current, value, filterOptions));
  };

  const handleSearch = () => {
    setPage(1);
    setAppliedFilters(cloneLogFilters(draftFilters));
  };

  const handleResetFilters = () => {
    const nextFilters = createDefaultLogFilters();
    setPage(1);
    setPageSize(20);
    setDraftFilters(nextFilters);
    setAppliedFilters(cloneLogFilters(nextFilters));
  };

  const runCleanup = useCallback(async (
    request: () => ReturnType<typeof logService.deleteOldLogs>,
    failureMessage: string,
  ) => {
    setCleanupLoading(true);
    try {
      const response = await request();
      if (!response.success || !response.data) {
        message.error(response.message || failureMessage);
        return;
      }

      message.success(response.message || `已删除 ${response.data.deletedCount} 条日志`);
      setPage(1);
      await refreshPage();
    } catch (error) {
      clientLogger.error(`${failureMessage}:`, error);
      message.error(failureMessage);
    } finally {
      setCleanupLoading(false);
    }
  }, [refreshPage]);

  const handleDeleteOldLogs = useCallback(() => {
    Modal.confirm({
      className: 'logs-confirm',
      title: '清理旧日志',
      content: '确认删除 90 天前的系统日志？此操作不可撤销。',
      okText: '确认清理',
      cancelText: '取消',
      okButtonProps: { danger: true },
      onOk: () => runCleanup(
        () => logService.deleteOldLogs({ days: 90 }),
        '清理旧日志失败',
      ),
    });
  }, [runCleanup]);

  const handleDeleteByDate = useCallback(() => {
    if (!appliedFilters.dateRange?.[0] || !appliedFilters.dateRange?.[1]) {
      message.warning('请先选择要删除的日期范围');
      return;
    }

    const [startDate, endDate] = appliedFilters.dateRange;

    Modal.confirm({
      className: 'logs-confirm',
      title: '按日期删除日志',
      content: `确认删除 ${startDate.format('YYYY-MM-DD')} 至 ${endDate.format('YYYY-MM-DD')} 的系统日志？此操作不可撤销。`,
      okText: '确认删除',
      cancelText: '取消',
      okButtonProps: { danger: true },
      onOk: () => runCleanup(
        () => logService.deleteLogsByDate({
          startDate: startDate.format('YYYY-MM-DD'),
          endDate: endDate.format('YYYY-MM-DD'),
        }),
        '按日期删除日志失败',
      ),
    });
  }, [appliedFilters.dateRange, runCleanup]);

  const columns: ColumnsType<SystemLogItem> = [
    {
      title: '时间',
      dataIndex: 'createdAt',
      width: 180,
      render: (value: string) => formatTimestamp(value),
    },
    {
      title: '模块',
      dataIndex: 'module',
      width: 150,
      ellipsis: true,
    },
    {
      title: '动作',
      dataIndex: 'action',
      width: 180,
      ellipsis: true,
    },
    {
      title: '操作人',
      dataIndex: 'username',
      width: 140,
      render: (value?: string) => value || '-',
    },
    {
      title: '状态',
      dataIndex: 'status',
      width: 96,
      align: 'center',
      render: (value: SystemLogItem['status']) => (
        <Tag color={statusColorMap[value]}>
          {statusLabelMap[value]}
        </Tag>
      ),
    },
    {
      title: '目标 ID',
      dataIndex: 'targetId',
      width: 110,
      render: (value?: string) => value || '-',
    },
    {
      title: '详情',
      dataIndex: 'details',
      ellipsis: true,
      render: (value?: string) => value || '-',
    },
  ];

  const moduleHintText = buildFilterHintText(
    narrowedModuleOptions.length,
    '当前组合下无可选项，请清空另一项后重试',
    '支持搜索全部候选',
  );
  const actionHintText = buildFilterHintText(
    narrowedActionOptions.length,
    '当前组合下无可选项，请清空另一项后重试',
    '支持搜索全部候选',
  );
  const usernameHintText = buildFilterHintText(
    filterOptions.usernames.length,
    '当前暂无可选操作人',
    '支持搜索全部候选',
  );

  return (
    <div className="logs-page">
      <header className="management-page-heading">
        <h1>系统日志</h1>
        <p>查看系统操作轨迹，按模块、动作、操作人与日期筛选审计记录。</p>
      </header>

      <Collapse items={[{ key: 'summary', label: '结果统计', children: (
      <section className="logs-summary" aria-label="日志概况">
        <div className="logs-summaryMetric refined-summary-stat" data-summary-tone="info">
          <Statistic
            title={<span className="refined-summary-label">总记录数</span>}
            value={total}
            valueRender={(node) => <span className="refined-summary-value">{node}</span>}
          />
        </div>
        <div className="logs-summaryMetric refined-summary-stat" data-summary-tone="neutral">
          <Statistic
            title={<span className="refined-summary-label">当前页日志</span>}
            value={statistics.pageCount}
            valueRender={(node) => <span className="refined-summary-value">{node}</span>}
          />
        </div>
        <div className="logs-summaryMetric logs-summaryMetric--success refined-summary-stat" data-summary-tone="success">
          <Statistic
            title={<span className="refined-summary-label">当前页成功</span>}
            value={statistics.successCount}
          />
        </div>
        <div className="logs-summaryMetric logs-summaryMetric--failure refined-summary-stat" data-summary-tone="danger">
          <Statistic
            title={<span className="refined-summary-label">当前页失败</span>}
            value={statistics.failureCount}
          />
        </div>
      </section>
      ) }]} />



      <section className="logs-register" aria-label="审计日志">
          <Card
            bordered={false}
            className="logs-filterCard"
            title="查询条件"
            extra={(
              <Space wrap>
                <Button
                  type="primary"
                  icon={<SearchOutlined />}
                  onClick={handleSearch}
                >
                  查询
                </Button>
                <Button icon={<ReloadOutlined />} onClick={handleResetFilters}>
                  重置
                </Button>

              </Space>
            )}
          >
            <Collapse ghost items={[{ key: 'cleanup', label: '日志清理', children: <>
      <Alert
        className="logs-retentionNote"
        type="info"
        showIcon
        message="日志保留策略"
        description="建议保留近 90 天日志用于审计追踪。批量删除前请确认已完成备份。"
      />
              <Space wrap>
                <Button
                  danger
                  icon={<DeleteOutlined />}
                  loading={cleanupLoading}
                  onClick={handleDeleteByDate}
                >
                  删除当前日期范围
                </Button>
                <Button
                  danger
                  ghost
                  icon={<DeleteOutlined />}
                  loading={cleanupLoading}
                  onClick={handleDeleteOldLogs}
                >
                  清理 90 天前日志
                </Button>
              </Space>
            </> }]} />
            {hasPendingFilterChanges && (
              <Alert
                className="logs-pendingAlert"
                type="warning"
                showIcon
                message="你有未应用的筛选修改，点击“查询”后刷新日志列表"
              />
            )}

            <div className="logs-page__filters">
              <div className="logs-filterField">
                <div className="logs-filterFieldMeta">
                  <strong>模块</strong>
                  <span>当前可选 {narrowedModuleOptions.length} 项</span>
                </div>
                <Select
                  allowClear
                  showSearch
                  placeholder="筛选模块"
                  aria-label="筛选模块"
                  value={draftFilters.moduleKeyword || undefined}
                  options={narrowedModuleOptions}
                  notFoundContent="当前组合下无可选项，请清空另一项后重试"
                  onChange={handleModuleChange}
                />
                <div className="logs-filterFieldHint">{moduleHintText}</div>
              </div>

              <div className="logs-filterField">
                <div className="logs-filterFieldMeta">
                  <strong>动作</strong>
                  <span>当前可选 {narrowedActionOptions.length} 项</span>
                </div>
                <Select
                  allowClear
                  showSearch
                  placeholder="筛选动作"
                  aria-label="筛选动作"
                  value={draftFilters.actionKeyword || undefined}
                  options={narrowedActionOptions}
                  notFoundContent="当前组合下无可选项，请清空另一项后重试"
                  onChange={handleActionChange}
                />
                <div className="logs-filterFieldHint">{actionHintText}</div>
              </div>

              <div className="logs-filterField">
                <div className="logs-filterFieldMeta">
                  <strong>操作人</strong>
                  <span>当前可选 {filterOptions.usernames.length} 项</span>
                </div>
                <Select
                  allowClear
                  showSearch
                  placeholder="筛选操作人"
                  aria-label="筛选操作人"
                  value={draftFilters.usernameKeyword || undefined}
                  options={filterOptions.usernames.map((value) => ({ label: value, value }))}
                  onChange={(value) => {
                    setDraftFilters((current) => ({
                      ...current,
                      usernameKeyword: value ?? '',
                    }));
                  }}
                />
                <div className="logs-filterFieldHint">{usernameHintText}</div>
              </div>

              <div className="logs-filterField">
                <div className="logs-filterFieldMeta">
                  <strong>日期范围</strong>
                  <span>当前结果条件</span>
                </div>
                <RangePicker
                  aria-label="日志日期范围"
                  value={draftFilters.dateRange}
                  onChange={(value) => {
                    setDraftFilters((current) => ({
                      ...current,
                      dateRange: normalizeRange(value as LogDateRange),
                    }));
                  }}
                />
                <div className="logs-filterFieldHint">默认展示最近 7 天，可按需改为自定义区间。</div>
              </div>
            </div>

            <div className="logs-appliedFilters">
              <span className="logs-appliedFiltersTitle">当前结果条件</span>
              <div className="logs-appliedFilterChips">
                {appliedFilterChips.map((chip) => (
                  <span key={chip} className="logs-appliedFilterChip">{chip}</span>
                ))}
              </div>
            </div>
          </Card>

          <Card bordered={false} className="logs-tableCard" bodyStyle={{ padding: 0 }}>
            <Table<SystemLogItem>
              rowKey="id"
              loading={loading}
              columns={columns}
              dataSource={logs}
              scroll={{ x: 980 }}
              pagination={{
                current: page,
                pageSize,
                total,
                showSizeChanger: true,
                showTotal: (value) => `共 ${value} 条日志`,
                onChange: (nextPage, nextPageSize) => {
                  setPage(nextPage);
                  setPageSize(nextPageSize);
                },
              }}
            />
          </Card>
      </section>
    </div>
  );
};

export default LogsPage;
