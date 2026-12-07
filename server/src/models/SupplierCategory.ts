import { DataTypes, Model, Optional } from 'sequelize';
import sequelize from '../config/database';

interface SupplierCategoryAttributes {
  id: number;
  supplierId: number;
  categoryId: number;
  createdAt?: Date;
  updatedAt?: Date;
}

type SupplierCategoryCreationAttributes = Optional<SupplierCategoryAttributes, 'id'>;

class SupplierCategory
  extends Model<SupplierCategoryAttributes, SupplierCategoryCreationAttributes>
  implements SupplierCategoryAttributes
{
  public id!: number;
  public supplierId!: number;
  public categoryId!: number;
  public readonly createdAt!: Date;
  public readonly updatedAt!: Date;
}

SupplierCategory.init(
  {
    id: {
      type: DataTypes.INTEGER,
      autoIncrement: true,
      primaryKey: true,
    },
    supplierId: {
      type: DataTypes.INTEGER,
      allowNull: false,
      field: 'supplier_id',
    },
    categoryId: {
      type: DataTypes.INTEGER,
      allowNull: false,
      field: 'category_id',
    },
  },
  {
    sequelize,
    tableName: 'supplier_categories',
    indexes: [
      {
        unique: true,
        fields: ['supplier_id', 'category_id'],
      },
    ],
  },
);

export default SupplierCategory;
