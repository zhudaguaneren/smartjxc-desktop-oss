import { DataTypes, Model, Optional } from 'sequelize';
import sequelize from '../config/database';

export type FinanceRequestAction =
  | 'receive'
  | 'pay'
  | 'sales_return'
  | 'purchase_return'
  | 'customer_refund'
  | 'supplier_refund'
  | 'purchase_create'
  | 'sales_create';

interface FinancePaymentRequestAttributes {
  id: number;
  createdBy: number;
  targetId: number;
  amount: number;
  action: FinanceRequestAction;
  idempotencyKey: string;
  requestHash: string;
  resultJson: unknown | null;
  createdAt?: Date;
  updatedAt?: Date;
}

class FinancePaymentRequest
  extends Model<
    FinancePaymentRequestAttributes,
    Optional<FinancePaymentRequestAttributes, 'id' | 'resultJson' | 'createdAt' | 'updatedAt'>
  >
  implements FinancePaymentRequestAttributes
{
  public id!: number;
  public createdBy!: number;
  public targetId!: number;
  public amount!: number;
  public action!: FinanceRequestAction;
  public idempotencyKey!: string;
  public requestHash!: string;
  public resultJson!: unknown | null;
  public readonly createdAt!: Date;
  public readonly updatedAt!: Date;
}

FinancePaymentRequest.init(
  {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    createdBy: { type: DataTypes.INTEGER, allowNull: false, field: 'created_by' },
    targetId: { type: DataTypes.INTEGER, allowNull: false, field: 'target_id' },
    amount: { type: DataTypes.DECIMAL(12, 2), allowNull: false },
    action: {
      type: DataTypes.ENUM(
        'receive',
        'pay',
        'sales_return',
        'purchase_return',
        'customer_refund',
        'supplier_refund',
        'purchase_create',
        'sales_create',
      ),
      allowNull: false,
    },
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
    tableName: 'finance_payment_requests',
    timestamps: true,
    indexes: [
      {
        name: 'uniq_finance_payment_requests_scope',
        unique: true,
        fields: ['created_by', 'action', 'idempotency_key'],
      },
      {
        name: 'idx_finance_requests_actor_action_target',
        unique: false,
        fields: ['created_by', 'action', 'target_id'],
      },
    ],
  },
);

export default FinancePaymentRequest;
