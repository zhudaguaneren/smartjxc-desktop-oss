import { useLayoutEffect, useRef, useState } from 'react';
import { useInterfaceMotion } from '../../hooks/useInterfaceMotion';

interface SidebarIndicatorOptions {
  selectedKey: string;
  collapsed: boolean;
  mobileOpen: boolean;
  isMobile: boolean;
  openKeys: string[];
  themeKey: string;
}

const isVisible = (element: HTMLElement) => {
  if (!element.getClientRects().length || element.closest('.ant-menu-hidden, [hidden]')) return false;
  const bounds = element.getBoundingClientRect();
  const style = window.getComputedStyle(element);
  return bounds.width > 0 && bounds.height > 0 && style.visibility !== 'hidden' && style.display !== 'none';
};

/** 仅移动选中标记，不干预菜单焦点和滚动；静态指示条始终作为降级方案。 */
export function useSidebarIndicator({
  selectedKey,
  collapsed,
  mobileOpen,
  isMobile,
  openKeys,
  themeKey,
}: SidebarIndicatorOptions) {
  const [menuScroll, menuScrollRef] = useState<HTMLDivElement | null>(null);
  const scheduleRef = useRef<(() => void) | null>(null);
  const reducedMotion = useInterfaceMotion();
  const openKeysSignature = openKeys.join('|');

  useLayoutEffect(() => {
    if (!menuScroll || reducedMotion || (isMobile && !mobileOpen)
      || typeof window.requestAnimationFrame !== 'function'
      || typeof window.cancelAnimationFrame !== 'function') return;

    const indicator = menuScroll.querySelector<HTMLElement>('.sidebar-active-indicator');
    if (!indicator || typeof indicator.animate !== 'function') return;

    let disposed = false;
    let frame = 0;
    let movement: Animation | undefined;
    let position: { x: number; y: number } | undefined;
    const originalTransform = indicator.style.transform;

    const clearIndicator = () => {
      movement?.cancel();
      movement = undefined;
      position = undefined;
      delete indicator.dataset.ready;
      delete menuScroll.dataset.indicatorReady;
    };

    const update = () => {
      frame = 0;
      if (disposed) return;
      const selectedItem = Array.from(menuScroll.querySelectorAll<HTMLElement>('.ant-menu-item-selected'))
        .find(isVisible);
      // 折叠后的叶子项位于弹层中，主栏标记跟随可见的父级入口。
      const target = selectedItem || Array.from(menuScroll.querySelectorAll<HTMLElement>(
        '.ant-menu-submenu-selected > .ant-menu-submenu-title',
      )).reverse().find(isVisible);
      if (!target || !isVisible(menuScroll)) {
        clearIndicator();
        return;
      }

      const bounds = target.getBoundingClientRect();
      const containerBounds = menuScroll.getBoundingClientRect();
      const next = {
        x: Math.round(bounds.left - containerBounds.left + 5),
        y: Math.round(bounds.top - containerBounds.top + menuScroll.scrollTop + (bounds.height - 20) / 2),
      };
      if (position?.x === next.x && position.y === next.y) return;

      // 在取消前读取插值位置，快速切换菜单时从当前可见位置继续移动。
      const from = position && window.getComputedStyle(indicator).transform;
      const to = `translate(${next.x}px, ${next.y}px)`;
      movement?.cancel();
      indicator.style.transform = to;
      if (from) {
        movement = indicator.animate([{ transform: from }, { transform: to }], {
          duration: 200, easing: 'cubic-bezier(0.22, 0.61, 0.36, 1)',
        });
      }
      position = next;
      indicator.dataset.ready = 'true';
      menuScroll.dataset.indicatorReady = 'true';
    };

    const schedule = () => {
      if (!disposed && !frame) frame = window.requestAnimationFrame(update);
    };
    scheduleRef.current = schedule;

    const resizeObserver = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(schedule);
    resizeObserver?.observe(menuScroll);
    const menu = menuScroll.querySelector('.ant-menu-root');
    if (menu) resizeObserver?.observe(menu);

    const mutationObserver = new window.MutationObserver((records) => {
      // 指示条自身的样式更新无需触发菜单测量。
      if (records.some((record) => record.target !== indicator && !indicator.contains(record.target))) schedule();
    });
    mutationObserver.observe(menuScroll, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['class', 'style', 'hidden'],
    });
    menuScroll.addEventListener('transitionend', schedule);
    window.addEventListener('resize', schedule);

    schedule();

    return () => {
      disposed = true;
      scheduleRef.current = null;
      window.cancelAnimationFrame(frame);
      resizeObserver?.disconnect();
      mutationObserver.disconnect();
      menuScroll.removeEventListener('transitionend', schedule);
      window.removeEventListener('resize', schedule);
      clearIndicator();
      indicator.style.transform = originalTransform;
    };
  }, [menuScroll, reducedMotion, isMobile, mobileOpen]);

  useLayoutEffect(() => {
    scheduleRef.current?.();
  }, [selectedKey, collapsed, mobileOpen, isMobile, openKeysSignature, themeKey]);

  return { menuScrollRef };
}
