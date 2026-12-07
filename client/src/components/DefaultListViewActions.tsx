import React from 'react';
import { App, Button, Space, Tooltip } from 'antd';

interface Props {
  search: string;
  defaultView?: string;
  onSave: (search: string | undefined) => void;
}

export function DefaultListViewActions({ search, defaultView, onSave }: Props) {
  const { message } = App.useApp();
  const save = (value: string | undefined) => {
    try {
      onSave(value);
      message.success(
        value === undefined
          ? '已清除默认视图'
          : '已保存默认视图，下次进入列表时自动套用',
      );
    } catch {
      message.error('无法保存默认视图，请检查浏览器是否允许本地存储');
    }
  };
  return (
    <Space size={4}>
      <Tooltip title="保存当前筛选条件（包括具体日期），仅在本机当前账号生效；通过链接进入时优先使用链接条件。">
        <Button onClick={() => save(search)}>设为默认视图</Button>
      </Tooltip>
      {defaultView !== undefined && (
        <Button type="text" onClick={() => save(undefined)}>
          清除默认视图
        </Button>
      )}
    </Space>
  );
}
