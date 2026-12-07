import { DataTypes, Model, Optional } from 'sequelize';
import sequelize from '../config/database';

interface OrderCounterAttributes {
  id: number;
  orderType: string;
  counterDate: string;
  currentCounter: number;
  createdAt?: Date;
  updatedAt?: Date;
}

class OrderCounter
  extends Model<OrderCounterAttributes, Optional<OrderCounterAttributes, 'id'>>
  implements OrderCounterAttributes
{
  public id!: number;
  public orderType!: string;
  public counterDate!: string;
  public currentCounter!: number;
  public readonly createdAt!: Date;
  public readonly updatedAt!: Date;
}

OrderCounter.init(
  {
    id: {
      type: DataTypes.INTEGER,
      autoIncrement: true,
      primaryKey: true,
    },
    orderType: {
      type: DataTypes.STRING(50),
      allowNull: false,
      field: 'order_type',
    },
    counterDate: {
      type: DataTypes.DATEONLY,
      allowNull: false,
      field: 'counter_date',
    },
    currentCounter: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 0,
      field: 'current_counter',
    },
    createdAt: {
      type: DataTypes.DATE,
      field: 'created_at',
    },
    updatedAt: {
      type: DataTypes.DATE,
      field: 'updated_at',
    },
  },
  {
    sequelize,
    tableName: 'order_counters',
    timestamps: true,
    indexes: [
      {
        unique: true,
        fields: ['order_type', 'counter_date'],
      },
    ],
  },
);

export default OrderCounter;
