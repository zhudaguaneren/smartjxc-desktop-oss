import Decimal from 'decimal.js';
import { Op, type Transaction } from 'sequelize';
import { DeliveryItem, DeliveryOrder, SalesItem } from '../models';
import { ApiError } from '../utils/errors';

// 先乘金额再除数量时保留充足有效位，避免大额历史行在半分边界提前舍入。
const AllocationDecimal = Decimal.clone({ precision: 40 });

interface SalesAmountSource {
  id: number;
  quantity: Decimal.Value;
  amount: Decimal.Value;
}

interface DeliveryAmountLine {
  id: number;
  salesItemId: number;
  quantity: Decimal.Value;
}

const validDecimal = (value: Decimal.Value, positive: boolean): Decimal => {
  if (value === null || value === undefined || typeof value === 'boolean' || value === '') {
    throw new ApiError(409, '送货金额缺少有效的原单金额或数量，请核对原销售单');
  }
  let number: Decimal;
  try {
    number = new AllocationDecimal(value);
  } catch {
    throw new ApiError(409, '送货金额缺少有效的原单金额或数量，请核对原销售单');
  }
  if (!number.isFinite() || (positive ? number.lte(0) : number.lt(0))) {
    throw new ApiError(409, '送货金额缺少有效的原单金额或数量，请核对原销售单');
  }
  return number;
};

/** 有效批次按明细 ID 累计分摊原行金额；两次累计舍入值之差消除分次尾差。 */
export function calculateDeliveryItemAmounts(
  sources: SalesAmountSource[],
  lines: DeliveryAmountLine[],
): Map<number, number> {
  const sourcesById = new Map(sources.map((source) => [source.id, source]));
  const cumulative = new Map<number, Decimal>();
  const amounts = new Map<number, number>();
  for (const line of [...lines].sort((left, right) => left.id - right.id)) {
    const source = sourcesById.get(line.salesItemId);
    if (!source) throw new ApiError(409, '送货明细缺少关联销售明细，请核对原销售单');
    const quantity = validDecimal(source.quantity, true);
    const amount = validDecimal(source.amount, false);
    const before = cumulative.get(source.id) ?? new AllocationDecimal(0);
    const after = before.plus(validDecimal(line.quantity, true));
    if (after.gt(quantity)) {
      throw new ApiError(409, '有效送货批次的累计数量超过原销售数量，请取消多余待送货单后重试');
    }
    const allocated = amount
      .times(after)
      .div(quantity)
      .toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
      .minus(amount.times(before).div(quantity).toDecimalPlaces(2, Decimal.ROUND_HALF_UP));
    amounts.set(line.id, allocated.toNumber());
    cumulative.set(source.id, after);
  }
  return amounts;
}

interface DeliveryAmountProjection {
  amounts: Map<number, number>;
  error?: string;
}

/** 调用方在同一读取事务内加载单据和分摊集合，避免跨次读取混合不同状态。 */
export async function loadDeliveryAmountProjection(
  salesOrderId: number,
  transaction: Transaction,
): Promise<DeliveryAmountProjection> {
  const [sources, lines] = await Promise.all([
    SalesItem.findAll({
      where: { orderId: salesOrderId },
      attributes: ['id', 'quantity', 'amount'],
      transaction,
    }),
    DeliveryItem.findAll({
      attributes: ['id', 'salesItemId', 'quantity'],
      include: [
        {
          model: DeliveryOrder,
          as: 'deliveryOrder',
          attributes: [],
          where: { salesOrderId, status: { [Op.in]: ['pending', 'delivered'] } },
          required: true,
        },
      ],
      transaction,
    }),
  ]);
  try {
    return { amounts: calculateDeliveryItemAmounts(sources, lines) };
  } catch (error) {
    // 历史异常仍返回详情，保留取消多余待送货单的操作入口，禁止伪造可打印金额。
    if (error instanceof ApiError) return { amounts: new Map(), error: error.message };
    throw error;
  }
}

export function withDeliveryAmounts(order: DeliveryOrder, projection: DeliveryAmountProjection) {
  const data = order.toJSON() as DeliveryOrder & { items?: DeliveryItem[] };
  const cancelled = data.status === 'cancelled';
  const missing = !cancelled && (data.items ?? []).some((item) => !projection.amounts.has(item.id));
  const amountError = cancelled
    ? undefined
    : (projection.error ?? (missing ? '送货金额数据不完整，请重新查询后核对' : undefined));
  const items = (data.items ?? []).map((item) => ({
    ...item,
    amount: cancelled ? 0 : amountError ? null : projection.amounts.get(item.id)!,
  }));
  const totalAmount = amountError
    ? null
    : items.reduce((total, item) => total.plus(item.amount ?? 0), new Decimal(0)).toNumber();
  return { ...data, items, totalAmount, ...(amountError ? { amountError } : {}) };
}
