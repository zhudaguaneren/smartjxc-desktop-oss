import { DataTypes, Model, Optional } from 'sequelize';
import sequelize from '../config/database';
import Category from './Category';

interface ProductAttributes {
  id: number;
  code: string;
  name: string;
  categoryId?: number;
  unit?: string;
  spec?: string;
  costPrice: number;
  salePrice: number;
  stockQty: number;
  minStock: number;
  maxStock: number; // 添加 maxStock 字段
  supplierId?: number; // 添加 supplierId 字段
  purchaseLeadDays?: number | null;
  minOrderQty: number;
  packageMultiple: number;
  status: number;
  remark?: string;
  createdAt?: Date;
  updatedAt?: Date;
}

// 更新可选属性

class Product
  extends Model<
    ProductAttributes,
    Optional<
      ProductAttributes,
      | 'id'
      | 'stockQty'
      | 'minStock'
      | 'maxStock'
      | 'status'
      | 'purchaseLeadDays'
      | 'minOrderQty'
      | 'packageMultiple'
    >
  >
  implements ProductAttributes
{
  public id!: number;
  public code!: string;
  public name!: string;
  public categoryId?: number;
  public unit?: string;
  public spec?: string;
  public costPrice!: number;
  public salePrice!: number;
  public stockQty!: number;
  public minStock!: number;
  public maxStock!: number; // 添加 maxStock 字段
  public supplierId?: number; // 添加 supplierId 字段
  public purchaseLeadDays?: number | null;
  public minOrderQty!: number;
  public packageMultiple!: number;
  public status!: number;
  public remark?: string;
  public readonly createdAt!: Date;
  public readonly updatedAt!: Date;
}

Product.init(
  {
    id: {
      type: DataTypes.INTEGER,
      autoIncrement: true,
      primaryKey: true,
    },
    code: {
      type: DataTypes.STRING(50),
      allowNull: false,
      unique: true,
    },
    name: {
      type: DataTypes.STRING(200),
      allowNull: false,
      validate: {
        notEmpty: { msg: '商品名称不能为空或仅包含空白字符' },
      },
    },
    categoryId: {
      type: DataTypes.INTEGER,
      allowNull: true,
      field: 'category_id',
    },
    unit: {
      type: DataTypes.STRING(20),
      allowNull: true,
    },
    spec: {
      type: DataTypes.STRING(100),
      allowNull: true,
    },
    costPrice: {
      type: DataTypes.DECIMAL(10, 2),
      defaultValue: 0,
      field: 'cost_price',
      validate: {
        min: 0,
        isDecimal: true,
      },
    },
    salePrice: {
      type: DataTypes.DECIMAL(10, 2),
      defaultValue: 0,
      field: 'sale_price',
      validate: {
        min: 0,
        isDecimal: true,
      },
    },
    stockQty: {
      type: DataTypes.INTEGER,
      defaultValue: 0,
      field: 'stock_qty',
      validate: {
        isInt: true,
      },
    },
    minStock: {
      type: DataTypes.INTEGER,
      defaultValue: 0,
      field: 'min_stock',
      validate: {
        min: 0,
        isInt: true,
      },
    },
    maxStock: {
      // 添加 maxStock 字段定义
      type: DataTypes.INTEGER,
      defaultValue: 0,
      field: 'max_stock',
      validate: {
        min: 0,
        isInt: true,
      },
    },
    supplierId: {
      // 添加 supplierId 字段定义
      type: DataTypes.INTEGER,
      allowNull: true,
      field: 'supplier_id',
    },
    purchaseLeadDays: {
      type: DataTypes.INTEGER,
      allowNull: true,
      field: 'purchase_lead_days',
      validate: {
        min: 1,
        isInt: true,
      },
    },
    minOrderQty: {
      type: DataTypes.INTEGER,
      defaultValue: 0,
      field: 'min_order_qty',
      validate: {
        min: 0,
        isInt: true,
      },
    },
    packageMultiple: {
      type: DataTypes.INTEGER,
      defaultValue: 1,
      field: 'package_multiple',
      validate: {
        min: 1,
        isInt: true,
      },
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
    tableName: 'products',
  },
);

// 关联分类
Product.belongsTo(Category, { foreignKey: 'categoryId', as: 'category' });
Category.hasMany(Product, { foreignKey: 'categoryId', as: 'products' });

export default Product;
