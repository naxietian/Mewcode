import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

// 开发期把协议端点代理到 Java 服务（127.0.0.1:5200 是 RemoteServer 常用端口）。
// 运行时端口以 `Remote UI:` 日志为准；改端口只改这里的 target。
export default defineConfig({
  plugins: [react()],
  base: '/',
  server: {
    port: 5173,
    proxy: {
      '/events': 'http://127.0.0.1:5200',
      '/messages': 'http://127.0.0.1:5200',
      '/approvals': 'http://127.0.0.1:5200',
      '/sessions': 'http://127.0.0.1:5200',
      '/healthz': 'http://127.0.0.1:5200',
    },
  },
  build: { outDir: 'dist', sourcemap: false },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/setupTests.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
  },
});