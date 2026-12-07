export const normalizeReconciliationMoney = (value: number | null | undefined): number => {
    if (value === null || value === undefined || !Number.isFinite(value)) return 0;
    return value;
};

export const formatReconciliationMoney = (value: number | null | undefined): string =>
    normalizeReconciliationMoney(value).toFixed(2);
