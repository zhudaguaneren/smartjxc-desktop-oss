import { useLayoutEffect, useRef, useState } from 'react';
import { Modal } from 'antd';
import { useWorkspaceUnsavedChanges } from '../components/Layout/workspaceNavigation';

/** 资料编辑弹窗共用关闭确认与同步提交锁；程序回填不会被标记为用户修改。 */
export const useUnsavedDialogGuard = (onClose: () => void) => {
  const [modal, confirmationContext] = Modal.useModal();
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const savingRef = useRef(false);
  const dirtyRef = useRef(false);
  const activeRef = useRef(true);
  const sessionRef = useRef(0);
  const confirmationRef = useRef<ReturnType<typeof modal.confirm> | null>(null);
  useWorkspaceUnsavedChanges(dirty || saving);

  useLayoutEffect(() => {
    activeRef.current = true;
    return () => {
      activeRef.current = false;
      sessionRef.current += 1;
      confirmationRef.current?.destroy();
    };
  }, []);

  const reset = () => {
    sessionRef.current += 1;
    savingRef.current = false;
    dirtyRef.current = false;
    setSaving(false);
    setDirty(false);
    confirmationRef.current?.destroy();
    confirmationRef.current = null;
    return sessionRef.current;
  };

  const requestClose = () => {
    if (savingRef.current || confirmationRef.current) return;
    if (!dirtyRef.current) {
      reset();
      onClose();
      return;
    }
    const session = sessionRef.current;
    const confirmation = modal.confirm({
      title: '放弃未保存的修改？',
      content: '关闭后，本次修改将不会保存。',
      okText: '放弃修改',
      cancelText: '继续编辑',
      okButtonProps: { danger: true },
      onOk: () => {
        if (savingRef.current || !activeRef.current || session !== sessionRef.current) return;
        reset();
        onClose();
      },
      afterClose: () => { if (confirmationRef.current === confirmation) confirmationRef.current = null; },
    });
    confirmationRef.current = confirmation;
  };

  const beginSubmit = () => {
    // 在异步校验前上锁，拦截同一轮事件中的连续点击。
    if (savingRef.current || !activeRef.current) return null;
    savingRef.current = true;
    setSaving(true);
    return sessionRef.current;
  };

  const isCurrent = (session: number) => activeRef.current && session === sessionRef.current;

  const endSubmit = (session: number) => {
    if (!isCurrent(session)) return;
    savingRef.current = false;
    setSaving(false);
  };

  return {
    saving, confirmationContext, reset, requestClose, beginSubmit, endSubmit, isCurrent,
    markDirty: () => { dirtyRef.current = true; setDirty(true); },
  };
};
