"use strict";

const Decimal = require("decimal.js");

// 数量乘金额及退货比例分配需要保留大额中间值的分币精度。
const CostDecimal = Decimal.clone({
  precision: 40,
  rounding: Decimal.ROUND_HALF_UP,
});

const toPositiveNumber = (value) => {
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric > 0 ? numeric : null;
};

const isPositiveId = (value) =>
  Number.isSafeInteger(Number(value)) && Number(value) > 0;

const orderProductKey = (orderId, productId) => `${orderId}:${productId}`;

// 有明细 ID 时必须逐行核算；仅供唯一商品行的历史输入兼容订单/商品键。
const buildSalesItemCostKey = (salesOrderId, item) =>
  isPositiveId(item.id)
    ? `${salesOrderId}:item:${Number(item.id)}`
    : orderProductKey(salesOrderId, Number(item.productId));

class SalesFallbackCostMap extends Map {
  originalCostAmounts = new Map();
}

const confirmedOutboundAmount = (item) => {
  const quantity = toPositiveNumber(item.quantity);
  const amount = item.outboundCostAmount;
  if (
    quantity === null ||
    Number(item.outboundCostQuantity) !== quantity ||
    amount === null ||
    amount === undefined ||
    String(amount).trim() === ""
  )
    return null;
  try {
    const decimal = new CostDecimal(amount);
    return decimal.isFinite() && decimal.gte(0) ? decimal.toFixed(2) : null;
  } catch {
    return null;
  }
};

// 缺少出库快照时，仅用可唯一定位且完整覆盖原销售数量的关联采购归集成本。
const prepareLinkedSalesFallbackCostLookup = (orders) => {
  const salesItemsByOrderProduct = new Map();
  const fallbackItems = new Map();
  const fallbackOrderIds = new Set();
  const fallbackProductIds = new Set();

  for (const order of orders) {
    if (order.orderType === "advance_settlement" || !isPositiveId(order.id))
      continue;
    const orderId = Number(order.id);
    for (const item of Array.isArray(order.items) ? order.items : []) {
      if (!isPositiveId(item.productId)) continue;
      const productId = Number(item.productId);
      const groupKey = orderProductKey(orderId, productId);
      const group = salesItemsByOrderProduct.get(groupKey) || [];
      group.push(item);
      salesItemsByOrderProduct.set(groupKey, group);
      const quantity = toPositiveNumber(item.quantity);
      if (
        quantity === null ||
        quantity - Number(item.returnedQty || 0) <= 0 ||
        confirmedOutboundAmount(item) !== null ||
        (!order.needSplitDelivery &&
          toPositiveNumber(item.snapshot_cost_price) !== null)
      )
        continue;
      fallbackOrderIds.add(orderId);
      fallbackProductIds.add(productId);
      fallbackItems.set(buildSalesItemCostKey(orderId, item), item);
    }
  }

  return {
    salesOrderIds: [...fallbackOrderIds],
    productIds: [...fallbackProductIds],
    // 采购明细须来自已财务确认的采购单；仍需传入缺少确认明细的关联以保留缺失状态。
    resolve: (links, confirmedPurchaseItems) =>
      collectLinkedSalesFallbackCosts(
        salesItemsByOrderProduct,
        fallbackItems,
        links,
        confirmedPurchaseItems,
      ),
  };
};

