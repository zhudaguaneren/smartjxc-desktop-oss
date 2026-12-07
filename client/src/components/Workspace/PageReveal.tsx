import React from 'react';
import type { PropsWithChildren } from 'react';
import { motion } from 'framer-motion';
import { useInterfaceMotion } from '../../hooks/useInterfaceMotion';

/** 仅在页面挂载时过渡，查询和分页不会重复播放或阻塞操作。 */
export function PageReveal({ children, className }: PropsWithChildren<{ className?: string }>) {
  const reduceMotion = useInterfaceMotion();

  return (
    <motion.div
      className={className}
      initial={reduceMotion ? false : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: reduceMotion ? 0 : 0.24, ease: [0.22, 1, 0.36, 1] }}
    >
      {children}
    </motion.div>
  );
}
