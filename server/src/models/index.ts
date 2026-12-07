import sequelize from '../config/database';
import User from './User';
import ApiAccessKey from './ApiAccessKey';
import Category from './Category';
import Product from './Product';
import Supplier from './Supplier';
import ProductSupplier from './ProductSupplier';
import Customer from './Customer';
import PurchaseOrder from './PurchaseOrder';
import PurchaseItem from './PurchaseItem';
import SalesOrder from './SalesOrder';
import SalesItem from './SalesItem';
import StockLog from './StockLog';
import StockAdjustmentRequest from './StockAdjustmentRequest';
import Stocktake from './Stocktake';
import StocktakeItem from './StocktakeItem';
import FinanceLog from './FinanceLog';
import FinancePaymentRequest from './FinancePaymentRequest';
import BackupLog from './BackupLog';
import SystemConfig from './SystemConfig';
import SystemLog from './SystemLog';
import Quote from './Quote';
import QuoteItem from './QuoteItem';
import CustomerAddress from './CustomerAddress';
import DeliveryOrder from './DeliveryOrder';
import DeliveryItem from './DeliveryItem';
import CustomerProductPrice from './CustomerProductPrice';
import OrderCounter from './OrderCounter';
import SupplierCategory from './SupplierCategory';
import UserPreference from './UserPreference';

// 定义模型关联
// 注意：部分关联已在各个模型文件中定义（如 PurchaseItem.ts, PurchaseOrder.ts, SalesItem.ts 等）

// PurchaseOrder 关联
PurchaseOrder.belongsTo(Supplier, { foreignKey: 'supplierId', as: 'purchaseSupplier' });
SalesOrder.belongsTo(Customer, { foreignKey: 'customerId', as: 'salesCustomer' }); // Add this line to associate SalesOrder with Customer
SalesOrder.hasMany(DeliveryOrder, { foreignKey: 'salesOrderId', as: 'deliveryOrders' });

User.hasMany(FinancePaymentRequest, {
  foreignKey: 'createdBy',
  as: 'financePaymentRequests',
  onDelete: 'CASCADE',
  onUpdate: 'CASCADE',
});
FinancePaymentRequest.belongsTo(User, {
  foreignKey: 'createdBy',
  as: 'creator',
  onDelete: 'CASCADE',
  onUpdate: 'CASCADE',
});

// Quote 关联
Quote.belongsTo(SalesOrder, { foreignKey: 'convertedOrderId', as: 'convertedOrder' });
SalesOrder.hasOne(Quote, { foreignKey: 'convertedOrderId', as: 'quote' });

// Supplier 反向关联
Supplier.hasMany(PurchaseOrder, { foreignKey: 'supplierId', as: 'purchaseOrders' });

// Customer 反向关联
// Customer 反向关联
Customer.hasMany(SalesOrder, { foreignKey: 'customerId', as: 'salesOrders' });
Customer.hasMany(CustomerAddress, { foreignKey: 'customerId', as: 'addresses' });
CustomerAddress.belongsTo(Customer, { foreignKey: 'customerId', as: 'customer' });
// Product 默认供应商关联 (一对多)
Product.belongsTo(Supplier, { foreignKey: 'supplierId', as: 'defaultSupplier' });
Supplier.hasMany(Product, { foreignKey: 'supplierId', as: 'defaultProducts' });

// Product 和 Supplier 多对多关联
Product.belongsToMany(Supplier, {
  through: ProductSupplier,
  foreignKey: 'productId',
  otherKey: 'supplierId',
  as: 'suppliers',
});

Supplier.belongsToMany(Product, {
  through: ProductSupplier,
  foreignKey: 'supplierId',
  otherKey: 'productId',
  as: 'products',
});

// Supplier 和 Category 多对多关联（供应商绑定分类）
Supplier.belongsToMany(Category, {
  through: SupplierCategory,
  foreignKey: 'supplierId',
  otherKey: 'categoryId',
  as: 'categories',
});

Category.belongsToMany(Supplier, {
  through: SupplierCategory,
  foreignKey: 'categoryId',
  otherKey: 'supplierId',
  as: 'suppliers',
});

// StockLog 关联
StockAdjustmentRequest.belongsTo(User, {
  foreignKey: 'createdBy',
  as: 'creator',
  onDelete: 'CASCADE',
  onUpdate: 'CASCADE',
});
StockLog.belongsTo(Product, { foreignKey: 'productId', as: 'stockLogProduct' });
StockLog.belongsTo(User, { foreignKey: 'userId', as: 'stockLogUser' });

// FinanceLog 操作人关联已在模型中通过 createdBy/creator 定义。
FinanceLog.belongsTo(Customer, { foreignKey: 'targetId', constraints: false, as: 'customer' });
FinanceLog.belongsTo(Supplier, { foreignKey: 'targetId', constraints: false, as: 'supplier' });

// SystemLog 关联
SystemLog.belongsTo(User, { foreignKey: 'userId', as: 'logUser' });

// UserPreference 关联
User.hasMany(UserPreference, { foreignKey: 'userId', as: 'preferences' });
UserPreference.belongsTo(User, { foreignKey: 'userId', as: 'user' });

export {
  sequelize,
  User,
  ApiAccessKey,
  Category,
  Product,
  Supplier,
  Customer,
  PurchaseOrder,
  PurchaseItem,
  SalesOrder,
  SalesItem,
  StockLog,
  StockAdjustmentRequest,
  Stocktake,
  StocktakeItem,
  FinanceLog,
  BackupLog,
  SystemConfig,
  ProductSupplier,
  SystemLog,
  Quote,
  QuoteItem,
  CustomerAddress,
  DeliveryOrder,
  DeliveryItem,
  CustomerProductPrice,
  OrderCounter,
  SupplierCategory,
  UserPreference,
  FinancePaymentRequest,
};
