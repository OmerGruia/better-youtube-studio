import path from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
    },
  },
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://localhost:8420',
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('@astryxdesign/') || id.includes('@stylexjs/')) {
            return 'astryx';
          }
          if (id.includes('recharts') || id.includes('d3-')) {
            return 'charts';
          }
          if (id.includes('@tanstack/react-query')) {
            return 'query';
          }
          if (
            id.includes('/node_modules/three/') ||
            id.includes('@ui-sdk') ||
            id.includes('components/liquid-glass')
          ) {
            return 'liquid-glass';
          }
          return undefined;
        },
      },
    },
  },
});
