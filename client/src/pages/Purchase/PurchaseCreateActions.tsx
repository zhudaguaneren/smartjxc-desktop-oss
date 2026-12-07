import React from 'react';
import { Button, Space } from 'antd';
import { ClearOutlined, SaveOutlined } from '@ant-design/icons';

type PurchaseCreateActionsProps = {
  itemsCount: number;
  submitting: boolean;
  submittingForApproval: boolean;
  hasLocalPriceDraft: boolean;
  canSaveDraft: boolean;
  canSubmitPurchase: boolean;
  usesApprovalAction: boolean;
  totalAmount: number;
  onCancel: () => void;
  onSavePriceDraft: () => void;
  onClearPriceDraft: () => void;
  onSaveDraft: () => void;
  onPrimarySave: () => void;
};

export const PurchaseCreateActions: React.FC<PurchaseCreateActionsProps> = ({
  itemsCount,
  submitting,
  submittingForApproval,
  hasLocalPriceDraft,
  canSaveDraft,
  canSubmitPurchase,
  usesApprovalAction,
  totalAmount,
  onCancel,
  onSavePriceDraft,
  onClearPriceDraft,
  onSaveDraft,
  onPrimarySave,
}) => (
  <div style={{ marginTop: 24, textAlign: 'right' }}>
    <Space className="order-create-actions" size="large" wrap>
      <Button size="large" onClick={() => onCancel()}>
        取消
      </Button>
      <Button
        size="large"
        icon={<SaveOutlined />}
        onClick={onSavePriceDraft}
        disabled={itemsCount === 0 || submitting || submittingForApproval}
      >
        保存录价草稿
      </Button>
      <Button
        size="large"
        icon={<ClearOutlined />}
        onClick={onClearPriceDraft}
        disabled={!hasLocalPriceDraft || submitting || submittingForApproval}
      >
        清除录价草稿
      </Button>
      <Button
        size="large"
        icon={<SaveOutlined />}
        onClick={onSaveDraft}
        loading={submitting}
        disabled={!canSaveDraft || submittingForApproval}
      >
        生成采购草稿
      </Button>
      <Button
        type="primary"
        size="large"
        icon={<SaveOutlined />}
        onClick={onPrimarySave}
        loading={submittingForApproval}
        disabled={!canSubmitPurchase || submitting}
      >
        {usesApprovalAction ? "保存并提交审核" : "保存并确认"} (¥{totalAmount.toFixed(2)})
      </Button>
    </Space>
  </div>
);
