import { useContext, useEffect, useLayoutEffect, useState, type ReactNode } from 'react';
import { createPortal, flushSync } from 'react-dom';
import dayjs from 'dayjs';
import { WorkspacePageActiveContext } from './Layout/workspaceActivity';

/** 打印设置接口 */
export interface PrintSettings {
    paperSize?: 'A4' | 'A5' | 'Letter' | 'B5';
    marginTop?: number;
    marginBottom?: number;
    marginLeft?: number;
    marginRight?: number;
    fontSize?: number;
    headerAlign?: 'left' | 'center';
    showCompanyInfo?: boolean;
    showRemark?: boolean;
    tableStyle?: 'bordered' | 'simple' | 'minimal';
}

/** 打印对话框打开时同步更新时间，避免使用页面首次打开的时间。 */
export function PrintTime() {
    const [printedAt, setPrintedAt] = useState(() => dayjs().format('YYYY-MM-DD HH:mm:ss'));
    useEffect(() => {
        const updatePrintTime = () => {
            flushSync(() => setPrintedAt(dayjs().format('YYYY-MM-DD HH:mm:ss')));
        };
        window.addEventListener('beforeprint', updatePrintTime);
        return () => window.removeEventListener('beforeprint', updatePrintTime);
    }, []);
    return <div className="print-time">打印时间: {printedAt}</div>;
}

export default function PrintDocument({ children, printSettings, className = '' }: { children: ReactNode; printSettings?: PrintSettings; className?: string }) {
    // 只跟随工作区标签切换；打印对话框导致浏览器暂时不可见时仍需保留内容。
    const active = useContext(WorkspacePageActiveContext);
    // 默认打印设置（使用Required确保所有属性都有值）
    const settings: Required<PrintSettings> = {
        paperSize: printSettings?.paperSize ?? 'A4',
        marginTop: printSettings?.marginTop ?? 10,
        marginBottom: printSettings?.marginBottom ?? 10,
        marginLeft: printSettings?.marginLeft ?? 8,
        marginRight: printSettings?.marginRight ?? 8,
        fontSize: printSettings?.fontSize ?? 10,
        headerAlign: printSettings?.headerAlign ?? 'left',
        showCompanyInfo: printSettings?.showCompanyInfo ?? true,
        showRemark: printSettings?.showRemark ?? true,
        tableStyle: printSettings?.tableStyle ?? 'bordered',
    };

    // 动态注入打印样式
    useLayoutEffect(() => {
        if (!active) return;
        const styleEl = document.createElement('style');
        styleEl.dataset.printStyle = 'true';
        document.head.appendChild(styleEl);

        // 表格边框样式
        let tableBorderStyle = '';
        switch (settings.tableStyle) {
            case 'simple':
                tableBorderStyle = `
                    .print-area .print-table th,
                    .print-area .print-table td {
                        border: none !important;
                        border-bottom: 1pt solid #ccc !important;
                    }
                    .print-area .print-table thead tr {
                        border-bottom: 2pt solid #000 !important;
                    }
                `;
                break;
            case 'minimal':
                tableBorderStyle = `
                    .print-area .print-table th,
                    .print-area .print-table td {
                        border: none !important;
                    }
                    .print-area .print-table thead {
                        border-bottom: 1pt solid #333 !important;
                    }
                    .print-area .print-table tfoot {
                        border-top: 1pt solid #333 !important;
                    }
                `;
                break;
            default: // bordered
                tableBorderStyle = '';
        }

        styleEl.textContent = `
            @media print {
                @page {
                    size: ${settings.paperSize} portrait;
                    margin: ${settings.marginTop}mm ${settings.marginRight}mm ${settings.marginBottom}mm ${settings.marginLeft}mm;
                }
                
                .print-area {
                    font-size: ${settings.fontSize}pt !important;
                }
                
                .print-area .print-header {
                    text-align: ${settings.headerAlign} !important;
                }
                
                .print-area .company-name {
                    text-align: ${settings.headerAlign} !important;
                }
                
                .print-area .company-info {
                    text-align: ${settings.headerAlign} !important;
                }
                
                .print-area .order-title {
                    margin: 8pt auto !important;
                }
                
                .print-area .print-table th,
                .print-area .print-table td {
                    font-size: ${settings.fontSize - 1}pt !important;
                }

                /* 报价单特定样式 */
                .print-area .quote-header-grid {
                    display: grid !important;
                    grid-template-columns: ${settings.showCompanyInfo ? 'minmax(0, 1fr) minmax(0, 1fr)' : 'minmax(0, 1fr)'} !important;
                    gap: 20px !important;
                    margin-bottom: 20px !important;
                    text-align: left !important;
                }

                .print-area .quote-header-info {
                    display: flex !important;
                    flex-direction: column !important;
                    gap: 8px !important;
                }

                .print-area .quote-info-row {
                    display: flex !important;
                    align-items: flex-start !important;
                }
                
                .print-area .quote-info-label {
                    white-space: nowrap !important;
                    margin-right: 4px !important;
                    min-width: 70px !important;
                }

                .print-area .quote-info-value {
                    flex: 1 !important;
                }

                /* 送货单特定样式 */
                .print-area .delivery-header {
                    position: relative !important;
                    margin-bottom: 20px !important;
                }
                .print-area.delivery-document .delivery-title-box {
                    text-align: ${settings.headerAlign} !important;
                }
                .print-area.delivery-document .delivery-company-details {
                    justify-content: ${settings.headerAlign === 'left' ? 'flex-start' : 'center'} !important;
                }
                .print-area .delivery-title {
                    font-size: 20pt !important;
                    font-weight: bold !important;
                    letter-spacing: 1em !important;
                    margin-right: -1em !important; /* 抵消末尾字间距 */
                }
                .print-area .delivery-no {
                    position: static !important;
                    text-align: right !important;
                    overflow-wrap: anywhere !important;
                    font-size: 12pt !important;
                }
                .print-area .delivery-info-row {
                    display: flex !important;
                    justify-content: space-between !important;
                    margin-bottom: 8pt !important;
                    font-size: ${settings.fontSize}pt !important;
                }
                
                /* 送货单签字区域 */
                .print-area .delivery-footer {
                    margin-top: 40pt !important;
                    display: flex !important;
                    justify-content: space-between !important;
                }
                .delivery-stamp-box {
                     position: relative !important;
                     display: inline-block !important;
                }


                ${tableBorderStyle}
            }
        `;

        return () => {
            styleEl.remove();
        };
    }, [active, settings.paperSize, settings.marginTop, settings.marginRight, settings.marginBottom, settings.marginLeft, settings.fontSize, settings.headerAlign, settings.showCompanyInfo, settings.tableStyle]);

    return active ? createPortal(<div className={`print-area ${className}`}>{children}</div>, document.body) : null;
}
