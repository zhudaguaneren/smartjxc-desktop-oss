import { defineConfig, normalizePath } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';

const guideEntry = normalizePath(path.resolve(__dirname, 'src/pages/Guide/index.tsx'));
const guideChunkName = /^assets\/guide-route-[\w-]+\.js$/;

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
      '@shared': path.resolve(__dirname, '../shared'),
    },
  },
  build: {
    modulePreload: {
      resolveDependencies(filename, dependencies, { hostType }) {
        // WebKit 可能在普通刷新后继续复用模块预加载失败，让 Guide 自身由 import() 请求。
        return hostType === 'js' && guideChunkName.test(filename)
          ? dependencies.filter(dependency => dependency !== filename)
          : dependencies;
      },
    },
    // Charts and spreadsheet tooling are deliberately isolated into lazy/on-demand chunks,
    // so the default 500 kB warning is too noisy for this app's verified split strategy.
    chunkSizeWarningLimit: 1300,
    rollupOptions: {
      output: {
        chunkFileNames({ facadeModuleId, isDynamicEntry }) {
          return isDynamicEntry && facadeModuleId && normalizePath(facadeModuleId) === guideEntry
            ? 'assets/guide-route-[hash].js'
            : 'assets/[name]-[hash].js';
        },
        manualChunks(id) {
          if (!id.includes('node_modules')) {
            return;
          }

          if (
            id.includes('react-router-dom') ||
            id.includes('react-dom') ||
            id.includes('/react/') ||
            id.includes('scheduler')
          ) {
            return 'framework';
          }

          if (id.includes('echarts') || id.includes('echarts-for-react')) {
            return 'charts';
          }

          if (
            id.includes('framer-motion') ||
            id.includes('react-dnd') ||
            id.includes('lucide-react')
          ) {
            return 'ui-vendors';
          }
        },
      },
    },
  },
});
