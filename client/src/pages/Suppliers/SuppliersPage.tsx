import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { App, Button, Empty, Input, Spin, Tag, message } from "antd";
import {
  AppstoreOutlined,
  CheckOutlined,
  PlusOutlined,
  SearchOutlined,
} from "@ant-design/icons";
import { categoryService } from "../../services/categories";
import { supplierService } from "../../services/suppliers";
import { clientLogger } from "../../utils/logger";
import { getRequestErrorMessage } from "../../utils/requestError";
import { useLatestRequest } from "../../hooks/useLatestRequest";
import type { Supplier } from "../../services/suppliers";
import { useSearchParams } from "react-router-dom";
import { SuppliersSidebar } from "./SuppliersSidebar";
import { SupplierDrawer } from "./SupplierDrawer";
import { SupplierOverview } from "./SupplierOverview";
import { canReuseSupplierCategoryCache } from "./supplierEditGuards";
import {
  filterSupplierProducts,
  updateSupplierBulkSelection,
  updateSupplierProductSelection,
} from "./supplierProductSelection";
import "./Suppliers.css";

interface CategoryNode {
  id: number;
  name: string;
  parentId?: number | null;
  children?: CategoryNode[];
}

interface ProductItem {
  id: number;
  code: string;
  name: string;
  spec?: string;
  unit?: string;
  costPrice?: number;
  categoryId?: number;
  category?: { id: number; name: string };
}

const pageSize = 10;

const activateOnKeyboard = (
  callback: () => void,
  event: React.KeyboardEvent<HTMLDivElement>,
) => {
  if (event.key === "Enter" || event.key === " ") {
    event.preventDefault();
    callback();
  }
};

