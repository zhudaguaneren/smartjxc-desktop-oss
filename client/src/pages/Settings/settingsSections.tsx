import React from 'react';
import { Alert, Card, Col, Collapse, Divider, Form, Input, InputNumber, Row, Select, Space, Switch, Typography, Button } from 'antd';
import type { FormInstance } from 'antd';
import {
  ToolOutlined,
  GlobalOutlined,
  ShopOutlined,
  PrinterOutlined,
  BgColorsOutlined,
  BarcodeOutlined,
  FileTextOutlined,
  ApiOutlined,
} from '@ant-design/icons';
import type { SystemConfigValue } from '../../services/settings';
import PrintPreview from './PrintPreview';
import { PRINT_PRESETS } from './settingsFormUtils';

const { Title } = Typography;
type PaperSize = 'A4' | 'A5' | 'B5' | 'Letter';
type SettingsFormValues = Record<string, SystemConfigValue>;

type PreviewParams = {
  paperSize: PaperSize;
  fontSize: number;
  showCompanyInfo: boolean;
  showRemark: boolean;
  showFooter: boolean;
  footerText: string;
  companyName: string;
  companyPhone: string;
  companyAddress: string;
};

interface SectionHeaderProps {
  icon: React.ReactNode;
  title: string;
  subtitle?: string;
}

const SectionHeader: React.FC<SectionHeaderProps> = ({ icon, title, subtitle }) => (
  <div className="section-header">
    <div className="section-icon-wrapper">
      {icon}
    </div>
    <div>
      <Title level={2} className="section-title">{title}</Title>
      {subtitle && <div className="section-subtitle">{subtitle}</div>}
    </div>
  </div>
);

type BuildSettingsTabItemsOptions = {
  canEdit: boolean;
  previewParams: PreviewParams;
  setPreviewParams: React.Dispatch<React.SetStateAction<PreviewParams>>;
  setHasChanges: React.Dispatch<React.SetStateAction<boolean>>;
  form: FormInstance<SettingsFormValues>;

};

