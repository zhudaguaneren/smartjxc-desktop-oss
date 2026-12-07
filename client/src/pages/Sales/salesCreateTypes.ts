import type { Customer } from "../../services/customers";
import type { CreateSalesOrderPayload } from "../../services/sales";

export interface ProductItem {
  productId: number;
  name: string;
  code: string;
  price: number;
  quantity: number;
  unit: string;
  stockQty?: number;
  customerId?: number;
  deliveryAddressId?: number;
  spec?: string;
  suppliers?: { id: number; name: string }[];
  customerPriceValue?: number;
  itemRemark?: string;
}

export type CustomerOption = Customer;
export type DeliveryAddressId = number | "primary";
export type SnapshotData = Pick<
  CreateSalesOrderPayload,
  | "snapshot_customer_name"
  | "snapshot_customer_contact"
  | "snapshot_customer_phone"
  | "snapshot_customer_address"
>;
export type DeliveryAddressOption = { label: string; value: DeliveryAddressId };

export interface InsufficientStockItem extends ProductItem {
  shortage: number;
  stockQty: number;
}
