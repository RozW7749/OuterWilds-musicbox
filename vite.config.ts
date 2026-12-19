import { defineConfig } from 'vite';

// 部署到 GitHub Pages 时设置环境变量 BASE_PATH=/仓库名/ ；本地开发默认根路径。
export default defineConfig({
  base: process.env.BASE_PATH ?? '/',
  server: { host: '127.0.0.1', port: 5173 },
  build: { target: 'es2022', chunkSizeWarningLimit: 1200 },
});
