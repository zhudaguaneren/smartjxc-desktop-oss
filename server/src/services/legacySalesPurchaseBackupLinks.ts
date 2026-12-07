// 根据历史 JSON 中的关联字段匹配记录，显式校验类型。
export type LegacySalesPurchaseCostLink = {
  id: number | null;
  salesOrderId: number;
  salesItemId: number | null;
  purchaseOrderId: number;
  purchaseItemId: number | null;
  productId: number;
  quantity: number;
};

const statuses = new Set(['pending', 'purchased', 'shipped', 'completed']);
const maxSqlInteger = 2_147_483_647;

const readInteger = (value: unknown, minimum: number): number | undefined => {
  if (typeof value !== 'number' && (typeof value !== 'string' || !/^\+?\d+$/.test(value))) {
    return undefined;
  }
  const integer = Number(value);
  return Number.isInteger(integer) && integer >= minimum && integer <= maxSqlInteger
    ? integer
    : undefined;
};

const readOptionalInteger = (value: unknown, minimum: number): number | null | undefined =>
  value == null ? null : readInteger(value, minimum);

export function parseLegacySalesPurchaseBackupLinks(
  records: readonly unknown[],
): LegacySalesPurchaseCostLink[] | null {
  const links: LegacySalesPurchaseCostLink[] = [];
  const seenIds = new Set<number>();

  for (const record of records) {
    if (!record || typeof record !== 'object' || Array.isArray(record)) return null;
    const row = record as Record<string, unknown>;
    const originalId = readOptionalInteger(row.id, 0);
    // 原表可自增分配主键。缺省主键只代表无稳定旧身份，不作为合并证据。
    const id = originalId === 0 ? null : originalId;
    const salesOrderId = readInteger(row.salesOrderId, 1);
    const salesItemId = readOptionalInteger(row.salesItemId, 1);
    const purchaseOrderId = readInteger(row.purchaseOrderId, 1);
    const purchaseItemId = readOptionalInteger(row.purchaseItemId, 1);
    const productId = readInteger(row.productId, 1);
    // 旧关系表默认数量为 0。保留该输入，容量和销售覆盖计算仍不会认作已证成本。
    const quantity = row.quantity === undefined ? 0 : readInteger(row.quantity, 0);

    if (
      id === undefined ||
      salesOrderId === undefined ||
      salesItemId === undefined ||
      purchaseOrderId === undefined ||
      purchaseItemId === undefined ||
      productId === undefined ||
      quantity === undefined ||
      (row.status !== undefined && (typeof row.status !== 'string' || !statuses.has(row.status))) ||
      (id !== null && seenIds.has(id))
    ) {
      return null;
    }

    if (id !== null) seenIds.add(id);
    links.push({
      id,
      salesOrderId,
      salesItemId,
      purchaseOrderId,
      purchaseItemId,
      productId,
      quantity,
    });
  }
  return links;
}
