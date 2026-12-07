import { useFinishWorkspacePage, useWorkspaceUnsavedChanges } from "../../components/Layout/workspaceNavigation";
import React, { useState, useEffect, useMemo, useRef } from "react";
import dayjs from "dayjs";
import { Modal, message, Button } from "antd";
import {
  supplierService,
  type SupplierBoundProduct,
} from "../../services/suppliers";
import { handleFormBehaviorKeyDown } from "../../lib/formBehaviorPreferences";
import { useUserPreferenceStore } from "../../stores/userPreferenceStore";
import {
  type ProductItem,
  type ProductSearchOption,
  type SupplierOption,
} from "./purchaseCreateTypes";
import { buildPurchaseCreateColumns } from "./purchaseCreateColumns";
import { buildPurchaseCreateSummary } from "./purchaseCreateSummary";

import { usePurchasePriceDraft } from "./usePurchasePriceDraft";
import { usePurchaseCreateSubmission } from "./usePurchaseCreateSubmission";

type InitializationLoadStatus = "loading" | "error" | "success";

export function usePurchaseCreateSession(draftOwner: string) {
  const finishPage = useFinishWorkspacePage();
  const { resolvedPreferences } = useUserPreferenceStore();
  const enterKeyBehavior =
    resolvedPreferences.behavior?.enterKeyBehavior || "next";
  const [suppliers, setSuppliers] = useState<SupplierOption[]>([]);
  const [supplierLoadStatus, setSupplierLoadStatus] =
    useState<InitializationLoadStatus>("loading");
  const [supplierLoadAttempt, setSupplierLoadAttempt] = useState(0);
  const retrySuppliers = React.useCallback(() => {
    setSupplierLoadAttempt((attempt) => attempt + 1);
  }, []);
  const [items, setItems] = useState<ProductItem[]>([]);
  const itemsContainerRef = useRef<HTMLDivElement>(null);
  const priceErrorIdPrefix = React.useId();
  const [priceFocusRequest, setPriceFocusRequest] = useState<{ productId: number } | null>(null);
  const focusPriceItem = React.useCallback((productId: number) => {
    const input = itemsContainerRef.current?.querySelector<HTMLInputElement>(`[data-product-price-id="${productId}"] input`);
    input?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
    input?.focus({ preventScroll: true });
  }, []);
  React.useLayoutEffect(() => {
    if (priceFocusRequest) focusPriceItem(priceFocusRequest.productId);
  }, [priceFocusRequest, focusPriceItem]);
  const [selectedSupplierId, setSelectedSupplierId] = useState<number>();
  const [remark, setRemark] = useState("");
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const savingRef = useRef(false);
  const removalVersionRef = useRef(0);
  const removalNoticesRef = useRef(new Set<() => void>());
  const invalidateItemRemoval = React.useCallback(() => {
    removalVersionRef.current += 1;
    removalNoticesRef.current.forEach((close) => close());
    removalNoticesRef.current.clear();
  }, []);
  useEffect(() => {
    invalidateItemRemoval();
    return invalidateItemRemoval;
  }, [draftOwner, selectedSupplierId, invalidateItemRemoval]);
  const [paymentTerms, setPaymentTerms] = useState<string>("");
  const [dueDate, setDueDate] = useState<dayjs.Dayjs | null>(null);
  const {
    hasLocalPriceDraft,
    clearLocalPriceDraft,
    handleSavePriceDraft,
    handleClearPriceDraft,
  } = usePurchasePriceDraft({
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
  });

  useEffect(() => {
    let active = true;
    setSupplierLoadStatus("loading");
    const load = async () => {
      try {
        const res = await supplierService.getAllSuppliers();
        if (!active) return;
        if (res.success) {
          setSuppliers(res.data || []);
          setSupplierLoadStatus("success");
        } else {
          setSupplierLoadStatus("error");
        }
      } catch {
        if (active) setSupplierLoadStatus("error");
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [draftOwner, supplierLoadAttempt]);

  const handleApplySupplierChange = (nextSupplierId?: number) => {
    invalidateItemRemoval();
    setSelectedSupplierId(nextSupplierId);
    setItems([]);
    setPaymentTerms("");
    setDueDate(null);
  };

  const handleSupplierChange = (nextSupplierId?: number) => {
    if (items.length > 0 && nextSupplierId !== selectedSupplierId) {
      Modal.confirm({
        title: "切换采购供应商",
        content: "切换后将清空当前商品列表，是否继续？",
        okText: "确认切换",
        cancelText: "取消",
        onOk: () => handleApplySupplierChange(nextSupplierId),
      });
      return;
    }

    handleApplySupplierChange(nextSupplierId);
  };

  const selectedSupplierName = useMemo(() => {
    return (
      suppliers.find((supplier) => supplier.id === selectedSupplierId)?.name ||
      "未选择"
    );
  }, [selectedSupplierId, suppliers]);

  const fetchProductOptions = React.useCallback(
    async (keyword: string) => {
      if (!selectedSupplierId) {
        return [];
      }

      let rawData: SupplierBoundProduct[] = [];
      const res = await supplierService.getSupplierProducts(selectedSupplierId);
      if (res.success) {
        rawData = res.data || [];
        if (keyword) {
          const lower = keyword.toLowerCase();
          rawData = rawData.filter(
            (product) =>
              product.name.toLowerCase().includes(lower) ||
              product.code.toLowerCase().includes(lower),
          );
        }
      }

      return rawData.map(
        (product): ProductSearchOption => ({
          label: product.name,
          value: product.id,
          data: product,
        }),
      );
    },
    [selectedSupplierId],
  );

  const handleProductSelect = (
    _value: number | string | undefined,
    option: ProductSearchOption | null,
  ) => {
    if (!selectedSupplierId) {
      message.warning("请先选择采购供应商");
      return;
    }

    const product = option?.data;
    if (!product) {
      return;
    }

    if (items.find((item) => item.productId === product.id)) {
      setItems((prev) =>
        prev.map((item) =>
          item.productId === product.id
            ? { ...item, quantity: item.quantity + 1 }
            : item,
        ),
      );
      message.info("该商品已在列表中，数量+1");
      return;
    }

    setItems((prev) => [
      ...prev,
      {
        productId: product.id,
        name: product.name,
        price: null,
        quantity: 1,
        pendingPurchaseQty: 1,
        unit: product.unit || "",
        code: product.code,
        stockQty: product.stockQty,
        taxRate: 0,
        supplierBindings: [],
        selectedSupplierId: undefined,
        purchaseSelected: true,
      },
    ]);
  };

  const updateItem = <K extends keyof ProductItem>(
    index: number,
    field: K,
    value: ProductItem[K],
  ) => {
    const newItems = [...items];
    newItems[index] = { ...newItems[index], [field]: value };
    setItems(newItems);
  };

  const removeItem = (index: number) => {
    const removed = itemsRef.current[index];
    if (!removed || savingRef.current) return;
    invalidateItemRemoval();
    const followingProductIds = itemsRef.current.slice(index + 1).map((item) => item.productId);
    const precedingProductIds = itemsRef.current.slice(0, index).map((item) => item.productId).reverse();
    const removalVersion = removalVersionRef.current;
    setItems((previous) => previous.filter((_, itemIndex) => itemIndex !== index));
    let restored = false;
    const close = message.open({
      type: "info",
      duration: 6,
      content: React.createElement("span", null, `已删除 ${removed.name} `,
        React.createElement(Button, {
          type: "link", size: "small", "aria-label": `${removed.name}撤销删除`,
          onClick: () => {
            if (restored || savingRef.current || removalVersion !== removalVersionRef.current) return;
            restored = true;
            close();
            if (itemsRef.current.some((item) => item.productId === removed.productId)) {
              message.info("该商品已重新添加，保留当前录入内容");
              return;
            }
            setItems((previous) => {
              if (previous.some((item) => item.productId === removed.productId)) return previous;
              const restoredItems = [...previous];
              const nextId = followingProductIds.find((id) => previous.some((item) => item.productId === id));
              const previousId = precedingProductIds.find((id) => previous.some((item) => item.productId === id));
              const restoreIndex = nextId !== undefined
                ? previous.findIndex((item) => item.productId === nextId)
                : previousId !== undefined ? previous.findIndex((item) => item.productId === previousId) + 1 : Math.min(index, restoredItems.length);
              restoredItems.splice(restoreIndex, 0, removed);
              return restoredItems;
            });
          },
        }, "撤销删除")),
      onClose: () => removalNoticesRef.current.delete(close),
    });
    removalNoticesRef.current.add(close);
  };

  const clearItems = () => {
    if (items.length > 0) {
      Modal.confirm({
        title: "清空商品列表",
        content: `将清空 ${items.length} 行商品及已填写的数量和价格，是否继续？`,
        okText: "确认清空",
        cancelText: "保留商品",
        okButtonProps: { danger: true },
        onOk: () => {
          invalidateItemRemoval();
          setItems([]);
          message.info("已清空商品列表");
        },
      });
    }
  };

  useEffect(() => {
    if (!selectedSupplierId || paymentTerms !== "" || dueDate !== null) {
      return;
    }

    const supplier = suppliers.find((item) => item.id === selectedSupplierId);
    if (!supplier) {
      return;
    }

    const termsDays = Number(supplier.paymentTerms || 0);
    setDueDate(dayjs().add(termsDays, "day"));
    if (termsDays === 0) setPaymentTerms("Prepaid");
    else setPaymentTerms(`Net ${termsDays}`);
  }, [selectedSupplierId, suppliers, paymentTerms, dueDate]);

  const {
    submitting,
    submittingForApproval,
    showPriceErrors,
    invalidPriceItems,
    canSaveDraft,
    canSubmitPurchase,
    handleSaveDraft,
    handleSaveAndConfirm,
  } = usePurchaseCreateSubmission({
    items,
    selectedSupplierId,
    remark,
    paymentTerms,
    dueDate,
    clearLocalPriceDraft,
    finishPage,
    onInvalidPrice: (productId) => setPriceFocusRequest({ productId }),
  });
  savingRef.current = submitting || submittingForApproval;
  useEffect(() => {
    if (submitting || submittingForApproval) invalidateItemRemoval();
  }, [submitting, submittingForApproval, invalidateItemRemoval]);

  const { cancelPage } = useWorkspaceUnsavedChanges(
    items.length > 0 || selectedSupplierId !== undefined || remark.trim() !== "" ||
    paymentTerms !== "" || dueDate !== null ||
    submitting || submittingForApproval,
  );

  const handleCreateFormKeyDown = (
    event: React.KeyboardEvent<HTMLDivElement>,
  ) => {
    handleFormBehaviorKeyDown(event, {
      enterKeyBehavior,
      onSubmit: () => {
        void handleSaveDraft();
      },
    });
  };

  const columns = buildPurchaseCreateColumns({
    updateItem,
    removeItem,
    showPriceErrors,
    priceErrorIdPrefix,
    disabled: submitting || submittingForApproval,
  });

  const summary = useMemo(
    () => buildPurchaseCreateSummary({ items, selectedSupplierId }),
    [items, selectedSupplierId],
  );

  return {
    itemsContainerRef,
    focusPriceItem,
    showPriceErrors,
    invalidPriceItems,
    cancelPage,
    suppliers,
    supplierLoadStatus,
    retrySuppliers,
    items,
    selectedSupplierId,
    remark,
    setRemark,
    submitting,
    submittingForApproval,
    hasLocalPriceDraft,
    handleSupplierChange,
    selectedSupplierName,
    fetchProductOptions,
    handleProductSelect,
    clearItems,
    canSaveDraft,
    canSubmitPurchase,
    handleSavePriceDraft,
    handleClearPriceDraft,
    handleSaveDraft,
    handleSaveAndConfirm,
    handleCreateFormKeyDown,
    columns,
    summary,
  };
}
