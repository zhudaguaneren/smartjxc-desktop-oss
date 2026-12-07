import { DataTypes, Model, Optional } from 'sequelize';
import sequelize from '../config/database';
import PurchaseOrder from './PurchaseOrder';
import Product from './Product';
import Supplier from './Supplier';

interface PurchaseItemAttributes {
  id: number;
  orderId: number;
  productId: number;
  supplierId?: number;
  quantity: number;
  returnedQty: number; // 已退货数量
  price: number;
  snapshot_product_name?: string;
  snapshot_product_code?: string;
  snapshot_product_spec?: string;
  snapshot_product_unit?: string;
  amount: number;
  taxRate?: number;
  taxAmount?: number;
  createdAt?: Date;
  updatedAt?: Date;
}

class PurchaseItem
  extends Model<PurchaseItemAttributes, Optional<PurchaseItemAttributes, 'id' | 'returnedQty'>>
  implements PurchaseItemAttributes
{
  public id!: number;
  public orderId!: number;
  public productId!: number;
  public supplierId?: number;
  public quantity!: number;
  public returnedQty!: number; // 已退货数量
  public price!: number;
  public snapshot_product_name?: string;
  public snapshot_product_code?: string;
  public snapshot_product_spec?: string;
  public snapshot_product_unit?: string;
  public amount!: number;
  public taxRate!: number;
  public taxAmount!: number;
  public readonly createdAt!: Date;
  public readonly updatedAt!: Date;
}

PurchaseItem.init(
  {
    id: {
      type: DataTypes.INTEGER,
      autoIncrement: true,
      primaryKey: true,
    },
    orderId: {
      type: DataTypes.INTEGER,
      allowNull: false,
      field: 'order_id',
    },
    productId: {
      type: DataTypes.INTEGER,
      allowNull: false,
      field: 'product_id',
    },
    supplierId: {
      type: DataTypes.INTEGER,
      allowNull: true,
      field: 'supplier_id',
    },
    quantity: {
      type: DataTypes.INTEGER,
      allowNull: false,
      validate: {
        min: 0,
        isInt: true,
      },
    },
    returnedQty: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 0,
      field: 'returned_qty',
      validate: {
        min: 0,
        isInt: true,
      },
    },
    price: {
      type: DataTypes.DECIMAL(10, 2),
      defaultValue: 0,
      validate: {
        min: 0,
        isDecimal: true,
      },
    },
    snapshot_product_name: {
      type: DataTypes.STRING(200),
      allowNull: true,
    },
    snapshot_product_code: {
      type: DataTypes.STRING(50),
      allowNull: true,
    },
    snapshot_product_spec: {
      type: DataTypes.STRING(100),
      allowNull: true,
    },
    snapshot_product_unit: {
      type: DataTypes.STRING(20),
      allowNull: true,
    },
    amount: {
      type: DataTypes.DECIMAL(12, 2),
      defaultValue: 0,
      validate: {
        min: 0,
        isDecimal: true,
      },
    },
    taxRate: {
      type: DataTypes.DECIMAL(5, 2),
      defaultValue: 0,
      field: 'tax_rate',
    },
    taxAmount: {
      type: DataTypes.DECIMAL(12, 2),
      defaultValue: 0,
      field: 'tax_amount',
    },
  },
  {
    sequelize,
    tableName: 'purchase_items',
  },
);

// 关联
PurchaseItem.belongsTo(PurchaseOrder, { foreignKey: 'orderId', as: 'order' });
PurchaseItem.belongsTo(Product, { foreignKey: 'productId', as: 'product' });
PurchaseItem.belongsTo(Supplier, { foreignKey: 'supplierId', as: 'supplier' });
PurchaseOrder.hasMany(PurchaseItem, { foreignKey: 'orderId', as: 'items' });

export default PurchaseItem;
