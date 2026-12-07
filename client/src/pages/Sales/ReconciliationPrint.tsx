import dayjs from 'dayjs';
import Decimal from 'decimal.js';
import PrintDocument, { PrintTime, type PrintSettings } from '../../components/PrintDocument';
import { salesReconciliationTypeLabels } from '../../utils/salesReconciliation';
import type { SalesReconciliationPayload, UnpaidSalesOrder } from '../../services/sales';

export interface ReconciliationQuery {
    customerName: string;
    startDate: string;
    endDate: string;
}

interface CompanyProps {
    companyName?: string;
    companyPhone?: string;
    companyAddress?: string;
    printSettings?: PrintSettings;
}

const money = (value: Decimal.Value) => `¥${new Decimal(value).toFixed(2, Decimal.ROUND_HALF_UP)}`;
const sum = (values: number[]) => values.reduce((total, value) => total.plus(value), new Decimal(0));

function CompanyHeader({ companyName, companyPhone, companyAddress, printSettings }: CompanyProps) {
    return printSettings?.showCompanyInfo === false ? null : <div className="print-header">
        {companyName && <div className="company-name">{companyName}</div>}
        <div className="company-info">{companyPhone && <div>联系电话: {companyPhone}</div>}{companyAddress && <div>{companyAddress}</div>}</div>
    </div>;
}

function Signature() {
    return <div className="print-footer">
        <div className="delivery-footer"><span>制单人：________</span><span>客户确认：________</span><span>确认日期：________</span></div>
        <PrintTime />
    </div>;
}

export function ReconciliationPrint({ data, query, ...company }: CompanyProps & { data: SalesReconciliationPayload; query: ReconciliationQuery }) {
    return <PrintDocument printSettings={company.printSettings}>
        <CompanyHeader {...company} />
        <h2 className="print-header">销售对账单</h2>
        <div className="print-order-info">客户：{query.customerName}<br />对账期间：{query.startDate} 至 {query.endDate}</div>
        <div className="reconciliation-balances">
            <span>期初余额：{money(data.openingBalance)}</span><span>本期销售：{money(data.periodSalesTotal)}</span>
            <span>本期退货：{money(data.periodReturnTotal ?? 0)}</span><span>本期收款：{money(data.periodReceivedTotal)}</span>
            <span>本期退款：{money(data.periodRefundTotal ?? 0)}</span><span>本期调整：{money(data.periodAdjustmentTotal ?? 0)}</span>
            <span>期末余额：{money(data.closingBalance)}</span>
        </div>
        {data.basis === 'finance_logs' && <p>按已记录应收流水的发生日期对账；历史缺失流水不作推算补齐。</p>}
        {data.hasDiscrepancy && <p>提示：流水累计与客户当前余额存在差异，请核对历史记录。</p>}
        <table className="print-table">
            <colgroup>{[13, 10, 17, 14, 14, 14, 18].map((width, index) => <col key={index} style={{ width: `${width}%` }} />)}</colgroup>
            <thead><tr><th>日期</th><th>类型</th><th>单号</th><th>应收增加</th><th>应收减少</th><th>余额</th><th>备注</th></tr></thead>
            <tbody>{data.transactions.map((row, index) => <tr key={`${row.documentNo}-${index}`}>
                <td>{dayjs(row.date).format('YYYY-MM-DD')}</td><td>{salesReconciliationTypeLabels[row.type]}</td><td>{row.documentNo}</td>
                <td className="text-right">{money(row.debit)}</td><td className="text-right">{money(row.credit)}</td><td className="text-right">{money(row.balance)}</td>
                <td>{company.printSettings?.showRemark !== false ? row.remark : ''}</td>
            </tr>)}</tbody>
            <tfoot><tr><td colSpan={3}>合计</td><td className="text-right">{money(sum(data.transactions.map(row => row.debit)))}</td><td className="text-right">{money(sum(data.transactions.map(row => row.credit)))}</td><td className="text-right">{money(data.closingBalance)}</td><td /></tr></tfoot>
        </table>
        <Signature />
    </PrintDocument>;
}

export function UnpaidReconciliationPrint({ orders, ...company }: CompanyProps & { orders: UnpaidSalesOrder[] }) {
    const customerNames = [...new Set(orders.map(order => order.customerName))].join('、');
    return <PrintDocument printSettings={company.printSettings}>
        <CompanyHeader {...company} />
        <h2 className="print-header">销售对账单（待收款）</h2>
        <div className="print-order-info">客户：{customerNames}<br />共 {orders.length} 笔销售单</div>
        <table className="print-table">
            <colgroup>{[6, 20, 19, 14, 14, 14, 13].map((width, index) => <col key={index} style={{ width: `${width}%` }} />)}</colgroup>
            <thead><tr><th>序号</th><th>单号 / 客户</th><th>商品明细</th><th>订单金额</th><th>已收金额</th><th>待收金额</th><th>日期</th></tr></thead>
            <tbody>{orders.map((order, index) => <tr key={order.id}>
                <td>{index + 1}</td><td>{order.orderNo}<br />{order.customerName}</td>
                <td>{order.items?.length ? order.items.map((item, i) => <div key={i}>{item.productName} {item.quantity}{item.unit}</div>) : '-'}</td>
                <td className="text-right">{money(order.totalAmount)}</td><td className="text-right">{money(order.receivedAmount)}</td><td className="text-right">{money(order.unpaidAmount)}</td><td>{dayjs(order.createdAt).format('YYYY-MM-DD')}</td>
            </tr>)}</tbody>
            <tfoot><tr><td colSpan={3}>合计</td><td className="text-right">{money(sum(orders.map(order => order.totalAmount)))}</td><td className="text-right">{money(sum(orders.map(order => order.receivedAmount)))}</td><td className="text-right">{money(sum(orders.map(order => order.unpaidAmount)))}</td><td /></tr></tfoot>
        </table>
        <Signature />
    </PrintDocument>;
}
