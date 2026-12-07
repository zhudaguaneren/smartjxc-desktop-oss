import request from '../utils/request';

export interface PendingTodoItem {
  id: number;
  orderNo: string;
  type: 'delivery';
  typeName: '待送货';
  customerName?: string;
  totalAmount: number;
  createdAt: string;
  updatedAt?: string;
  creatorName?: string;
  deliveryStatus?: string;
  deliveryStatusName?: string;
  totalQty?: number;
  receivedQty?: number;
  deliveredQty?: number;
  pendingQty?: number;
  availableQty?: number;
  progress?: number;
  daysSinceUpdate?: number;
  isOverdue?: boolean;
}

export function getPendingDeliveryAvailableQty(item: PendingTodoItem): number | undefined {
  const { availableQty } = item;
  return typeof availableQty === 'number' && Number.isSafeInteger(availableQty) && availableQty >= 0
    ? availableQty
    : undefined;
}

export interface PendingDeliveryGroup {
  orders: PendingTodoItem[];
  total: number;
  overdueCount: number;
}

export interface PendingApprovalData {
  pendingDeliveries?: PendingDeliveryGroup;
  totalCount: number;
}

export interface PendingApprovalCountData {
  totalCount: number;
}

interface PendingApprovalApiResponse<T> {
  success: boolean;
  data: T;
  message?: string;
}

export const getPendingApprovals = (): Promise<PendingApprovalApiResponse<PendingApprovalData>> => {
  return request.get<
    PendingApprovalApiResponse<PendingApprovalData>,
    PendingApprovalApiResponse<PendingApprovalData>
  >('/pending-approvals');
};

export const getPendingApprovalCount = (): Promise<
  PendingApprovalApiResponse<PendingApprovalCountData>
> => {
  return request.get<
    PendingApprovalApiResponse<PendingApprovalCountData>,
    PendingApprovalApiResponse<PendingApprovalCountData>
  >('/pending-approvals/count');
};
