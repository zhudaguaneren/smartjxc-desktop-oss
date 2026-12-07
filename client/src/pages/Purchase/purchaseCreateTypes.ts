import type { Product } from "../../services/products";
import type { Supplier, SupplierBoundProduct } from "../../services/suppliers";
import type { SupplierBindingOption } from "../../services/purchases";
import type { SearchSelectOption } from "../../components/SearchSelect/index";

export interface ProductItem {
  salesItemId?: number;
  productId: number;
  name: string;
  code: string;
  price: number | null;
  quantity: number;
  pendingPurchaseQty?: number;
  unit: string;
  stockQty?: number;
  taxRate?: number | string;
  supplierBindings: SupplierBindingOption[];
  selectedSupplierId?: number | null;
  purchaseSelected?: boolean;
}

export interface ProductDetail extends Product {
  stockQty?: number;
  suppliers?: SupplierBindingOption[];
}

export type SupplierOption = Supplier;
export type ProductSearchOption = SearchSelectOption<SupplierBoundProduct>;
