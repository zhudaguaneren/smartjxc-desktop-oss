import React from "react";
import {
  Alert,
  Button,
  Descriptions,
  Drawer,
  Input,
  InputNumber,
  Popconfirm,
  Space,
  Table,
  Typography,
} from "antd";
import type { ColumnsType } from "antd/es/table";
import type {
  StocktakeDto,
  StocktakeItemDto,
} from "@shared/contracts/stocktake";
import type { StocktakeAction } from "../../services/stocktakes";
import {
  amount,
  difference,
  formatTime,
  statusTag,
} from "./stocktakePresentation";

export interface ConflictDraft {
  items: StocktakeItemDto[];
  remark: string;
  canRestore: boolean;
  latestLoaded: boolean;
  snapshotChanged: boolean;
}

interface StocktakeDetailDrawerProps {
  detail: StocktakeDto | null;
  items: StocktakeItemDto[];
  remark: string;
  busy: boolean;
  detailError: string;
  conflict: ConflictDraft | null;
  canCount: boolean;
  canApprove: boolean;
  editable: boolean;
  complete: boolean;
  closeDetail: () => void;
  runAction: (
    action: StocktakeAction | "save",
    reason?: string,
  ) => Promise<unknown>;
  updateItem: (id: number, patch: Partial<StocktakeItemDto>) => void;
  onReasonRequested: (action: "reject" | "cancel") => void;
  onAdoptLatest: () => void;
  onRetryConflict: () => void;
  onRestoreDraft: () => void;
  onRemarkChange: (remark: string) => void;
}