export const buildSettingsTabItems = ({
  canEdit,
  previewParams,
  setPreviewParams,
  setHasChanges,
  form,
}: BuildSettingsTabItemsOptions) => [
    {
      key: 'basic',
      label: (
        <span>
          <GlobalOutlined />
          基本设置
        </span>
      ),
      children: (
        <Card className="settings-card" bordered={false}>
          <SectionHeader
            icon={<ShopOutlined />}
            title="基本信息"
            subtitle="配置系统名称和公司基本信息"
          />
          <Row gutter={[32, 0]}>
            <Col xs={24} md={12}>
              <Form.Item
                label="系统名称"
                name="system_name"
                rules={[{ required: true, message: '请输入系统名称' }]}
                tooltip="显示在浏览器标题栏和登录页的名称"
              >
                <Input
                  disabled={!canEdit}
                  placeholder="请输入系统名称"
                  prefix={<ShopOutlined style={{ color: '#94a3b8' }} />}
                />
              </Form.Item>
            </Col>
            <Col xs={24} md={12}>
              <Form.Item label="公司名称" name="company_name">
                <Input disabled={!canEdit} placeholder="请输入公司名称" />
              </Form.Item>
            </Col>
            <Col xs={24} md={12}>
              <Form.Item label="公司电话" name="company_phone">
                <Input disabled={!canEdit} placeholder="联系电话" />
              </Form.Item>
            </Col>
            <Col xs={24}>
              <Form.Item label="公司地址" name="company_address">
                <Input.TextArea
                  rows={3}
                  disabled={!canEdit}
                  placeholder="详细地址"
                  showCount
                  maxLength={200}
                />
              </Form.Item>
            </Col>
            <Col xs={24} md={12}>
              <Form.Item label="侧边栏风格" name="sidebar_style">
                <Select disabled={!canEdit}>
                  <Select.Option value="dark">
                    <Space><BgColorsOutlined style={{ color: '#102947' }} /> 深色</Space>
                  </Select.Option>
                  <Select.Option value="light">
                    <Space><BgColorsOutlined style={{ color: '#aaa' }} /> 浅色</Space>
                  </Select.Option>
                  {['eyecare', 'tech', 'classic'].includes(String(form.getFieldValue('sidebar_style'))) && (
                    <Select.Option value={form.getFieldValue('sidebar_style')} disabled>当前历史风格（可切换为深色或浅色）</Select.Option>
                  )}
                </Select>
              </Form.Item>
            </Col>
          </Row>
        </Card>
      ),
    },
    {
      key: 'params',
      label: (
        <span>
          <ToolOutlined />
          业务规则
        </span>
      ),
      children: (
        <Card className="settings-card" bordered={false}>
          <SectionHeader
            icon={<ToolOutlined />}
            title="业务规则"
            subtitle="设置库存预警提示、报价有效期和单据编号规则"
          />
          <Form.Item
            label="仪表盘库存预警提示"
            name="enable_stock_warning"
            valuePropName="checked"
            extra="控制仪表盘的预警数量和商品提示。预警标准在商品资料中设置，库存查询和预警列表仍可正常使用。"
          >
            <Switch disabled={!canEdit} checkedChildren="开启" unCheckedChildren="关闭" />
          </Form.Item>

          <Row gutter={[32, 0]}>
            <Col xs={24} md={12}>
              <Form.Item
                label="报价单默认有效期"
                name="quote_valid_days"
                rules={[{ required: true, message: '请输入有效期天数' }]}
                tooltip="报价单创建时默认的有效期天数"
              >
                <InputNumber
                  min={1}
                  max={365}
                  disabled={!canEdit}
                  style={{ width: '100%' }}
                  addonAfter="天"
                />
              </Form.Item>
            </Col>
          </Row>

          <Divider className="settings-divider" />

          <Collapse items={[{
            key: 'numbering',
            label: '单号与编码规则',
            forceRender: true,
            children: <>
          <SectionHeader
            icon={<FileTextOutlined />}
            title="单号规则"
            subtitle="配置采购、销售和报价单的编号前缀"
          />
          <Alert
            className="settings-alert"
            message="修改单号规则不会影响已生成的单据，仅对新单据生效。"
            type="info"
            showIcon
          />
          <Row gutter={[32, 0]}>
            <Col xs={24} md={12}>
              <Form.Item
                label="采购单号前缀"
                name="order_prefix_purchase"
                rules={[{ required: true, message: '请输入前缀' }]}
              >
                <Input
                  disabled={!canEdit}
                  addonAfter="YYYYMMDD..."
                  placeholder="PO"
                  style={{ textTransform: 'uppercase' }}
                />
              </Form.Item>
            </Col>
            <Col xs={24} md={12}>
              <Form.Item
                label="销售单号前缀"
                name="order_prefix_sales"
                rules={[{ required: true, message: '请输入前缀' }]}
              >
                <Input
                  disabled={!canEdit}
                  addonAfter="YYYYMMDD..."
                  placeholder="SO"
                  style={{ textTransform: 'uppercase' }}
                />
              </Form.Item>
            </Col>
            <Col xs={24} md={12}>
              <Form.Item
                label="报价单号前缀"
                name="order_prefix_quote"
                rules={[{ required: true, message: '请输入前缀' }]}
              >
                <Input
                  disabled={!canEdit}
                  addonAfter="YYYYMMDD..."
                  placeholder="BJ"
                  style={{ textTransform: 'uppercase' }}
                />
              </Form.Item>
            </Col>

          </Row>

          <Divider className="settings-divider" />

          <SectionHeader
            icon={<BarcodeOutlined />}
            title="编码规则"
            subtitle="配置供应商、客户、商品的编码前缀"
          />
          <Alert
            className="settings-alert"
            message="修改编码规则不会影响已生成的编码，仅对新记录生效。"
            type="info"
            showIcon
          />
          <Row gutter={[32, 0]}>
            <Col xs={24} md={8}>
              <Form.Item
                label="供应商编码前缀"
                name="code_prefix_supplier"
                rules={[{ required: true, message: '请输入前缀' }]}
              >
                <Input
                  disabled={!canEdit}
                  addonAfter="000001"
                  placeholder="SUP"
                  style={{ textTransform: 'uppercase' }}
                />
              </Form.Item>
            </Col>
            <Col xs={24} md={8}>
              <Form.Item
                label="客户编码前缀"
                name="code_prefix_customer"
                rules={[{ required: true, message: '请输入前缀' }]}
              >
                <Input
                  disabled={!canEdit}
                  addonAfter="00001"
                  placeholder="C"
                  style={{ textTransform: 'uppercase' }}
                />
              </Form.Item>
            </Col>
            <Col xs={24} md={8}>
              <Form.Item
                label="商品编码前缀"
                name="code_prefix_product"
                rules={[{ required: true, message: '请输入前缀' }]}
              >
                <Input
                  disabled={!canEdit}
                  addonAfter="000001"
                  placeholder="SP"
                  style={{ textTransform: 'uppercase' }}
                />
              </Form.Item>
            </Col>
          </Row>
            </>,
          }]} />
        </Card>
      ),
    },
    {
      key: 'print',
      label: (
        <span>
          <PrinterOutlined />
          打印设置
        </span>
      ),
      children: (
        <Card className="settings-card" bordered={false}>
          <Row gutter={32}>
            {/* 左侧：打印设置选项 */}
            <Col xs={24} xxl={14}>
              <SectionHeader
                icon={<PrinterOutlined />}
                title="快速打印设置"
                subtitle="应用样式后可继续调整下方参数，保存后生效"
              />

              <div className="print-preset-group" aria-label="应用打印样式">
                {PRINT_PRESETS.map((preset) => (
                  <Button
                    key={preset.key}
                    className="print-preset-btn"
                    disabled={!canEdit}
                    onClick={() => {
                      form.setFieldsValue(preset.values);
                      setPreviewParams(prev => ({
                        ...prev,
                        paperSize: preset.values.print_paper_size,
                        fontSize: preset.values.print_font_size,
                        showCompanyInfo: preset.values.print_show_company_info,
                        showRemark: preset.values.print_show_remark,
                      }));
                      setHasChanges(true);
                    }}
                  >
                    <span className="preset-title">{preset.label}</span>
                    <span className="preset-desc">{preset.description}</span>
                  </Button>
                ))}
              </div>

              <Divider className="settings-divider" />

              {/* 基本设置 - 简化版 */}
              <SectionHeader
                icon={<FileTextOutlined />}
                title="基本设置"
                subtitle="如需自定义，可修改以下选项"
              />
              <Row gutter={[32, 16]}>
                <Col xs={24} md={8}>
                  <Form.Item
                    label="纸张大小"
                    name="print_paper_size"
                  >
                    <Select
                      disabled={!canEdit}
                      onChange={(value) => {
                        setPreviewParams(prev => ({ ...prev, paperSize: value as PaperSize }));
                      }}
                    >
                      <Select.Option value="A4">A4 - 标准</Select.Option>
                      <Select.Option value="A5">A5 - 小尺寸</Select.Option>
                      <Select.Option value="B5">B5 - 中等</Select.Option>
                      <Select.Option value="Letter">Letter - 信纸</Select.Option>
                    </Select>
                  </Form.Item>
                </Col>
                <Col xs={24} md={8}>
                  <Form.Item
                    label="字体大小"
                    name="print_font_size"
                  >
                    <Select
                      disabled={!canEdit}
                      onChange={(value) => {
                        setPreviewParams(prev => ({ ...prev, fontSize: value as number }));
                      }}
                    >
                      <Select.Option value={9}>小号字体</Select.Option>
                      <Select.Option value={10}>标准字体</Select.Option>
                      <Select.Option value={11}>大号字体</Select.Option>
                    </Select>
                  </Form.Item>
                </Col>
                <Col xs={24} md={8}>
                  <Form.Item
                    label="显示公司信息"
                    name="print_show_company_info"
                    valuePropName="checked"
                  >
                    <Switch
                      disabled={!canEdit}
                      checkedChildren="是"
                      unCheckedChildren="否"
                      onChange={(checked) => {
                        setPreviewParams(prev => ({ ...prev, showCompanyInfo: checked }));
                      }}
                    />
                  </Form.Item>
                </Col>
                <Col xs={24} md={8}>
                  <Form.Item label="显示备注" name="print_show_remark" valuePropName="checked">
                    <Switch disabled={!canEdit} checkedChildren="是" unCheckedChildren="否" />
                  </Form.Item>
                </Col>
              </Row>

              <Divider className="settings-divider" />

              {/* 页脚设置 */}
              <SectionHeader
                icon={<FileTextOutlined />}
                title="页脚信息"
                subtitle="在打印单据底部显示的文字"
              />
              <Form.Item
                name="print_footer"
              >
                <Input.TextArea
                  disabled={!canEdit}
                  rows={4}
                  style={{ minHeight: 100, paddingBottom: 28 }}
                  maxLength={200}
                  showCount
                  placeholder="例如：感谢惠顾！联系电话：xxx"
                  onChange={(e) => {
                    setPreviewParams(prev => ({ ...prev, footerText: e.target.value }));
                  }}
                />
              </Form.Item>

              <Alert
                message="快捷样式只调整纸张、字号、公司信息和备注；以当前参数为准，保存后生效。"
                type="info"
                showIcon
                style={{ marginTop: 16 }}
              />

              {/* 隐藏字段，保持兼容性 */}
              <Form.Item name="print_margin_top" hidden><InputNumber /></Form.Item>
              <Form.Item name="print_margin_bottom" hidden><InputNumber /></Form.Item>
              <Form.Item name="print_margin_left" hidden><InputNumber /></Form.Item>
              <Form.Item name="print_margin_right" hidden><InputNumber /></Form.Item>
              <Form.Item name="print_header_align" hidden><Input /></Form.Item>

              <Form.Item name="print_table_style" hidden><Input /></Form.Item>

              <SectionHeader
                icon={<FileTextOutlined />}
                title="页脚显示设置"
                subtitle="选择需要在哪些单据中显示页脚信息"
              />
              <Row gutter={[16, 16]}>
                <Col xs={12} sm={6}>
                  <Form.Item name="print_footer_enabled_purchase" valuePropName="checked" initialValue={true}>
                    <Switch disabled={!canEdit} checkedChildren="采购单" unCheckedChildren="采购单" />
                  </Form.Item>
                </Col>
                <Col xs={12} sm={6}>
                  <Form.Item name="print_footer_enabled_sales" valuePropName="checked" initialValue={true}>
                    <Switch disabled={!canEdit} checkedChildren="销售单" unCheckedChildren="销售单" />
                  </Form.Item>
                </Col>
                <Col xs={12} sm={6}>
                  <Form.Item name="print_footer_enabled_quote" valuePropName="checked" initialValue={true}>
                    <Switch disabled={!canEdit} checkedChildren="报价单" unCheckedChildren="报价单" />
                  </Form.Item>
                </Col>
                <Col xs={12} sm={6}>
                  <Form.Item name="print_footer_enabled_delivery" valuePropName="checked" initialValue={true}>
                    <Switch disabled={!canEdit} checkedChildren="送货单" unCheckedChildren="送货单" />
                  </Form.Item>
                </Col>
              </Row>

            </Col>

            {/* 右侧：实时预览 */}
            <Col xs={24} xxl={10}>
              <div style={{ position: 'sticky', top: 24 }}>
                <PrintPreview
                  paperSize={previewParams.paperSize}
                  fontSize={previewParams.fontSize}
                  showCompanyInfo={previewParams.showCompanyInfo}
                  showRemark={previewParams.showRemark}
                  companyName={previewParams.companyName}
                  companyPhone={previewParams.companyPhone}
                  companyAddress={previewParams.companyAddress}
                  footerText={previewParams.showFooter ? previewParams.footerText : ''}
                />
              </div>
            </Col>
          </Row>
        </Card>
      ),
    },
  ];
export const sectionMeta = {
    'api-access': {
      title: 'API 接入',
      description: '管理 AI 智能体使用的只读查询凭证和接入文档。',
      shortDescription: '智能体凭证与只读查询',
      icon: <ApiOutlined />,
      eyebrow: '开放接口',
    },
    basic: {
      title: '基本设置',
      description: '维护系统名称、公司资料和侧边栏风格。',
      shortDescription: '公司资料与界面风格',
      icon: <GlobalOutlined />,
      eyebrow: '基础配置',
    },
    params: {
      title: '业务规则',
      description: '维护仪表盘预警提示、报价有效期、单号和编码规则。',
      shortDescription: '业务规则与编号策略',
      icon: <ToolOutlined />,
      eyebrow: '业务规则',
    },
    print: {
      title: '打印设置',
      description: '设置打印样式、页脚信息并实时预览输出效果。',
      shortDescription: '单据打印与预览联动',
      icon: <PrinterOutlined />,
      eyebrow: '打印模板',
    },
  } as const;
