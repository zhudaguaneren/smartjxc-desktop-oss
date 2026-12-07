import { DataTypes, Model, Optional } from 'sequelize';
import sequelize from '../config/database';

interface CustomerAddressAttributes {
  id: number;
  customerId: number;
  contactPerson?: string;
  contactPhone?: string;
  branchName?: string;
  address: string;
  isDefault: number;
  createdAt?: Date;
  updatedAt?: Date;
}

type CustomerAddressCreationAttributes = Optional<CustomerAddressAttributes, 'id' | 'isDefault'>;

class CustomerAddress
  extends Model<CustomerAddressAttributes, CustomerAddressCreationAttributes>
  implements CustomerAddressAttributes
{
  public id!: number;
  public customerId!: number;
  public contactPerson?: string;
  public contactPhone?: string;
  public branchName?: string;
  public address!: string;
  public isDefault!: number;
  public readonly createdAt!: Date;
  public readonly updatedAt!: Date;
}

CustomerAddress.init(
  {
    id: {
      type: DataTypes.INTEGER,
      autoIncrement: true,
      primaryKey: true,
    },
    customerId: {
      type: DataTypes.INTEGER,
      allowNull: false,
      field: 'customer_id',
      comment: '客户ID',
    },
    contactPerson: {
      type: DataTypes.STRING(50),
      allowNull: true,
      field: 'contact_person',
      comment: '联系人',
    },
    contactPhone: {
      type: DataTypes.STRING(20),
      allowNull: true,
      field: 'contact_phone',
      comment: '联系电话',
    },
    branchName: {
      type: DataTypes.STRING(100),
      allowNull: true,
      field: 'branch_name',
      comment: '分公司/部门名称',
    },
    address: {
      type: DataTypes.TEXT,
      allowNull: false,
      comment: '详细地址',
    },
    isDefault: {
      type: DataTypes.TINYINT,
      defaultValue: 0,
      field: 'is_default',
      comment: '是否默认地址',
    },
  },
  {
    sequelize,
    tableName: 'customer_addresses',
  },
);

export default CustomerAddress;
