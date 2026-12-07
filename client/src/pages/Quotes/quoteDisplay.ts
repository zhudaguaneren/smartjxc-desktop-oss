import Decimal from 'decimal.js';
import type { QuoteItem, QuoteOrder } from '../../services/quotes';

// 历史快照优先；显式空字符串表示原单已清空，不回退到当前主档。
export const resolveQuoteContactFields = (quote: QuoteOrder) => ({
  contactPerson: quote.snapshot_customer_contact ?? quote.contactPerson ?? quote.customer?.contact,
  contactPhone: quote.snapshot_customer_phone ?? quote.contactPhone ?? quote.customer?.phone,
});

export const resolveQuoteItemFields = (item: QuoteItem) => ({
  productName: item.snapshot_product_name ?? item.productName ?? item.product?.name,
  productCode: item.snapshot_product_code ?? item.productCode ?? item.product?.code,
  unit: item.snapshot_product_unit ?? item.unit ?? item.product?.unit,
  productSpec: item.snapshot_product_spec ?? item.productSpec ?? item.product?.spec,
});

export const mapQuoteForDisplay = (quote: QuoteOrder): QuoteOrder => ({
  ...quote,
  quoteNumber: quote.quoteNumber || quote.quoteNo,
  customerName: quote.snapshot_customer_name ?? quote.customerName ?? quote.customer?.name,
  ...resolveQuoteContactFields(quote),
  customerAddress: quote.snapshot_customer_address ?? quote.customerAddress ?? quote.customer?.address,
  items: (quote.items || []).map((item) => ({
    ...item,
    ...resolveQuoteItemFields(item),
    amount: item.amount ?? new Decimal(item.quantity).times(item.price).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toNumber(),
  })),
});
