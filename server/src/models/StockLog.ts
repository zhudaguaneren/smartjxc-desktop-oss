import { DataTypes, Model, Optional } from 'sequelize';
import sequelize from '../config/database';
import Product from './Product';

// 库存变动类型
export type StockLogType =
  | 'purchase_in'
  | 'sales_out'
  | 'sales_return'
  | 'purchase_return'
  | 'adjust'
  | 'transfer'
  | 'advance_delivery_out'
  | 'advance_delivery_cancel';

interface StockLogAttributes {
  id: number;
  productId: number;
  userId?: number;
  type: StockLogType;
  quantity: number;
  beforeQty: number;
  afterQty: number;
  refType?: string;
  refId?: number;
  remark?: string;
  costPriceSnapshot?: string | null;
  amountSnapshot?: string | null;
  createdAt?: Date;
  updatedAt?: Date;
}

type StockLogCreationAttributes = Optional<StockLogAttributes, 'id'>;

class StockLog
  extends Model<StockLogAttributes, StockLogCreationAttributes>
  implements StockLogAttributes
{
  public id!: number;
  public productId!: number;
  public userId?: number;
  public type!: StockLogType;
  public quantity!: number;
  public beforeQty!: number;
  public afterQty!: number;
  public refType?: string;
  public refId?: number;
  public remark?: string;
  public costPriceSnapshot?: string | null;
  public amountSnapshot?: string | null;
  public readonly createdAt!: Date;
  public readonly updatedAt!: Date;
}

StockLog.init(
  {
    id: {
      type: DataTypes.INTEGER,
      autoIncrement: true,
      primaryKey: true,
    },
    productId: {
      type: DataTypes.INTEGER,
      allowNull: false,
      field: 'product_id',
    },
    userId: {
      type: DataTypes.INTEGER,
      allowNull: true,
      field: 'user_id',
    },
    type: {
      type: DataTypes.STRING(50), // 改为 STRING 类型，避免 ENUM 同步问题
      allowNull: false,
    },
    quantity: {
      type: DataTypes.INTEGER,
      allowNull: false,
    },
    beforeQty: {
      type: DataTypes.INTEGER,
      defaultValue: 0,
      field: 'before_qty',
    },
    afterQty: {
      type: DataTypes.INTEGER,
      defaultValue: 0,
      field: 'after_qty',
    },
    refType: {
      type: DataTypes.STRING(50),
      allowNull: true,
      field: 'ref_type',
    },
    refId: {
      type: DataTypes.INTEGER,
      allowNull: true,
      field: 'ref_id',
    },
    remark: {
      type: DataTypes.TEXT,
      allowNull: true,
    },
    costPriceSnapshot: {
      type: DataTypes.DECIMAL(12, 2),
      allowNull: true,
      defaultValue: null,
      field: 'cost_price_snapshot',
    },
    amountSnapshot: {
      type: DataTypes.DECIMAL(24, 2),
      allowNull: true,
      defaultValue: null,
      field: 'amount_snapshot',
    },
  },
  {
    sequelize,
    tableName: 'stock_logs',
  },
);

// 关联
StockLog.belongsTo(Product, { foreignKey: 'productId', as: 'product' });

export default StockLog;
