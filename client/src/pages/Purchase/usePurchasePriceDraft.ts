import React, { useEffect, useRef, useState } from "react";
import dayjs from "dayjs";
import { Modal, message } from "antd";
import type { ProductItem } from "./purchaseCreateTypes";
import {
  PURCHASE_CREATE_DRAFT_VERSION,
  buildPurchaseCreateDraftKey,
  clearPurchaseCreateDraft,
  getPurchaseCreateDraft,
  setPurchaseCreateDraft,
  scopePurchaseDraftStorage,
  type PurchaseCreateDraft,
} from "./purchaseCreateDraft";

type Setter<T> = React.Dispatch<React.SetStateAction<T>>;
interface PurchasePriceDraftOptions {
  draftOwner: string;
  items: ProductItem[];
  selectedSupplierId: number | undefined;
  remark: string;
  paymentTerms: string;
  dueDate: dayjs.Dayjs | null;
  setItems: Setter<ProductItem[]>;
  setSelectedSupplierId: Setter<number | undefined>;
  setRemark: Setter<string>;
  setPaymentTerms: Setter<string>;
  setDueDate: Setter<dayjs.Dayjs | null>;
}

export function usePurchasePriceDraft({
  draftOwner,
  items,
  selectedSupplierId,
  remark,
  paymentTerms,
  dueDate,
  setItems,
  setSelectedSupplierId,
  setRemark,
  setPaymentTerms,
  setDueDate,
}: PurchasePriceDraftOptions) {
  const getBrowserLocalStorage = React.useCallback(
    () =>
      scopePurchaseDraftStorage(
        typeof window !== "undefined" ? window.localStorage : undefined,
        draftOwner,
      ),
    [draftOwner],
  );
  const draftDialogs = useRef<Array<{ destroy: () => void }>>([]);
  useEffect(
    () => () => {
      draftDialogs.current.forEach((dialog) => dialog.destroy());
    },
    [],
  );
  const draftRestorePromptedKeysRef = useRef<Set<string>>(new Set());
  const [hasLocalPriceDraft, setHasLocalPriceDraft] = useState(false);
  const currentDraftKey = buildPurchaseCreateDraftKey({ salesOrderId: null });
  const readOrdinaryPriceDraft = React.useCallback(() => {
    const draft = getPurchaseCreateDraft(getBrowserLocalStorage(), currentDraftKey);
    return draft?.mode === "manual" && draft.salesOrderId === null ? draft : null;
  }, [currentDraftKey, getBrowserLocalStorage]);
  const applyRestoredPurchaseDraft = React.useCallback(
    (draft: PurchaseCreateDraft) => {
      setRemark(draft.remark);
      setPaymentTerms(draft.paymentTerms);
      setDueDate(draft.dueDate ? dayjs(draft.dueDate) : null);

      setSelectedSupplierId(draft.selectedSupplierId ?? undefined);
      setItems(
        draft.items.map((item) => ({
          productId: item.productId,
          name: item.name || `商品#${item.productId}`,
          code: item.code || "",
          price: item.price,
          quantity: Number(item.quantity) || 1,
          pendingPurchaseQty:
            item.pendingPurchaseQty ?? (Number(item.quantity) || 1),
          unit: item.unit || "",
          stockQty: item.stockQty ?? undefined,
          taxRate: item.taxRate ?? 0,
          supplierBindings: Array.isArray(item.supplierBindings)
            ? item.supplierBindings
            : [],
          selectedSupplierId: item.selectedSupplierId ?? undefined,
          purchaseSelected: item.purchaseSelected !== false,
        })),
      );
      message.success("已恢复录价草稿");
    },
    [setDueDate, setItems, setPaymentTerms, setRemark, setSelectedSupplierId],
  );

  const promptRestorePurchaseDraft = React.useCallback(
    (draftKey: string, draft: PurchaseCreateDraft) => {
      if (draftRestorePromptedKeysRef.current.has(draftKey)) {
        return;
      }

      draftRestorePromptedKeysRef.current.add(draftKey);
      draftDialogs.current.push(
        Modal.confirm({
          title: "恢复录价草稿",
          content: `检测到 ${dayjs(draft.savedAt).format("YYYY-MM-DD HH:mm:ss")} 保存的本地录价草稿，是否恢复？`,
          okText: "恢复",
          cancelText: "忽略",
          onOk: () => applyRestoredPurchaseDraft(draft),
        }),
      );
    },
    [applyRestoredPurchaseDraft],
  );

  useEffect(() => {
    setHasLocalPriceDraft(readOrdinaryPriceDraft() !== null);
  }, [readOrdinaryPriceDraft]);

  useEffect(() => {
    const draft = readOrdinaryPriceDraft();
    if (!draft || draft.items.length === 0) return;
    promptRestorePurchaseDraft(currentDraftKey, draft);
  }, [currentDraftKey, promptRestorePurchaseDraft, readOrdinaryPriceDraft]);

  const clearLocalPriceDraft = () => {
    clearPurchaseCreateDraft(getBrowserLocalStorage(), currentDraftKey);
    setHasLocalPriceDraft(readOrdinaryPriceDraft() !== null);
  };

  const handleSavePriceDraft = () => {
    if (items.length === 0) {
      message.error("请先录入商品后再保存录价草稿");
      return;
    }

    setPurchaseCreateDraft(getBrowserLocalStorage(), {
      version: PURCHASE_CREATE_DRAFT_VERSION,
      key: currentDraftKey,
      mode: "manual",
      salesOrderId: null,
      selectedSupplierId: selectedSupplierId ?? null,
      remark,
      paymentTerms,
      dueDate: dueDate ? dueDate.format("YYYY-MM-DD") : null,
      savedAt: new Date().toISOString(),
      items: items.map((item) => ({
        productId: item.productId,
        name: item.name,
        code: item.code,
        unit: item.unit,
        quantity: item.quantity,
        price: item.price,
        pendingPurchaseQty: item.pendingPurchaseQty,
        purchaseSelected: item.purchaseSelected !== false,
        stockQty: item.stockQty,
        taxRate: item.taxRate,
        selectedSupplierId: item.selectedSupplierId ?? null,
        supplierBindings: item.supplierBindings,
      })),
    });

    draftRestorePromptedKeysRef.current.add(currentDraftKey);
    setHasLocalPriceDraft(true);
    message.success("录价草稿已保存到本地");
  };

  const handleClearPriceDraft = () => {
    if (!hasLocalPriceDraft) {
      return;
    }

    Modal.confirm({
      title: "清除录价草稿",
      content:
        "只会删除当前采购场景保存在本地的录价草稿，不会清空页面上当前已填写的内容。",
      okText: "清除",
      cancelText: "取消",
      okButtonProps: { danger: true },
      onOk: () => {
        clearLocalPriceDraft();
        message.success("本地录价草稿已清除");
      },
    });
  };

  return {
    hasLocalPriceDraft,
    clearLocalPriceDraft,
    handleSavePriceDraft,
    handleClearPriceDraft,
  };
}
