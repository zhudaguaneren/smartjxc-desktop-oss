import { useEffect, useRef, type RefObject } from 'react';

const supportsMotion = () => typeof window !== 'undefined'
  && typeof window.requestAnimationFrame === 'function'
  && typeof window.cancelAnimationFrame === 'function'
  && typeof window.Element.prototype.animate === 'function';

const easeOut = 'cubic-bezier(0.22, 0.61, 0.36, 1)';

/** 内容默认可见，进入视口后才应用入场样式。 */
export function useAboutMotion(rootRef: RefObject<HTMLElement>, flowKey: string, reducedMotion: boolean) {
  const introducedRef = useRef(new WeakSet<Element>());
  const previousFlowKeyRef = useRef<string | null>(null);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;

    const elements = Array.from(root.querySelectorAll('[data-about-enter], [data-about-reveal], .about-network-trace'));
    if (reducedMotion || !supportsMotion() || typeof window.IntersectionObserver !== 'function') {
      elements.forEach((element) => introducedRef.current.add(element));
      return;
    }

    const active = new Map<Element, Animation>();
    let disposed = false;
    let observer: IntersectionObserver | undefined;
    const frame = window.requestAnimationFrame(() => {
      if (disposed || !root.isConnected) return;
      observer = new window.IntersectionObserver((entries) => {
        if (disposed) return;
        const entering: Element[] = [];
        for (const { target, isIntersecting } of entries) {
          if (!isIntersecting) {
            // 隐藏工作区时取消入场效果，让元素立即回到可读的默认样式。
            if (active.has(target)) {
              active.get(target)?.cancel();
              active.delete(target);
              observer?.unobserve(target);
            }
          } else if (!introducedRef.current.has(target)) {
            introducedRef.current.add(target);
            entering.push(target);
          }
        }

        const contentCount = entering.filter((element) => !element.matches('.about-network-trace')).length;
        const stagger = Math.min(70, 700 / Math.max(1, contentCount - 1));
        let contentIndex = 0;
        for (const element of entering) {
          const trace = element.matches('.about-network-trace');
          const animation = trace
            ? element.animate([{ strokeDashoffset: '56' }, { strokeDashoffset: '0' }], { duration: 1200, easing: easeOut })
            : element.animate([{ opacity: 0, transform: 'translateY(20px)' }, { opacity: 1, transform: 'none' }], {
              duration: 650, delay: contentIndex++ * stagger, easing: easeOut, fill: 'backwards',
            });
          active.set(element, animation);
          animation.onfinish = () => {
            active.delete(element);
            observer?.unobserve(element);
          };
        }
      }, { threshold: 0.08 });
      elements.forEach((element) => {
        if (!introducedRef.current.has(element)) observer?.observe(element);
      });
    });

    return () => {
      disposed = true;
      window.cancelAnimationFrame(frame);
      observer?.disconnect();
      active.forEach((animation) => animation.cancel());
    };
  }, [rootRef, reducedMotion]);

  useEffect(() => {
    const previousKey = previousFlowKeyRef.current;
    previousFlowKeyRef.current = flowKey;
    const root = rootRef.current;
    if (!root || previousKey === null || previousKey === flowKey || reducedMotion || !supportsMotion()) return;

    let animation: Animation | undefined;
    const frame = window.requestAnimationFrame(() => {
      if (!root.isConnected || !root.getClientRects().length) return;
      const content = root.querySelector('[data-about-flow-content]');
      if (!content?.getClientRects().length) return;
      animation = content.animate([{ opacity: 0.75, transform: 'translateY(5px)' }, { opacity: 1, transform: 'none' }], {
        duration: 180, easing: easeOut,
      });
    });

    return () => {
      window.cancelAnimationFrame(frame);
      animation?.cancel();
    };
  }, [rootRef, flowKey, reducedMotion]);
}
