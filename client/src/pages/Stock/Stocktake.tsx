import React, { useCallback, useEffect, useRef, useState } from "react";
import { Alert, App, Button, Form, Input, Modal, Select, Space } from "antd";
import type { ColumnsType } from "antd/es/table";
import {
  PlusOutlined,
  ReloadOutlined,
  SearchOutlined,
} from "@ant-design/icons";
import Decimal from "decimal.js";
import {
  STOCKTAKE_STATUSES,
  STOCKTAKE_STATUS_LABELS,
  MAX_STOCKTAKE_ITEMS,
} from "@shared/contracts/stocktake";
import type {
  CreateStocktakeInput,
  StocktakeDto,
  StocktakeItemDto,
  StocktakeStatus,
} from "@shared/contracts/stocktake";
import { ManagementTable } from "../../components/Workspace/ManagementWorkspace";
import { stocktakeService } from "../../services/stocktakes";
import type { StocktakeAction } from "../../services/stocktakes";
import StocktakeDetailDrawer, {
  type ConflictDraft,
} from "./StocktakeDetailDrawer";
import { difference, formatTime, statusTag } from "./stocktakePresentation";
import StocktakeProductPicker from "./StocktakeProductPicker";
import { unwrapApiResponse } from "../../services/api";
import { useUserStore } from "../../stores/userStore";

const errorText = (error: unknown) =>
  error instanceof Error ? error.message : "操作失败，请重试";
const isConflict = (error: unknown) =>
  typeof error === "object" &&
  error !== null &&
  "response" in error &&
  (error as { response?: { status?: number } }).response?.status === 409;

