import { DataTypes, Model, Optional } from 'sequelize';
import sequelize from '../config/database';

interface SupplierAttributes {
  id: number;
  code: string;
  name: string;
  contact?: string;
  phone?: string;
  address?: string;
  balance: number;
  paymentTerms?: number;
  paymentMethod?: string;
  status: number;
  remark?: string;
  createdAt?: Date;
  updatedAt?: Date;
}

type SupplierCreationAttributes = Optional<
  SupplierAttributes,
  'id' | 'balance' | 'paymentTerms' | 'paymentMethod' | 'status'
>;

class Supplier
  extends Model<SupplierAttributes, SupplierCreationAttributes>
  implements SupplierAttributes
{
  public id!: number;
  public code!: string;
  public name!: string;
  public contact?: string;
  public phone?: string;
  public address?: string;
  public balance!: number;
  public paymentTerms?: number;
  public paymentMethod?: string;
  public status!: number;
  public remark?: string;
  public readonly createdAt!: Date;
  public readonly updatedAt!: Date;
}

Supplier.init(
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
      comment: '应付余额',
    },
    paymentTerms: {
      type: DataTypes.INTEGER,
      defaultValue: 0,
      comment: '应付帐期（天）',
    },
    paymentMethod: {
      type: DataTypes.STRING(20),
      allowNull: true,
      defaultValue: 'public_transfer',
      comment:
        '付款方式：public_transfer-对公转账，private_transfer-对私转账，credit_card-信用卡支付',
    },
    status: {
      type: DataTypes.TINYINT,
      defaultValue: 1,
    },
    remark: {
      type: DataTypes.TEXT,
      allowNull: true,
    },
  },
  {
    sequelize,
    tableName: 'suppliers',
  },
);

export default Supplier;
