import React, { useEffect, useMemo, useState } from "react";
import { App, Button } from "antd";
import { productService } from "../../services/products";
import {
  buildSalesProductSearchOption,
  getProductDisplayPrice,
  type ProductSearchOption,
} from "./createProductSearchOptions";
import type { ProductItem, InsufficientStockItem } from "./salesCreateTypes";

export type SalesCreateItem = ProductItem & {
  priceEntry?: "explicit-zero" | "empty";
};

const getErrorMessage = (error: unknown, fallbackMessage: string) =>
  error instanceof Error && error.message ? error.message : fallbackMessage;

// 商品行与客户价格共用状态，异步取价必须保留期间的手工修改。
export const useSalesCreateItems = (defaultCustomerId?: number) => {
  const { message, modal } = App.useApp();
  const [items, setItems] = useState<SalesCreateItem[]>([]);
  const itemsRef = React.useRef(items);
  itemsRef.current = items;
  const removalVersionRef = React.useRef(0);
  const removalNoticesRef = React.useRef(new Set<() => void>());
  const invalidateItemRemoval = React.useCallback(() => {
    removalVersionRef.current += 1;
    removalNoticesRef.current.forEach((close) => close());
    removalNoticesRef.current.clear();
  }, []);
  useEffect(() => {
    invalidateItemRemoval();
    return invalidateItemRemoval;
  }, [defaultCustomerId, invalidateItemRemoval]);
  const priceRequestRef = React.useRef(0);
  const priceEditVersionsRef = React.useRef(new Map<number, number>());
  const [priceRefresh, setPriceRefresh] = useState<{
    customerId?: number;
    loading: boolean;
    error?: string;
  }>({ loading: false });
  useEffect(() => {
    invalidateItemRemoval();
  }, [priceRefresh.loading, invalidateItemRemoval]);

  const pricesBlocked = items.length > 0 && (
    priceRefresh.loading || Boolean(priceRefresh.error) ||
    priceRefresh.customerId !== defaultCustomerId
  );

  // 商品搜索选项获取
  const fetchProductOptions = async (
    keyword: string,
  ): Promise<ProductSearchOption[]> => {
    const params: { keyword?: string; customerId?: number } = keyword
      ? { keyword }
      : {};
    // 如果已选择客户，传入 customerId 以获取客户专属价格
    if (defaultCustomerId) {
      params.customerId = defaultCustomerId;
    }
    const res = await productService.searchProducts(params);
    if (res.success && res.data) {
      return res.data.map(buildSalesProductSearchOption);
    }
    return [];
  };

  // 处理商品选择
  const handleProductSelect = (
    _value: number | string | undefined,
    option: ProductSearchOption | null,
  ) => {
    const product = option?.data;
    if (product) {
      if (
        items.find(
          (i) => i.productId === product.id,
        )
      ) {
        // 如果商品已添加，增加数量
        const newItems = items.map((item) => {
          if (item.productId === product.id) {
            return { ...item, quantity: item.quantity + 1 };
          }
          return item;
        });
        setItems(newItems);
        message.info("该商品已在列表中，数量+1");
        return;
      }

      // 使用 effectivePrice（客户专属价格或默认售价）
      const effectivePrice = getProductDisplayPrice(product);
      setItems([
        ...items,
        {
          productId: product.id,
          name: product.name,
          price: effectivePrice, // 使用专属价格或默认售价
          quantity: 1,
          unit: product.unit || "",
          code: product.code,
          stockQty: product.stockQty,
          customerId: defaultCustomerId,
          spec: product.spec,
          suppliers: product.suppliers,
          customerPriceValue:
            product.customerPrice !== undefined
              ? Number(product.customerPrice)
              : undefined,
        },
      ]);
    }
  };

  const updatePrice = React.useCallback((index: number, value: number | null, explicitZero = false) => {
    const item = itemsRef.current[index];
    if (!item) return;
    priceEditVersionsRef.current.set(item.productId,
      (priceEditVersionsRef.current.get(item.productId) || 0) + 1);
    setItems((previous) => previous.map((entry, itemIndex) => {
      if (itemIndex !== index) return entry;
      if (value === null) return { ...entry, price: 0, priceEntry: "empty" };
      const priceEntry = value === 0 && (explicitZero || entry.priceEntry === "explicit-zero")
        ? "explicit-zero"
        : undefined;
      return { ...entry, price: value, priceEntry };
    }));
  }, []);

  const updateItem = React.useCallback(
    <K extends "quantity" | "itemRemark">(
      index: number,
      field: K,
      value: ProductItem[K],
    ) => {
      setItems((previous) =>
        previous.map((item, itemIndex) =>
          itemIndex === index ? { ...item, [field]: value } : item,
        ),
      );
    },
    [],
  );

  const removeItem = React.useCallback((index: number) => {
    const removed = itemsRef.current[index];
    if (!removed) return;
    invalidateItemRemoval();
    const followingProductIds = itemsRef.current.slice(index + 1).map((item) => item.productId);
    const precedingProductIds = itemsRef.current.slice(0, index).map((item) => item.productId).reverse();
    const removalVersion = removalVersionRef.current;
    setItems((previous) =>
      previous.filter((_, itemIndex) => itemIndex !== index),
    );
    let restored = false;
    const close = message.open({
      type: "info",
      duration: 6,
      content: React.createElement("span", null, `已删除 ${removed.name} `,
        React.createElement(Button, {
          type: "link", size: "small", "aria-label": `${removed.name}撤销删除`,
          onClick: () => {
            if (restored || removalVersion !== removalVersionRef.current) return;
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
  }, [message, invalidateItemRemoval]);

  // 清空商品列表
  const clearItems = () => {
    if (items.length > 0) {
      modal.confirm({
        title: "清空商品列表",
        content: `将清空 ${items.length} 行商品及已填写的数量、价格和商品备注，是否继续？`,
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

  // 批量设置客户
  const applyDefaultCustomer = () => {
    if (!defaultCustomerId) {
      message.warning("请先选择默认客户");
      return;
    }
    const newItems = items.map((item) => ({
      ...item,
      customerId: item.customerId || defaultCustomerId,
    }));
    setItems(newItems);
    message.success("已将默认客户应用到未设置客户的商品");
  };

  const refreshCustomerPrices = React.useCallback(async () => {
    const requestId = ++priceRequestRef.current;
    const currentItems = itemsRef.current;
    const productIds = [...new Set(currentItems.map((item) => item.productId))];
    if (productIds.length === 0) {
      setPriceRefresh({ customerId: defaultCustomerId, loading: false });
      return;
    }
    const editVersions = new Map(priceEditVersionsRef.current);
    setPriceRefresh({ customerId: defaultCustomerId, loading: true });
    try {
      const response = await productService.getProductPricesByIds(productIds, defaultCustomerId);
      if (priceRequestRef.current !== requestId) return;
      if (!response.success || !response.data) {
        throw new Error(response.message || "商品价格获取失败");
      }
      const priceMap = new Map(response.data.map((product) => [product.id, product]));
      const missingItems = currentItems.filter((item) => {
        const price = priceMap.get(item.productId)?.effectivePrice;
        return price === undefined || price === null || !Number.isFinite(Number(price));
      });
      if (missingItems.length > 0) {
        throw new Error(`未能取得以下商品的价格：${missingItems.map((item) => item.name).join("、")}`);
      }
      setItems((previous) => previous.map((item) => {
        if (!productIds.includes(item.productId)) return item;
        const product = priceMap.get(item.productId)!;
        const editedDuringRefresh = (priceEditVersionsRef.current.get(item.productId) || 0) !==
          (editVersions.get(item.productId) || 0);
        return {
          ...item,
          // 当前客户取价期间手工输入的成交价优先，数量和备注使用最新状态。
          price: editedDuringRefresh ? item.price : Number(product.effectivePrice),
          priceEntry: editedDuringRefresh ? item.priceEntry : undefined,
          customerId: defaultCustomerId,
          customerPriceValue: product.customerPrice !== undefined && product.customerPrice !== null
            ? Number(product.customerPrice) : undefined,
        };
      }));
      setPriceRefresh({ customerId: defaultCustomerId, loading: false });
    } catch (error) {
      if (priceRequestRef.current !== requestId) return;
      setPriceRefresh({ customerId: defaultCustomerId, loading: false,
        error: getErrorMessage(error, "商品价格获取失败，请重试") });
    }
  }, [defaultCustomerId]);

  // 切换或清空客户均重新确认商品价格。
  useEffect(() => {
    void refreshCustomerPrices();
    return () => { priceRequestRef.current += 1; };
  }, [defaultCustomerId, refreshCustomerPrices]);

  // 计算汇总数据
  const summary = useMemo(() => {
    const totalAmount = items.reduce(
      (sum, item) => sum + item.price * item.quantity,
      0,
    );
    const totalQty = items.reduce((sum, item) => sum + item.quantity, 0);
    const totalItems = new Set(items.map((item) => item.productId)).size;
    return { totalAmount, totalQty, totalItems };
  }, [items]);

  // 计算库存不足的商品
  const insufficientStockItems = useMemo(() => {
    return items
      .filter((item) => {
        const stockQty = item.stockQty || 0;
        return stockQty < item.quantity;
      })
      .map((item) => ({
        ...item,
        stockQty: item.stockQty || 0,
        shortage: item.quantity - (item.stockQty || 0),
      })) as InsufficientStockItem[];
  }, [items]);

  // 是否有库存不足的商品
  const hasInsufficientStock = insufficientStockItems.length > 0;

  return {
    summary,
    insufficientStockItems,
    hasInsufficientStock,
    items,
    setItems,
    priceRefresh,
    pricesBlocked,
    fetchProductOptions,
    handleProductSelect,
    updateItem,
    updatePrice,
    removeItem,
    clearItems,
    invalidateItemRemoval,
    applyDefaultCustomer,
    refreshCustomerPrices,
  };
};
