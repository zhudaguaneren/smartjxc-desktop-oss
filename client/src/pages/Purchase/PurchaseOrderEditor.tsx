import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Alert,
  Button,
  Form,
  Input,
  InputNumber,
  Modal,
  Select,
  Table,
  Typography,
  message,
} from "antd";
import { DeleteOutlined } from "@ant-design/icons";
import {
  purchaseService,
  type PurchaseItem,
  type PurchaseOrder,
} from "../../services/purchases";
import { supplierService, type Supplier } from "../../services/suppliers";
import { productService, type Product } from "../../services/products";
import SearchSelect, {
  type SearchSelectOption,
} from "../../components/SearchSelect/index";
import { clientLogger } from "../../utils/logger";
import { useUserStore } from "../../stores/userStore";

const { Text } = Typography;
const { TextArea } = Input;
interface EditItem {
  purchaseItemId?: number;
  productId: number;
  name: string;
  code: string;
  price: number;
  quantity: number;
  unit: string;
  supplierId?: number;
}
type SelectableProduct = Product;
type ProductSearchOption = SearchSelectOption<SelectableProduct>;
const getProductList = (
  data: Product[] | { list: Product[] } | undefined,
): Product[] => (Array.isArray(data) ? data : data?.list || []);
interface PurchaseOrderEditorProps {
  order: Pick<PurchaseOrder, "id" | "supplierId" | "remark"> & {
    items: PurchaseItem[];
  };
  onClose: () => void;
  onSaved: () => void;
}
export default function PurchaseOrderEditor({
  order,
  onClose,
  onSaved,
}: PurchaseOrderEditorProps) {
  const canEdit = useUserStore((state) => state.hasPermission('purchases:create'));
  const mountedRef = useRef(false);
  const [allSuppliers, setAllSuppliers] = useState<Supplier[]>([]);
  const [editSupplierId, setEditSupplierId] = useState<number>(
    order.supplierId,
  );
  const [editRemark, setEditRemark] = useState(order.remark || "");
  const [editLoading, setEditLoading] = useState(false);
  const [editItems, setEditItems] = useState<EditItem[]>(() =>
    order.items.map((item) => ({
      purchaseItemId: item.id,
      productId: item.productId,
      name: item.product?.name || item.snapshot_product_name || "",
      code: item.product?.code || item.snapshot_product_code || "",
      price: item.price,
      quantity: item.quantity,
      unit: item.product?.unit || "",
      supplierId: item.supplierId,
    })),
  );
  useEffect(() => {
    mountedRef.current = true;
    let active = true;
    supplierService
      .getAllSuppliers()
      .then((res) => {
        if (active && res.success && res.data) setAllSuppliers(res.data);
      })
      .catch((error) => {
        if (active) clientLogger.error("获取供应商列表失败:", error);
      });
    return () => {
      active = false;
      mountedRef.current = false;
    };
  }, []);
  const fetchProductOptions = async (
    keyword: string,
  ): Promise<ProductSearchOption[]> => {
    const res = keyword
      ? await productService.searchProducts(keyword)
      : await productService.getProducts({});
    if (!res.success || !res.data) {
      return [];
    }

    return getProductList(res.data).map((product) => ({
      label: (
        <span>
          {product.name} ({product.code})
        </span>
      ),
      value: product.id,
      data: product,
    }));
  };

  const handleEditProductSelect = (
    _value: number | string | undefined,
    option: ProductSearchOption | null,
  ) => {
    const product = option?.data;
    if (!product) return;

    if (editItems.find((item) => item.productId === product.id)) {
      setEditItems(
        editItems.map((item) =>
          item.productId === product.id
            ? { ...item, quantity: item.quantity + 1 }
            : item,
        ),
      );
      message.info("数量+1");
      return;
    }

    setEditItems([
      ...editItems,
      {
        productId: product.id,
        name: product.name,
        code: product.code,
        price: Number(product.costPrice) || 0,
        quantity: 1,
        unit: product.unit || "",
        supplierId: editSupplierId,
      },
    ]);
  };

  const updateEditItem = <K extends "price" | "quantity">(
    index: number,
    field: K,
    value: EditItem[K],
  ) => {
    const newItems = [...editItems];
    newItems[index] = { ...newItems[index], [field]: value };
    setEditItems(newItems);
  };

  const removeEditItem = (index: number) => {
    setEditItems(editItems.filter((_, itemIndex) => itemIndex !== index));
  };

  const editSummary = useMemo(
    () => ({
      totalAmount: editItems.reduce(
        (sum, item) => sum + item.price * item.quantity,
        0,
      ),
      totalQty: editItems.reduce((sum, item) => sum + item.quantity, 0),
    }),
    [editItems],
  );

  const handleSubmitEdit = async () => {
    // 弹窗打开后权限可能撤销，不能只依赖上次渲染时的按钮状态。
    if (!useUserStore.getState().hasPermission('purchases:create')) {
      message.warning('当前账号无权修改采购单');
      return;
    }
    if (!editSupplierId) {
      message.error("请选择供应商");
      return;
    }
    if (editItems.length === 0) {
      message.error("请添加商品");
      return;
    }

    setEditLoading(true);
    try {
      const res = await purchaseService.updatePurchase(order.id, {
        supplierId: editSupplierId,
        items: editItems.map((item) => ({
          purchaseItemId: item.purchaseItemId,
          productId: item.productId,
          quantity: item.quantity,
          price: item.price,
          supplierId: item.supplierId || editSupplierId,
        })),
        remark: editRemark,
      });
      if (res.success) {
        if (!mountedRef.current) return;
        message.success("修改成功");
        onSaved();
        onClose();
      }
    } finally {
      if (mountedRef.current) setEditLoading(false);
    }
  };

  return (
    <Modal
      title="修改采购单"
      open
      onCancel={() => {
        if (!editLoading) onClose();
      }}
      closable={!editLoading}
      maskClosable={!editLoading}
      keyboard={!editLoading}
      cancelButtonProps={{ disabled: editLoading }}
      onOk={handleSubmitEdit}
      confirmLoading={editLoading}
      okButtonProps={{ disabled: !canEdit }}
      width={800}
      okText="保存"
    >
      {!canEdit && <Alert type="warning" showIcon message="当前账号无权修改采购单，已保留未保存内容" />}
      <Form layout="vertical" disabled={editLoading || !canEdit}>
        <Form.Item label="供应商" required>
          <Select
            showSearch
            placeholder="选择供应商"
            value={editSupplierId}
            onChange={(value) => setEditSupplierId(value)}
            filterOption={(input, option) =>
              (option?.label ?? "").toLowerCase().includes(input.toLowerCase())
            }
            options={allSuppliers.map((supplier) => ({
              value: supplier.id,
              label: supplier.name,
            }))}
          />
        </Form.Item>
        <Form.Item label="添加商品">
          <SearchSelect<SelectableProduct>
            placeholder="搜索商品"
            fetchOptions={fetchProductOptions}
            fetchOnEmptySearch
            onChange={handleEditProductSelect}
            value={null}
            style={{ width: "100%" }}
          />
        </Form.Item>
        <Table
          dataSource={editItems}
          rowKey="productId"
          pagination={false}
          size="small"
          columns={[
            {
              title: "商品",
              dataIndex: "name",
              render: (value: string, record: EditItem) => (
                <span>
                  {value} ({record.code})
                </span>
              ),
            },
            { title: "单位", dataIndex: "unit", width: 60, align: "center" },
            {
              title: "单价",
              dataIndex: "price",
              width: 120,
              render: (value: number, _record: EditItem, index: number) => (
                <InputNumber
                  aria-label={`第 ${index + 1} 行单价`}
                  min={0}
                  precision={2}
                  value={value}
                  onChange={(nextValue) =>
                    updateEditItem(index, "price", nextValue ?? 0)
                  }
                  style={{ width: 100 }}
                />
              ),
            },
            {
              title: "数量",
              dataIndex: "quantity",
              width: 120,
              render: (value: number, _record: EditItem, index: number) => (
                <InputNumber
                  aria-label={`第 ${index + 1} 行数量`}
                  min={1}
                  value={value}
                  onChange={(nextValue) =>
                    updateEditItem(index, "quantity", nextValue ?? 1)
                  }
                  style={{ width: 80 }}
                />
              ),
            },
            {
              title: "金额",
              width: 100,
              render: (_value: unknown, record: EditItem) =>
                `¥${(record.price * record.quantity).toFixed(2)}`,
            },
            {
              title: "",
              width: 50,
              render: (_value: unknown, _record: EditItem, index: number) => (
                <Button
                  type="link"
                  danger
                  icon={<DeleteOutlined />}
                  onClick={() => removeEditItem(index)}
                />
              ),
            },
          ]}
          summary={() => (
            <Table.Summary>
              <Table.Summary.Row>
                <Table.Summary.Cell index={0} colSpan={4}>
                  合计: {editSummary.totalQty}件
                </Table.Summary.Cell>
                <Table.Summary.Cell index={1} colSpan={2}>
                  <Text type="danger">
                    ¥{editSummary.totalAmount.toFixed(2)}
                  </Text>
                </Table.Summary.Cell>
              </Table.Summary.Row>
            </Table.Summary>
          )}
        />
        <Form.Item label="备注" style={{ marginTop: 16 }}>
          <TextArea
            rows={2}
            value={editRemark}
            onChange={(event) => setEditRemark(event.target.value)}
            placeholder="备注（选填）"
          />
        </Form.Item>
      </Form>
    </Modal>
  );
}
