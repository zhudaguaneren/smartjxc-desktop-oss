import { DataTypes, Model, type Optional } from 'sequelize';
import type { StocktakeStatus } from '../../../shared/contracts/stocktake.runtime';
import sequelize from '../config/database';
import type { PersistedDecimal } from './modelTypes';
import type StocktakeItem from './StocktakeItem';

interface StocktakeAttributes {
  id: number;
  orderNo: string;
  title: string;
  status: StocktakeStatus;
  version: number;
  remark: string | null;
  createdBy: number;
  submittedBy: number | null;
  approvedBy: number | null;
  submittedAt: Date | null;
  approvedAt: Date | null;
  reviewRemark: string | null;
  totalDifferenceQty: number;
  totalDifferenceAmount: PersistedDecimal;
  createdAt?: Date;
  updatedAt?: Date;
}

type StocktakeCreationAttributes = Optional<
  StocktakeAttributes,
  | 'id'
  | 'status'
  | 'version'
  | 'remark'
  | 'submittedBy'
  | 'approvedBy'
  | 'submittedAt'
  | 'approvedAt'
  | 'reviewRemark'
  | 'totalDifferenceQty'
  | 'totalDifferenceAmount'
>;

class Stocktake
  extends Model<StocktakeAttributes, StocktakeCreationAttributes>
  implements StocktakeAttributes
{
  declare id: number;
  declare orderNo: string;
  declare title: string;
  declare status: StocktakeStatus;
  declare version: number;
  declare remark: string | null;
  declare createdBy: number;
  declare submittedBy: number | null;
  declare approvedBy: number | null;
  declare submittedAt: Date | null;
  declare approvedAt: Date | null;
  declare reviewRemark: string | null;
  declare totalDifferenceQty: number;
  declare totalDifferenceAmount: PersistedDecimal;
  declare readonly createdAt: Date;
  declare readonly updatedAt: Date;
  declare items?: StocktakeItem[];
}

Stocktake.init(
  {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    orderNo: { type: DataTypes.STRING(50), allowNull: false, field: 'order_no' },
    title: { type: DataTypes.STRING(100), allowNull: false },
    status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'draft' },
    version: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    remark: { type: DataTypes.TEXT, allowNull: true },
    createdBy: {
      type: DataTypes.INTEGER,
      allowNull: false,
      field: 'created_by',
      references: { model: 'users', key: 'id' },
      onUpdate: 'CASCADE',
      onDelete: 'RESTRICT',
    },
    submittedBy: {
      type: DataTypes.INTEGER,
      allowNull: true,
      field: 'submitted_by',
      references: { model: 'users', key: 'id' },
      onUpdate: 'CASCADE',
      onDelete: 'SET NULL',
    },
    approvedBy: {
      type: DataTypes.INTEGER,
      allowNull: true,
      field: 'approved_by',
      references: { model: 'users', key: 'id' },
      onUpdate: 'CASCADE',
      onDelete: 'SET NULL',
    },
    submittedAt: { type: DataTypes.DATE, allowNull: true, field: 'submitted_at' },
    approvedAt: { type: DataTypes.DATE, allowNull: true, field: 'approved_at' },
    reviewRemark: { type: DataTypes.TEXT, allowNull: true, field: 'review_remark' },
    totalDifferenceQty: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 0,
      field: 'total_difference_qty',
    },
    totalDifferenceAmount: {
      type: DataTypes.DECIMAL(18, 2),
      allowNull: false,
      defaultValue: 0,
      field: 'total_difference_amount',
    },
  },
  {
    sequelize,
    tableName: 'stocktakes',
    indexes: [
      { name: 'uniq_stocktakes_order_no', unique: true, fields: ['order_no'] },
      { name: 'idx_stocktakes_status_created', fields: ['status', 'created_at'] },
      { name: 'idx_stocktakes_created_by', fields: ['created_by'] },
    ],
  },
);

export default Stocktake;