export default function StocktakeDetailDrawer({
  detail,
  items,
  remark,
  busy,
  detailError,
  conflict,
  canCount,
  canApprove,
  editable,
  complete,
  closeDetail,
  runAction,
  updateItem,
  onReasonRequested,
  onAdoptLatest,
  onRetryConflict,
  onRestoreDraft,
  onRemarkChange,
}: StocktakeDetailDrawerProps) {
  const detailColumns: ColumnsType<StocktakeItemDto> = [
    {
      title: "商品",
      key: "product",
      width: 180,
      fixed: "left",
      render: (_, item) => (
        <>
          <div>{item.productName}</div>
          <Typography.Text type="secondary">
            {item.productCode} · {item.unit || "—"}
          </Typography.Text>
        </>
      ),
    },
    { title: "账面快照", dataIndex: "bookQty", width: 100, align: "right" },
    {
      title: "实盘数量",
      width: 140,
      render: (_, item) =>
        detail?.status === "draft" && canCount ? (
          <InputNumber
            aria-label={`${item.productName}实盘数量`}
            value={item.countedQty}
            min={0}
            max={2147483647}
            precision={0}
            disabled={!editable}
            style={{ width: "100%" }}
            placeholder="未盘点"
            onChange={(value) => updateItem(item.id, { countedQty: value })}
          />
        ) : item.countedQty !== null ? (
          item.countedQty
        ) : (
          <Typography.Text type="secondary">未盘点</Typography.Text>
        ),
    },
    {
      title: "盘盈 / 盘亏",
      width: 110,
      align: "right",
      render: (_, item) => {
        const value = difference(item);
        return value === null ? (
          "—"
        ) : (
          <Typography.Text
            type={
              value.isNegative()
                ? "danger"
                : value.isPositive()
                  ? "success"
                  : undefined
            }
          >
            {value.isPositive() ? "+" : ""}
            {value.toString()}
          </Typography.Text>
        );
      },
    },
    {
      title: "差异原因",
      width: 220,
      render: (_, item) =>
        detail?.status === "draft" && canCount ? (
          <Input
            aria-label={`${item.productName}差异原因`}
            value={item.reason || ""}
            maxLength={500}
            disabled={!editable}
            placeholder="有差异时必填"
            onChange={(event) =>
              updateItem(item.id, { reason: event.target.value })
            }
          />
        ) : (
          item.reason || "—"
        ),
    },
    {
      title: "差异成本金额",
      width: 125,
      align: "right",
      render: (_, item) => amount(item, detail?.status),
    },
    {
      title: "录入时间",
      dataIndex: "countedAt",
      width: 175,
      render: formatTime,
    },
    ...(detail?.status === "confirmed"
      ? [
          { title: "入账前库存", dataIndex: "appliedBeforeQty", width: 110 },
          { title: "入账后库存", dataIndex: "appliedAfterQty", width: 110 },
        ]
      : []),
  ];
  return (
    <Drawer
      title={`盘点单详情${detail ? ` · ${detail.orderNo}` : ""}`}
      open={detail !== null}
      onClose={closeDetail}
      width="min(1240px, 100vw)"
      maskClosable={!busy}
      closable={!busy}
      keyboard={!busy}
      destroyOnHidden
      footer={
        detail && (
          <Space wrap>
            {detail.status === "draft" && canCount && (
              <>
                <Button
                  disabled={busy || Boolean(conflict)}
                  loading={busy}
                  onClick={() => void runAction("save")}
                >
                  保存草稿
                </Button>
                <Button
                  type="primary"
                  disabled={busy || Boolean(conflict) || !complete}
                  onClick={() => void runAction("submit")}
                >
                  提交审核
                </Button>
                <Popconfirm
                  title="重新获取账面快照？"
                  description="所有已录入实盘数量和差异原因都会清空，请重新盘点。"
                  okText="重取快照并清空"
                  cancelText="取消"
                  onConfirm={() => runAction("refresh")}
                >
                  <Button
                    disabled={
                      busy ||
                      Boolean(
                        conflict &&
                        !(conflict.snapshotChanged && conflict.latestLoaded),
                      )
                    }
                  >
                    重取快照
                  </Button>
                </Popconfirm>
              </>
            )}
            {detail.status === "pending" && canApprove && (
              <>
                <Popconfirm
                  title="确认盘点并调整库存？"
                  description="仅将盘盈盘亏差额计入当前库存，正常出入库记录会保留。确认后不可重复入账。"
                  okText="确认入账"
                  cancelText="取消"
                  onConfirm={() => runAction("confirm")}
                >
                  <Button
                    type="primary"
                    disabled={busy || Boolean(conflict)}
                    loading={busy}
                  >
                    审核确认
                  </Button>
                </Popconfirm>
                <Button
                  disabled={busy || Boolean(conflict)}
                  onClick={() => {
                    onReasonRequested("reject");
                  }}
                >
                  驳回复盘
                </Button>
              </>
            )}
            {(detail.status === "draft" || detail.status === "pending") &&
              canCount && (
                <Button
                  danger
                  disabled={busy || Boolean(conflict)}
                  onClick={() => {
                    onReasonRequested("cancel");
                  }}
                >
                  作废盘点
                </Button>
              )}
            <Button disabled={busy} onClick={closeDetail}>
              关闭
            </Button>
          </Space>
        )
      }
    >
      {detail && (
        <Space direction="vertical" size={16} style={{ width: "100%" }}>
          {detailError && <Alert type="error" showIcon message={detailError} />}
          {conflict && (
            <Alert
              type="warning"
              showIcon
              message="单据发生变化，本次未保存录入已保留，请先核对最新记录。"
              description={
                <>
                  <p>
                    {conflict.snapshotChanged
                      ? "录入前库存已经变化，必须重取快照并重新实盘；本次录入仅供参考。"
                      : conflict.canRestore
                        ? "下方展示服务器最新记录，恢复本次录入会替换这些录入值，请核对后再保存。"
                        : "状态或账面快照可能已变化，请采用最新记录重新盘点，本次录入仅供参考。"}
                  </p>
                  <details>
                    <summary>查看未保存录入</summary>
                    {conflict.items.map((item) => (
                      <p key={item.id}>
                        {item.productName}：
                        {item.countedQty !== null ? item.countedQty : "未盘点"}
                        ；{item.reason || "无原因"}
                      </p>
                    ))}
                    <p>备注：{conflict.remark || "无"}</p>
                  </details>
                  <Space wrap style={{ marginTop: 8 }}>
                    {!conflict.snapshotChanged && (
                      <Button
                        disabled={!conflict.latestLoaded}
                        onClick={() => {
                          onAdoptLatest();
                        }}
                      >
                        采用服务器最新记录
                      </Button>
                    )}
                    {!conflict.latestLoaded && (
                      <Button onClick={() => onRetryConflict()}>
                        重新读取详情
                      </Button>
                    )}
                    {conflict.canRestore && (
                      <Button
                        onClick={() => {
                          onRestoreDraft();
                        }}
                      >
                        恢复本次录入
                      </Button>
                    )}
                  </Space>
                </>
              }
            />
          )}
          <Descriptions bordered size="small" column={{ xs: 1, sm: 2 }}>
            <Descriptions.Item label="盘点主题">
              {detail.title}
            </Descriptions.Item>
            <Descriptions.Item label="状态">
              {statusTag(detail.status)}
            </Descriptions.Item>
            <Descriptions.Item label="创建时间">
              {formatTime(detail.createdAt)}
            </Descriptions.Item>
            <Descriptions.Item label="提交时间">
              {formatTime(detail.submittedAt)}
            </Descriptions.Item>
            <Descriptions.Item label="确认时间">
              {formatTime(detail.approvedAt)}
            </Descriptions.Item>
            <Descriptions.Item label="复核 / 作废说明">
              {detail.reviewRemark || "—"}
            </Descriptions.Item>
          </Descriptions>
          <Alert
            type="info"
            showIcon
            message={
              detail.status === "draft"
                ? "所有商品均需填写实盘数量（0 表示库存为零），盘盈盘亏必须填写原因。保存草稿后会记录实盘时间。"
                : "提交和保存均不调整库存；复核通过后，以差异数量调整确认时的当前库存。"
            }
          />
          <Table
            rowKey="id"
            size="small"
            dataSource={items}
            columns={detailColumns}
            pagination={{
              defaultPageSize: 50,
              showSizeChanger: true,
              pageSizeOptions: [20, 50, 100],
              showTotal: (count) => `共 ${count} 项盘点商品`,
            }}
            scroll={{ x: detail.status === "confirmed" ? 1300 : 1100 }}
          />
          <div>
            <Typography.Text strong>盘点说明</Typography.Text>
            {detail.status === "draft" && canCount ? (
              <Input.TextArea
                aria-label="盘点说明"
                style={{ marginTop: 8 }}
                rows={3}
                maxLength={1000}
                value={remark}
                disabled={!editable}
                onChange={(event) => {
                  onRemarkChange(event.target.value);
                }}
              />
            ) : (
              <p>{detail.remark || "—"}</p>
            )}
          </div>
        </Space>
      )}
    </Drawer>
  );
}
