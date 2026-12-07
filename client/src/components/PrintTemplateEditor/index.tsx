import React, { useState, useCallback, useRef, useEffect } from 'react';
import { DndProvider, useDrag, useDrop } from 'react-dnd';
import { HTML5Backend } from 'react-dnd-html5-backend';
import { Card, Button, Space, Slider, Switch, InputNumber, message, Tooltip, Select } from 'antd';
import {
    DragOutlined,
    EyeOutlined,
    SaveOutlined,
    ReloadOutlined
} from '@ant-design/icons';
import './PrintTemplateEditor.css';

/** 布局元素类型 */
export type LayoutElementType = 
    | 'companyName' 
    | 'companyInfo' 
    | 'orderTitle' 
    | 'orderInfo' 
    | 'itemsTable' 
    | 'summary' 
    | 'footer';

/** 单个布局元素配置 */
export interface LayoutElement {
    id: LayoutElementType;
    name: string;
    x: number;  // 百分比位置 0-100
    y: number;  // 像素位置
    width: number;  // 百分比宽度
    height: number;  // 像素高度（自动或固定）
    visible: boolean;
    order: number;  // 排序顺序
    fontSize?: number;  // 字体大小
    textAlign?: 'left' | 'center' | 'right';
}

/** 完整布局配置 */
export interface LayoutConfig {
    elements: LayoutElement[];
    paperSize: 'A4' | 'A5' | 'Letter' | 'B5';
    orientation: 'portrait' | 'landscape';
    margins: {
        top: number;
        bottom: number;
        left: number;
        right: number;
    };
}

/** 默认布局配置 */
const defaultLayoutConfig: LayoutConfig = {
    elements: [
        { id: 'companyName', name: '公司名称', x: 0, y: 0, width: 100, height: 40, visible: true, order: 1, fontSize: 18, textAlign: 'center' },
        { id: 'companyInfo', name: '公司信息', x: 0, y: 40, width: 100, height: 30, visible: true, order: 2, fontSize: 10, textAlign: 'center' },
        { id: 'orderTitle', name: '单据标题', x: 0, y: 70, width: 100, height: 40, visible: true, order: 3, fontSize: 14, textAlign: 'left' },
        { id: 'orderInfo', name: '订单信息', x: 0, y: 110, width: 100, height: 80, visible: true, order: 4, fontSize: 10, textAlign: 'left' },
        { id: 'itemsTable', name: '商品明细', x: 0, y: 190, width: 100, height: 200, visible: true, order: 5, fontSize: 10, textAlign: 'left' },
        { id: 'summary', name: '金额汇总', x: 60, y: 390, width: 40, height: 80, visible: true, order: 6, fontSize: 10, textAlign: 'right' },
        { id: 'footer', name: '页脚信息', x: 0, y: 470, width: 100, height: 30, visible: true, order: 7, fontSize: 9, textAlign: 'center' },
    ],
    paperSize: 'A4',
    orientation: 'portrait',
    margins: { top: 10, bottom: 10, left: 8, right: 8 },
};

/** 拖拽元素类型 */
const DRAG_TYPE = 'LAYOUT_ELEMENT';

interface DragItem {
    id: LayoutElementType;
    index: number;
}

/** 可拖拽元素组件 */
interface DraggableElementProps {
    element: LayoutElement;
    index: number;
    isSelected: boolean;
    onSelect: (id: LayoutElementType) => void;
    onMove: (dragIndex: number, hoverIndex: number) => void;
    onResize: (id: LayoutElementType, width: number, height: number) => void;
    onPositionChange: (id: LayoutElementType, x: number, y: number) => void;
    containerRef: React.RefObject<HTMLDivElement>;
}