export default function Stocktake({ initialId }: { initialId?: number } = {}) {
  const { message, modal } = App.useApp();
  const hasPermission = useUserStore((state) => state.hasPermission);
  const canCount = hasPermission("stock:count");
  const canApprove = hasPermission("stock:count:approve");
  const [rows, setRows] = useState<StocktakeDto[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [keyword, setKeyword] = useState("");
  const [query, setQuery] = useState<{
    page: number;
    pageSize: number;
    keyword?: string;
    status?: StocktakeStatus;
  }>({ page: 1, pageSize: 20 });
  const [listError, setListError] = useState("");
  const [detail, setDetail] = useState<StocktakeDto | null>(null);
  const [items, setItems] = useState<StocktakeItemDto[]>([]);
  const [remark, setRemark] = useState("");
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState("");
  const [conflict, setConflict] = useState<ConflictDraft | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [selectionBusy, setSelectionBusy] = useState(false);
  const selectionBusyRef = useRef(false);
  const handleSelectionBusy = useCallback((pending: boolean) => {
    selectionBusyRef.current = pending;
    setSelectionBusy(pending);
  }, []);
  const [reasonAction, setReasonAction] = useState<"reject" | "cancel" | null>(
    null,
  );
  const [createForm] = Form.useForm<CreateStocktakeInput>();
  const [reasonForm] = Form.useForm<{ reason: string }>();
  const operationLock = useRef(false);
  const listSequence = useRef(0);
  const detailSequence = useRef(0);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      listSequence.current += 1;
      detailSequence.current += 1;
    };
  }, []);

  const loadList = useCallback(async () => {
    const sequence = ++listSequence.current;
    setLoading(true);
    setListError("");
    try {
      const data = unwrapApiResponse(
        await stocktakeService.list(query),
        "获取盘点列表失败",
      );
      if (sequence !== listSequence.current) return;
      setRows(data.items);
      setTotal(data.total);
    } catch (error) {
      if (sequence === listSequence.current) setListError(errorText(error));
    } finally {
      if (sequence === listSequence.current) setLoading(false);
    }
  }, [query]);
  useEffect(() => {
    void loadList();
  }, [loadList]);

  const applyDetail = useCallback((data: StocktakeDto) => {
    setDetail(data);
    setItems(data.items || []);
    setRemark(data.remark || "");
    setDirty(false);
  }, []);
  const openDetail = useCallback(
    async (id: number) => {
      if (operationLock.current) return;
      const sequence = ++detailSequence.current;
      setDetailLoading(true);
      setDetailError("");
      setConflict(null);
      try {
        const data = unwrapApiResponse(
          await stocktakeService.detail(id),
          "获取盘点详情失败",
        );
        if (sequence === detailSequence.current) applyDetail(data);
      } catch (error) {
        if (sequence === detailSequence.current) setListError(errorText(error));
      } finally {
        if (sequence === detailSequence.current) setDetailLoading(false);
      }
    },
    [applyDetail],
  );
  useEffect(() => {
    if (
      initialId !== undefined &&
      Number.isSafeInteger(initialId) &&
      initialId > 0
    )
      void openDetail(initialId);
  }, [initialId, openDetail]);
  const editable = detail?.status === "draft" && canCount && !busy && !conflict;
  const complete =
    items.length > 0 &&
    items.every(
      (item) =>
        item.countedQty !== null &&
        (difference(item)!.isZero() || Boolean(item.reason?.trim())),
    );
  const updateItem = (id: number, patch: Partial<StocktakeItemDto>) => {
    setItems((current) =>
      current.map((item) => (item.id === id ? { ...item, ...patch } : item)),
    );
    setDirty(true);
  };
  const recoverConflict = async (
    error: unknown,
    localItems: StocktakeItemDto[],
    localRemark: string,
  ) => {
    setDetailError(errorText(error));
    if (!isConflict(error) || !detail) return;
    const snapshotChanged =
      (error as { response?: { data?: { code?: string } } }).response?.data
        ?.code === "STOCKTAKE_SNAPSHOT_CHANGED";
    // 先锁住本地录入，刷新失败也不能沿用旧版本继续写入。
    setConflict({
      items: localItems,
      remark: localRemark,
      canRestore: false,
      latestLoaded: false,
      snapshotChanged,
    });
    try {
      const latest = unwrapApiResponse(
        await stocktakeService.detail(detail.id),
        "刷新盘点详情失败",
      );
      if (!mounted.current) return;
      const canRestore =
        !snapshotChanged &&
        latest.status === "draft" &&
        localItems.length === latest.items?.length &&
        localItems.every((item) =>
          latest.items?.some(
            (next) =>
              next.productId === item.productId &&
              next.snapshotLogId === item.snapshotLogId &&
              Number(next.bookQty) === Number(item.bookQty),
          ),
        );
      applyDetail(latest);
      setConflict({
        items: localItems,
        remark: localRemark,
        canRestore,
        latestLoaded: true,
        snapshotChanged,
      });
      void loadList();
    } catch (refreshError) {
      if (mounted.current)
        setDetailError(`${errorText(error)}；${errorText(refreshError)}`);
    }
  };
  const saveDraft = async () =>
    unwrapApiResponse(
      await stocktakeService.save(detail!.id, {
        version: detail!.version,
        remark: remark.trim(),
        items: items.map((item) => ({
          productId: item.productId,
          countedQty: item.countedQty,
          reason: item.reason?.trim() || "",
        })),
      }),
      "保存盘点失败",
    );
  const runAction = async (
    action: StocktakeAction | "save",
    reason?: string,
  ) => {
    if (
      !detail ||
      operationLock.current ||
      (conflict &&
        !(
          action === "refresh" &&
          conflict.snapshotChanged &&
          conflict.latestLoaded
        ))
    )
      return;
    if (action === "submit" && !complete) return;
    operationLock.current = true;
    setBusy(true);
    setDetailError("");
    try {
      let latest = detail;
      if (action === "save" || action === "submit") {
        latest = await saveDraft();
        if (!mounted.current) return;
        applyDetail(latest);
      }
      // 提交时先保存录入，使用服务端新版本，避免自行猜测版本号。
      if (action !== "save")
        latest = unwrapApiResponse(
          await stocktakeService.act(latest.id, action, {
            version: latest.version,
            reason,
          }),
          "盘点操作失败",
        );
      if (!mounted.current) return;
      applyDetail(latest);
      setConflict(null);
      setReasonAction(null);
      message.success(action === "save" ? "盘点草稿已保存" : "盘点单已更新");
      void loadList();
    } catch (error) {
      if (mounted.current) await recoverConflict(error, items, remark);
    } finally {
      operationLock.current = false;
      if (mounted.current) setBusy(false);
    }
  };
  const create = async () => {
    if (operationLock.current || selectionBusyRef.current) return;
    operationLock.current = true;
    setBusy(true);
    try {
      const values = await createForm.validateFields();
      const data = unwrapApiResponse(
        await stocktakeService.create({
          ...values,
          title: values.title.trim(),
          remark: values.remark?.trim(),
        }),
        "创建盘点失败",
      );
      if (!mounted.current) return;
      setCreateOpen(false);
      setConflict(null);
      setDetailError("");
      applyDetail(data);
      void loadList();
      message.success("盘点任务已创建，请开始实盘录入");
    } catch (error) {
      if (error instanceof Error && mounted.current)
        message.error(errorText(error));
    } finally {
      operationLock.current = false;
      if (mounted.current) setBusy(false);
    }
  };
  const closeDetail = () => {
    if (operationLock.current) return;
    const close = () => {
      detailSequence.current += 1;
      setDetail(null);
      setConflict(null);
      setDirty(false);
    };
    if (dirty || conflict)
      modal.confirm({
        title: "关闭盘点详情？",
        content: "未保存的实盘录入将丢失，已保存的草稿会保留。",
        okText: "放弃录入并关闭",
        cancelText: "继续录入",
        onOk: close,
      });
    else close();
  };
  const columns: ColumnsType<StocktakeDto> = [
    {
      title: "盘点单号",
      dataIndex: "orderNo",
      width: 190,
      render: (value: string, row) => (
        <Button
          type="link"
          style={{ padding: 0 }}
          disabled={busy || detailLoading}
          onClick={() => void openDetail(row.id)}
        >
          {value}
        </Button>
      ),
    },
    { title: "盘点主题", dataIndex: "title", width: 200, ellipsis: true },
    { title: "状态", dataIndex: "status", width: 100, render: statusTag },
    {
      title: "入账差异数量",
      dataIndex: "totalDifferenceQty",
      width: 110,
      align: "right",
      render: (value: number, row) =>
        row.status === "confirmed" ? value : "—",
    },
    {
      title: "入账差异金额",
      dataIndex: "totalDifferenceAmount",
      width: 130,
      align: "right",
      render: (value: string, row) =>
        row.status === "confirmed"
          ? new Decimal(value).toFixed(2)
          : "确认时计算",
    },
    {
      title: "创建时间",
      dataIndex: "createdAt",
      width: 175,
      render: formatTime,
    },
    {
      title: "备注",
      dataIndex: "remark",
      ellipsis: true,
      render: (value: string | null) => value || "—",
    },
  ];

  return (
    <Space direction="vertical" size={16} className="management-workspace stocktake-workspace" style={{ width: "100%" }}>
      <header className="management-page-heading">
        <h1>库存盘点</h1>
        <p>创建盘点任务、录入实盘数量，并跟进差异复核与审核。</p>
      </header>
      <Alert
        type="info"
        showIcon
        className="stocktake-process-note"
        message="先建任务并保存账面快照，再录入实盘、复核差异；审核确认后才调整库存。"
        description="录入前若库存已发生变化，请重取快照并重新盘点。实盘保存后的正常出入库会保留，审核仅按盘盈盘亏差额调整。"
      />
      <section className="management-filter-panel" aria-label="盘点筛选与操作">
        <Space wrap className="stocktake-toolbar" style={{ width: "100%", justifyContent: "space-between" }}>
          <Space wrap>
            <Input
              className="stocktake-keyword"
              aria-label="搜索盘点单"
              placeholder="搜索单号或盘点主题"
              prefix={<SearchOutlined />}
              allowClear
              value={keyword}
              onChange={(event) => setKeyword(event.target.value)}
              onPressEnter={() =>
                setQuery((current) => ({
                  ...current,
                  page: 1,
                  keyword: keyword.trim(),
                }))
              }
              style={{ width: 240 }}
            />
            <Select
              aria-label="盘点状态"
              placeholder="全部状态"
              allowClear
              value={query.status}
              options={STOCKTAKE_STATUSES.map((value) => ({
                value,
                label: STOCKTAKE_STATUS_LABELS[value],
              }))}
              onChange={(status) =>
                setQuery((current) => ({ ...current, page: 1, status }))
              }
              style={{ width: 130 }}
            />
            <Button
              icon={<SearchOutlined />}
              onClick={() =>
                setQuery((current) => ({
                  ...current,
                  page: 1,
                  keyword: keyword.trim(),
                }))
              }
            >
              搜索
            </Button>
            <Button
              icon={<ReloadOutlined />}
              loading={loading}
              onClick={() => void loadList()}
            >
              刷新列表
            </Button>
          </Space>
          {canCount && (
            <Button
              type="primary"
              icon={<PlusOutlined />}
              disabled={busy}
              onClick={() => {
                createForm.resetFields();
                handleSelectionBusy(false);
                setCreateOpen(true);
              }}
            >
              新建盘点
            </Button>
          )}
        </Space>
      </section>
      {listError && <Alert type="error" showIcon message={listError} />}
      <ManagementTable
        heading="盘点任务"
        count={total}
        rowKey="id"
        columns={columns}
        dataSource={rows}
        loading={loading || detailLoading}
        scroll={{ x: 1150 }}
        pagination={{
          current: query.page,
          pageSize: query.pageSize,
          total,
          showSizeChanger: true,
          showTotal: (count) => `共 ${count} 条`,
          onChange: (page, pageSize) =>
            setQuery((current) => ({ ...current, page, pageSize })),
        }}
      />
      <Modal
        title="新建正式库存盘点"
        width={1024}
        open={createOpen}
        onOk={() => void create()}
        onCancel={() => {
          if (!busy) setCreateOpen(false);
        }}
        confirmLoading={busy}
        okButtonProps={{ disabled: selectionBusy }}
        cancelButtonProps={{ disabled: busy }}
        maskClosable={!busy}
        closable={!busy}
        okText="创建盘点任务"
        cancelText="取消"
        destroyOnHidden
      >
        <Form form={createForm} layout="vertical" preserve={false}>
          <Form.Item
            name="title"
            label="盘点主题"
            rules={[
              { required: true, whitespace: true, message: "请填写盘点主题" },
            ]}
          >
            <Input
              maxLength={100}
              placeholder="例如：九月仓库月末盘点"
              disabled={busy}
            />
          </Form.Item>
          <Form.Item
            name="productIds"
            label="盘点商品"
            rules={[
              {
                required: true,
                type: "array",
                min: 1,
                message: "请至少选择一个商品",
              },
              {
                type: "array",
                max: MAX_STOCKTAKE_ITEMS,
                message: `单次最多选择 ${MAX_STOCKTAKE_ITEMS} 项商品`,
              },
            ]}
            extra="保存任务时按所选商品的当前库存建立快照；实盘数量默认为未填写。"
          >
            <StocktakeProductPicker
              active={createOpen}
              disabled={busy}
              onBusyChange={handleSelectionBusy}
            />
          </Form.Item>
          <Form.Item name="remark" label="盘点说明">
            <Input.TextArea rows={3} maxLength={1000} disabled={busy} />
          </Form.Item>
        </Form>
      </Modal>
      <StocktakeDetailDrawer
        detail={detail}
        items={items}
        remark={remark}
        busy={busy}
        detailError={detailError}
        conflict={conflict}
        canCount={canCount}
        canApprove={canApprove}
        editable={Boolean(editable)}
        complete={complete}
        closeDetail={closeDetail}
        runAction={runAction}
        updateItem={updateItem}
        onReasonRequested={(action) => {
          reasonForm.resetFields();
          setReasonAction(action);
        }}
        onAdoptLatest={() => {
          setConflict(null);
          setDetailError("");
        }}
        onRetryConflict={() => {
          if (!conflict) return;
          void recoverConflict(
            Object.assign(new Error(detailError), {
              response: {
                status: 409,
                data: {
                  code: conflict.snapshotChanged
                    ? "STOCKTAKE_SNAPSHOT_CHANGED"
                    : "STOCKTAKE_VERSION_CONFLICT",
                },
              },
            }),
            conflict.items,
            conflict.remark,
          );
        }}
        onRestoreDraft={() => {
          if (!conflict) return;
          setItems(conflict.items);
          setRemark(conflict.remark);
          setConflict(null);
          setDetailError("");
          setDirty(true);
        }}
        onRemarkChange={(value) => {
          setRemark(value);
          setDirty(true);
        }}
      />
      <Modal
        title={reasonAction === "reject" ? "驳回盘点" : "作废盘点"}
        open={reasonAction !== null}
        onCancel={() => {
          if (!busy) setReasonAction(null);
        }}
        okText={reasonAction === "reject" ? "确认驳回" : "确认作废"}
        cancelText="取消"
        confirmLoading={busy}
        closable={!busy}
        maskClosable={!busy}
        cancelButtonProps={{ disabled: busy }}
        onOk={async () => {
          try {
            const values = await reasonForm.validateFields();
            if (reasonAction)
              await runAction(reasonAction, values.reason.trim());
          } catch {
            /* 表单在输入框内显示必填错误。 */
          }
        }}
        destroyOnHidden
      >
        <Form form={reasonForm} layout="vertical" preserve={false}>
          <Form.Item
            name="reason"
            label="处理原因"
            rules={[
              { required: true, whitespace: true, message: "请填写原因" },
            ]}
          >
            <Input.TextArea rows={3} maxLength={500} disabled={busy} />
          </Form.Item>
        </Form>
      </Modal>
    </Space>
  );
}
