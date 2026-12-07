// 固定退役对象独立于活动 ORM 和备份登记，注销模型后仍须逐表探测。
export const RETIRED_COMPREHENSIVE_ORDER_AND_FUND_TABLES = [
  { key: 'customerFundGrants', model: 'CustomerFundGrant', table: 'customer_fund_grants' },
  { key: 'customerFundUsages', model: 'CustomerFundUsage', table: 'customer_fund_usages' },
  {
    key: 'customerFundAllocations',
    model: 'CustomerFundAllocation',
    table: 'customer_fund_allocations',
  },
  {
    key: 'customerFundDeliveryItems',
    model: 'CustomerFundDeliveryItem',
    table: 'customer_fund_delivery_items',
  },
  { key: 'customerFundMovements', model: 'CustomerFundMovement', table: 'customer_fund_movements' },
  { key: 'comprehensiveOrders', model: 'ComprehensiveOrder', table: 'comprehensive_orders' },
  {
    key: 'comprehensiveOrderLines',
    model: 'ComprehensiveOrderLine',
    table: 'comprehensive_order_lines',
  },
  {
    key: 'comprehensiveAllocations',
    model: 'ComprehensiveAllocation',
    table: 'comprehensive_allocations',
  },
  {
    key: 'comprehensiveDifferences',
    model: 'ComprehensiveDifference',
    table: 'comprehensive_differences',
  },
  {
    key: 'comprehensiveSettlementEffects',
    model: 'ComprehensiveSettlementEffect',
    table: 'comprehensive_settlement_effects',
  },
] as const;

export const RETIRED_ADVANCE_DELIVERY_TABLES = [
  { key: 'advanceDeliveryOrders', model: 'AdvanceDeliveryOrder', table: 'advance_delivery_orders' },
  { key: 'advanceDeliveryItems', model: 'AdvanceDeliveryItem', table: 'advance_delivery_items' },
  {
    key: 'advanceDeliveryPurchaseLinks',
    model: 'AdvanceDeliveryPurchaseLink',
    table: 'advance_delivery_purchase_links',
  },
  {
    key: 'customerSettlementOrders',
    model: 'CustomerSettlementOrder',
    table: 'customer_settlement_orders',
  },
  {
    key: 'customerSettlementItems',
    model: 'CustomerSettlementItem',
    table: 'customer_settlement_items',
  },
  { key: 'settlementWriteoffs', model: 'SettlementWriteoff', table: 'settlement_writeoffs' },
  {
    key: 'settlementWriteoffAdvanceItems',
    model: 'SettlementWriteoffAdvanceItem',
    table: 'settlement_writeoff_advance_items',
  },
  {
    key: 'settlementWriteoffCustomerItems',
    model: 'SettlementWriteoffCustomerItem',
    table: 'settlement_writeoff_customer_items',
  },
] as const;