const DraggableElement: React.FC<DraggableElementProps> = ({
    element,
    index,
    isSelected,
    onSelect,
    onMove,
    onResize,
    onPositionChange: _onPositionChange,
    containerRef,
}) => {
    const ref = useRef<HTMLDivElement>(null);
    const [isResizing, setIsResizing] = useState(false);

    const [{ isDragging }, drag] = useDrag({
        type: DRAG_TYPE,
        item: { id: element.id, index },
        collect: (monitor) => ({
            isDragging: monitor.isDragging(),
        }),
        canDrag: !isResizing,
    });

    const [, drop] = useDrop({
        accept: DRAG_TYPE,
        hover: (item: DragItem, _monitor) => {
            if (!ref.current) return;
            const dragIndex = item.index;
            const hoverIndex = index;
            if (dragIndex === hoverIndex) return;
            onMove(dragIndex, hoverIndex);
            item.index = hoverIndex;
        },
    });

    drag(drop(ref));

    const handleMouseDown = (e: React.MouseEvent) => {
        e.stopPropagation();
        onSelect(element.id);
    };

    const handleResizeMouseDown = (e: React.MouseEvent, direction: 'se' | 'e' | 's') => {
        e.preventDefault();
        e.stopPropagation();
        setIsResizing(true);
        
        const startX = e.clientX;
        const startY = e.clientY;
        const startWidth = element.width;
        const startHeight = element.height;
        const container = containerRef.current;
        
        if (!container) return;
        
        const containerWidth = container.offsetWidth;

        const handleMouseMove = (moveEvent: MouseEvent) => {
            const deltaX = moveEvent.clientX - startX;
            const deltaY = moveEvent.clientY - startY;

            let newWidth = startWidth;
            let newHeight = startHeight;

            if (direction === 'e' || direction === 'se') {
                newWidth = Math.max(20, Math.min(100 - element.x, startWidth + (deltaX / containerWidth) * 100));
            }
            if (direction === 's' || direction === 'se') {
                newHeight = Math.max(20, startHeight + deltaY);
            }

            onResize(element.id, newWidth, newHeight);
        };

        const handleMouseUp = () => {
            setIsResizing(false);
            document.removeEventListener('mousemove', handleMouseMove);
            document.removeEventListener('mouseup', handleMouseUp);
        };

        document.addEventListener('mousemove', handleMouseMove);
        document.addEventListener('mouseup', handleMouseUp);
    };

    if (!element.visible) return null;

    return (
        <div
            ref={ref}
            className={`layout-element ${isSelected ? 'selected' : ''} ${isDragging ? 'dragging' : ''}`}
            style={{
                left: `${element.x}%`,
                top: element.y,
                width: `${element.width}%`,
                height: element.height,
                opacity: isDragging ? 0.5 : 1,
                fontSize: element.fontSize,
                textAlign: element.textAlign,
            }}
            onMouseDown={handleMouseDown}
        >
            <div className="element-header">
                <DragOutlined className="drag-handle" />
                <span className="element-name">{element.name}</span>
            </div>
            <div className="element-content">
                {getElementPreview(element.id)}
            </div>
            {isSelected && (
                <>
                    <div 
                        className="resize-handle resize-e" 
                        onMouseDown={(e) => handleResizeMouseDown(e, 'e')}
                    />
                    <div 
                        className="resize-handle resize-s" 
                        onMouseDown={(e) => handleResizeMouseDown(e, 's')}
                    />
                    <div 
                        className="resize-handle resize-se" 
                        onMouseDown={(e) => handleResizeMouseDown(e, 'se')}
                    />
                </>
            )}
        </div>
    );
};

/** 获取元素预览内容 */
const getElementPreview = (type: LayoutElementType): React.ReactNode => {
    switch (type) {
        case 'companyName':
            return <div className="preview-text company-name">公司名称</div>;
        case 'companyInfo':
            return <div className="preview-text">公司地址 | 联系电话</div>;
        case 'orderTitle':
            return <div className="preview-box order-title">销售单 / 采购单</div>;
        case 'orderInfo':
            return (
                <div className="preview-info">
                    <div>单号: SO20260131xxxx</div>
                    <div>客户: xxx公司</div>
                    <div>状态: 已完成</div>
                    <div>日期: 2026-01-31</div>
                </div>
            );
        case 'itemsTable':
            return (
                <div className="preview-table">
                    <div className="table-header">序号 | 商品编码 | 商品名称 | 单位 | 单价 | 数量 | 金额</div>
                    <div className="table-row">1 | SP001 | 商品A | 个 | ¥100 | 10 | ¥1000</div>
                    <div className="table-row">2 | SP002 | 商品B | 个 | ¥200 | 5 | ¥1000</div>
                    <div className="table-footer">合计: 15 件 | ¥2000.00</div>
                </div>
            );
        case 'summary':
            return (
                <div className="preview-summary">
                    <div>订单总额: ¥2000.00</div>
                    <div>已收金额: ¥1000.00</div>
                    <div className="total">待收金额: ¥1000.00</div>
                </div>
            );
        case 'footer':
            return <div className="preview-footer">打印时间: 2026-01-31 12:00:00</div>;
        default:
            return null;
    }
};

interface PrintTemplateEditorProps {
    value?: LayoutConfig;
    onChange?: (config: LayoutConfig) => void;
    onSave?: (config: LayoutConfig) => void;
}

