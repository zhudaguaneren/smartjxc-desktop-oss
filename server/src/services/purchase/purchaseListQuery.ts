import { Op } from 'sequelize';

export const buildPurchaseListQuery = (query: Record<string, unknown>) => {
  const {
    page = 1,
    pageSize = 10,
    keyword,
    status,
    supplierId,
    startDate,
    endDate,
    sortField,
    sortOrder,
  } = query;
  const offset = (Number(page) - 1) * Number(pageSize);
  const allowedSortFields: Record<string, string> = {
    createdAt: 'createdAt',
    totalAmount: 'totalAmount',
  };
  const resolvedSortField =
    typeof sortField === 'string' && allowedSortFields[sortField]
      ? allowedSortFields[sortField]
      : 'createdAt';
  const resolvedSortOrder = sortOrder === 'ascend' ? 'ASC' : 'DESC';
  const hasExplicitStatus = Boolean(status);

  const where: Record<string, unknown> = {};
  if (keyword) where.orderNo = { [Op.like]: `%${keyword}%` };
  if (hasExplicitStatus) {
    where.status = status;
  } else {
    where.status = { [Op.ne]: 'cancelled' };
  }

  if (startDate || endDate) {
    const createdAt: Record<symbol, string> = {};
    if (startDate) {
      createdAt[Op.gte] = String(startDate);
    }
    if (endDate) {
      createdAt[Op.lte] = String(endDate);
    }
    where.createdAt = createdAt;
  }

  if (supplierId) {
    where.supplierId = supplierId;
  }

  return { page, pageSize, offset, resolvedSortField, resolvedSortOrder, hasExplicitStatus, where };
};
