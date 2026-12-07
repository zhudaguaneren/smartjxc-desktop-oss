export type DailyOrderCounter<TTransaction = unknown> = {
  currentCounter: number;
  save(options?: { transaction?: TTransaction }): Promise<unknown>;
};

type GenerateDailyOrderNoOptions<TTransaction = unknown> = {
  orderType: string;
  prefix: string;
  transaction: TTransaction;
  now?: Date;
  maxAttempts?: number;
  unavailableMessage?: string;
  findOrCreateCounter(params: {
    orderType: string;
    counterDate: string;
    transaction: TTransaction;
  }): Promise<DailyOrderCounter<TTransaction>>;
  findExistingOrderNos(params: {
    orderNoPrefix: string;
    transaction: TTransaction;
  }): Promise<Array<string | null | undefined>>;
  orderNoExists(
    orderNo: string,
    params: { orderNoPrefix: string; transaction: TTransaction },
  ): Promise<boolean>;
  onOrderNoGenerated?(orderNo: string): Promise<void> | void;
};

const formatDateParts = (now: Date) => {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');

  return {
    counterDate: `${y}-${m}-${d}`,
    dateDisplay: `${y}${m}${d}`,
  };
};

const findMaxExistingCounter = (
  orderNos: Array<string | null | undefined>,
  orderNoPrefix: string,
) => {
  let maxExistingCounter = 0;

  for (const orderNo of orderNos) {
    const normalizedOrderNo = orderNo || '';
    const suffix = normalizedOrderNo.slice(orderNoPrefix.length);
    const parsed = Number(suffix);
    if (Number.isInteger(parsed) && parsed > maxExistingCounter) {
      maxExistingCounter = parsed;
    }
  }

  return maxExistingCounter;
};

export const generateDailyOrderNo = async <TTransaction = unknown>({
  orderType,
  prefix,
  transaction,
  now = new Date(),
  maxAttempts = 10000,
  unavailableMessage = '生成订单号失败',
  findOrCreateCounter,
  findExistingOrderNos,
  orderNoExists,
  onOrderNoGenerated,
}: GenerateDailyOrderNoOptions<TTransaction>): Promise<string> => {
  const { counterDate, dateDisplay } = formatDateParts(now);
  const counter = await findOrCreateCounter({ orderType, counterDate, transaction });
  const orderNoPrefix = `${prefix}${dateDisplay}-`;
  const existingOrderNos = await findExistingOrderNos({ orderNoPrefix, transaction });
  const maxExistingCounter = findMaxExistingCounter(existingOrderNos, orderNoPrefix);

  if (counter.currentCounter < maxExistingCounter) {
    counter.currentCounter = maxExistingCounter;
  }

  let attempts = 0;
  while (attempts < maxAttempts) {
    counter.currentCounter += 1;
    const counterStr = String(counter.currentCounter).padStart(3, '0');
    const orderNo = `${orderNoPrefix}${counterStr}`;

    const existing = await orderNoExists(orderNo, { orderNoPrefix, transaction });
    if (!existing) {
      await counter.save({ transaction });
      await onOrderNoGenerated?.(orderNo);
      return orderNo;
    }

    attempts += 1;
  }

  throw new Error(unavailableMessage);
};
