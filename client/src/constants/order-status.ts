// 订单状态统一配置
// 此文件集中管理所有订单状态的显示文本和颜色

export interface StatusConfig {
  text: string;
  color: string;
}

// 销售订单状态
export const SALES_ORDER_STATUS_CONFIG: Record<string, StatusConfig> = {
  draft: { text: '草稿', color: 'default' },
  in_progress: { text: '进行中', color: 'cyan' },
  completed: { text: '已完成', color: 'success' },
  partially_returned: { text: '部分退货', color: 'warning' },
  fully_returned: { text: '全部退货', color: 'error' },
  cancelled: { text: '已取消', color: 'error' },
};

// 送货状态
export const DELIVERY_STATUS_CONFIG: Record<string, StatusConfig> = {
  pending: { text: '待送货', color: 'default' },
  partial: { text: '部分送货', color: 'warning' },
  completed: { text: '送货完成', color: 'success' },
};

// 采购订单状态
export const PURCHASE_ORDER_STATUS_CONFIG: Record<string, StatusConfig> = {
  draft: { text: '草稿', color: 'default' },
  completed: { text: '已完成', color: 'success' },
  partially_returned: { text: '部分退货', color: 'warning' },
  fully_returned: { text: '全部退货', color: 'error' },
  cancelled: { text: '已取消', color: 'error' },
};

// 送货订单状态
export const DELIVERY_ORDER_STATUS_CONFIG: Record<string, StatusConfig> = {
  pending: { text: '待送货', color: 'processing' },
  delivered: { text: '已送达', color: 'success' },
  cancelled: { text: '已取消', color: 'error' },
};

// 报价单状态
export const QUOTE_STATUS_CONFIG: Record<string, StatusConfig> = {
  draft: { text: '草稿', color: 'default' },
  sent: { text: '已发送', color: 'processing' },
  accepted: { text: '已接受', color: 'success' },
  rejected: { text: '已拒绝', color: 'error' },
  expired: { text: '已过期', color: 'warning' },
  cancelled: { text: '已作废', color: 'error' },
  converted: { text: '已转单', color: 'cyan' },
};

// 库存调整单状态
export const STOCK_ADJUST_STATUS_CONFIG: Record<string, StatusConfig> = {
  draft: { text: '草稿', color: 'default' },
  confirmed: { text: '已确认', color: 'success' },
  cancelled: { text: '已取消', color: 'error' },
};

// 库存调整类型
export const STOCK_ADJUST_TYPE_CONFIG: Record<string, StatusConfig> = {
  profit: { text: '盘盈', color: 'success' },
  loss: { text: '盘亏', color: 'warning' },
  damage: { text: '报损', color: 'error' },
};
