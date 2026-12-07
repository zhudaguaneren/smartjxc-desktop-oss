import { DataTypes, Model, Optional } from 'sequelize';
import sequelize from '../config/database';

interface ProductSupplierAttributes {
  id: number;
  productId: number;
  supplierId: number;
  aliasName?: string | null;
  supplierProductCode?: string | null;
  createdAt?: Date;
  updatedAt?: Date;
}

type ProductSupplierCreationAttributes = Optional<ProductSupplierAttributes, 'id'>;

class ProductSupplier
  extends Model<ProductSupplierAttributes, ProductSupplierCreationAttributes>
  implements ProductSupplierAttributes
{
  public id!: number;
  public productId!: number;
  public supplierId!: number;
  public aliasName?: string | null;
  public supplierProductCode?: string | null;
  public readonly createdAt!: Date;
  public readonly updatedAt!: Date;
}

ProductSupplier.init(
  {
    id: {
      type: DataTypes.INTEGER,
      autoIncrement: true,
      primaryKey: true,
    },
    productId: {
      type: DataTypes.INTEGER,
      allowNull: false,
      field: 'product_id',
    },
    supplierId: {
      type: DataTypes.INTEGER,
      allowNull: false,
      field: 'supplier_id',
    },
    aliasName: {
      type: DataTypes.STRING(200),
      allowNull: true,
      field: 'alias_name',
    },
    supplierProductCode: {
      type: DataTypes.STRING(100),
      allowNull: true,
      field: 'supplier_product_code',
    },
  },
  {
    sequelize,
    tableName: 'product_suppliers',
    indexes: [
      {
        unique: true,
        fields: ['product_id', 'supplier_id'],
      },
    ],
  },
);

export default ProductSupplier;
