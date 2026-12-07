import { DataTypes, Model, Optional } from 'sequelize';
import sequelize from '../config/database';
import User from './User';

interface FinanceLogAttributes {
  id: number;
  type: 'receivable' | 'payable' | 'receive' | 'pay';
  targetType: 'customer' | 'supplier';
  targetId: number;
  amount: number;
  paymentMethod?: string;
  refType?: string;
  refId?: number;
  remark?: string;
  createdBy?: number;
  createdAt?: Date;
  updatedAt?: Date;
}

class FinanceLog
  extends Model<FinanceLogAttributes, Optional<FinanceLogAttributes, 'id'>>
  implements FinanceLogAttributes
{
  public id!: number;
  public type!: 'receivable' | 'payable' | 'receive' | 'pay';
  public targetType!: 'customer' | 'supplier';
  public targetId!: number;
  public amount!: number;
  public paymentMethod?: string;
  public refType?: string;
  public refId?: number;
  public remark?: string;
  public createdBy?: number;
  public readonly createdAt!: Date;
  public readonly updatedAt!: Date;
}

FinanceLog.init(
  {
    id: {
      type: DataTypes.INTEGER,
      autoIncrement: true,
      primaryKey: true,
    },
    type: {
      type: DataTypes.ENUM('receivable', 'payable', 'receive', 'pay'),
      allowNull: false,
    },
    targetType: {
      type: DataTypes.ENUM('customer', 'supplier'),
      allowNull: false,
      field: 'target_type',
    },
    targetId: {
      type: DataTypes.INTEGER,
      allowNull: false,
      field: 'target_id',
    },
    amount: {
      type: DataTypes.DECIMAL(12, 2),
      allowNull: false,
    },
    paymentMethod: {
      type: DataTypes.STRING(50),
      allowNull: true,
      field: 'payment_method',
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
    createdBy: {
      type: DataTypes.INTEGER,
      allowNull: true,
      field: 'created_by',
    },
  },
  {
    sequelize,
    tableName: 'finance_logs',
  },
);

// 关联
FinanceLog.belongsTo(User, { foreignKey: 'createdBy', as: 'creator' });

export default FinanceLog;
