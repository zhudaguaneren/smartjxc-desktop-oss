import { Transaction } from 'sequelize';
import { PurchaseOrder, PurchaseItem, Supplier, sequelize } from '../../models';
import { badRequest, notFound } from '../../utils/errors';
import { calcPendingAmount } from '../../utils/financeCalculation';
import { getPurchaseOrderSupplierEffectiveAmount } from '../../utils/financeRecognition';
import { financeAccountBalanceService } from '../financeAccountBalanceService';
import type { PurchasePaymentSummaryDto } from '../../../../shared/contracts/order-read';

export async function getPurchasePaymentSummary(
  orderId: number,
): Promise<PurchasePaymentSummaryDto[]> {
  if (!Number.isSafeInteger(orderId) || orderId <= 0) throw badRequest('采购单 ID 无效');
  return sequelize.transaction(
    { isolationLevel: Transaction.ISOLATION_LEVELS.REPEATABLE_READ, readOnly: true },
    async (transaction) => {
      const order = (await PurchaseOrder.findByPk(orderId, {
        include: [{ model: PurchaseItem, as: 'items' }],
        transaction,
      })) as (PurchaseOrder & { items: PurchaseItem[] }) | null;
      if (!order) throw notFound('采购单不存在');
      const ids = [
        ...new Set([
          order.supplierId,
          ...order.items.map((item) => item.supplierId || order.supplierId),
        ]),
      ];
      const suppliers = await Supplier.findAll({
        where: { id: ids },
        attributes: ['id', 'name', 'paymentTerms'],
        transaction,
      });
      const result: PurchasePaymentSummaryDto[] = [];
      for (const supplier of suppliers) {
        // 复用完整账务投影，覆盖全部流水、退款及历史未绑定付款分配。
        const report = await financeAccountBalanceService.getSupplierBalances({
          targetId: supplier.id,
          transaction,
        });
        const account = report.list.find((row) => row.id === supplier.id);
        const settlement = account?.orders.find((row) => row.id === orderId);
        const totalAmount = getPurchaseOrderSupplierEffectiveAmount(order, supplier.id);
        const paidAmount = settlement?.projectedSettledAmount ?? 0;
        result.push({
          supplierId: supplier.id,
          supplierName: supplier.name,
          paymentTerms: Number(supplier.paymentTerms || 0),
          totalAmount,
          paidAmount,
          pendingAmount: Math.max(0, calcPendingAmount(totalAmount, paidAmount)),
          blocked: account?.frozen === true,
        });
      }
      return result;
    },
  );
}
