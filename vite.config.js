import { defineConfig } from 'vite';
import basicSsl from '@vitejs/plugin-basic-ssl';

// HTTPS=1 serves over HTTPS with a self-signed certificate, so a headset on the
// same network can use WebXR (it needs a secure context; plain http only works on localhost).
const https = process.env.HTTPS === '1';

export default defineConfig({
  plugins: https ? [basicSsl()] : [],
  // main.js uses top-level await.
  build: { target: 'esnext' },
  server: { port: https ? 5443 : 5199, strictPort: true, host: true },
});
