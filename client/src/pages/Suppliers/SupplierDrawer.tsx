import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Button,
  Col,
  Drawer,
  Empty,
  Form,
  Input,
  InputNumber,
  Row,
  Select,
  Space,
  Spin,
  Tree,
  message,
} from "antd";
import { EnvironmentOutlined, FolderOutlined } from "@ant-design/icons";
import type { DataNode } from "antd/es/tree";
import {
  supplierService,
  type Supplier,
  type SupplierPayload,
} from "../../services/suppliers";
import { showFormValidationError } from "../../utils/formValidation";
import { clientLogger } from "../../utils/logger";
import { buildSupplierSavePayload } from "./supplierEditGuards";
import { useUnsavedDialogGuard } from "../../hooks/useUnsavedDialogGuard";

const paymentMethodOptions = [
  { label: "对公转账", value: "public_transfer" },
  { label: "对私转账", value: "private_transfer" },
  { label: "信用卡支付", value: "credit_card" },
];

const statusOptions = [
  { label: "启用", value: 1 },
  { label: "禁用", value: 0 },
];

type CategoryNode = {
  id: number;
  name: string;
  parentId?: number | null;
  children?: CategoryNode[];
};

type SupplierDrawerProps = {
  supplier: Supplier | null;
  initialCategoryIds?: number[];
  categories: CategoryNode[];
  categoryLoading: boolean;
  onClose: () => void;
  onSaved: (
    supplier: Supplier | undefined,
    categoryIds: number[] | undefined,
    isNew: boolean,
  ) => Promise<void>;
};

const buildTreeData = (
  nodes: CategoryNode[],
  selectedIdSet: Set<number>,
): DataNode[] => {
  return nodes.map((node) => {
    const isChecked = selectedIdSet.has(node.id);

    return {
      key: node.id,
      title: (
        <span
          className={`suppliers-category-label${isChecked ? " is-checked" : ""}`}
        >
          {node.name}
        </span>
      ),
      icon: (
        <FolderOutlined className={`suppliers-category-icon${isChecked ? " is-checked" : ""}`} />
      ),
      children:
        node.children && node.children.length > 0
          ? buildTreeData(node.children, selectedIdSet)
          : undefined,
    };
  });
};

