import type { Transaction } from 'sequelize';
import { CustomerAddress, SalesItem, SalesOrder } from '../../models';
import type { OrderFulfillmentActor } from '../orderFulfillmentService';
import {
  calculateItemsTotal,
  calculateLineTotal,
  normalizeUnitPrice,
} from '../../utils/financeCalculation';
import { lockTransactionResources } from '../../utils/transactionLockOrder';
import { badRequest } from '../../utils/errors';
import {
  validateSalesOrderItems,
  toInteger,
  type CreateSalesOrderPayload,
} from './salesDraftRules';
import { generateOrderNo } from './salesOrderNumberService';

export function assertNoRetiredSalesPurchaseDraftFields(input: unknown): void {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) return;
  if (
    ['linkedPurchaseDraft', 'linkedPurchaseDraftJson', 'updateLinkedPurchaseDraft'].some((key) =>
      Object.prototype.hasOwnProperty.call(input, key),
    )
  )
    throw badRequest('销售单不支持关联采购草稿');
}

export async function createStandardSalesDraft(
  input: CreateSalesOrderPayload,
  actor: OrderFulfillmentActor,
  t: Transaction,
): Promise<SalesOrder> {
  assertNoRetiredSalesPurchaseDraftFields(input);
  const { customerId, items, remark, snapshot_customer_address, needSplitDelivery } = input;

  const itemValidation = validateSalesOrderItems(items);
  if (!itemValidation.ok) {
    throw badRequest(itemValidation.message);
  }

  const validatedItems = itemValidation.items;
  if (
    validatedItems.some((item) =>
      Object.prototype.hasOwnProperty.call(item, 'sourceAdvanceDeliveryItemId'),
    )
  ) {
    throw badRequest('先送货补单请使用带入先送货单入口');
  }
  const normalizedCustomerId = toInteger(customerId);
  if (normalizedCustomerId === null || normalizedCustomerId <= 0) {
    throw badRequest('客户ID必须为正整数');
  }
  const lockedResources = await lockTransactionResources(
    {
      productIds: validatedItems.map((item) => Number(item.productId)),
      customerIds: [normalizedCustomerId],
    },
    t,
  );
  const customer = lockedResources.customers.find(
    (candidate) => Number(candidate.id) === normalizedCustomerId,
  );
  if (!customer) {
    throw new Error('客户不存在');
  }
  const productsById = new Map(
    lockedResources.products.map((product) => [Number(product.id), product]),
  );
  const missingProduct = validatedItems.find((item) => !productsById.has(Number(item.productId)));
  if (missingProduct) {
    throw new Error(`商品ID ${missingProduct.productId} 不存在`);
  }

  const totalAmountValue = calculateItemsTotal(validatedItems);

  const order = await SalesOrder.create(
    {
      orderNo: await generateOrderNo(t),
      customerId: normalizedCustomerId,
      totalAmount: totalAmountValue,
      status: 'draft',
      createdBy: actor.userId,
      remark,
      snapshot_customer_name: customer.name,
      snapshot_customer_contact: customer.contact,
      snapshot_customer_phone: customer.phone,
      snapshot_customer_address: snapshot_customer_address || customer.address || undefined,
      needSplitDelivery: needSplitDelivery || false, // 是否需要分批送货
    },
    { transaction: t },
  );

  for (const item of validatedItems) {
    const product = productsById.get(Number(item.productId))!;

    let deliverySnapshot = {};
    if (item.deliveryAddressId) {
      const address = await CustomerAddress.findByPk(item.deliveryAddressId, {
        transaction: t,
      });
      if (address) {
        deliverySnapshot = {
          snapshot_branch_name: address.branchName,
          snapshot_contact_person: address.contactPerson,
          snapshot_contact_phone: address.contactPhone,
          snapshot_address: address.address,
        };
      }
    }

    const itemAmount = calculateLineTotal(item.price, item.quantity);

    await SalesItem.create(
      {
        orderId: order.id,
        productId: item.productId,
        quantity: item.quantity,
        price: normalizeUnitPrice(item.price),
        amount: itemAmount,
        item_remark: item.itemRemark || undefined,
        snapshot_product_name: product.name,
        snapshot_product_code: product.code,
        snapshot_product_spec: product.spec,
        snapshot_product_unit: product.unit,
        snapshot_cost_price: product.costPrice, // 保存当前成本价快照
        ...deliverySnapshot,
      },
      { transaction: t },
    );
  }

  return order;
}
