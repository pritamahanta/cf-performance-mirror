import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
  const popup = mode === 'popup';
  return {
    plugins: [react()],
    publicDir: popup ? false : 'public',
    define: {
      'process.env.NODE_ENV': JSON.stringify('production'),
    },
    build: {
      target: 'es2020',
      outDir: 'dist',
      emptyOutDir: !popup,
      lib: {
        entry: popup ? 'src/popup/main.ts' : 'src/content/main.tsx',
        name: popup ? 'CFPerformanceMirrorPopup' : 'CFPerformanceMirror',
        formats: ['iife'],
        fileName: () => popup ? 'popup.js' : 'content.js',
      },
      rollupOptions: {
        output: {
          inlineDynamicImports: true,
        },
      },
    },
  };
});