const Suppliers: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const routeSupplierId = Number(searchParams.get("supplierId") || 0);

  const [loading, setLoading] = useState(false);
  const [data, setData] = useState<Supplier[]>([]);
  const [total, setTotal] = useState(0);
  const [query, setQuery] = useState({ page: 1, keyword: "" });
  const { page } = query;
  const [keyword, setKeyword] = useState("");
  const latestRequest = useLatestRequest();
  const updateQuery = useCallback((nextQuery: React.SetStateAction<typeof query>) => {
    latestRequest.invalidate();
    setQuery(nextQuery);
  }, [latestRequest]);

  const [editor, setEditor] = useState<{
    supplier: Supplier | null;
    categoryIds?: number[];
  } | null>(null);

  const [selectedSupplier, setSelectedSupplier] = useState<Supplier | null>(
    null,
  );
  const [categories, setCategories] = useState<CategoryNode[]>([]);
  const [checkedCategoryIds, setCheckedCategoryIds] = useState<number[]>([]);
  const [categoryLoading, setCategoryLoading] = useState(false);
  const [bindingLoading, setBindingLoading] = useState(false);

  const [categoryProducts, setCategoryProducts] = useState<ProductItem[]>([]);
  const [boundProductIds, setBoundProductIds] = useState<number[]>([]);
  const [productLoading, setProductLoading] = useState(false);
  const [selectAllLoading, setSelectAllLoading] = useState(false);
  const [productSearchKeyword, setProductSearchKeyword] = useState("");
  const supplierSessionRef = useRef(0);
  const selectedSupplierIdRef = useRef<number | null>(null);
  const productRequestRef = useRef(0);
  const bulkOperationRef = useRef<object | null>(null);
  const productOperationsRef = useRef(new Set<number>());
  const [pendingProductIds, setPendingProductIds] = useState<number[]>([]);

  useEffect(() => () => { supplierSessionRef.current += 1; }, []);

  const { modal } = App.useApp();

  const fetchCategories = useCallback(async () => {
    setCategoryLoading(true);
    try {
      const response = await categoryService.getCategories();
      if (response.success) {
        setCategories(response.data || []);
      }
    } catch (_error) {
      clientLogger.error("Failed to fetch categories:", _error);
    }
    setCategoryLoading(false);
  }, []);

  useEffect(() => {
    void fetchCategories();
  }, [fetchCategories]);

  const loadSupplierCategoryIds = useCallback(
    async (supplierId: number): Promise<number[]> => {
      const response = await supplierService.getSupplierCategories(supplierId);
      if (!response.success) {
        throw new Error(response.message || "获取供应商分类失败");
      }

      return (response.data || []).map((category: { id: number }) =>
        Number(category.id),
      );
    },
    [],
  );

  const fetchData = useCallback(async () => {
    setLoading(true);
    const result = await latestRequest.run(
      () => supplierService.getSuppliers({ ...query, pageSize }, { silentError: true }),
      (response) => {
        if (response.success && response.data) {
          setData(response.data.list);
          setTotal(response.data.total);
        } else if (!response.success) {
          message.error(response.message || "获取供应商列表失败");
        }
      },
      (error) => {
        clientLogger.error("获取供应商列表失败:", error);
        message.error(getRequestErrorMessage(error, "获取供应商列表失败"));
      },
    );
    if (result.isLatest) setLoading(false);
  }, [latestRequest, query]);

  useEffect(() => {
    void fetchData();
  }, [fetchData]);

  const refreshSupplierList = useCallback(() => {
    updateQuery((current) => ({ ...current, page: 1 }));
  }, [updateQuery]);

  const fetchCategoryProducts = useCallback(async (supplierId: number, session = supplierSessionRef.current) => {
    const requestId = ++productRequestRef.current;
    const isCurrent = () => session === supplierSessionRef.current && requestId === productRequestRef.current;
    setProductLoading(true);
    try {
      const response = await supplierService.getCategoryProducts(supplierId);
      if (!isCurrent()) return;
      if (response.success && response.data) {
        setCategoryProducts(response.data.products || []);
        setBoundProductIds(response.data.boundProductIds || []);
      }
    } catch (_error) {
      if (!isCurrent()) return;
      clientLogger.error("Failed to fetch category products:", _error);
      setCategoryProducts([]);
      setBoundProductIds([]);
    }
    if (isCurrent()) setProductLoading(false);
  }, []);

  const handleSelectSupplier = useCallback(
    async (supplier: Supplier) => {
      if (selectedSupplierIdRef.current === supplier.id) {
        return;
      }

      const session = ++supplierSessionRef.current;
      selectedSupplierIdRef.current = supplier.id;
      bulkOperationRef.current = null;
      productOperationsRef.current.clear();
      setPendingProductIds([]);
      setSelectedSupplier(supplier);
      setBindingLoading(true);
      setCheckedCategoryIds([]);
      setCategoryProducts([]);
      setBoundProductIds([]);
      setSelectAllLoading(false);
      setProductSearchKeyword("");

      try {
        const [boundIds] = await Promise.all([
          loadSupplierCategoryIds(supplier.id),
          fetchCategoryProducts(supplier.id, session),
        ]);
        if (session !== supplierSessionRef.current) return;
        setCheckedCategoryIds(boundIds);
      } catch (_error) {
        if (session !== supplierSessionRef.current) return;
        clientLogger.error("Failed to fetch bound categories:", _error);
        message.error("获取关联分类失败");
      } finally {
        if (session === supplierSessionRef.current) setBindingLoading(false);
      }
    },
    [fetchCategoryProducts, loadSupplierCategoryIds],
  );

  useEffect(() => {
    if (!routeSupplierId || selectedSupplier?.id === routeSupplierId) {
      return;
    }

    const consumeRouteSupplier = async () => {
      let targetSupplier = data.find((item) => item.id === routeSupplierId);

      if (!targetSupplier) {
        try {
          const response = await supplierService.getAllSuppliers();
          if (response.success) {
            targetSupplier = (response.data || []).find(
              (item) => item.id === routeSupplierId,
            );
          }
        } catch (_error) {
          clientLogger.error("Failed to fetch supplier route target:", _error);
        }
      }

      if (!targetSupplier) {
        return;
      }

      await handleSelectSupplier(targetSupplier);
      const nextParams = new URLSearchParams(searchParams);
      nextParams.delete("supplierId");
      setSearchParams(nextParams, { replace: true });
    };

    void consumeRouteSupplier();
  }, [
    data,
    handleSelectSupplier,
    routeSupplierId,
    searchParams,
    selectedSupplier?.id,
    setSearchParams,
  ]);

  const handleSearch = () => {
    updateQuery({ page: 1, keyword });
  };

  const handleReset = () => {
    setKeyword("");
    updateQuery({ page: 1, keyword: "" });
  };

  const handleAdd = () => setEditor({ supplier: null });

  const handleEdit = async (record: Supplier, event?: React.MouseEvent) => {
    event?.stopPropagation();
    const canReuseCategories = canReuseSupplierCategoryCache({
      selectedSupplierId: selectedSupplier?.id,
      editingSupplierId: record.id,
      supplierBindingLoading: bindingLoading,
    });
    setEditor({
      supplier: record,
      categoryIds: canReuseCategories ? [...checkedCategoryIds] : undefined,
    });
  };

  const handleDelete = (id: number, event?: React.MouseEvent) => {
    event?.stopPropagation();
    modal.confirm({
      title: "确认删除",
      content: "确定要删除该供应商吗？删除后无法恢复。",
      okType: "danger",
      onOk: async () => {
        try {
          const response = await supplierService.deleteSupplier(id);
          if (response.success) {
            message.success("删除成功");
            refreshSupplierList();
            if (selectedSupplierIdRef.current === id) {
              supplierSessionRef.current += 1;
              selectedSupplierIdRef.current = null;
              setSelectedSupplier(null);
              setCheckedCategoryIds([]);
              setCategoryProducts([]);
              setBoundProductIds([]);
            }
          }
        } catch {
          message.error("删除失败");
        }
      },
    });
  };

  const handleSaved = async (
    savedSupplier: Supplier | undefined,
    categoryIds: number[] | undefined,
    isNew: boolean,
  ) => {
    setEditor(null);
    refreshSupplierList();
    if (savedSupplier && (isNew || selectedSupplier?.id === savedSupplier.id)) {
      const session = ++supplierSessionRef.current;
      selectedSupplierIdRef.current = savedSupplier.id;
      bulkOperationRef.current = null;
      productOperationsRef.current.clear();
      setPendingProductIds([]);
      setSelectAllLoading(false);
      setSelectedSupplier(savedSupplier);
      const savedCategoryIds = categoryIds !== undefined ? categoryIds : await loadSupplierCategoryIds(savedSupplier.id);
      if (session !== supplierSessionRef.current) return;
      setCheckedCategoryIds(savedCategoryIds);
      setProductSearchKeyword("");
      await fetchCategoryProducts(savedSupplier.id, session);
    }
  };

  const handleToggleProduct = async (productId: number, bound: boolean) => {
    if (!selectedSupplier || bulkOperationRef.current || productOperationsRef.current.has(productId) || productLoading || bindingLoading) {
      return;
    }
    const session = supplierSessionRef.current;
    productOperationsRef.current.add(productId);
    setPendingProductIds([...productOperationsRef.current]);

    setBoundProductIds((previous) =>
      updateSupplierProductSelection(previous, productId, bound),
    );

    try {
      const response = await supplierService.toggleProduct(
        selectedSupplier.id,
        productId,
        bound,
      );
      if (!response.success) throw new Error(response.message || "操作失败");
    } catch (_error) {
      if (session !== supplierSessionRef.current) return;
      setBoundProductIds((previous) =>
        updateSupplierProductSelection(previous, productId, !bound),
      );
      message.error("操作失败");
    } finally {
      if (session === supplierSessionRef.current) {
        productOperationsRef.current.delete(productId);
        setPendingProductIds([...productOperationsRef.current]);
      }
    }
  };

  const handleToggleAllProducts = async () => {
    if (
      !selectedSupplier ||
      visibleProducts.length === 0 ||
      bulkOperationRef.current || productOperationsRef.current.size > 0 || productLoading || bindingLoading
    ) {
      return;
    }

    const currentlyAllSelected =
      visibleProducts.every((product) => boundProductIds.includes(product.id));
    const nextBound = !currentlyAllSelected;
    const targetIds = visibleProducts
      .map((product) => product.id)
      .filter((id) =>
        nextBound
          ? !boundProductIds.includes(id)
          : boundProductIds.includes(id),
      );

    if (targetIds.length === 0) {
      message.info(
        nextBound ? "当前搜索结果已全部绑定" : "当前搜索结果已全部取消绑定",
      );
      return;
    }

    const session = supplierSessionRef.current;
    const operation = {};
    bulkOperationRef.current = operation;
    setSelectAllLoading(true);
    setBoundProductIds((previous) =>
      updateSupplierBulkSelection(previous, targetIds, nextBound),
    );

    const results = await Promise.allSettled(
      targetIds.map((productId) =>
        supplierService.toggleProduct(
          selectedSupplier.id,
          productId,
          nextBound,
        ),
      ),
    );

    // 迟到批量结果只属于启动时的供应商，不能回滚或解锁新供应商的操作。
    if (session !== supplierSessionRef.current || bulkOperationRef.current !== operation) return;

    const failedIds = targetIds.filter(
      (_, index) => {
        const result = results[index];
        return result.status === "rejected" || !result.value.success;
      },
    );
    if (failedIds.length > 0) {
      setBoundProductIds((previous) =>
        updateSupplierBulkSelection(previous, failedIds, !nextBound),
      );
      message.error(
        `当前结果${nextBound ? "绑定" : "取消绑定"}完成，但有 ${failedIds.length} 个商品操作失败，请重试`,
      );
    } else {
      message.success(
        nextBound
          ? `已绑定当前结果中的 ${targetIds.length} 个商品`
          : `已取消当前结果中 ${targetIds.length} 个商品的绑定`,
      );
    }

    bulkOperationRef.current = null;
    setSelectAllLoading(false);
  };

  const boundProductIdSet = useMemo(
    () => new Set(boundProductIds),
    [boundProductIds],
  );

  const categoryNameMap = useMemo(() => {
    const nameMap = new Map<number, string>();

    const walk = (nodes: CategoryNode[]) => {
      nodes.forEach((node) => {
        nameMap.set(node.id, node.name);
        if (node.children && node.children.length > 0) {
          walk(node.children);
        }
      });
    };

    walk(categories);
    return nameMap;
  }, [categories]);

  const boundCategories = useMemo(
    () =>
      checkedCategoryIds.map((categoryId) => ({
        id: categoryId,
        name: categoryNameMap.get(categoryId) || `分类 ${categoryId}`,
      })),
    [categoryNameMap, checkedCategoryIds],
  );

  const visibleProducts = useMemo(
    () => filterSupplierProducts(categoryProducts, boundProductIdSet, productSearchKeyword),
    [boundProductIdSet, categoryProducts, productSearchKeyword],
  );

  const checkedCount = checkedCategoryIds.length;
  const visibleBoundCount = visibleProducts.filter((product) =>
    boundProductIdSet.has(product.id),
  ).length;
  const allVisibleProductsSelected =
    visibleProducts.length > 0 &&
    visibleProducts.every((product) => boundProductIdSet.has(product.id));

  const sidebarTotalText = total > 0 ? `共 ${total} 家` : "暂无供应商";

  return (
    <div className="suppliers-page">
      <header className="management-page-heading suppliers-pageHeading">
        <div><h1>供应商管理</h1><p>维护供应商资料、结算信息与可供应商品。</p></div>
        <Button type="primary" icon={<PlusOutlined />} onClick={handleAdd}>新增供应商</Button>
      </header>
      <div className="suppliers-workspace">
        <SuppliersSidebar
          data={data}
          loading={loading}
          selectedSupplier={selectedSupplier}
          keyword={keyword}
          total={total}
          page={page}
          sidebarTotalText={sidebarTotalText}
          onKeywordChange={setKeyword}
          onPageChange={(nextPage) => updateQuery((current) => ({ ...current, page: nextPage }))}
          handleSearch={handleSearch}
          handleReset={handleReset}
          handleSelectSupplier={handleSelectSupplier}
          handleEdit={handleEdit}
          handleDelete={handleDelete}
        />

        <section className="suppliers-mainPanel">
          <SupplierOverview
            supplier={selectedSupplier}
            categories={boundCategories}
            productCount={categoryProducts.length}
            boundProductCount={boundProductIds.length}
            loading={bindingLoading || categoryLoading}
            onEdit={handleEdit}
            onAdd={handleAdd}
          />

          <div className="suppliers-panel suppliers-productsPanel">
            <div className="suppliers-productsHeader">
              <div className="suppliers-headline">
                <h3>商品绑定</h3>
                <p>
                  {selectedSupplier
                    ? `当前供应商：${selectedSupplier.name}`
                    : "请先选择供应商，再绑定其已预设分类下的商品"}
                </p>
              </div>
              {selectedSupplier ? (
                <div className="suppliers-productsTopTools">
                  <span className="suppliers-countChip">
                    已绑定 {boundProductIds.length} 个商品
                  </span>
                  <span className="suppliers-softChip">
                    分类范围 {checkedCount} 个
                  </span>
                </div>
              ) : null}
            </div>

            {selectedSupplier ? (
              <>
                <div className="suppliers-toolbar">
                  <div className="suppliers-searchBar">
                    <SearchOutlined className="suppliers-searchLeading" />
                    <Input
                      className="suppliers-searchInput"
                      bordered={false}
                      aria-label="搜索可供应商品"
                      placeholder="搜索商品名称或编码"
                      value={productSearchKeyword}
                      onChange={(event) =>
                        setProductSearchKeyword(event.target.value)
                      }
                      allowClear
                    />
                  </div>
                  <span className="suppliers-softChip">
                    当前可见 {visibleProducts.length} / 已绑定{" "}
                    {visibleBoundCount}
                  </span>
                  <Button
                    className="suppliers-secondaryButton"
                    onClick={handleToggleAllProducts}
                    loading={selectAllLoading}
                    disabled={visibleProducts.length === 0 || productLoading || bindingLoading || pendingProductIds.length > 0}
                  >
                    {allVisibleProductsSelected ? "取消当前结果绑定" : "全选当前结果"}（{visibleProducts.length}）
                  </Button>
                </div>
                <div className="suppliers-toolbarHint">
                  <strong>提示：</strong>
                  批量操作仅影响当前搜索结果，隐藏商品保持不变。商品范围来自已绑定分类，可在“编辑供应商”中调整。
                </div>

                <div className="suppliers-productsList">
                  <Spin spinning={productLoading}>
                    {visibleProducts.length === 0 ? (
                      <div className="suppliers-emptyBox">
                        <Empty
                          description={
                            productSearchKeyword.trim()
                              ? "没有符合搜索条件的商品，请调整或清空搜索"
                              : checkedCategoryIds.length === 0
                              ? "请先在供应商资料里设置可供应分类"
                              : "当前分类下暂无商品"
                          }
                          image={Empty.PRESENTED_IMAGE_SIMPLE}
                        />
                      </div>
                    ) : (
                      <div className="suppliers-productGrid">
                        {visibleProducts.map((product) => {
                          const isBound = boundProductIdSet.has(product.id);
                          return (
                            <div
                              key={product.id}
                              className={`suppliers-productCard${
                                isBound ? " is-bound" : ""
                              }`}
                              role="button"
                              tabIndex={0}
                              aria-pressed={isBound}
                              aria-disabled={selectAllLoading || pendingProductIds.includes(product.id) || productLoading || bindingLoading}
                              onClick={() => {
                                void handleToggleProduct(product.id, !isBound);
                              }}
                              onKeyDown={(event) => {
                                activateOnKeyboard(() => {
                                  void handleToggleProduct(
                                    product.id,
                                    !isBound,
                                  );
                                }, event);
                              }}
                            >
                              <div className="suppliers-productToggle">
                                <CheckOutlined />
                              </div>
                              <div className="suppliers-productMain">
                                <div className="suppliers-productInfoRow">
                                  <div className="suppliers-productTitle">
                                    {product.name}
                                  </div>
                                  <div className="suppliers-productMeta">
                                    <span className="suppliers-productCode">
                                      {product.code}
                                    </span>
                                    {product.spec ? (
                                      <span className="suppliers-productSpec">
                                        {product.spec}
                                      </span>
                                    ) : null}
                                    {product.category ? (
                                      <Tag className="suppliers-productCategory">
                                        {product.category.name}
                                      </Tag>
                                    ) : null}
                                  </div>
                                </div>
                              </div>
                              <div className="suppliers-productPrice">
                                <div className="suppliers-productPriceValue">
                                  ¥{Number(product.costPrice || 0).toFixed(2)}
                                </div>
                                <div className="suppliers-productUnit">
                                  {product.unit || "未设置单位"}
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </Spin>
                </div>
              </>
            ) : (
              <div className="suppliers-emptyState">
                <div className="suppliers-emptyIcon">
                  <AppstoreOutlined />
                </div>
                <h3>等待选择供应商</h3>
                <p>选择左侧供应商后，这里会按已绑定分类自动载入分类商品。</p>
              </div>
            )}
          </div>
        </section>
      </div>

      {editor && (
        <SupplierDrawer
          key={editor.supplier?.id || "new"}
          supplier={editor.supplier}
          initialCategoryIds={editor.categoryIds}
          categories={categories}
          categoryLoading={categoryLoading}
          onClose={() => setEditor(null)}
          onSaved={handleSaved}
        />
      )}
    </div>
  );
};

export default Suppliers;
