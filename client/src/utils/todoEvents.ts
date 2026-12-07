/**
 * 待办事项事件管理
 * 本地业务操作成功后同步列表和侧边栏数量
 */

const TODO_REFRESH_EVENT = 'todo:refresh';

/**
 * 触发待办事项刷新事件
 */
export const triggerTodoRefresh = () => {
  window.dispatchEvent(new CustomEvent(TODO_REFRESH_EVENT));
};

/** 仅接收本地业务成功事件；进入与手动刷新由页面负责，调用方负责权限检查。 */
export const subscribeTodoRefresh = (refresh: () => void): (() => void) => {
  window.addEventListener(TODO_REFRESH_EVENT, refresh);

  return () => {
    window.removeEventListener(TODO_REFRESH_EVENT, refresh);
  };
};