// 采购退货不改写原采购单价/关联数量；销售退货由调用方按原单位成本冲回。
const collectLinkedSalesFallbackCosts = (
  salesItemsByOrderProduct,
  fallbackItems,
  links,
  confirmedPurchaseItems,
) => {
  const accumulators = new Map();
  for (const [key, item] of fallbackItems) {
    accumulators.set(key, {
      item,
      quantity: new CostDecimal(0),
      amount: new CostDecimal(0),
      invalid: false,
    });
  }
  const purchaseItemsByOrderProduct = new Map();
  for (const item of confirmedPurchaseItems) {
    const key = orderProductKey(Number(item.orderId), Number(item.productId));
    const group = purchaseItemsByOrderProduct.get(key) || [];
    group.push(item);
    purchaseItemsByOrderProduct.set(key, group);
  }
  // 报表只校验本销售订单的关联，跨订单完整性审计不能依赖当前页包含哪些订单。
  const allocatedPurchaseQuantities = new Map();

  for (const link of links) {
    const orderId = Number(link.salesOrderId);
    const salesItems =
      salesItemsByOrderProduct.get(
        orderProductKey(orderId, Number(link.productId)),
      ) || [];
    const matchingSalesItems =
      link.salesItemId !== null && link.salesItemId !== undefined
        ? salesItems.filter(
            (item) => Number(item.id) === Number(link.salesItemId),
          )
        : salesItems;
    if (matchingSalesItems.length !== 1) {
      for (const item of salesItems) {
        const accumulator = accumulators.get(
          buildSalesItemCostKey(orderId, item),
        );
        if (accumulator) accumulator.invalid = true;
      }
      continue;
    }
    const item = matchingSalesItems[0];
    const itemKey = buildSalesItemCostKey(orderId, item);
    const accumulator = accumulators.get(itemKey);
    if (!accumulator) continue;
    // 缺少销售明细 ID 的多商品同行输入不能共用同一个归集键。
    if (!isPositiveId(item.id) && salesItems.length !== 1) {
      accumulator.invalid = true;
      continue;
    }
    const candidates =
      purchaseItemsByOrderProduct.get(
        orderProductKey(Number(link.purchaseOrderId), Number(link.productId)),
      ) || [];
    const matches =
      link.purchaseItemId !== null && link.purchaseItemId !== undefined
        ? candidates.filter(
            (candidate) => Number(candidate.id) === Number(link.purchaseItemId),
          )
        : candidates;
    const quantity = toPositiveNumber(link.quantity);
    const purchaseItem = matches.length === 1 ? matches[0] : undefined;
    const price = toPositiveNumber(purchaseItem?.price);
    const purchaseQuantity = toPositiveNumber(purchaseItem?.quantity);
    if (
      !purchaseItem ||
      quantity === null ||
      price === null ||
      purchaseQuantity === null
    ) {
      accumulator.invalid = true;
      continue;
    }
    accumulator.quantity = accumulator.quantity.plus(quantity);
    accumulator.amount = accumulator.amount.plus(
      new CostDecimal(price).mul(quantity),
    );
    const purchaseAllocationKey = `${orderId}:${Number(purchaseItem.id)}`;
    const allocation = allocatedPurchaseQuantities.get(
      purchaseAllocationKey,
    ) || {
      quantity: new Decimal(0),
      capacity: purchaseQuantity,
      targets: new Set(),
    };
    allocation.quantity = allocation.quantity.plus(quantity);
    allocation.targets.add(itemKey);
    allocatedPurchaseQuantities.set(purchaseAllocationKey, allocation);
  }
  for (const allocation of allocatedPurchaseQuantities.values()) {
    if (allocation.quantity.gt(allocation.capacity)) {
      for (const key of allocation.targets)
        accumulators.get(key).invalid = true;
    }
  }

  const costs = new SalesFallbackCostMap();
  for (const [key, accumulator] of accumulators) {
    if (
      !accumulator.invalid &&
      accumulator.quantity.eq(Number(accumulator.item.quantity))
    ) {
      costs.set(key, accumulator.amount.div(accumulator.quantity).toNumber());
      costs.originalCostAmounts.set(key, accumulator.amount.toFixed(2));
    }
  }
  return costs;
};

/** 仅供持久化资格判断。调用方须提供所涉采购组的完整关系。 */
function resolveHistoricalCostPurchaseSources(links, purchaseItems) {
  const purchaseItemsById = new Map();
  const purchaseItemsByGroup = new Map();
  for (const source of purchaseItems) {
    const key = orderProductKey(
      Number(source.orderId),
      Number(source.productId),
    );
    const siblings = purchaseItemsByGroup.get(key);
    if (siblings) siblings.push(source);
    else purchaseItemsByGroup.set(key, [source]);
    purchaseItemsById.set(Number(source.id), source);
  }
  const sourceByLinkId = new Map();
  const allocated = new Map();
  const uncertainGroups = new Set();
  const overallocatedIds = new Set();

  // 旧动态成本按单据计量，落库候选须把同一采购行在整组来源中的分配一起算。
  for (const link of links) {
    const group = orderProductKey(
      Number(link.purchaseOrderId),
      Number(link.productId),
    );
    const siblings = purchaseItemsByGroup.get(group);
    const source =
      link.purchaseItemId == null
        ? siblings?.length === 1
          ? siblings[0]
          : undefined
        : purchaseItemsById.get(Number(link.purchaseItemId));
    const quantity = Number(link.quantity);
    if (
      !source ||
      orderProductKey(Number(source.orderId), Number(source.productId)) !==
        group ||
      !isPositiveId(quantity) ||
      !isPositiveId(Number(source.quantity))
    ) {
      uncertainGroups.add(group);
      continue;
    }
    const id = Number(source.id);
    sourceByLinkId.set(Number(link.id), source);
    if (overallocatedIds.has(id)) continue;
    const used = allocated.get(id) ?? 0;
    if (quantity > Number(source.quantity) - used) overallocatedIds.add(id);
    else allocated.set(id, used + quantity);
  }

  const unsafeSalesGroups = new Set();
  for (const link of links) {
    const source = sourceByLinkId.get(Number(link.id));
    if (
      uncertainGroups.has(
        orderProductKey(Number(link.purchaseOrderId), Number(link.productId)),
      ) ||
      (source && overallocatedIds.has(Number(source.id)))
    ) {
      unsafeSalesGroups.add(
        orderProductKey(Number(link.salesOrderId), Number(link.productId)),
      );
    }
  }
  return { sourceByLinkId, unsafeSalesGroups };
}

exports.CostDecimal = CostDecimal;
exports.toPositiveNumber = toPositiveNumber;
exports.isPositiveId = isPositiveId;
exports.buildSalesItemCostKey = buildSalesItemCostKey;
exports.SalesFallbackCostMap = SalesFallbackCostMap;
exports.confirmedOutboundAmount = confirmedOutboundAmount;
exports.prepareLinkedSalesFallbackCostLookup =
  prepareLinkedSalesFallbackCostLookup;

exports.resolveHistoricalCostPurchaseSources =
  resolveHistoricalCostPurchaseSources;
