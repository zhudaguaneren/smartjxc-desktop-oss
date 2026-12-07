export const normalizeCategoryIds = (categoryIds: unknown): number[] | null => {
  if (!Array.isArray(categoryIds)) {
    return null;
  }

  const normalizedIds: number[] = [];

  categoryIds.forEach((categoryId) => {
    const normalizedId = Number(categoryId);
    if (
      Number.isInteger(normalizedId) &&
      normalizedId > 0 &&
      !normalizedIds.includes(normalizedId)
    ) {
      normalizedIds.push(normalizedId);
    }
  });

  return normalizedIds;
};

export const getRemovedCategoryIds = (previousIds: number[], nextIds: number[]): number[] => {
  const nextIdSet = new Set(nextIds);
  return previousIds.filter((categoryId) => !nextIdSet.has(categoryId));
};

export const expandCategoryIdsWithChildren = (
  categoryIds: number[],
  children: Array<{ id: number }>,
): number[] => {
  const expandedIds = [...categoryIds];

  children.forEach((child) => {
    if (!expandedIds.includes(child.id)) {
      expandedIds.push(child.id);
    }
  });

  return expandedIds;
};
