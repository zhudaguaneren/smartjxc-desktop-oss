import { DataTypes, Model, Optional } from 'sequelize';
import sequelize from '../config/database';
import Customer from './Customer';
import Product from './Product';

interface CustomerProductPriceAttributes {
  id: number;
  customerId: number;
  productId: number;
  price: number;
  remark?: string;
  createdAt?: Date;
  updatedAt?: Date;
}

class CustomerProductPrice
  extends Model<CustomerProductPriceAttributes, Optional<CustomerProductPriceAttributes, 'id'>>
  implements CustomerProductPriceAttributes
{
  public id!: number;
  public customerId!: number;
  public productId!: number;
  public price!: number;
  public remark?: string;
  public readonly createdAt!: Date;
  public readonly updatedAt!: Date;
}

CustomerProductPrice.init(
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
    },
    productId: {
      type: DataTypes.INTEGER,
      allowNull: false,
      field: 'product_id',
    },
    price: {
      type: DataTypes.DECIMAL(10, 2),
      allowNull: false,
      validate: {
        min: 0,
        isDecimal: true,
      },
    },
    remark: {
      type: DataTypes.STRING(200),
      allowNull: true,
      comment: '备注（如：协议价、批量价等）',
    },
  },
  {
    sequelize,
    tableName: 'customer_product_prices',
    indexes: [
      {
        unique: true,
        fields: ['customer_id', 'product_id'],
        name: 'uk_customer_product',
      },
    ],
  },
);

// 关联关系
CustomerProductPrice.belongsTo(Customer, { foreignKey: 'customerId', as: 'customer' });
CustomerProductPrice.belongsTo(Product, { foreignKey: 'productId', as: 'product' });
Customer.hasMany(CustomerProductPrice, { foreignKey: 'customerId', as: 'productPrices' });
Product.hasMany(CustomerProductPrice, { foreignKey: 'productId', as: 'customerPrices' });

export default CustomerProductPrice;
