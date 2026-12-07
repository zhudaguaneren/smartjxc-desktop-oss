import { DataTypes, Model, Optional } from 'sequelize';
import sequelize from '../config/database';

interface Attributes {
  id: number;
  createdBy: number;
  idempotencyKey: string;
  requestHash: string;
  resultJson: unknown | null;
  createdAt?: Date;
  updatedAt?: Date;
}

class StockAdjustmentRequest
  extends Model<Attributes, Optional<Attributes, 'id' | 'resultJson' | 'createdAt' | 'updatedAt'>>
  implements Attributes
{
  declare id: number;
  declare createdBy: number;
  declare idempotencyKey: string;
  declare requestHash: string;
  declare resultJson: unknown | null;
  declare readonly createdAt: Date;
  declare readonly updatedAt: Date;
}

StockAdjustmentRequest.init(
  {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    createdBy: { type: DataTypes.INTEGER, allowNull: false, field: 'created_by' },
    idempotencyKey: {
      type: DataTypes.STRING(128).BINARY,
      allowNull: false,
      field: 'idempotency_key',
    },
    requestHash: { type: DataTypes.CHAR(64).BINARY, allowNull: false, field: 'request_hash' },
    resultJson: { type: DataTypes.JSON, allowNull: true, defaultValue: null, field: 'result_json' },
    createdAt: { type: DataTypes.DATE, field: 'created_at' },
    updatedAt: { type: DataTypes.DATE, field: 'updated_at' },
  },
  {
    sequelize,
    tableName: 'stock_adjustment_requests',
    timestamps: true,
    indexes: [
      {
        name: 'uniq_stock_adjustment_requests_scope',
        unique: true,
        fields: ['created_by', 'idempotency_key'],
      },
    ],
  },
);

export default StockAdjustmentRequest;
