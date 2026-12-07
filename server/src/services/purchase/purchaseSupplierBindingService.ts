import { Op, type Transaction } from 'sequelize';

import { Product, ProductSupplier, Supplier } from '../../models';
import { findSingleSupplierPurchaseViolations } from '../../utils/purchaseSingleSupplier';
import { lockTransactionResources } from '../../utils/transactionLockOrder';

const getUniquePurchaseProductIds = (items: Array<{ productId: number | string }>): number[] => {
  return Array.from(
    new Set(
      items
        .map((item) => Number(item.productId))
        .filter((productId) => Number.isInteger(productId) && productId > 0),
    ),
  );
};

export const loadPurchaseProductsById = async (
  items: Array<{ productId: number | string }>,
  transaction: Transaction,
  lockedProductMap?: ReadonlyMap<number, Product>,
): Promise<Map<number, Product>> => {
  const productIds = getUniquePurchaseProductIds(items);
  if (!productIds.length) {
    return new Map<number, Product>();
  }

  const products = lockedProductMap
    ? productIds
        .map((productId) => lockedProductMap.get(productId))
        .filter((product): product is Product => product !== undefined)
    : await Product.findAll({
        where: { id: { [Op.in]: productIds } },
        transaction,
      });

  const productMap = new Map<number, Product>(
    products.map((product) => [Number(product.id), product]),
  );

  const missingProductIds = productIds.filter((productId) => !productMap.has(productId));
  if (missingProductIds.length > 0) {
    throw new Error(`商品ID ${missingProductIds[0]} 不存在`);
  }

  return productMap;
};

export type LockedPurchaseCreateResources = {
  productMap: Map<number, Product>;
  supplierMap: Map<number, Supplier>;
};

/**
 * 新采购单对外可见前的尾部资源锁。
 *
 * 若本次创建会写销售采购关联，调用方必须先锁定相关 SalesOrder/SalesItem；
 * 本 helper 再按共享全序一次性锁定所有 Product，最后锁定所有 Supplier。
 */
export const lockPurchaseCreateResources = async ({
  productIds,
  supplierIds,
  transaction,
}: {
  productIds: readonly unknown[];
  supplierIds: readonly unknown[];
  transaction: Transaction;
}): Promise<LockedPurchaseCreateResources> => {
  const locked = await lockTransactionResources({ productIds, supplierIds }, transaction);

  return {
    productMap: new Map(locked.products.map((product) => [Number(product.id), product])),
    supplierMap: new Map(locked.suppliers.map((supplier) => [Number(supplier.id), supplier])),
  };
};

export const ensureSingleSupplierPurchaseItems = async ({
  supplierId,
  items,
  transaction,
  lockedProductMap,
}: {
  supplierId: number;
  items: Array<{ productId: number | string; supplierId?: number | string | null }>;
  transaction: Transaction;
  lockedProductMap?: ReadonlyMap<number, Product>;
}) => {
  const productMap = await loadPurchaseProductsById(items, transaction, lockedProductMap);
  const productIds = Array.from(productMap.keys());

  if (!productIds.length) {
    return { productMap };
  }

  const boundRows = await ProductSupplier.findAll({
    where: {
      supplierId,
      productId: { [Op.in]: productIds },
    },
    attributes: ['productId'],
    transaction,
  });

  const violations = findSingleSupplierPurchaseViolations({
    orderSupplierId: supplierId,
    items: items.map((item) => ({
      productId: Number(item.productId),
      supplierId: item.supplierId == null ? null : Number(item.supplierId),
    })),
    boundProductIds: boundRows.map((row) => Number(row.productId)),
  });

  if (violations.mismatchedItemSupplierIds.length > 0) {
    throw new Error('采购单明细存在与单头供应商不一致的数据');
  }

  if (violations.unboundProductIds.length > 0) {
    const invalidProductNames = Array.from(
      new Set(
        violations.unboundProductIds.map((productId) => {
          const product = productMap.get(productId);
          return product?.name || `商品#${productId}`;
        }),
      ),
    );

    throw new Error(`商品“${invalidProductNames.join('、')}”未绑定到当前供应商，无法加入本采购单`);
  }

  return { productMap };
};

export const loadBoundSupplierIdsByProductId = async (
  items: Array<{ productId: number | string }>,
  transaction: Transaction,
) => {
  const productIds = getUniquePurchaseProductIds(items);
  const boundRows = await ProductSupplier.findAll({
    where: {
      productId: { [Op.in]: productIds },
    },
    attributes: ['productId', 'supplierId'],
    transaction,
  });

  const supplierIdsByProductId = new Map<number, number[]>();

  boundRows.forEach((row) => {
    const productId = Number(row.productId);
    const supplierId = Number(row.supplierId);
    if (!supplierIdsByProductId.has(productId)) {
      supplierIdsByProductId.set(productId, []);
    }
    supplierIdsByProductId.get(productId)!.push(supplierId);
  });

  return supplierIdsByProductId;
};