export const SupplierDrawer: React.FC<SupplierDrawerProps> = ({
  supplier,
  initialCategoryIds,
  categories,
  categoryLoading,
  onClose,
  onSaved,
}) => {
  const [form] = Form.useForm<SupplierPayload>();
  const [editingCategoryIds, setEditingCategoryIds] = useState<number[]>(
    initialCategoryIds || [],
  );
  const [editingCategoryLoading, setEditingCategoryLoading] = useState(
    Boolean(supplier && !initialCategoryIds),
  );
  const [categoryIdsHydrated, setCategoryIdsHydrated] = useState(
    !supplier || initialCategoryIds !== undefined,
  );
  const editorGuard = useUnsavedDialogGuard(onClose);
  const { saving } = editorGuard;
  const activeRef = useRef(true);
  const editingCategoryIdSet = useMemo(
    () => new Set(editingCategoryIds),
    [editingCategoryIds],
  );
  const editingId = supplier?.id;

  useEffect(() => {
    let active = true;
    activeRef.current = true;
    const loadCategories = async () => {
      if (!editingId || initialCategoryIds !== undefined) return;
      try {
        const response = await supplierService.getSupplierCategories(editingId);
        if (!response.success)
          throw new Error(response.message || "获取供应商分类失败");
        if (!active) return;
        setEditingCategoryIds(
          (response.data || []).map((category) => Number(category.id)),
        );
        setCategoryIdsHydrated(true);
      } catch (error) {
        if (!active) return;
        clientLogger.error("获取供应商分类失败:", error);
        message.error("获取供应商分类失败");
      } finally {
        if (active) setEditingCategoryLoading(false);
      }
    };
    void loadCategories();
    return () => {
      active = false;
      activeRef.current = false;
    };
  }, [editingId, initialCategoryIds]);

  const handleClose = editorGuard.requestClose;

  const handleSubmit = async () => {
    const session = editorGuard.beginSubmit();
    if (session === null) return;
    try {
      const values = await form.validateFields();
      if (!activeRef.current || !editorGuard.isCurrent(session)) return;
      const payload = buildSupplierSavePayload({
        values,
        editingSupplierId: editingId,
        categoryIds: [...editingCategoryIds],
        categoryIdsHydrated,
      });
      const response = editingId
        ? await supplierService.updateSupplier(editingId, payload)
        : await supplierService.createSupplier(payload);
      if (!activeRef.current || !editorGuard.isCurrent(session)) return;
      if (!response?.success) throw new Error(response?.message || "保存失败");
      message.success(editingId ? "更新成功" : "创建成功");
      editorGuard.reset();
      await onSaved(response.data, payload.categoryIds, !editingId);
    } catch (error: unknown) {
      if (activeRef.current && editorGuard.isCurrent(session)) {
        clientLogger.error("提交失败:", error);
        showFormValidationError(error, "保存失败");
      }
    } finally {
      editorGuard.endSubmit(session);
    }
  };

  return (
    <Drawer
      className="suppliers-drawer suppliers-refined-editor"
      title={editingId ? "编辑供应商" : "新增供应商"}
      open
      onClose={handleClose}
      width={520}
      destroyOnClose
      maskClosable={false}
      keyboard={!saving}
      closable={!saving}
      extra={
        <Space>
          <Button className="suppliers-secondaryButton" onClick={handleClose} disabled={saving}>
            取消
          </Button>
          <Button
            className="suppliers-primaryButton"
            loading={saving}
            onClick={() => void handleSubmit()}
          >
            保存
          </Button>
        </Space>
      }
    >
      {editorGuard.confirmationContext}
      <Form
        form={form}
        layout="vertical"
        disabled={saving}
        onValuesChange={editorGuard.markDirty}
        initialValues={{ status: 1, ...supplier }}
      >
        <Row gutter={16}>
          <Col span={12}>
            <Form.Item name="code" label="编码">
              <Input placeholder="自动生成" disabled />
            </Form.Item>
          </Col>
          <Col span={12}>
            <Form.Item name="status" label="状态">
              <Select options={statusOptions} />
            </Form.Item>
          </Col>
        </Row>

        <Form.Item
          name="name"
          label="供应商名称"
          rules={[{ required: true, message: "请输入供应商名称" }]}
        >
          <Input placeholder="请输入供应商名称" />
        </Form.Item>

        <Row gutter={16}>
          <Col span={12}>
            <Form.Item name="contact" label="联系人">
              <Input placeholder="联系人" />
            </Form.Item>
          </Col>
          <Col span={12}>
            <Form.Item name="phone" label="电话">
              <Input placeholder="联系电话" />
            </Form.Item>
          </Col>
        </Row>

        <Row gutter={16}>
          <Col span={12}>
            <Form.Item name="paymentMethod" label="付款方式">
              <Select
                options={paymentMethodOptions}
                placeholder="选择付款方式"
                allowClear
              />
            </Form.Item>
          </Col>
          <Col span={12}>
            <Form.Item name="paymentTerms" label="账期(天)">
              <InputNumber
                min={0}
                placeholder="天数"
                style={{ width: "100%" }}
              />
            </Form.Item>
          </Col>
        </Row>

        <Form.Item name="address" label="地址">
          <Input placeholder="地址" prefix={<EnvironmentOutlined />} />
        </Form.Item>

        <Form.Item name="remark" label="备注">
          <Input.TextArea rows={3} placeholder="备注信息" />
        </Form.Item>

        <Form.Item label="可供应分类">
          <div className="suppliers-formCard">
            <div className="suppliers-sideHeader">
              <div className="suppliers-sideTitle">
                <div className="suppliers-iconBadge">
                  <FolderOutlined />
                </div>
                <div>
                  <h4>可供应分类</h4>
                  <p>供应商资料保存时同步预设可供分类</p>
                </div>
              </div>
              <span className="suppliers-countChip">
                {editingCategoryIds.length} 项
              </span>
            </div>

            <Spin spinning={categoryLoading || editingCategoryLoading}>
              {categories.length === 0 ? (
                <div className="suppliers-emptyBox">
                  <Empty
                    description="暂无分类"
                    image={Empty.PRESENTED_IMAGE_SIMPLE}
                  />
                </div>
              ) : (
                <div className="suppliers-treeBox">
                  <Tree
                    disabled={saving}
                    checkable
                    checkStrictly
                    showIcon
                    defaultExpandAll
                    treeData={buildTreeData(categories, editingCategoryIdSet)}
                    checkedKeys={editingCategoryIds}
                    onCheck={(checkedKeys) => {
                      editorGuard.markDirty();
                      const nextCheckedKeys = Array.isArray(checkedKeys)
                        ? checkedKeys
                        : checkedKeys.checked;
                      setEditingCategoryIds(
                        nextCheckedKeys.map((key) => Number(key)),
                      );
                    }}
                    className="suppliers-category-tree"
                  />
                </div>
              )}
            </Spin>

            <div className="suppliers-treeHint">
              先选择供应商可供应的分类，具体商品仍在主页面“商品绑定”中勾选。
            </div>
          </div>
        </Form.Item>
      </Form>
    </Drawer>
  );
};
