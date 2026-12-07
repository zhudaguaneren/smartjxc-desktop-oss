export const MAX_CACHED_WORKSPACE_PAGES = 12;

interface CachedPage {
  key: string;
  lastAccess: number;
}

/** 未保存页面、明确的新增/编辑路由、当前页及首页不得自动关闭。 */
export function trimWorkspaceCache<T extends CachedPage>(
  pages: T[], activeKey: string, protectedKeys: ReadonlySet<string>,
): T[] {
  const excess = pages.length - MAX_CACHED_WORKSPACE_PAGES;
  if (excess <= 0) return pages;
  const evicted = new Set(pages
    .filter(page => page.key !== '/dashboard' && page.key !== activeKey && !protectedKeys.has(page.key)
      && !/\/(?:create|edit)(?:\/|$)/.test(page.key))
    .sort((left, right) => left.lastAccess - right.lastAccess)
    .slice(0, excess)
    .map(page => page.key));
  return pages.filter(page => !evicted.has(page.key));
}
