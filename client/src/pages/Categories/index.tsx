import React, { useEffect, useState } from 'react';
import { Button, Form, Input, InputNumber, Select, message, Spin } from 'antd';
import {
  SaveOutlined,
  DeleteOutlined,
  FolderOpenOutlined,
  PlusOutlined,
} from '@ant-design/icons';
import CategoryTree, { type Category } from '../../components/CategoryTree';
import { categoryService } from '../../services/categories';
import { useUserStore } from '../../stores/userStore';
import { clientLogger } from '../../utils/logger';
import './Categories.css';

interface CategoryFormValues {
  name: string;
  parentId: number | null;
  sort: number;
  status: number;
}

const Categories: React.FC = () => {
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState<Category | null>(null);
  const [form] = Form.useForm<CategoryFormValues>();
  const [isEditing, setIsEditing] = useState(false);
  const [isAdding, setIsAdding] = useState(false);
  const [addingParent, setAddingParent] = useState<Category | null>(null);
  const { hasPermission } = useUserStore();
  const canCreateCategory = hasPermission('categories:create');
  const canEditCategory = hasPermission('categories:edit');
  const canDeleteCategory = hasPermission('categories:delete');

  useEffect(() => {
    fetchCategories();
  }, []);

  // 计算统计数据
  const countAll = (items: Category[]): number => {
    return items.reduce((acc, c) => acc + 1 + (c.children ? countAll(c.children) : 0), 0);
  };
  const totalCount = countAll(categories);
  const topLevelCount = categories.length;
  const activeCount = categories.filter(c => c.status === 1).length;
  const inactiveCount = categories.filter(c => c.status !== 1).length;

  const fetchCategories = async () => {
    setLoading(true);
    try {
      const res = await categoryService.getCategories();
      if (res.success) {
        setCategories(res.data || []);
      }
    } catch (_error) {
      clientLogger.error('获取分类失败:', _error);
    }
    setLoading(false);
  };

  const handleSelect = (id: number | null, category: Category | null) => {
    if (!category) {
      setSelectedCategory(null);
      setIsEditing(false);
      setIsAdding(false);
      return;
    }
    setSelectedCategory(category);
    setIsEditing(true);
    setIsAdding(false);
    setAddingParent(null);
    form.setFieldsValue({
      name: category.name,
      parentId: category.parentId,
      sort: category.sort,
      status: category.status,
    });
  };

  const handleAdd = (parent?: Category) => {
    if (!canCreateCategory) {
      return;
    }
    setSelectedCategory(null);
    setIsAdding(true);
    setIsEditing(false);
    setAddingParent(parent || null);
    form.resetFields();
    form.setFieldsValue({
      parentId: parent ? parent.id : null,
      sort: 0,
      status: 1,
    });
  };

  const handleEdit = (category: Category) => {
    if (!canEditCategory) {
      return;
    }
    handleSelect(category.id, category);
  };

  const handleDelete = async (id: number) => {
    if (!canDeleteCategory) {
      return;
    }
    try {
      const res = await categoryService.deleteCategory(id);
      if (res.success) {
        message.success('删除成功');
        void fetchCategories();
        if (selectedCategory && selectedCategory.id === id) {
          setSelectedCategory(null);
          setIsEditing(false);
        }
      }
    } catch (_error) {
      message.error('删除失败');
    }
  };

  const onFinish = async (values: CategoryFormValues) => {
    try {
      if (isAdding) {
        const res = await categoryService.createCategory(values);
        if (!res.success) return;
      } else if (isEditing && selectedCategory) {
        const res = await categoryService.updateCategory(selectedCategory.id, values);
        if (!res.success) return;
      } else {
        return;
      }

      message.success(isAdding ? '创建成功' : '更新成功');
      void fetchCategories();
      if (isAdding) {
        form.resetFields();
        form.setFieldsValue({ parentId: addingParent ? addingParent.id : null, sort: 0, status: 1 });
      }
    } catch (_error) {
      clientLogger.error('提交失败:', _error);
    }
  };

  const getFlatCategories = (): { label: string; value: number }[] => {
    const result: { label: string; value: number }[] = [];
    const traverse = (items: Category[], prefix = '') => {
      items.forEach((item) => {
        if (isEditing && selectedCategory && item.id === selectedCategory.id) return;
        result.push({ label: prefix + item.name, value: item.id });
        if (item.children && item.children.length > 0) {
          traverse(item.children, prefix + '　');
        }
      });
    };
    traverse(categories);
    return result;
  };

  const getPanelTitle = () => {
    if (isAdding) return `新增分类 ${addingParent ? `(父级: ${addingParent.name})` : '(顶级)'}`;
    if (isEditing && selectedCategory) return `编辑分类: ${selectedCategory.name}`;
    return '分类详情';
  };

  return (
    <div className="categories-page">
      <header className="management-page-heading categories-heading">
        <div>
          <h1>分类管理</h1>
          <p>维护商品分类层级、排序与状态，保持库存统计和销售分析清晰有序。</p>
        </div>
        {canCreateCategory && (
          <Button type="primary" icon={<PlusOutlined />} onClick={() => handleAdd()}>
            新增顶级分类
          </Button>
        )}
      </header>

      <section className="categories-summary" aria-label="分类概况">
        <div className="categories-metric refined-summary-stat" data-summary-tone="info">
          <span className="refined-summary-label">全部分类</span>
          <strong className="refined-summary-value">{totalCount}</strong>
        </div>
        <div className="categories-metric refined-summary-stat" data-summary-tone="neutral">
          <span className="refined-summary-label">顶级分类</span>
          <strong className="refined-summary-value">{topLevelCount}</strong>
        </div>
        <div className="categories-metric refined-summary-stat" data-summary-tone="success">
          <span className="refined-summary-label">顶级启用</span>
          <strong className="refined-summary-value">{activeCount}</strong>
        </div>
        <div className="categories-metric refined-summary-stat" data-summary-tone="neutral">
          <span className="refined-summary-label">顶级禁用</span>
          <strong className="refined-summary-value">{inactiveCount}</strong>
        </div>
      </section>

      <div className="categories-workspace">
        <aside className="categories-panel categories-sidebar" aria-label="分类目录">
          <div className="categories-directoryHeading">
            <h2>分类目录</h2>
            <span>{totalCount} 个分类</span>
          </div>
          <div className="categories-treeWrapper">
            <Spin spinning={loading}>
              <CategoryTree
                categories={categories}
                onSelect={handleSelect}
                onAdd={canCreateCategory ? handleAdd : undefined}
                onEdit={canEditCategory ? handleEdit : undefined}
                onDelete={canDeleteCategory ? handleDelete : undefined}
                selectedKeys={selectedCategory ? [selectedCategory.id] : []}
              />
            </Spin>
          </div>
        </aside>

        <section className="categories-panel categories-main">
          <div className="categories-mainHeader">
            <h2>{getPanelTitle()}</h2>
            <p>
              {isAdding
                ? '填写下方表单创建新的产品分类，合理设置父级与排序。'
                : isEditing && selectedCategory
                  ? '修改分类属性并保存，或执行删除操作。'
                  : '从左侧分类树选中一个节点进行编辑，或点击新增按钮添加分类。'}
            </p>
          </div>

          <div className="categories-editor">
            {isEditing || isAdding ? (
              <Form
                form={form}
                layout="vertical"
                onFinish={onFinish}
                initialValues={{ sort: 0, status: 1 }}
                className="categories-form"
              >
                <Form.Item
                  name="name"
                  label="分类名称"
                  rules={[{ required: true, message: '请输入分类名称' }]}
                >
                  <Input placeholder="请输入分类名称" />
                </Form.Item>

                <Form.Item name="parentId" label="父级分类" tooltip="不选则为顶级分类">
                  <Select
                    placeholder="选择父级分类"
                    allowClear
                    showSearch
                    optionFilterProp="label"
                    options={getFlatCategories()}
                  />
                </Form.Item>

                <div className="categories-formRow">
                  <Form.Item name="sort" label="排序">
                    <InputNumber min={0} style={{ width: '100%' }} />
                  </Form.Item>
                  <Form.Item name="status" label="状态">
                    <Select
                      options={[
                        { label: '启用', value: 1 },
                        { label: '禁用', value: 0 },
                      ]}
                    />
                  </Form.Item>
                </div>

                <Form.Item className="categories-formActions">
                  {(isAdding ? canCreateCategory : canEditCategory) && (
                    <Button type="primary" htmlType="submit" icon={<SaveOutlined />}>
                      保存
                    </Button>
                  )}
                  {isEditing && selectedCategory && canDeleteCategory && (
                    <Button
                      danger
                      icon={<DeleteOutlined />}
                      onClick={() => handleDelete(selectedCategory.id)}
                    >
                      删除此分类
                    </Button>
                  )}
                </Form.Item>
              </Form>
            ) : (
              <div className="categories-emptyState">
                <div className="empty-icon">
                  <FolderOpenOutlined aria-hidden />
                </div>
                <h3 className="empty-title">选择分类，查看详情</h3>
                <p className="empty-desc">从分类目录选择一个节点，查看并维护分类属性。</p>

                <div className="categories-tips">
                  <div className="tips-header">
                    <span className="tips-title">分类维护提示</span>
                  </div>
                  <ul>
                    <li>合理的分类层级有助于库存统计和销售分析</li>
                    <li>分类删除后不可恢复，请谨慎操作</li>
                    <li>支持多级子分类，建议深度不超过 3 层以保持清晰</li>
                  </ul>
                </div>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
};

export default Categories;
