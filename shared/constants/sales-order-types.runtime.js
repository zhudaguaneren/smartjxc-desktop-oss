"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.isNonStockSalesOrder = exports.isCustomerFundSalesOrder = void 0;
/** 机动费金融子单只承载应收；实际履约由机动费流水记录。 */
const isCustomerFundSalesOrder = (orderType) => orderType === "customer_fund" || orderType === "customer_fund_overage";
exports.isCustomerFundSalesOrder = isCustomerFundSalesOrder;
const isNonStockSalesOrder = (orderType) => orderType === "advance_settlement" || (0, exports.isCustomerFundSalesOrder)(orderType);
exports.isNonStockSalesOrder = isNonStockSalesOrder;
