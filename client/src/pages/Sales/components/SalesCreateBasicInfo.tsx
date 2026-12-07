import { Button, Col, Form, Input, Row, Select, Space, Tooltip } from "antd";
import { PlusOutlined, UserOutlined } from "@ant-design/icons";
import SearchSelect from "../../../components/SearchSelect/index";
import type { ProductSearchOption } from "../createProductSearchOptions";
import type {
  CustomerOption,
  DeliveryAddressId,
  DeliveryAddressOption,
} from "../salesCreateTypes";

interface SalesCreateBasicInfoProps {
  disabled?: boolean;
  customers: CustomerOption[];
  defaultCustomerId: number | undefined;
  setDefaultCustomerId: (value: number) => void;
  deliveryAddressId: DeliveryAddressId;
  setDeliveryAddressId: (value: DeliveryAddressId) => void;
  hasAdditionalAddresses: boolean | undefined;
  itemCount: number;
  applyDefaultCustomer: () => void;
  fetchProductOptions: (keyword: string) => Promise<ProductSearchOption[]>;
  handleProductSelect: (
    value: number | string | undefined,
    option: ProductSearchOption | null,
  ) => void;
  remark: string;
  setRemark: (value: string) => void;
  needSplitDelivery: boolean;
  setNeedSplitDelivery: (value: boolean) => void;
}

/** 基础信息由父页面控制；客户切换、明细同步与提交逻辑仍在页面协调。 */
export function SalesCreateBasicInfo({
  disabled = false,
  customers,
  defaultCustomerId,
  setDefaultCustomerId,
  deliveryAddressId,
  setDeliveryAddressId,
  hasAdditionalAddresses,
  itemCount,
  applyDefaultCustomer,
  fetchProductOptions,
  handleProductSelect,
  remark,
  setRemark,
  needSplitDelivery,
  setNeedSplitDelivery,
}: SalesCreateBasicInfoProps) {
  return (
    <Form layout="vertical" style={{ marginBottom: 24 }}>
      <Row gutter={24}>
        <Col xs={24} md={12} xl={6}>
          <Form.Item
            label={
              <>
                <UserOutlined /> 默认客户
              </>
            }
            tooltip="选择客户后创建销售单；切换客户会重新获取商品价格"
            required
          >
            <Space.Compact style={{ width: "100%" }}>
              <Select
                placeholder="请选择客户"
                value={defaultCustomerId}
                onChange={setDefaultCustomerId}
                options={customers.map((c) => ({
                  label: c.shortName || c.name,
                  value: c.id,
                }))}
                showSearch
                optionFilterProp="children"
                filterOption={(input, option) => {
                  const customer = customers.find(
                    (c) => c.id === option?.value,
                  );
                  const searchText = input.toLowerCase();
                  return (
                    customer?.shortName?.toLowerCase().includes(searchText) ||
                    customer?.name?.toLowerCase().includes(searchText) ||
                    false
                  );
                }}
                style={{ flex: 1, minWidth: 0 }}
                maxTagTextLength={15}
              />
              <Tooltip title="将默认客户应用到所有商品">
                <Button
                  onClick={applyDefaultCustomer}
                  disabled={disabled || !defaultCustomerId || itemCount === 0}
                >
                  应用
                </Button>
              </Tooltip>
            </Space.Compact>
          </Form.Item>
        </Col>
        {hasAdditionalAddresses && (
          <Col xs={24} md={12} xl={6}>
            <Form.Item label="送货地址">
              <Select
                placeholder="请选择送货地址"
                value={deliveryAddressId}
                onChange={setDeliveryAddressId}
                disabled={disabled || !defaultCustomerId}
                options={(() => {
                  if (!defaultCustomerId) return [];
                  const customer = customers.find(
                    (c) => c.id === defaultCustomerId,
                  );
                  if (!customer) return [];
                  const opts: DeliveryAddressOption[] = [
                    {
                      label: `注册地址 (${customer.address || "无"})`,
                      value: "primary",
                    },
                  ];
                  if (customer.addresses) {
                    customer.addresses.forEach((a) => {
                      const branchLabel = a.branchName
                        ? `[${a.branchName}] `
                        : "";
                      opts.push({
                        label: `${branchLabel}${a.address} (${a.contactPerson || "-"})`,
                        value: a.id,
                      });
                    });
                  }
                  return opts;
                })()}
              />
            </Form.Item>
          </Col>
        )}
        <Col xs={24} md={12} xl={6}>
          <Form.Item
            label={
              <>
                <PlusOutlined /> 添加商品
              </>
            }
            tooltip="输入商品名称、编码或拼音搜索"
          >
            <SearchSelect
              placeholder="输入商品名称/编码/拼音搜索"
              fetchOptions={fetchProductOptions}
              fetchOnEmptySearch
              onChange={handleProductSelect}
              value={null}
              size="middle"
            />
          </Form.Item>
        </Col>
        <Col xs={24} md={12} xl={8}>
          <Form.Item label="备注">
            <Input.TextArea
              value={remark}
              onChange={(e) => setRemark(e.target.value)}
              placeholder="销售备注（选填）"
              rows={1}
            />
          </Form.Item>
        </Col>
        <Col xs={24} md={12} xl={4}>
          <Form.Item label="分批送货">
            <Select
              value={needSplitDelivery}
              disabled={disabled}
              onChange={setNeedSplitDelivery}
              options={[
                { label: "否（默认）", value: false },
                { label: "是", value: true },
              ]}
            />
          </Form.Item>
        </Col>
      </Row>
    </Form>
  );
}
