import { Op, type Transaction } from 'sequelize';
import { SalesOrder, sequelize } from '../../models';
import SystemConfig from '../../models/SystemConfig';
import OrderCounter from '../../models/OrderCounter';
import { generateDailyOrderNo } from '../orderNumberGenerator';

// 生成订单号 - 使用日期+每日序号，格式：SO20260205-001
export const generateOrderNo = async (existingTransaction?: Transaction): Promise<string> => {
  // 从数据库读取配置的前缀
  let prefix = 'SO';
  try {
    const config = await SystemConfig.findOne({
      where: { configKey: 'order_prefix_sales' },
    });
    if (config && config.configValue) {
      prefix = config.configValue.toUpperCase();
    }
  } catch {
    // 读取配置失败时使用默认前缀
  }

  // 如果传入了外部事务，使用外部事务避免嵌套事务
  const runInTransaction = async (t: Transaction) =>
    generateDailyOrderNo({
      orderType: 'SO',
      prefix,
      transaction: t,
      unavailableMessage: '生成销售单号失败',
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
        const todayOrders = await SalesOrder.findAll({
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
        const existing = await SalesOrder.findOne({
          where: { orderNo },
          attributes: ['id'],
          transaction,
        });

        return Boolean(existing);
      },
    });

  if (existingTransaction) {
    return runInTransaction(existingTransaction);
  } else {
    return sequelize.transaction(async (t) => runInTransaction(t));
  }
};
