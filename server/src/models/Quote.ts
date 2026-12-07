import { DataTypes, Model, Optional } from 'sequelize';
import sequelize from '../config/database';
import Customer from './Customer';
import User from './User';

// 报价单状态类型
type QuoteStatusType =
  | 'draft'
  | 'sent'
  | 'accepted'
  | 'rejected'
  | 'expired'
  | 'cancelled'
  | 'converted';

interface QuoteAttributes {
  id: number;
  quoteNo: string;
  customerId: number;
  totalAmount: number;
  validUntil?: string;
  status: QuoteStatusType;
  convertedOrderId?: number | null;
  cancelReason?: string | null;
  cancelReasonCode?: string | null;
  snapshot_customer_name?: string;
  snapshot_customer_contact?: string;
  snapshot_customer_phone?: string;
  snapshot_customer_address?: string;
  createdBy?: number;
  remark?: string;
  createdAt?: Date;
  updatedAt?: Date;
}

class Quote
  extends Model<QuoteAttributes, Optional<QuoteAttributes, 'id' | 'status' | 'totalAmount'>>
  implements QuoteAttributes
{
  public id!: number;
  public quoteNo!: string;
  public customerId!: number;
  public totalAmount!: number;
  public validUntil?: string;
  public status!: QuoteStatusType;
  public convertedOrderId?: number | null;
  public cancelReason?: string | null;
  public cancelReasonCode?: string | null;
  public snapshot_customer_name?: string;
  public snapshot_customer_contact?: string;
  public snapshot_customer_phone?: string;
  public snapshot_customer_address?: string;
  public createdBy?: number;
  public remark?: string;
  public readonly createdAt!: Date;
  public readonly updatedAt!: Date;
}

Quote.init(
  {
    id: {
      type: DataTypes.INTEGER,
      autoIncrement: true,
      primaryKey: true,
    },
    quoteNo: {
      type: DataTypes.STRING(50),
      allowNull: false,
      unique: true,
      field: 'quote_no',
    },
    customerId: {
      type: DataTypes.INTEGER,
      allowNull: false,
      field: 'customer_id',
    },
    totalAmount: {
      type: DataTypes.DECIMAL(12, 2),
      defaultValue: 0,
      field: 'total_amount',
    },
    validUntil: {
      type: DataTypes.DATEONLY,
      allowNull: true,
      field: 'valid_until',
      comment: '报价有效期',
    },
    status: {
      type: DataTypes.ENUM(
        'draft',
        'sent',
        'accepted',
        'rejected',
        'expired',
        'cancelled',
        'converted',
      ),
      defaultValue: 'draft',
    },
    convertedOrderId: {
      type: DataTypes.INTEGER,
      allowNull: true,
      field: 'converted_order_id',
      comment: '转换后的销售单ID',
    },
    cancelReason: {
      type: DataTypes.TEXT,
      allowNull: true,
      field: 'cancel_reason',
      comment: '作废原因',
    },
    cancelReasonCode: {
      type: DataTypes.STRING(50),
      allowNull: true,
      field: 'cancel_reason_code',
      comment: '作废原因分类',
    },
    snapshot_customer_name: {
      type: DataTypes.STRING(200),
      allowNull: true,
    },
    snapshot_customer_contact: {
      type: DataTypes.STRING(50),
      allowNull: true,
    },
    snapshot_customer_phone: {
      type: DataTypes.STRING(20),
      allowNull: true,
    },
    snapshot_customer_address: {
      type: DataTypes.TEXT,
      allowNull: true,
    },
    createdBy: {
      type: DataTypes.INTEGER,
      allowNull: true,
      field: 'created_by',
    },
    remark: {
      type: DataTypes.TEXT,
      allowNull: true,
    },
  },
  {
    sequelize,
    tableName: 'quotes',
  },
);

// 关联
// 关联
Quote.belongsTo(Customer, { foreignKey: 'customerId', as: 'customer' });
Quote.belongsTo(User, { foreignKey: 'createdBy', as: 'creator' });

export default Quote;
