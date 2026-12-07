import type { Customer } from '../../services/customers';
import type { Product } from '../../services/products';
import type { SearchSelectOption } from '../../components/SearchSelect/index';
import type { SalesOrderReadDto, OrderItemReadDto } from '@shared/contracts/order-read';

export interface SalesItem extends OrderItemReadDto {
  product: {
    id: number;
    name: string;
    code: string;
    unit: string;
    stockQty?: number;
    spec?: string;
    defaultSupplier?: { id: number; name: string };
    suppliers?: { id: number; name: string }[];
  };
  snapshot_product_name?: string;
  snapshot_product_code?: string;
  snapshot_product_spec?: string;
  snapshot_product_unit?: string;
  snapshot_address?: string;
  snapshot_branch_name?: string;
  snapshot_contact_person?: string;
  snapshot_contact_phone?: string;
  receivedQty?: number; // 已到货数量(分批送货)
  deliveredQty?: number; // 已送货数量(分批送货)
  amount: number;
  item_remark?: string;
}

export interface SalesOrder extends SalesOrderReadDto {
  customer: { id: number; name: string; contact?: string; phone?: string; address?: string; shortName?: string; };
  snapshot_customer_short_name?: string;
  snapshot_customer_name?: string;
  snapshot_customer_contact?: string;
  snapshot_customer_phone?: string;
  snapshot_customer_address?: string;
  receivedAmount: number;
  paymentMethod?: string;
  needSplitDelivery?: boolean; // 是否需要分批送货
  deliveryStatus?: 'pending' | 'partial' | 'completed' | null; // 送货状态
  remark?: string;
  createdAt: string;
  creator?: { id: number; username: string; realName?: string; };
  items: SalesItem[];
}


export interface EditItem {
  itemId?: number;
  productId: number;
  name: string;
  code: string;
  price: number;
  quantity: number;
  unit: string;
  deliveryAddressId?: number;
  snapshot_address?: string;
  snapshot_branch_name?: string;
  snapshot_contact_person?: string;
  snapshot_contact_phone?: string;
  itemRemark?: string;
}

export interface ReturnItem {
  itemId: number;
  productId: number;
  name: string;
  code: string;
  unit: string;
  price: number;
  originalQty: number;
  amount: number;
  returnedQty: number;
  maxQuantity: number;
  returnQuantity: number;
}

export interface InsufficientStockItem extends SalesItem {
  name: string;
  unit: string;
  shortage: number;
}

export type CustomerOption = Customer;
export type SelectableProduct = Product;
export type ProductSearchOption = SearchSelectOption<SelectableProduct>;
export type DeliveryAddressId = number | 'primary' | null;
export type DeliveryAddressOption = { label: string; value: Exclude<DeliveryAddressId, null> };

const RECEIVABLE_SALES_STATUSES = new Set(['in_progress', 'completed', 'partially_returned']);

export const canRecordSalesPayment = (
  status: string,
  hasReceivePermission: boolean,
  unpaidAmount: number,
): boolean =>
  hasReceivePermission && unpaidAmount > 0 && RECEIVABLE_SALES_STATUSES.has(status);
