import { DataTypes, Model, Optional } from 'sequelize';
import sequelize from '../config/database';
import User from './User';

// 采购订单状态类型
type PurchaseOrderStatusType =
  | 'draft'
  | 'completed'
  | 'partially_returned'
  | 'fully_returned'
  | 'cancelled';

interface PurchaseOrderAttributes {
  id: number;
  orderNo: string;
  supplierId: number;
  totalAmount: number;
  paidAmount: number;
  returnedAmount: number; // 已退货金额
  snapshot_supplier_name?: string;
  snapshot_supplier_contact?: string;
  snapshot_supplier_phone?: string;
  snapshot_supplier_address?: string;
  status: PurchaseOrderStatusType;
  createdBy?: number;
  remark?: string;
  rejectReason?: string;
  rejectedBy?: number;
  totalTaxAmount?: number;
  otherFees?: number;
  paymentTerms?: string;
  dueDate?: string;
  createdAt?: Date;
  updatedAt?: Date;
}

class PurchaseOrder
  extends Model<
    PurchaseOrderAttributes,
    Optional<PurchaseOrderAttributes, 'id' | 'paidAmount' | 'returnedAmount' | 'status'>
  >
  implements PurchaseOrderAttributes
{
  public id!: number;
  public orderNo!: string;
  public supplierId!: number;
  public totalAmount!: number;
  public paidAmount!: number;
  public returnedAmount!: number; // 已退货金额
  public snapshot_supplier_name?: string;
  public snapshot_supplier_contact?: string;
  public snapshot_supplier_phone?: string;
  public snapshot_supplier_address?: string;
  public status!: PurchaseOrderStatusType;
  public createdBy?: number;
  public remark?: string;
  public rejectReason?: string;
  public rejectedBy?: number;
  public totalTaxAmount!: number;
  public otherFees!: number;
  public paymentTerms?: string;
  public dueDate?: string;
  public readonly createdAt!: Date;
  public readonly updatedAt!: Date;
}

PurchaseOrder.init(
  {
    id: {
      type: DataTypes.INTEGER,
      autoIncrement: true,
      primaryKey: true,
    },
    orderNo: {
      type: DataTypes.STRING(50),
      allowNull: false,
      unique: true,
      field: 'order_no',
    },
    supplierId: {
      type: DataTypes.INTEGER,
      allowNull: false,
      field: 'supplier_id',
    },
    totalAmount: {
      type: DataTypes.DECIMAL(12, 2),
      defaultValue: 0,
      field: 'total_amount',
    },
    paidAmount: {
      type: DataTypes.DECIMAL(12, 2),
      defaultValue: 0,
      field: 'paid_amount',
    },
    returnedAmount: {
      type: DataTypes.DECIMAL(12, 2),
      defaultValue: 0,
      field: 'returned_amount',
      comment: '已退货金额',
    },
    snapshot_supplier_name: {
      type: DataTypes.STRING(200),
      allowNull: true,
    },
    snapshot_supplier_contact: {
      type: DataTypes.STRING(50),
      allowNull: true,
    },
    snapshot_supplier_phone: {
      type: DataTypes.STRING(20),
      allowNull: true,
    },
    snapshot_supplier_address: {
      type: DataTypes.TEXT,
      allowNull: true,
    },
    status: {
      type: DataTypes.ENUM(
        'draft',
        'completed',
        'partially_returned',
        'fully_returned',
        'cancelled',
      ),
      defaultValue: 'draft',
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
    rejectReason: {
      type: DataTypes.TEXT,
      allowNull: true,
      field: 'reject_reason',
    },
    rejectedBy: {
      type: DataTypes.INTEGER,
      allowNull: true,
      field: 'rejected_by',
    },
    totalTaxAmount: {
      type: DataTypes.DECIMAL(12, 2),
      defaultValue: 0,
      field: 'total_tax_amount',
    },
    otherFees: {
      type: DataTypes.DECIMAL(12, 2),
      defaultValue: 0,
      field: 'other_fees',
    },
    paymentTerms: {
      type: DataTypes.STRING(100),
      allowNull: true,
      field: 'payment_terms',
    },
    dueDate: {
      type: DataTypes.DATEONLY,
      allowNull: true,
      field: 'due_date',
    },
  },
  {
    sequelize,
    tableName: 'purchase_orders',
  },
);

PurchaseOrder.belongsTo(User, { foreignKey: 'createdBy', as: 'creator' });

export default PurchaseOrder;
