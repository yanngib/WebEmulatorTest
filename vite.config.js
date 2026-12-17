import { defineConfig } from 'vite';

export default defineConfig({
  // main.js uses top-level await.
  build: { target: 'esnext' },
  server: { port: 5199, strictPort: true, host: true },
});
