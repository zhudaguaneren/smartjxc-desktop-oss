import { Op, type Transaction } from 'sequelize';

import { PurchaseOrder, sequelize } from '../../models';
import OrderCounter from '../../models/OrderCounter';
import SystemConfig from '../../models/SystemConfig';
import { generateDailyOrderNo } from '../orderNumberGenerator';

// 生成订单号 - 使用日期+每日序号，格式：PO20260205-001
export const generatePurchaseOrderNo = async (
  existingTransaction?: Transaction,
): Promise<string> => {
  let prefix = 'PO';
  try {
    const config = await SystemConfig.findOne({
      where: { configKey: 'order_prefix_purchase' },
    });
    if (config && config.configValue) {
      prefix = config.configValue.toUpperCase();
    }
  } catch {
    // 读取配置失败时使用默认前缀
  }

  const runInTransaction = async (transaction: Transaction) =>
    generateDailyOrderNo({
      orderType: 'PO',
      prefix,
      transaction,
      unavailableMessage: '生成采购单号失败',
      findOrCreateCounter: async ({ orderType, counterDate, transaction }) => {
        const [counter] = await OrderCounter.findOrCreate({
          where: {
            orderType,
            counterDate,
          },
          defaults: {
            orderType,
            counterDate,
            currentCounter: 0,
          },
          transaction,
          lock: true,
        });
        return counter;
      },
      findExistingOrderNos: async ({ orderNoPrefix, transaction }) => {
        const todayOrders = await PurchaseOrder.findAll({
          where: {
            orderNo: {
              [Op.like]: `${orderNoPrefix}%`,
            },
          },
          attributes: ['orderNo'],
          transaction,
        });

        return todayOrders.map((order) => order.orderNo);
      },
      orderNoExists: async (orderNo, { transaction }) => {
        const existing = await PurchaseOrder.findOne({
          where: { orderNo },
          attributes: ['id'],
          transaction,
        });

        return Boolean(existing);
      },
    });

  if (existingTransaction) {
    return runInTransaction(existingTransaction);
  }

  return sequelize.transaction(async (transaction) => runInTransaction(transaction));
};
