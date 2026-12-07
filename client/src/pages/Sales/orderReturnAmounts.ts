import Decimal from "decimal.js";

type AmountLike = number | string | null | undefined;
type ReturnAmountItem = {
  amount?: AmountLike;
  price?: AmountLike;
  quantity?: AmountLike;
  originalQty?: AmountLike;
};

const money = (value: Decimal): number =>
  value.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toNumber();

// 与后台一致：历史单价舍入不能改变原成交金额，分次退货按累计金额分摊。
export const calculateReturnedLineAmount = (
  item: ReturnAmountItem,
  returnedQty: AmountLike,
): number => {
  const quantity = new Decimal(item.quantity ?? item.originalQty ?? 0);
  const returned = Decimal.max(0, new Decimal(returnedQty ?? 0));
  if (quantity.gt(0) && item.amount !== null && item.amount !== undefined) {
    return money(
      Decimal.max(0, new Decimal(item.amount))
        .mul(Decimal.min(returned, quantity))
        .div(quantity),
    );
  }
  return money(new Decimal(money(new Decimal(item.price ?? 0))).mul(returned));
};

export const calculateReturnPreview = (
  item: ReturnAmountItem & {
    returnedQty: AmountLike;
    returnQuantity: AmountLike;
  },
): number =>
  money(
    new Decimal(
      calculateReturnedLineAmount(
        item,
        new Decimal(item.returnedQty ?? 0)
          .plus(item.returnQuantity ?? 0)
          .toString(),
      ),
    ).minus(calculateReturnedLineAmount(item, item.returnedQty)),
  );

export const sumReturnAmounts = (values: number[]): number =>
  money(values.reduce((sum, value) => sum.plus(value), new Decimal(0)));
