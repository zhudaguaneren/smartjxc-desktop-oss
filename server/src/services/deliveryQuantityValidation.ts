import type SalesOrder from '../models/SalesOrder';
import type SalesItem from '../models/SalesItem';
import type DeliveryItem from '../models/DeliveryItem';
import { ApiError } from '../utils/errors';

type DeliveryQuantitySalesItem = Pick<
  SalesItem,
  'id' | 'productId' | 'quantity' | 'receivedQty' | 'deliveredQty' | 'snapshot_product_name'
>;

type DeliveryCreationItem = { salesItemId: unknown; quantity: unknown };

export function hasCompletedSalesFulfillment(salesOrder: Pick<SalesOrder, 'status'>): boolean {
  return ['completed', 'partially_returned'].includes(salesOrder.status);
}

/** 还须确认没有旧采购关联，才能按订单量计算普通分批额度。 */
export function isUnlinkedSplitQuantityCandidate(
  order: Pick<
    SalesOrder,
    'orderType' | 'comprehensiveOrderId' | 'status' | 'needSplitDelivery' | 'deliveryStatus'
  >,
  items: readonly Pick<SalesItem, 'receivedQty'>[],
): boolean {
  return (
    order.orderType === 'standard' &&
    order.comprehensiveOrderId == null &&
    order.status === 'in_progress' &&
    order.needSplitDelivery &&
    (order.deliveryStatus === 'pending' || order.deliveryStatus === 'partial') &&
    items.every((item) => item.receivedQty === 0)
  );
}

export function getDeliveryQuantityLimit(
  item: Pick<SalesItem, 'quantity' | 'receivedQty' | 'deliveredQty'>,
  useOrderedQuantity: boolean,
): number {
  return (useOrderedQuantity ? item.quantity : item.receivedQty) - item.deliveredQty;
}

export function sumPendingDeliveryQuantities(
  pendingItems: readonly Pick<DeliveryItem, 'salesItemId' | 'quantity'>[],
): Map<number, number> {
  const reserved = new Map<number, number>();
  for (const item of pendingItems) {
    const salesItemId = Number(item.salesItemId);
    reserved.set(salesItemId, (reserved.get(salesItemId) ?? 0) + Number(item.quantity ?? 0));
  }
  return reserved;
}

// 在原有待送预占上逐条累计本次请求，保留同源明细的校验顺序。
export function reserveDeliveryCreationQuantities(
  items: DeliveryCreationItem[],
  salesItems: DeliveryQuantitySalesItem[],
  useOrderedQuantity: boolean,
  reservedQtyBySalesItemId: Map<number, number>,
): void {
  for (const item of items) {
    if (
      !item ||
      !['number', 'string'].includes(typeof item.quantity) ||
      !Number.isSafeInteger(Number(item.quantity)) ||
      Number(item.quantity) <= 0
    ) {
      throw new ApiError(400, '送货数量必须为正整数');
    }
    const quantity = Number(item.quantity);
    const salesItem = salesItems.find(
      (salesItemCandidate) => salesItemCandidate.id === item.salesItemId,
    );
    if (!salesItem) {
      throw new ApiError(400, `销售明细 ${item.salesItemId} 不存在`);
    }

    // 普通分批和已完成的订单按订单余量；仍走过渡关联流程的订单按到货余量。
    const baseAvailableQty = getDeliveryQuantityLimit(salesItem, useOrderedQuantity);
    const reservedQty = reservedQtyBySalesItemId.get(salesItem.id) || 0;
    const availableQty = Math.max(0, baseAvailableQty - reservedQty);
    if (quantity > availableQty) {
      throw new ApiError(
        400,
        `商品"${salesItem.snapshot_product_name}"送货数量(${item.quantity})超过可送货数量(${availableQty})`,
      );
    }

    // 同一请求允许多条同源明细，但必须累计扣减本次占用。
    reservedQtyBySalesItemId.set(salesItem.id, reservedQty + quantity);
  }
}

// 只校验已锁定明细的数量；商品锁与库存、成本写入仍由路由依次执行。
export function validateDeliveryConfirmationQuantities(
  deliveryItems: Pick<
    DeliveryItem,
    'salesItemId' | 'productId' | 'quantity' | 'snapshot_product_name'
  >[],
  salesItems: DeliveryQuantitySalesItem[],
  salesOrder: Pick<SalesOrder, 'status'>,
  unlinkedSplitFulfillment = false,
): void {
  const useOrderedQuantity = unlinkedSplitFulfillment || hasCompletedSalesFulfillment(salesOrder);
  const remainingDeliverableQtyBySalesItemId = new Map(
    salesItems.map((item) => [item.id, getDeliveryQuantityLimit(item, useOrderedQuantity)]),
  );

  for (const deliveryItem of deliveryItems) {
    const salesItem = salesItems.find(
      (salesItemCandidate) => salesItemCandidate.id === deliveryItem.salesItemId,
    );
    if (!salesItem) {
      throw new ApiError(400, `关联销售明细 ${deliveryItem.salesItemId} 不存在`);
    }

    if (salesItem.productId !== deliveryItem.productId) {
      throw new ApiError(400, '送货商品与关联销售明细不一致');
    }
    if (!Number.isSafeInteger(deliveryItem.quantity) || deliveryItem.quantity <= 0) {
      throw new ApiError(400, '送货数量必须为正整数');
    }

    const remainingDeliverableQty = remainingDeliverableQtyBySalesItemId.get(salesItem.id)!;
    if (deliveryItem.quantity > remainingDeliverableQty) {
      throw new ApiError(
        400,
        `商品"${deliveryItem.snapshot_product_name || salesItem.snapshot_product_name}"送货数量(${deliveryItem.quantity})超过当前剩余可送数量(${remainingDeliverableQty})`,
      );
    }
    remainingDeliverableQtyBySalesItemId.set(
      salesItem.id,
      remainingDeliverableQty - deliveryItem.quantity,
    );
  }
}
