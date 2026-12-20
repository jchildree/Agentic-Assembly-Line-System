import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const CSP_META = /<meta http-equiv="Content-Security-Policy"[\s\S]*?\/>/;

export default defineConfig(({ command }) => ({
  plugins: [
    react(),
    {
      name: 'strip-csp-meta-in-dev',
      transformIndexHtml(html) {
        return command === 'serve' ? html.replace(CSP_META, '') : html;
      },
    },
  ],
  base: './',
  publicDir: 'assets',
  build: {
    outDir: 'dist',
    emptyOutDir: true
  },
  server: {
    port: 5173
  }
}));
