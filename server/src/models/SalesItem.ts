import { DataTypes, Model, Optional } from 'sequelize';
import sequelize from '../config/database';
import SalesOrder from './SalesOrder';
import Product from './Product';

interface SalesItemAttributes {
  id: number;
  orderId: number;
  productId: number;
  quantity: number;
  returnedQty: number; // 已退货数量
  receivedQty: number; // 已到货数量(分批送货用)
  deliveredQty: number; // 已送货数量(分批送货用)
  outboundCostAmount?: string | null; // 实际出库累计成本，null 表示无可确认的历史记录
  outboundCostQuantity?: number; // 已记录实际出库成本的数量
  historicalLinkedCostAmount?: string | null;
  historicalLinkedCostQuantity?: number | null;
  price: number;
  snapshot_product_name?: string;
  snapshot_product_code?: string;
  snapshot_product_spec?: string;
  snapshot_product_unit?: string;
  snapshot_cost_price?: number | null; // 草稿估价或出库均价；分批确认成本以累计金额为准
  snapshot_branch_name?: string;
  snapshot_contact_person?: string;
  snapshot_contact_phone?: string;
  snapshot_address?: string;
  item_remark?: string;
  amount: number;
  createdAt?: Date;
  updatedAt?: Date;
}

class SalesItem
  extends Model<
    SalesItemAttributes,
    Optional<SalesItemAttributes, 'id' | 'returnedQty' | 'receivedQty' | 'deliveredQty'>
  >
  implements SalesItemAttributes
{
  public id!: number;
  public orderId!: number;
  public productId!: number;
  public quantity!: number;
  public returnedQty!: number; // 已退货数量
  public receivedQty!: number; // 已到货数量
  public deliveredQty!: number; // 已送货数量
  public outboundCostAmount?: string | null;
  public outboundCostQuantity?: number;
  declare historicalLinkedCostAmount?: string | null;
  declare historicalLinkedCostQuantity?: number | null;
  public price!: number;
  public snapshot_product_name?: string;
  public snapshot_product_code?: string;
  public snapshot_product_spec?: string;
  public snapshot_product_unit?: string;
  public snapshot_cost_price?: number | null; // 成本价快照
  public snapshot_branch_name?: string;
  public snapshot_contact_person?: string;
  public snapshot_contact_phone?: string;
  public snapshot_address?: string;
  public item_remark?: string;
  public amount!: number;
  public readonly createdAt!: Date;
  public readonly updatedAt!: Date;
}

SalesItem.init(
  {
    id: {
      type: DataTypes.INTEGER,
      autoIncrement: true,
      primaryKey: true,
    },
    orderId: {
      type: DataTypes.INTEGER,
      allowNull: false,
      field: 'order_id',
    },
    productId: {
      type: DataTypes.INTEGER,
      allowNull: false,
      field: 'product_id',
    },
    quantity: {
      type: DataTypes.INTEGER,
      allowNull: false,
      validate: {
        min: 0,
        isInt: true,
      },
    },
    returnedQty: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 0,
      field: 'returned_qty',
      validate: {
        min: 0,
        isInt: true,
      },
    },
    receivedQty: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 0,
      field: 'received_qty',
      comment: '已到货数量(分批送货用)',
      validate: {
        min: 0,
        isInt: true,
      },
    },
    deliveredQty: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 0,
      field: 'delivered_qty',
      comment: '已送货数量(分批送货用)',
      validate: {
        min: 0,
        isInt: true,
      },
    },
    outboundCostAmount: {
      type: DataTypes.DECIMAL(20, 2),
      allowNull: true,
      defaultValue: null,
      field: 'outbound_cost_amount',
      comment: '实际出库累计成本金额；历史未记录为 null',
      validate: { min: 0, isDecimal: true },
    },
    outboundCostQuantity: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 0,
      field: 'outbound_cost_quantity',
      comment: '已记录实际出库成本的数量',
      validate: { min: 0, isInt: true },
    },
    historicalLinkedCostAmount: {
      type: DataTypes.DECIMAL(20, 2),
      allowNull: true,
      defaultValue: null,
      field: 'historical_linked_cost_amount',
      comment: '历史关联采购证实的原成本金额',
    },
    historicalLinkedCostQuantity: {
      type: DataTypes.INTEGER,
      allowNull: true,
      defaultValue: null,
      field: 'historical_linked_cost_quantity',
      comment: '历史关联成本覆盖的原销售数量',
    },
    price: {
      type: DataTypes.DECIMAL(10, 2),
      defaultValue: 0,
      validate: {
        min: 0,
        isDecimal: true,
      },
    },
    snapshot_product_name: {
      type: DataTypes.STRING(200),
      allowNull: true,
    },
    snapshot_product_code: {
      type: DataTypes.STRING(50),
      allowNull: true,
    },
    snapshot_product_spec: {
      type: DataTypes.STRING(100),
      allowNull: true,
    },
    snapshot_product_unit: {
      type: DataTypes.STRING(20),
      allowNull: true,
    },
    snapshot_cost_price: {
      type: DataTypes.DECIMAL(10, 2),
      allowNull: true,
    },
    snapshot_branch_name: {
      type: DataTypes.STRING(100),
      allowNull: true,
    },
    snapshot_contact_person: {
      type: DataTypes.STRING(50),
      allowNull: true,
    },
    snapshot_contact_phone: {
      type: DataTypes.STRING(20),
      allowNull: true,
    },
    snapshot_address: {
      type: DataTypes.TEXT,
      allowNull: true,
    },
    item_remark: {
      type: DataTypes.STRING(500),
      allowNull: true,
      comment: '商品行备注',
    },
    amount: {
      type: DataTypes.DECIMAL(12, 2),
      defaultValue: 0,
      validate: {
        min: 0,
        isDecimal: true,
      },
    },
  },
  {
    sequelize,
    tableName: 'sales_items',
  },
);

// 关联
SalesItem.belongsTo(SalesOrder, { foreignKey: 'orderId', as: 'order' });
SalesItem.belongsTo(Product, { foreignKey: 'productId', as: 'product' });
SalesOrder.hasMany(SalesItem, { foreignKey: 'orderId', as: 'items' });

export default SalesItem;
