import React, { type ReactNode } from 'react';
import { Button, Divider, Popover, Space, Tag, Typography } from 'antd';
import dayjs from 'dayjs';
import type { FinanceDueDateItem } from '../../services/finances';

interface FinanceDueRecord {
  balance: number;
  earliestDueDate?: string;
  upcomingDueDates?: FinanceDueDateItem[];
}

const { Text } = Typography;

export function renderFinanceDueCell<T extends FinanceDueRecord>(
  record: T,
  handleViewDetail: (record: T) => void,
): ReactNode {
  if (!record.earliestDueDate || record.balance <= 0) {
    return <Text type="secondary">-</Text>;
  }

  const dueDate = dayjs(record.earliestDueDate);
  const today = dayjs().startOf('day');
  const diff = dueDate.diff(today, 'day');

  let color = '#52c41a'; // 尚未到期
  const text = `${dueDate.format('YYYY-MM-DD')}`;
  let tagText = '';

  if (diff < 0) {
    color = '#ff4d4f'; // 已逾期
    tagText = `逾期${Math.abs(diff)}天`;
  } else if (diff === 0) {
    color = '#faad14'; // 今日到期
    tagText = '今天到期';
  } else if (diff <= 7) {
    color = '#faad14'; // 即将到期
    tagText = `${diff}天后到期`;
  } else {
    tagText = `${diff}天后到期`;
  }

  const content = (
    <div>
      <div style={{ marginBottom: 8, fontWeight: 'bold' }}>
        <Text style={{ color }}>最近到期: {text}</Text>
      </div>
      {record.upcomingDueDates && record.upcomingDueDates.length > 1 && (
        <>
          <Divider style={{ margin: '8px 0' }} />
          <div style={{ maxHeight: 200, overflow: 'auto' }}>
            {record.upcomingDueDates.map((due, idx) => {
              const dueDateItem = dayjs(due.date);
              const diffItem = dueDateItem.diff(today, 'day');
              let colorItem = '#52c41a';
              let tagTextItem = '';

              if (diffItem < 0) {
                colorItem = '#ff4d4f';
                tagTextItem = `逾期${Math.abs(diffItem)}天`;
              } else if (diffItem === 0) {
                colorItem = '#faad14';
                tagTextItem = '今天到期';
              } else if (diffItem <= 7) {
                colorItem = '#faad14';
                tagTextItem = `${diffItem}天后`;
              } else {
                tagTextItem = `${diffItem}天后`;
              }

              return (
                <div key={idx} style={{ padding: '4px 0', borderBottom: idx < record.upcomingDueDates!.length - 1 ? '1px solid #f0f0f0' : 'none' }}>
                  <Space direction="vertical" size={2} style={{ width: '100%' }}>
                    <Space>
                      <Text style={{ fontSize: 12 }}>{dueDateItem.format('YYYY-MM-DD')}</Text>
                      <Tag color={colorItem} style={{ margin: 0, fontSize: 11 }}>{tagTextItem}</Tag>
                    </Space>
                    <Space>
                      <Text type="secondary" style={{ fontSize: 11 }}>订单: {due.orderNo}</Text>
                      <Text type="danger" style={{ fontSize: 11 }}>¥{due.amount.toFixed(2)}</Text>
                    </Space>
                  </Space>
                </div>
              );
            })}
          </div>
          <Divider style={{ margin: '8px 0' }} />
          <Button type="link" size="small" onClick={() => handleViewDetail(record)} style={{ padding: 0 }}>
            查看更多
          </Button>
        </>
      )}
    </div>
  );

  return (
    <div>
      <div style={{ color, marginBottom: 4 }}>{text}</div>
      {record.upcomingDueDates && record.upcomingDueDates.length > 0 ? (
        <Popover content={content} title="即将到期的订单" trigger="click" placement="left">
          <Button type="text" size="small" className="finance-due-trigger" style={{ color }} aria-label={`${tagText}，查看即将到期的订单`}>
            {tagText}
          </Button>
        </Popover>
      ) : (
        <Tag color={color} style={{ margin: 0 }}>
          {tagText}
        </Tag>
      )}
    </div>
  );
}
