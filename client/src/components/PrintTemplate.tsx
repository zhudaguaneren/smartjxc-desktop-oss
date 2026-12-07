import PrintDocument, { PrintTime, type PrintSettings } from './PrintDocument';
export type { PrintSettings } from './PrintDocument';
import dayjs from 'dayjs';
import Decimal from 'decimal.js';

export interface PrintTemplateProps {
    /** 订单类型: purchase 采购单, sales 销售单, quote 报价单, delivery_note 送货单 */
    orderType: 'purchase' | 'sales' | 'quote' | 'delivery_note';
    /** 订单号 */
    orderNo: string;
    /** 订单状态 */
    status: string;
    /** 创建时间 */
    createdAt: string;
    /** 供应商/客户名称 */
    partnerName: string;
    /** 供应商/客户联系人 */
    partnerContact?: string;
    /** 供应商/客户电话 */
    partnerPhone?: string;
    /** 供应商/客户地址 */
    partnerAddress?: string;
    /** 报价单有效期 */
    validUntil?: string;
    deliveryDate?: string;
    /** 商品明细 */
    items: Array<{
        index: number;
        code: string;
        name: string;
        unit: string;
        price: number;
        quantity: number;
        returnedQuantity?: number;
        returnedAmount?: number;
        amount: number;
        taxRate?: number;
        spec?: string;
        deliveryAddress?: string;
        remark?: string;
    }>;
    /** 订单总金额 */
    totalAmount: number;
    /** 已付/已收金额 */
    paidAmount: number;
    returnedAmount?: number;
    outstandingAmount?: number;
    /** 备注 */
    remark?: string;
    /** 公司名称 */
    companyName?: string;
    /** 公司地址 */
    companyAddress?: string;
    /** 公司电话 */
    companyPhone?: string;
    /** 打印页脚内容 */
    printFooter?: string;
    /** 打印设置 */
    printSettings?: PrintSettings;
    /** 制单人员 */
    creatorName?: string;
}

const statusTextMap: Record<string, string> = {
    draft: '草稿',
    in_progress: '进行中',
    completed: '已完成',
    partially_returned: '部分退货',
    fully_returned: '全部退货',
    cancelled: '已取消',
};

