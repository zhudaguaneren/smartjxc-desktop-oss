import { DataTypes, Model, Optional } from 'sequelize';
import sequelize from '../config/database';
import DeliveryOrder from './DeliveryOrder';
import SalesItem from './SalesItem';
import Product from './Product';

interface DeliveryItemAttributes {
  id: number;
  deliveryOrderId: number;
  salesItemId: number;
  productId: number;
  quantity: number;
  snapshot_product_name?: string;
  snapshot_product_code?: string;
  snapshot_product_spec?: string;
  snapshot_product_unit?: string;
  createdAt?: Date;
  updatedAt?: Date;
}

class DeliveryItem
  extends Model<DeliveryItemAttributes, Optional<DeliveryItemAttributes, 'id'>>
  implements DeliveryItemAttributes
{
  public id!: number;
  public deliveryOrderId!: number;
  public salesItemId!: number;
  public productId!: number;
  public quantity!: number;
  public snapshot_product_name?: string;
  public snapshot_product_code?: string;
  public snapshot_product_spec?: string;
  public snapshot_product_unit?: string;
  public readonly createdAt!: Date;
  public readonly updatedAt!: Date;
}

DeliveryItem.init(
  {
    id: {
      type: DataTypes.INTEGER,
      autoIncrement: true,
      primaryKey: true,
    },
    deliveryOrderId: {
      type: DataTypes.INTEGER,
      allowNull: false,
      field: 'delivery_order_id',
    },
    salesItemId: {
      type: DataTypes.INTEGER,
      allowNull: false,
      field: 'sales_item_id',
    },
    productId: {
      type: DataTypes.INTEGER,
      allowNull: false,
      field: 'product_id',
    },
    quantity: {
      type: DataTypes.INTEGER,
      allowNull: false,
      validate: {
        min: 1,
        isInt: true,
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
  },
  {
    sequelize,
    tableName: 'delivery_items',
  },
);

// 关联
DeliveryItem.belongsTo(DeliveryOrder, { foreignKey: 'deliveryOrderId', as: 'deliveryOrder' });
DeliveryItem.belongsTo(SalesItem, { foreignKey: 'salesItemId', as: 'salesItem' });
DeliveryItem.belongsTo(Product, { foreignKey: 'productId', as: 'product' });
DeliveryOrder.hasMany(DeliveryItem, { foreignKey: 'deliveryOrderId', as: 'items' });

export default DeliveryItem;
