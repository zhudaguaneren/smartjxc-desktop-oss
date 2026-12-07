/**
 * 转义 SQL LIKE 查询中的特殊字符
 * 防止用户通过 % 或 _ 等通配符构造恶意查询
 */
export const escapeLikePattern = (input: string): string => {
  return input.replace(/\\/g, '\\\\').replace(/%/g, '\\%').replace(/_/g, '\\_');
};
