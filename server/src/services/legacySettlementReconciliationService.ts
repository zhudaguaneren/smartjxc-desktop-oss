import Decimal from 'decimal.js';

type NumericLike = number | string | null | undefined;

export type LegacySettlementKind = 'customer' | 'supplier';

export type LegacySettlementOrderInput = {
  id: number;
  orderNo: string;
  projectedAmount: NumericLike;
  createdAt?: Date | string | null;
};

export type LegacySettlementLogInput = {
  id: number;
  type: string;
  amount: NumericLike;
  refType?: string | null;
  refId?: number | null;
};

export type LegacySettlementOrderResult = {
  orderId: number;
  orderNo: string;
  settledAmount: number;
  explicitCash: number;
  legacyAllocated: number;
  legacyReturnAdjustment: number;
};

export type LegacySettlementResult = {
  state: 'reconciled' | 'frozen';
  orders: LegacySettlementOrderResult[];
  anomalies: string[];
};

type ReconcileInput = {
  kind: LegacySettlementKind;
  orders: LegacySettlementOrderInput[];
  logs: LegacySettlementLogInput[];
};

const toCents = (value: NumericLike): bigint =>
  BigInt(new Decimal(value ?? 0).mul(100).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toFixed(0));

const fromCents = (value: bigint): number => new Decimal(value.toString()).div(100).toNumber();

const abs = (value: bigint): bigint => (value < 0n ? -value : value);

const formatCents = (value: bigint): string =>
  abs(value)
    .toString()
    .padStart(3, '0')
    .replace(/^(\d+)(\d{2})$/, '$1.$2');

const byCreatedAtThenId = (
  left: LegacySettlementOrderInput,
  right: LegacySettlementOrderInput,
): number => {
  const timeDifference =
    new Date(left.createdAt ?? 0).getTime() - new Date(right.createdAt ?? 0).getTime();
  return timeDifference || left.id - right.id;
};

export const reconcileLegacySettlement = (input: ReconcileInput): LegacySettlementResult => {
  const orders = [...input.orders].sort(byCreatedAtThenId);
  const orderIds = new Set(orders.map((order) => order.id));
  const cashType = input.kind === 'customer' ? 'receive' : 'pay';
  const orderRefType = input.kind === 'customer' ? 'sales_order' : 'purchase_order';
  const refundType = input.kind === 'customer' ? 'pay' : 'receive';
  const refundRefType = input.kind === 'customer' ? 'sales_refund' : 'purchase_refund';
  const prepaymentRefType =
    input.kind === 'customer' ? 'customer_prepayment' : 'supplier_prepayment';
  const explicitByOrderId = new Map<number, bigint>();
  const purchaseReturnEvidenceByOrderId = new Map<number, bigint>();
  const anomalies: string[] = [];
  let unboundCash = 0n;

  for (const log of input.logs) {
    // 机动费支用及现金退回属于独立额度台账，不是客户偿还原订单的货款。
    if (
      input.kind === 'customer' &&
      (log.refType === 'customer_fund_cash' || log.refType === 'customer_fund_cash_reversal')
    )
      continue;
    const amount = toCents(log.amount);
    const hasReference = Boolean(log.refType) || (log.refId !== undefined && log.refId !== null);

    if (log.type === cashType && log.refType === orderRefType) {
      if (!log.refId || !orderIds.has(Number(log.refId))) {
        anomalies.push(`流水 #${log.id} 引用了不存在的订单`);
        continue;
      }
      explicitByOrderId.set(
        Number(log.refId),
        (explicitByOrderId.get(Number(log.refId)) ?? 0n) + amount,
      );
      continue;
    }

    if (log.type === refundType && log.refType === refundRefType) {
      if (!log.refId || !orderIds.has(Number(log.refId))) {
        anomalies.push(`退款流水 #${log.id} 引用了不存在的订单`);
        continue;
      }
      explicitByOrderId.set(
        Number(log.refId),
        (explicitByOrderId.get(Number(log.refId)) ?? 0n) - amount,
      );
      continue;
    }

    if (
      input.kind === 'supplier' &&
      log.type === 'payable' &&
      log.refType === 'purchase_return' &&
      log.refId &&
      orderIds.has(Number(log.refId))
    ) {
      purchaseReturnEvidenceByOrderId.set(
        Number(log.refId),
        (purchaseReturnEvidenceByOrderId.get(Number(log.refId)) ?? 0n) + abs(amount),
      );
      continue;
    }

    if (log.type === cashType && !hasReference) {
      if (amount <= 0n) {
        anomalies.push(`未绑定现金流水 #${log.id} 金额必须为正数`);
      } else {
        unboundCash += amount;
      }
      continue;
    }

    if (log.type === cashType && log.refType !== prepaymentRefType) {
      anomalies.push(`现金流水 #${log.id} 的订单引用无法识别`);
    }
  }

  const intermediate = orders.map((order) => {
    const rawProjection = toCents(order.projectedAmount);
    const explicitCash = explicitByOrderId.get(order.id) ?? 0n;
    let normalizedProjection = rawProjection;
    let legacyReturnAdjustment = 0n;

    if (input.kind === 'supplier' && explicitCash > rawProjection) {
      const difference = explicitCash - rawProjection;
      const returnEvidence = purchaseReturnEvidenceByOrderId.get(order.id) ?? 0n;
      if (returnEvidence >= difference) {
        normalizedProjection += difference;
        legacyReturnAdjustment = difference;
      }
    }

    const deficit = normalizedProjection - explicitCash;
    if (deficit < 0n) {
      anomalies.push(
        `${order.orderNo} 现金投影低于已绑定现金 ${formatCents(-deficit)} 元，历史依据不足`,
      );
    }

    return {
      order,
      explicitCash,
      legacyReturnAdjustment,
      deficit: deficit > 0n ? deficit : 0n,
    };
  });

  const requiredLegacyCash = intermediate.reduce((total, order) => total + order.deficit, 0n);
  if (requiredLegacyCash !== unboundCash) {
    const difference = unboundCash - requiredLegacyCash;
    anomalies.push(`未绑定现金与订单投影相差 ${formatCents(difference)} 元`);
  }

  const frozen = anomalies.length > 0;
  return {
    state: frozen ? 'frozen' : 'reconciled',
    anomalies,
    orders: intermediate.map(({ order, explicitCash, legacyReturnAdjustment, deficit }) => {
      const legacyAllocated = frozen ? 0n : deficit;
      return {
        orderId: order.id,
        orderNo: order.orderNo,
        settledAmount: fromCents(explicitCash + legacyAllocated),
        explicitCash: fromCents(explicitCash),
        legacyAllocated: fromCents(legacyAllocated),
        legacyReturnAdjustment: fromCents(legacyReturnAdjustment),
      };
    }),
  };
};

export class LegacySettlementReconciliationService {
  reconcile(input: ReconcileInput): LegacySettlementResult {
    return reconcileLegacySettlement(input);
  }
}

export const legacySettlementReconciliationService = new LegacySettlementReconciliationService();
