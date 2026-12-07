import { DataTypes, Model, Optional } from 'sequelize';
import sequelize from '../config/database';

interface CustomerAttributes {
  id: number;
  code: string;
  name: string;
  shortName?: string;
  contact?: string;
  phone?: string;
  address?: string;
  balance: number;
  creditPeriod: number;
  status: number;
  paymentMethod?: string;
  remark?: string;
  createdAt?: Date;
  updatedAt?: Date;
}

class Customer
  extends Model<
    CustomerAttributes,
    Optional<CustomerAttributes, 'id' | 'balance' | 'creditPeriod' | 'status'>
  >
  implements CustomerAttributes
{
  public id!: number;
  public code!: string;
  public name!: string;
  public shortName?: string;
  public contact?: string;
  public phone?: string;
  public address?: string;
  public balance!: number;
  public creditPeriod!: number;
  public status!: number;
  public paymentMethod?: string;
  public remark?: string;
  public readonly createdAt!: Date;
  public readonly updatedAt!: Date;
}

Customer.init(
  {
    id: {
      type: DataTypes.INTEGER,
      autoIncrement: true,
      primaryKey: true,
    },
    code: {
      type: DataTypes.STRING(50),
      allowNull: true,
      unique: false, // 修复: 移除unique约束，避免多个NULL冲突
    },
    name: {
      type: DataTypes.STRING(200),
      allowNull: false,
    },
    shortName: {
      type: DataTypes.STRING(100),
      allowNull: true,
      field: 'short_name',
      comment: '客户简称',
    },
    contact: {
      type: DataTypes.STRING(50),
      allowNull: true,
    },
    phone: {
      type: DataTypes.STRING(20),
      allowNull: true,
    },
    address: {
      type: DataTypes.TEXT,
      allowNull: true,
    },
    balance: {
      type: DataTypes.DECIMAL(12, 2),
      defaultValue: 0,
      comment: '应收余额',
    },
    creditPeriod: {
      type: DataTypes.INTEGER,
      defaultValue: 30,
      field: 'credit_period',
      comment: '应收账期（天）',
    },
    status: {
      type: DataTypes.TINYINT,
      defaultValue: 1,
    },
    paymentMethod: {
      type: DataTypes.STRING(50),
      allowNull: true,
      field: 'payment_method',
      comment: '收款方式: corporate_transfer, private_account, qr_code',
    },
    remark: {
      type: DataTypes.TEXT,
      allowNull: true,
    },
  },
  {
    sequelize,
    tableName: 'customers',
  },
);

export default Customer;
