import React from 'react';
import { Typography } from 'antd';
import { FileTextOutlined, ShopOutlined, PhoneOutlined, EnvironmentOutlined } from '@ant-design/icons';
import './PrintPreview.css';

const { Text } = Typography;

interface PrintPreviewProps {
    paperSize: 'A4' | 'A5' | 'B5' | 'Letter';
    fontSize: number;
    showCompanyInfo: boolean;
    showRemark?: boolean;
    companyName?: string;
    companyPhone?: string;
    companyAddress?: string;
    footerText?: string;
}

// 纸张尺寸比例映射 (高:宽)
const paperRatios: Record<string, { width: number; height: number; label: string }> = {
    Letter: { width: 216, height: 279, label: 'Letter (216×279mm)' },
    A4: { width: 210, height: 297, label: 'A4 (210×297mm)' },
    A5: { width: 148, height: 210, label: 'A5 (148×210mm)' },
    B5: { width: 176, height: 250, label: 'B5 (176×250mm)' },
};

// 打印设置预览使用固定的示例单据。
const previewOrder = {
    orderNo: 'SO20260201001',
    date: '2026-02-01',
    customer: '示例客户有限公司',
    items: [
        { name: '办公用品A', spec: '标准规格', qty: 10, price: 25.00, amount: 250.00 },
        { name: '文具套装B', spec: '豪华版', qty: 5, price: 68.00, amount: 340.00 },
        { name: '打印纸C', spec: 'A4 70g', qty: 20, price: 35.00, amount: 700.00 },
    ],
    total: 1290.00,
};

const PrintPreview: React.FC<PrintPreviewProps> = ({
    paperSize = 'A4',
    fontSize = 10,
    showCompanyInfo = true,
    showRemark = true,
    companyName = 'SmartJXC 示例公司',
    companyPhone = '示例联系电话',
    companyAddress = '示例经营地址',
    footerText = '',
}) => {
    const paper = paperRatios[paperSize] || paperRatios.A4;

    // 计算预览缩放比例 (基于A4标准)
    const baseWidth = 280; // 预览容器基础宽度
    const scale = paper.width / 210;
    const previewWidth = baseWidth * scale;
    const previewHeight = previewWidth * (paper.height / paper.width);

    // 字体大小映射
    const fontSizeMap: Record<number, { base: number; header: number; label: string }> = {
        9: { base: 9, header: 12, label: '小号' },
        10: { base: 10, header: 14, label: '标准' },
        11: { base: 11, header: 16, label: '大号' },
    };

    const fontConfig = fontSizeMap[fontSize] || fontSizeMap[10];

    return (
        <div className="print-preview-container">
            <div className="preview-header">
                <div className="preview-title">
                    <FileTextOutlined className="preview-icon" aria-hidden="true" />
                    销售单预览
                </div>
                <div className="preview-info">
                    <span className="info-badge paper-badge">{paper.label}</span>
                    <span className="info-badge font-badge">{fontConfig.label}字体</span>
                </div>
            </div>

            <div className="preview-wrapper">
                <div
                    className="preview-paper"
                    style={{
                        width: previewWidth,
                        height: previewHeight,
                        fontSize: fontConfig.base * 0.8, // 预览缩小比例
                    }}
                >
                    {/* 公司信息头部 */}
                    {showCompanyInfo && (
                        <div className="preview-company-header">
                            <div className="company-name" style={{ fontSize: fontConfig.header * 0.9 }}>
                                <ShopOutlined className="company-icon" />
                                {companyName || '公司名称'}
                            </div>
                            <div className="company-details">
                                {companyPhone && (
                                    <span className="detail-item">
                                        <PhoneOutlined /> {companyPhone}
                                    </span>
                                )}
                                {companyAddress && (
                                    <span className="detail-item">
                                        <EnvironmentOutlined /> {companyAddress}
                                    </span>
                                )}
                            </div>
                        </div>
                    )}

                    {/* 单据标题 */}
                    <div className="preview-doc-title" style={{ fontSize: fontConfig.header }}>
                        销售订单
                    </div>

                    {/* 订单信息 */}
                    <div className="preview-order-info">
                        <span>单号：{previewOrder.orderNo}</span>
                        <span>日期：{previewOrder.date}</span>
                    </div>
                    <div className="preview-customer">
                        客户：{previewOrder.customer}
                    </div>

                    {/* 商品表格 */}
                    <table className="preview-table">
                        <thead>
                            <tr>
                                <th>商品名称</th>
                                <th>规格</th>
                                <th>数量</th>
                                <th>单价</th>
                                <th>金额</th>
                            </tr>
                        </thead>
                        <tbody>
                            {previewOrder.items.map((item, index) => (
                                <tr key={index}>
                                    <td>{item.name}</td>
                                    <td>{item.spec}</td>
                                    <td>{item.qty}</td>
                                    <td>¥{item.price.toFixed(2)}</td>
                                    <td>¥{item.amount.toFixed(2)}</td>
                                </tr>
                            ))}
                        </tbody>
                        <tfoot>
                            <tr>
                                <td colSpan={4} className="total-label">合计</td>
                                <td className="total-amount">¥{previewOrder.total.toFixed(2)}</td>
                            </tr>
                        </tfoot>
                    </table>

                    {showRemark && <div className="preview-customer">备注：请核对商品数量后签收。</div>}

                    {/* 页脚信息 */}
                    {footerText && (
                        <div className="preview-footer">
                            {footerText}
                        </div>
                    )}

                    {/* 页脚占位 */}
                    <div className="preview-page-footer">
                        第 1 页 / 共 1 页
                    </div>
                </div>
            </div>

            <Text type="secondary" className="preview-hint">
                预览效果仅供参考，实际打印效果可能略有差异
            </Text>
        </div>
    );
};

export default PrintPreview;