const PrintTemplateEditor: React.FC<PrintTemplateEditorProps> = ({
    value,
    onChange,
    onSave,
}) => {
    const [layout, setLayout] = useState<LayoutConfig>(value || defaultLayoutConfig);
    const [selectedElement, setSelectedElement] = useState<LayoutElementType | null>(null);
    const containerRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (value) {
            setLayout(value);
        }
    }, [value]);

    const handleLayoutChange = useCallback((newLayout: LayoutConfig) => {
        setLayout(newLayout);
        onChange?.(newLayout);
    }, [onChange]);

    const moveElement = useCallback((dragIndex: number, hoverIndex: number) => {
        const newElements = [...layout.elements];
        const [removed] = newElements.splice(dragIndex, 1);
        newElements.splice(hoverIndex, 0, removed);
        
        // 更新order
        newElements.forEach((el, idx) => {
            el.order = idx + 1;
            // 更新Y位置
            if (idx === 0) {
                el.y = 0;
            } else {
                const prevEl = newElements[idx - 1];
                el.y = prevEl.y + prevEl.height;
            }
        });

        handleLayoutChange({ ...layout, elements: newElements });
    }, [layout, handleLayoutChange]);

    const handleResize = useCallback((id: LayoutElementType, width: number, height: number) => {
        const newElements = layout.elements.map(el => 
            el.id === id ? { ...el, width, height } : el
        );
        
        // 更新后续元素的Y位置
        for (let i = 0; i < newElements.length; i++) {
            if (i > 0) {
                const prevEl = newElements[i - 1];
                newElements[i].y = prevEl.y + prevEl.height;
            }
        }

        handleLayoutChange({ ...layout, elements: newElements });
    }, [layout, handleLayoutChange]);

    const handlePositionChange = useCallback((id: LayoutElementType, x: number, y: number) => {
        const newElements = layout.elements.map(el => 
            el.id === id ? { ...el, x, y } : el
        );
        handleLayoutChange({ ...layout, elements: newElements });
    }, [layout, handleLayoutChange]);

    const handleVisibilityChange = useCallback((id: LayoutElementType, visible: boolean) => {
        const newElements = layout.elements.map(el => 
            el.id === id ? { ...el, visible } : el
        );
        handleLayoutChange({ ...layout, elements: newElements });
    }, [layout, handleLayoutChange]);

    const handlePropertyChange = useCallback((
        id: LayoutElementType, 
        property: keyof LayoutElement, 
        value: LayoutElement[keyof LayoutElement]
    ) => {
        const newElements = layout.elements.map(el => 
            el.id === id ? { ...el, [property]: value } : el
        );
        handleLayoutChange({ ...layout, elements: newElements });
    }, [layout, handleLayoutChange]);

    const handleReset = useCallback(() => {
        handleLayoutChange(defaultLayoutConfig);
        message.success('已重置为默认布局');
    }, [handleLayoutChange]);

    const handleSave = useCallback(() => {
        onSave?.(layout);
        message.success('布局已保存');
    }, [layout, onSave]);

    const selectedEl = layout.elements.find(el => el.id === selectedElement);

    return (
        <DndProvider backend={HTML5Backend}>
            <div className="print-template-editor">
                <div className="editor-toolbar">
                    <Space>
                        <Select
                            value={layout.paperSize}
                            onChange={(v) => handleLayoutChange({ ...layout, paperSize: v })}
                            style={{ width: 100 }}
                            options={[
                                { label: 'A4', value: 'A4' },
                                { label: 'A5', value: 'A5' },
                                { label: 'B5', value: 'B5' },
                                { label: 'Letter', value: 'Letter' },
                            ]}
                        />
                        <Tooltip title="重置布局">
                            <Button icon={<ReloadOutlined />} onClick={handleReset}>
                                重置
                            </Button>
                        </Tooltip>
                        <Button type="primary" icon={<SaveOutlined />} onClick={handleSave}>
                            保存布局
                        </Button>
                    </Space>
                </div>

                <div className="editor-content">
                    <div className="editor-canvas-wrapper">
                        <div 
                            ref={containerRef}
                            className={`editor-canvas paper-${layout.paperSize.toLowerCase()}`}
                            onClick={() => setSelectedElement(null)}
                        >
                            {layout.elements
                                .sort((a, b) => a.order - b.order)
                                .map((element, index) => (
                                    <DraggableElement
                                        key={element.id}
                                        element={element}
                                        index={index}
                                        isSelected={selectedElement === element.id}
                                        onSelect={setSelectedElement}
                                        onMove={moveElement}
                                        onResize={handleResize}
                                        onPositionChange={handlePositionChange}
                                        containerRef={containerRef}
                                    />
                                ))
                            }
                        </div>
                    </div>

                    <div className="editor-sidebar">
                        <Card title="元素列表" size="small" className="elements-list">
                            {layout.elements.map(el => (
                                <div 
                                    key={el.id}
                                    className={`element-item ${selectedElement === el.id ? 'active' : ''}`}
                                    onClick={() => setSelectedElement(el.id)}
                                >
                                    <Switch 
                                        size="small"
                                        checked={el.visible}
                                        onChange={(v) => handleVisibilityChange(el.id, v)}
                                    />
                                    <span className="element-label">{el.name}</span>
                                    <EyeOutlined style={{ opacity: el.visible ? 1 : 0.3 }} />
                                </div>
                            ))}
                        </Card>

                        {selectedEl && (
                            <Card title={`${selectedEl.name} 属性`} size="small" className="property-panel">
                                <div className="property-row">
                                    <span>宽度:</span>
                                    <Slider
                                        min={20}
                                        max={100}
                                        value={selectedEl.width}
                                        onChange={(v) => handlePropertyChange(selectedEl.id, 'width', v)}
                                    />
                                    <span>{selectedEl.width}%</span>
                                </div>
                                <div className="property-row">
                                    <span>高度:</span>
                                    <InputNumber
                                        min={20}
                                        max={500}
                                        value={selectedEl.height}
                                        onChange={(v) => handlePropertyChange(selectedEl.id, 'height', v || 20)}
                                        style={{ width: 80 }}
                                    />
                                    <span>px</span>
                                </div>
                                <div className="property-row">
                                    <span>X偏移:</span>
                                    <Slider
                                        min={0}
                                        max={100 - selectedEl.width}
                                        value={selectedEl.x}
                                        onChange={(v) => handlePropertyChange(selectedEl.id, 'x', v)}
                                    />
                                    <span>{selectedEl.x}%</span>
                                </div>
                                <div className="property-row">
                                    <span>字号:</span>
                                    <InputNumber
                                        min={8}
                                        max={24}
                                        value={selectedEl.fontSize}
                                        onChange={(v) => handlePropertyChange(selectedEl.id, 'fontSize', v || 10)}
                                        style={{ width: 80 }}
                                    />
                                    <span>pt</span>
                                </div>
                                <div className="property-row">
                                    <span>对齐:</span>
                                    <Select
                                        value={selectedEl.textAlign}
                                        onChange={(v) => handlePropertyChange(selectedEl.id, 'textAlign', v)}
                                        style={{ width: 100 }}
                                        options={[
                                            { label: '左对齐', value: 'left' },
                                            { label: '居中', value: 'center' },
                                            { label: '右对齐', value: 'right' },
                                        ]}
                                    />
                                </div>
                            </Card>
                        )}

                        <Card title="边距设置" size="small" className="margins-panel">
                            <div className="margin-inputs">
                                <div className="margin-row">
                                    <span>上:</span>
                                    <InputNumber
                                        min={0}
                                        max={50}
                                        value={layout.margins.top}
                                        onChange={(v) => handleLayoutChange({
                                            ...layout,
                                            margins: { ...layout.margins, top: v || 0 }
                                        })}
                                        style={{ width: 60 }}
                                    />
                                    <span>mm</span>
                                </div>
                                <div className="margin-row">
                                    <span>下:</span>
                                    <InputNumber
                                        min={0}
                                        max={50}
                                        value={layout.margins.bottom}
                                        onChange={(v) => handleLayoutChange({
                                            ...layout,
                                            margins: { ...layout.margins, bottom: v || 0 }
                                        })}
                                        style={{ width: 60 }}
                                    />
                                    <span>mm</span>
                                </div>
                                <div className="margin-row">
                                    <span>左:</span>
                                    <InputNumber
                                        min={0}
                                        max={50}
                                        value={layout.margins.left}
                                        onChange={(v) => handleLayoutChange({
                                            ...layout,
                                            margins: { ...layout.margins, left: v || 0 }
                                        })}
                                        style={{ width: 60 }}
                                    />
                                    <span>mm</span>
                                </div>
                                <div className="margin-row">
                                    <span>右:</span>
                                    <InputNumber
                                        min={0}
                                        max={50}
                                        value={layout.margins.right}
                                        onChange={(v) => handleLayoutChange({
                                            ...layout,
                                            margins: { ...layout.margins, right: v || 0 }
                                        })}
                                        style={{ width: 60 }}
                                    />
                                    <span>mm</span>
                                </div>
                            </div>
                        </Card>
                    </div>
                </div>
            </div>
        </DndProvider>
    );
};

export default PrintTemplateEditor;
export { defaultLayoutConfig };
