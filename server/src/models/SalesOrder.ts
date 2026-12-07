import { DataTypes, Model, Optional } from 'sequelize';
import sequelize from '../config/database';
import Customer from './Customer';
import User from './User';
import type { SalesOrderType } from '../../../shared/constants/sales-order-types.runtime.js';
export type { SalesOrderType } from '../../../shared/constants/sales-order-types.runtime.js';

// 订单状态类型
type SalesOrderStatusType =
  | 'draft'
  | 'in_progress'
  | 'completed'
  | 'partially_returned'
  | 'fully_returned'
  | 'cancelled';
type DeliveryStatusTypeValue = 'pending' | 'partial' | 'completed';
export type SettlementCostStatus = 'pending' | 'partial' | 'complete';

interface SalesOrderAttributes {
  id: number;
  orderNo: string;
  orderType: SalesOrderType;
  comprehensiveOrderId?: number | null;
  orderDate?: string | null;
  customerId: number;
  totalAmount: number;
  receivedAmount: number;
  returnedAmount: number; // 已退货金额
  businessFee: number;
  taxCost: number;
  transportationCost: number;
  settlementCostAmount: number;
  settlementCostStatus: SettlementCostStatus;
  paymentMethod?: string;
  dueDate?: string;
  snapshot_customer_name?: string;
  snapshot_customer_contact?: string;
  snapshot_customer_phone?: string;
  snapshot_customer_address?: string;
  status: SalesOrderStatusType;
  needSplitDelivery: boolean; // 是否需要分批送货
  deliveryStatus?: DeliveryStatusTypeValue | null; // 送货状态(仅分批送货订单)
  createdBy?: number;
  remark?: string;
  rejectReason?: string | null;
  rejectedBy?: number;
  createdAt?: Date;
  updatedAt?: Date;
}

class SalesOrder
  extends Model<
    SalesOrderAttributes,
    Optional<
      SalesOrderAttributes,
      | 'id'
      | 'receivedAmount'
      | 'returnedAmount'
      | 'status'
      | 'businessFee'
      | 'taxCost'
      | 'transportationCost'
      | 'orderType'
      | 'settlementCostAmount'
      | 'settlementCostStatus'
      | 'needSplitDelivery'
      | 'deliveryStatus'
    >
  >
  implements SalesOrderAttributes
{
  public id!: number;
  public orderNo!: string;
  public orderType!: SalesOrderType;
  public comprehensiveOrderId?: number | null;
  public orderDate?: string | null;
  public customerId!: number;
  public totalAmount!: number;
  public receivedAmount!: number;
  public returnedAmount!: number; // 已退货金额
  public businessFee!: number;
  public taxCost!: number;
  public transportationCost!: number;
  public settlementCostAmount!: number;
  public settlementCostStatus!: SettlementCostStatus;
  public paymentMethod?: string;
  public dueDate?: string;
  public snapshot_customer_name?: string;
  public snapshot_customer_contact?: string;
  public snapshot_customer_phone?: string;
  public snapshot_customer_address?: string;
  public status!: SalesOrderStatusType;
  public needSplitDelivery!: boolean; // 是否需要分批送货
  public deliveryStatus?: DeliveryStatusTypeValue | null; // 送货状态
  public createdBy?: number;
  public remark?: string;
  public rejectReason?: string | null;
  public rejectedBy?: number;
  public readonly createdAt!: Date;
  public readonly updatedAt!: Date;
}

SalesOrder.init(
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
    orderType: {
      type: DataTypes.STRING(30),
      allowNull: false,
      defaultValue: 'standard',
      field: 'order_type',
      comment: '销售单类型：普通销售或先送货抵账销售',
    },
    comprehensiveOrderId: {
      type: DataTypes.INTEGER,
      allowNull: true,
      field: 'comprehensive_order_id',
      comment: '综合订单所属业务单；内部履约及金融子单不得独立变更订单内容',
    },
    orderDate: {
      type: DataTypes.DATEONLY,
      allowNull: true,
      field: 'order_date',
      comment: '业务单据日期',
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
    receivedAmount: {
      type: DataTypes.DECIMAL(12, 2),
      defaultValue: 0,
      field: 'received_amount',
    },
    returnedAmount: {
      type: DataTypes.DECIMAL(12, 2),
      defaultValue: 0,
      field: 'returned_amount',
      comment: '已退货金额',
    },
    businessFee: {
      type: DataTypes.DECIMAL(12, 2),
      defaultValue: 0,
      field: 'business_fee',
    },
    taxCost: {
      type: DataTypes.DECIMAL(12, 2),
      defaultValue: 0,
      field: 'tax_cost',
    },
    transportationCost: {
      type: DataTypes.DECIMAL(12, 2),
      defaultValue: 0,
      field: 'transportation_cost',
    },
    settlementCostAmount: {
      type: DataTypes.DECIMAL(12, 2),
      allowNull: false,
      defaultValue: 0,
      field: 'settlement_cost_amount',
      comment: '先送货抵账销售单对应的真实履约成本',
    },
    settlementCostStatus: {
      type: DataTypes.STRING(20),
      allowNull: false,
      defaultValue: 'pending',
      field: 'settlement_cost_status',
      comment: '先送货抵账销售成本归集状态：pending、partial 或 complete',
    },
    paymentMethod: {
      type: DataTypes.STRING(50),
      allowNull: true,
      field: 'payment_method',
    },
    dueDate: {
      type: DataTypes.DATEONLY,
      allowNull: true,
      field: 'due_date',
      comment: '应收到期日期',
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
    status: {
      type: DataTypes.ENUM(
        'draft',
        'in_progress',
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
    needSplitDelivery: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false,
      field: 'need_split_delivery',
      comment: '是否需要分批送货',
    },
    deliveryStatus: {
      type: DataTypes.ENUM('pending', 'partial', 'completed'),
      allowNull: true,
      defaultValue: null,
      field: 'delivery_status',
      comment: '送货状态(仅分批送货订单)',
    },
  },
  {
    sequelize,
    tableName: 'sales_orders',
  },
);

// 关联
SalesOrder.belongsTo(Customer, { foreignKey: 'customerId', as: 'customer' });
SalesOrder.belongsTo(User, { foreignKey: 'createdBy', as: 'creator' });

export default SalesOrder;
