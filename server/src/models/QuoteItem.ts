import { DataTypes, Model, Optional } from 'sequelize';
import sequelize from '../config/database';
import Quote from './Quote';
import Product from './Product';

interface QuoteItemAttributes {
  id: number;
  quoteId: number;
  productId: number;
  quantity: number;
  price: number;
  snapshot_product_name?: string;
  snapshot_product_code?: string;
  snapshot_product_spec?: string;
  snapshot_product_unit?: string;
  amount: number;
  createdAt?: Date;
  updatedAt?: Date;
}

class QuoteItem
  extends Model<QuoteItemAttributes, Optional<QuoteItemAttributes, 'id'>>
  implements QuoteItemAttributes
{
  public id!: number;
  public quoteId!: number;
  public productId!: number;
  public quantity!: number;
  public price!: number;
  public snapshot_product_name?: string;
  public snapshot_product_code?: string;
  public snapshot_product_spec?: string;
  public snapshot_product_unit?: string;
  public amount!: number;
  public readonly createdAt!: Date;
  public readonly updatedAt!: Date;
}

QuoteItem.init(
  {
    id: {
      type: DataTypes.INTEGER,
      autoIncrement: true,
      primaryKey: true,
    },
    quoteId: {
      type: DataTypes.INTEGER,
      allowNull: false,
      field: 'quote_id',
    },
    productId: {
      type: DataTypes.INTEGER,
      allowNull: false,
      field: 'product_id',
    },
    quantity: {
      type: DataTypes.INTEGER,
      allowNull: false,
    },
    price: {
      type: DataTypes.DECIMAL(10, 2),
      defaultValue: 0,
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
    },
  },
  {
    sequelize,
    tableName: 'quote_items',
  },
);

// 关联
QuoteItem.belongsTo(Quote, { foreignKey: 'quoteId', as: 'quote' });
QuoteItem.belongsTo(Product, { foreignKey: 'productId', as: 'product' });
Quote.hasMany(QuoteItem, { foreignKey: 'quoteId', as: 'items' });

export default QuoteItem;
