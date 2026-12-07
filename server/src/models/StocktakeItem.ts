import { DataTypes, Model, type Optional } from 'sequelize';
import sequelize from '../config/database';
import type { PersistedDecimal } from './modelTypes';
import Stocktake from './Stocktake';

interface StocktakeItemAttributes {
  id: number;
  stocktakeId: number;
  productId: number;
  productCode: string;
  productName: string;
  unit: string | null;
  bookQty: number;
  snapshotLogId: number;
  countedQty: number | null;
  reason: string | null;
  countedAt: Date | null;
  countedBy: number | null;
  unitCost: PersistedDecimal | null;
  differenceAmount: PersistedDecimal | null;
  appliedBeforeQty: number | null;
  appliedAfterQty: number | null;
  createdAt?: Date;
  updatedAt?: Date;
}

type StocktakeItemCreationAttributes = Optional<
  StocktakeItemAttributes,
  | 'id'
  | 'unit'
  | 'snapshotLogId'
  | 'countedQty'
  | 'reason'
  | 'countedAt'
  | 'countedBy'
  | 'unitCost'
  | 'differenceAmount'
  | 'appliedBeforeQty'
  | 'appliedAfterQty'
>;

class StocktakeItem
  extends Model<StocktakeItemAttributes, StocktakeItemCreationAttributes>
  implements StocktakeItemAttributes
{
  declare id: number;
  declare stocktakeId: number;
  declare productId: number;
  declare productCode: string;
  declare productName: string;
  declare unit: string | null;
  declare bookQty: number;
  declare snapshotLogId: number;
  declare countedQty: number | null;
  declare reason: string | null;
  declare countedAt: Date | null;
  declare countedBy: number | null;
  declare unitCost: PersistedDecimal | null;
  declare differenceAmount: PersistedDecimal | null;
  declare appliedBeforeQty: number | null;
  declare appliedAfterQty: number | null;
  declare readonly createdAt: Date;
  declare readonly updatedAt: Date;
}

StocktakeItem.init(
  {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    stocktakeId: {
      type: DataTypes.INTEGER,
      allowNull: false,
      field: 'stocktake_id',
      references: { model: 'stocktakes', key: 'id' },
      onUpdate: 'CASCADE',
      onDelete: 'CASCADE',
    },
    productId: {
      type: DataTypes.INTEGER,
      allowNull: false,
      field: 'product_id',
      references: { model: 'products', key: 'id' },
      onUpdate: 'CASCADE',
      onDelete: 'RESTRICT',
    },
    productCode: { type: DataTypes.STRING(50), allowNull: false, field: 'product_code' },
    productName: { type: DataTypes.STRING(200), allowNull: false, field: 'product_name' },
    unit: { type: DataTypes.STRING(20), allowNull: true },
    bookQty: { type: DataTypes.INTEGER, allowNull: false, field: 'book_qty' },
    snapshotLogId: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 0,
      field: 'snapshot_log_id',
    },
    countedQty: { type: DataTypes.INTEGER, allowNull: true, field: 'counted_qty' },
    reason: { type: DataTypes.STRING(500), allowNull: true },
    countedAt: { type: DataTypes.DATE, allowNull: true, field: 'counted_at' },
    countedBy: {
      type: DataTypes.INTEGER,
      allowNull: true,
      field: 'counted_by',
      references: { model: 'users', key: 'id' },
      onUpdate: 'CASCADE',
      onDelete: 'SET NULL',
    },
    unitCost: { type: DataTypes.DECIMAL(10, 2), allowNull: true, field: 'unit_cost' },
    differenceAmount: {
      type: DataTypes.DECIMAL(18, 2),
      allowNull: true,
      field: 'difference_amount',
    },
    appliedBeforeQty: { type: DataTypes.INTEGER, allowNull: true, field: 'applied_before_qty' },
    appliedAfterQty: { type: DataTypes.INTEGER, allowNull: true, field: 'applied_after_qty' },
  },
  {
    sequelize,
    tableName: 'stocktake_items',
    indexes: [
      {
        name: 'uniq_stocktake_items_product',
        unique: true,
        fields: ['stocktake_id', 'product_id'],
      },
      { name: 'idx_stocktake_items_product', fields: ['product_id'] },
    ],
  },
);

Stocktake.hasMany(StocktakeItem, { foreignKey: 'stocktakeId', as: 'items' });
StocktakeItem.belongsTo(Stocktake, { foreignKey: 'stocktakeId', as: 'stocktake' });

export default StocktakeItem;
