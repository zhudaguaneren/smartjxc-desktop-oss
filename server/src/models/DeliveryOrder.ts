import { DataTypes, Model, Optional } from 'sequelize';
import sequelize from '../config/database';
import SalesOrder from './SalesOrder';
import Customer from './Customer';
import User from './User';

// 送货订单状态类型
type DeliveryOrderStatusType = 'pending' | 'delivered' | 'cancelled';

interface DeliveryOrderAttributes {
  id: number;
  deliveryNo: string;
  salesOrderId: number;
  customerId: number;
  status: DeliveryOrderStatusType;
  deliveryDate?: string;
  expectedDate?: string;
  deliveryAddress?: string;
  contactPerson?: string;
  contactPhone?: string;
  remark?: string;
  createdBy?: number;
  createdAt?: Date;
  updatedAt?: Date;
}

class DeliveryOrder
  extends Model<DeliveryOrderAttributes, Optional<DeliveryOrderAttributes, 'id' | 'status'>>
  implements DeliveryOrderAttributes
{
  public id!: number;
  public deliveryNo!: string;
  public salesOrderId!: number;
  public customerId!: number;
  public status!: DeliveryOrderStatusType;
  public deliveryDate?: string;
  public expectedDate?: string;
  public deliveryAddress?: string;
  public contactPerson?: string;
  public contactPhone?: string;
  public remark?: string;
  public createdBy?: number;
  public readonly createdAt!: Date;
  public readonly updatedAt!: Date;
}

DeliveryOrder.init(
  {
    id: {
      type: DataTypes.INTEGER,
      autoIncrement: true,
      primaryKey: true,
    },
    deliveryNo: {
      type: DataTypes.STRING(50),
      allowNull: false,
      unique: true,
      field: 'delivery_no',
    },
    salesOrderId: {
      type: DataTypes.INTEGER,
      allowNull: false,
      field: 'sales_order_id',
    },
    customerId: {
      type: DataTypes.INTEGER,
      allowNull: false,
      field: 'customer_id',
    },
    status: {
      type: DataTypes.ENUM('pending', 'delivered', 'cancelled'),
      defaultValue: 'pending',
    },
    deliveryDate: {
      type: DataTypes.DATEONLY,
      allowNull: true,
      field: 'delivery_date',
      comment: '实际送货日期',
    },
    expectedDate: {
      type: DataTypes.DATEONLY,
      allowNull: true,
      field: 'expected_date',
      comment: '预计送货日期',
    },
    deliveryAddress: {
      type: DataTypes.TEXT,
      allowNull: true,
      field: 'delivery_address',
    },
    contactPerson: {
      type: DataTypes.STRING(50),
      allowNull: true,
      field: 'contact_person',
    },
    contactPhone: {
      type: DataTypes.STRING(20),
      allowNull: true,
      field: 'contact_phone',
    },
    remark: {
      type: DataTypes.TEXT,
      allowNull: true,
    },
    createdBy: {
      type: DataTypes.INTEGER,
      allowNull: true,
      field: 'created_by',
    },
  },
  {
    sequelize,
    tableName: 'delivery_orders',
  },
);

// 关联
DeliveryOrder.belongsTo(SalesOrder, { foreignKey: 'salesOrderId', as: 'salesOrder' });
DeliveryOrder.belongsTo(Customer, { foreignKey: 'customerId', as: 'customer' });
DeliveryOrder.belongsTo(User, { foreignKey: 'createdBy', as: 'creator' });

export default DeliveryOrder;
