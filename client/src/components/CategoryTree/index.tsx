import React, { useState, useMemo, useCallback } from 'react';
import { Tree, Card, Button, Input, Space, Popconfirm, Empty } from 'antd';
import {
  PlusOutlined,
  EditOutlined,
  DeleteOutlined,
  FolderOutlined,
  FileOutlined,
  SearchOutlined,
} from '@ant-design/icons';
import type { TreeProps } from 'antd/es/tree';

export interface Category {
  id: number;
  name: string;
  parentId: number | null;
  sort: number;
  status: number;
  children?: Category[];
}

interface TreeNode {
  key: number;
  title: React.ReactNode;
  icon?: React.ReactNode;
  children?: TreeNode[];
  data?: Category;
}

interface CategoryTreeProps {
  categories: Category[];
  selectedKeys?: number[];
  onSelect?: (categoryId: number | null, category: Category | null) => void;
  onAdd?: (parent?: Category) => void;
  onEdit?: (category: Category) => void;
  onDelete?: (id: number) => void;
  showActions?: boolean;
  loading?: boolean;
  selectable?: boolean;
}

const CategoryTree: React.FC<CategoryTreeProps> = ({
  categories = [],
  selectedKeys,
  onSelect,
  onAdd,
  onEdit,
  onDelete,
  showActions = true,
  selectable = true,
}) => {
  const [expandedKeys, setExpandedKeys] = useState<React.Key[]>([]);
  const [autoExpandParent, setAutoExpandParent] = useState(true);
  const [searchValue, setSearchValue] = useState('');

  // 处理搜索
  const onSearch = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { value } = e.target;
    setSearchValue(value);

    if (!value) {
      setExpandedKeys([]);
      return;
    }

    // 实际实现：搜索时展开所有
    const allKeys: React.Key[] = [];
    const getAllKeys = (data: Category[]) => {
      data.forEach(item => {
        allKeys.push(item.id);
        if (item.children) getAllKeys(item.children);
      });
    };
    getAllKeys(categories);
    setExpandedKeys(allKeys);
    setAutoExpandParent(true);
  };

  const handleExpand = (newExpandedKeys: React.Key[]) => {
    setExpandedKeys(newExpandedKeys);
    setAutoExpandParent(false);
  };

  const buildTreeData = useCallback((data: Category[], depth = 0): TreeNode[] => {
    return data.map((item) => {
      const index = item.name.indexOf(searchValue);
      const beforeStr = item.name.substring(0, index);
      const afterStr = item.name.slice(index + searchValue.length);
      const title =
        index > -1 && searchValue ? (
          <span>
            {beforeStr}
            <span className="category-tree-search-match" style={{ color: '#f50', fontWeight: 'bold' }}>{searchValue}</span>
            {afterStr}
          </span>
        ) : (
          <span>{item.name}</span>
        );

      return {
        key: item.id,
        title: (
          <div className="tree-node-title" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%', paddingRight: 8 }}>
            <span className="category-tree-node-name" title={item.name}>{title}</span>
            {showActions && (
              <Space className="tree-actions" size={2} style={{ opacity: 0, transition: 'opacity 0.2s' }}>
                <Button
                  type="text"
                  size="small"
                  icon={<PlusOutlined />}
                  onClick={(e) => {
                    e.stopPropagation();
                    onAdd?.(item);
                  }}
                  title="添加子分类"
                  aria-label={`为 ${item.name} 添加子分类`}
                />
                <Button
                  type="text"
                  size="small"
                  icon={<EditOutlined />}
                  onClick={(e) => {
                    e.stopPropagation();
                    onEdit?.(item);
                  }}
                  title="编辑"
                  aria-label={`编辑分类 ${item.name}`}
                />
                <Popconfirm
                  title="确定删除该分类吗？"
                  onConfirm={(e) => {
                    e?.stopPropagation();
                    onDelete?.(item.id);
                  }}
                  onCancel={(e) => e?.stopPropagation()}
                >
                  <Button
                    type="text"
                    size="small"
                    danger
                    icon={<DeleteOutlined />}
                    onClick={(e) => e.stopPropagation()}
                    title="删除"
                    aria-label={`删除分类 ${item.name}`}
                  />
                </Popconfirm>
              </Space>
            )}
          </div>
        ),
        icon: item.children && item.children.length > 0 ? <FolderOutlined style={{ color: '#faad14' }} /> : <FileOutlined style={{ color: '#1890ff' }} />,
        children: item.children && item.children.length > 0 ? buildTreeData(item.children, depth + 1) : undefined,
        data: item,
      };
    });
  }, [searchValue, showActions, onAdd, onEdit, onDelete]);

  const treeData = useMemo(() => buildTreeData(categories), [categories, buildTreeData]);

  const handleTreeSelect: TreeProps['onSelect'] = (keys, info) => {
    if (onSelect) {
      if (keys.length > 0) {
        const nodeData = (info.node as TreeNode).data;
        onSelect(keys[0] as number, nodeData || null);
      } else {
        onSelect(null, null);
      }
    }
  };

  // CSS for hover effect
  const styles = `
    .ant-tree-node-content-wrapper:hover .tree-actions {
      opacity: 1 !important;
    }
    .ant-tree-title {
      width: 100%;
    }
  `;

  return (
    <div style={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
      <style>{styles}</style>
      <div style={{ padding: '0 0 12px 0' }}>
        <Input
          placeholder="搜索分类..."
          aria-label="搜索分类"
          prefix={<SearchOutlined style={{ color: '#bfbfbf' }} />}
          onChange={onSearch}
          allowClear
          style={{ borderRadius: 6 }}
        />
      </div>
      <Card
        bordered={false}
        bodyStyle={{ padding: '12px 8px' }}
        style={{
          flex: 1,
          overflow: 'auto',
          boxShadow: '0 2px 8px rgba(0,0,0,0.04)',
          borderRadius: 8
        }}
      >
        {treeData.length > 0 ? (
          <Tree
            showIcon
            blockNode
            selectable={selectable}
            treeData={treeData}
            expandedKeys={expandedKeys}
            selectedKeys={selectedKeys?.map(k => k) as React.Key[]}
            onSelect={handleTreeSelect}
            onExpand={handleExpand}
            autoExpandParent={autoExpandParent}
            style={{ minHeight: 100 }}
          />
        ) : (
          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无分类" />
        )}
      </Card>
    </div>
  );
};

export default CategoryTree;
