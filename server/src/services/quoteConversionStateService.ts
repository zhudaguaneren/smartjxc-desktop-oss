import type { Transaction } from 'sequelize';
import { Quote } from '../models';

export const QUOTE_STATUS_AFTER_CONVERSION_ROLLBACK = 'accepted' as const;

export const rollbackQuoteConversionBySalesOrderId = async (
  salesOrderId: number,
  transaction?: Transaction,
): Promise<boolean> => {
  const quote = await Quote.findOne({
    where: { convertedOrderId: salesOrderId },
    transaction,
  });

  if (!quote || quote.status !== 'converted') {
    return false;
  }

  quote.status = QUOTE_STATUS_AFTER_CONVERSION_ROLLBACK;
  quote.convertedOrderId = null;
  await quote.save({ transaction });

  return true;
};