const PrintTemplate: React.FC<PrintTemplateProps> = ({
    orderType,
    orderNo,
    status,
    createdAt,
    partnerName,
    partnerContact,
    partnerPhone,
    partnerAddress,
    validUntil,
    deliveryDate,
    items,
    totalAmount,
    paidAmount,
    returnedAmount = 0,
    outstandingAmount,
    remark,
    companyName,
    companyAddress,
    companyPhone,
    printFooter,
    printSettings,
    creatorName,
}) => {
    // 根据订单类型设置标题和标签
    let orderTitle = '销 售 单';
    if (orderType === 'purchase') orderTitle = '采 购 单';
    else if (orderType === 'quote') orderTitle = '报 价 单';
    else if (orderType === 'delivery_note') orderTitle = '送 货 单';

    const partnerLabel = orderType === 'purchase' ? '供应商' : '客户';
    const paymentLabel = orderType === 'purchase' ? '已付金额' : '已收金额';
    const unpaidLabel = orderType === 'purchase' ? '待付金额' : '待收金额';

    // 报价单和送货单不展示内部状态或收付款汇总
    const showStatus = orderType !== 'quote' && orderType !== 'delivery_note';
    // 送货单不显示金额汇总
    const showPaymentSummary = orderType !== 'quote' && orderType !== 'delivery_note';

    const settings = { showCompanyInfo: printSettings?.showCompanyInfo !== false, showRemark: printSettings?.showRemark !== false };
    const unpaidAmount = outstandingAmount !== null && outstandingAmount !== undefined
        ? outstandingAmount : Decimal.max(0, new Decimal(totalAmount).minus(paidAmount).minus(returnedAmount)).toNumber();
    const columnCount = orderType === 'delivery_note' ? 7 : 8;
    // 不同计量单位分别汇总，避免把瓶、箱等商品一律计为“件”。
    const quantities = new Map<string, Decimal>();
    for (const item of items) {
        const unit = item.unit.trim() || '（未填单位）';
        quantities.set(unit, (quantities.get(unit) ?? new Decimal(0)).plus(item.quantity));
    }
    const quantityText = [...quantities].map(([unit, quantity]) => `${quantity.toString()} ${unit}`).join(' / ') || '0';

    // 使用 Portal 将打印内容直接渲染到 body 下，确保打印时能正确显示
    const printContent = (
        <PrintDocument printSettings={printSettings} className={orderType === 'delivery_note' ? 'delivery-document' : undefined}>
            {orderType === 'delivery_note' ? (
                // 送货单采用独立的单据信息栏，抬头对齐跟随打印设置。
                <div className="delivery-header">
                    <div className="delivery-title-box">
                        {settings.showCompanyInfo && <>
                            <div className="delivery-company-name">{companyName || '商贸进销存系统'}</div>
                            {(companyPhone || companyAddress) && <div className="delivery-company-details">
                                {companyPhone && <span>电话: {companyPhone}</span>}
                                {companyAddress && <span>{companyAddress}</span>}
                            </div>}
                        </>}
                        <div className="delivery-title">送货单</div>
                    </div>
                    <div className="delivery-document-meta">
                        <span>单据编号: <strong>{orderNo}</strong></span>
                        <span>送货日期: {deliveryDate ? dayjs(deliveryDate).format('YYYY-MM-DD') : '-'}</span>
                    </div>
                    <div className="delivery-info-grid">
                        <div className="delivery-field"><span className="delivery-field-label">客户名称</span><span className="delivery-field-value">{partnerName}</span></div>
                        <div className="delivery-field"><span className="delivery-field-label">联系人</span><span className="delivery-field-value">{partnerContact || '-'}</span></div>
                        <div className="delivery-field"><span className="delivery-field-label">联系电话</span><span className="delivery-field-value">{partnerPhone || '-'}</span></div>
                        <div className="delivery-field"><span className="delivery-field-label">制单人员</span><span className="delivery-field-value">{creatorName || '-'}</span></div>
                        <div className="delivery-field delivery-field-full"><span className="delivery-field-label">送货地址</span><span className="delivery-field-value">{partnerAddress || '-'}</span></div>
                    </div>
                </div>
            ) : (
                // 销售、采购和报价统一使用公共抬头、单据信息与客户信息布局。
                <>
                    <div className="print-header" style={{ textAlign: 'center' }}>
                        {settings.showCompanyInfo && <div className="company-name">{companyName || '商贸进销存系统'}</div>}
                        {settings.showCompanyInfo && (
                            <div className="company-info" style={{ textAlign: 'center' }}>
                                {companyAddress && <div>{companyAddress}</div>}
                                {companyPhone && <div>联系电话: {companyPhone}</div>}
                            </div>
                        )}
                        <div className="order-title" style={{ margin: '8pt auto' }}>{orderTitle}</div>
                    </div>

                    <div className="print-divider"></div>

                    {/* 订单基本信息 */}
                    <div className="print-order-info">
                        <div className="info-row">
                            <div className="info-item" style={{ width: showStatus ? '50%' : '100%' }}>
                                <span className="info-label">单号:</span>
                                <span className="info-value">{orderNo}</span>
                            </div>
                            {showStatus && (
                                <div className="info-item">
                                    <span className="info-label">状态:</span>
                                    <span className="info-value">{statusTextMap[status] || status}</span>
                                </div>
                            )}
                            {orderType === 'quote' && <div className="info-item"><span className="info-label">开单日期: </span><span className="info-value">{dayjs(createdAt).format('YYYY-MM-DD')}</span></div>}
                        </div>
                        <div className="info-row">
                            <div className={orderType === 'quote' ? 'info-item info-item-full' : 'info-item'}>
                                <span className="info-label">{partnerLabel}{orderType === 'quote' ? '名称' : ''}:</span>
                                <span className="info-value">{partnerName}</span>
                            </div>
                            {orderType !== 'quote' && <div className="info-item">
                                <span className="info-label">创建时间:</span>
                                <span className="info-value">{dayjs(createdAt).format('YYYY-MM-DD HH:mm')}</span>
                            </div>}
                        </div>
                        {(orderType === 'quote' || partnerContact || partnerPhone) && <div className="info-row"><div className="info-item">联系人: {partnerContact || '-'}</div><div className="info-item">联系电话: {partnerPhone || '-'}</div></div>}
                        {(orderType === 'quote' || partnerAddress) && (
                            <div className="info-row">
                                <div className="info-item info-item-full">
                                    <span className="info-label">{orderType === 'quote' ? '联系地址' : '地址'}:</span>
                                    <span className="info-value">{partnerAddress || '-'}</span>
                                </div>
                            </div>
                        )}
                        {orderType === 'quote' && <div className="info-row">
                            <div className="info-item">有效期至: {validUntil ? dayjs(validUntil).format('YYYY-MM-DD') : '-'}</div>
                            <div className="info-item">制单人员: {creatorName || '-'}</div>
                        </div>}
                    </div>
                </>
            )}

            {/* 商品明细表格 */}
            <table className="print-table">
                <colgroup>
                    {orderType === 'delivery_note' ? (
                        <>
                            {/* 送货单: 货号, 名称, 型号规格, 数量, 单位, 单价, 金额 */}
                            <col style={{ width: '12%' }} />
                            <col style={{ width: '19%' }} />
                            <col style={{ width: '20%' }} />
                            <col style={{ width: '10%' }} />
                            <col style={{ width: '8%' }} />
                            <col style={{ width: '13%' }} />
                            <col style={{ width: '18%' }} />
                        </>
                    ) : (
                        // 销售单、采购单、报价单: 序号, 商品编码, 商品名称, 商品规格, 单位, 单价, 数量, 金额
                        <>
                            <col style={{ width: '5%' }} />
                            <col style={{ width: '12%' }} />
                            <col style={{ width: '25%' }} />
                            <col style={{ width: '12%' }} />
                            <col style={{ width: '8%' }} />
                            <col style={{ width: '12%' }} />
                            <col style={{ width: '10%' }} />
                            <col style={{ width: '16%' }} />
                        </>
                    )}
                </colgroup>
                <thead>
                    <tr>
                        <th>{orderType === 'delivery_note' ? '货号' : '序号'}</th>
                        {orderType !== 'delivery_note' && <th>商品编码</th>}
                        <th>{orderType === 'delivery_note' ? '名称' : '商品名称'}</th>
                        <th>{orderType === 'delivery_note' ? '型号规格' : '商品规格'}</th>
                        {orderType === 'delivery_note' && <th>数量</th>}
                        <th>单位</th>
                        <th>单价</th>

                        {orderType !== 'delivery_note' && <th>数量</th>}
                        <th>金额</th>
                    </tr>
                </thead>
                <tbody>
                    {items.map((item) => (
                        <tr key={item.index}>
                            <td className={orderType === 'delivery_note' ? 'text-center' : 'text-center print-index'}>{orderType === 'delivery_note' ? (item.code || '-') : item.index}</td>
                            {orderType !== 'delivery_note' && <td>{item.code || '-'}</td>}
                            <td>{item.name}{settings.showRemark && item.remark && <div className="print-item-note" style={{ whiteSpace: 'pre-wrap' }}>备注: {item.remark}</div>}{item.deliveryAddress && item.deliveryAddress !== '-' && <div className="print-item-note">送货地址: {item.deliveryAddress}</div>}</td>
                            <td className="text-center">{item.spec || '-'}</td>
                            {orderType === 'delivery_note' && <td className="text-center">{item.quantity}{Number(item.returnedQuantity) > 0 && <div className="print-item-note">已退: {item.returnedQuantity}</div>}</td>}
                            <td className="text-center">{item.unit}</td>
                            <td className="text-right">¥{item.price.toFixed(2)}</td>

                            {orderType !== 'delivery_note' && <td className="text-center">{item.quantity}{Number(item.returnedQuantity) > 0 && <div className="print-item-note">已退: {item.returnedQuantity}</div>}</td>}
                            <td className="text-right">¥{item.amount.toFixed(2)}{Number(item.returnedQuantity) > 0 && <div className="print-item-note">已退: ¥{(item.returnedAmount !== null && item.returnedAmount !== undefined ? new Decimal(item.returnedAmount) : new Decimal(item.returnedQuantity ?? 0).times(item.price)).toFixed(2)}</div>}</td>
                        </tr>
                    ))}
                </tbody>
                <tfoot>
                    <tr>
                        <td colSpan={columnCount - 1} className="text-right">
                            {orderType === 'delivery_note' ? <div className="delivery-totals-label"><span>数量合计: {quantityText}</span><span>金额合计</span></div> : `合计: ${quantityText}`}
                        </td>
                        <td colSpan={1} className="text-right">¥{totalAmount.toFixed(2)}</td>
                    </tr>
                </tfoot>

            </table >

            {/* 金额汇总 - 报价单和送货单不显示 */}
            {
                showPaymentSummary && (
                    <div className="print-summary">
                        <div className="summary-row">
                            <span>订单总额:</span>
                            <span>¥{totalAmount.toFixed(2)}</span>
                        </div>
                        {returnedAmount > 0 && <div className="summary-row"><span>退货金额:</span><span>¥{returnedAmount.toFixed(2)}</span></div>}
                        <div className="summary-row">
                            <span>{paymentLabel}:</span>
                            <span>¥{paidAmount.toFixed(2)}</span>
                        </div>
                        <div className="summary-row total">
                            <span>{unpaidLabel}:</span>
                            <span>¥{unpaidAmount.toFixed(2)}</span>
                        </div>
                    </div>
                )
            }

            {
                orderType === 'delivery_note' && (
                    <div className="delivery-signatures">
                        <div className="delivery-signature-field"><span>收货人签字</span><span className="delivery-signature-line" /></div>
                        <div className="delivery-signature-field"><span>送货人</span><span className="delivery-signature-line">{creatorName || ''}</span></div>
                        <div className="delivery-signature-field"><span>签收日期</span><span className="delivery-signature-line" /></div>
                        <div className="delivery-signature-field"><span>单位盖章</span><span className="delivery-signature-line" /></div>
                    </div>
                )
            }

            {settings.showRemark && remark && <div className="print-remark">备注: {remark}</div>}

            {/* 打印页脚 */}
            <div className="print-footer">
                {printFooter && <div className="footer-content">{printFooter}</div>}
                <PrintTime />
            </div>
        </PrintDocument>
    );

    // 使用 createPortal 将打印内容渲染到 body 下
    return printContent;
};

export default PrintTemplate;
