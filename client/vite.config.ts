import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import fs from 'fs';

const certDirectory = path.resolve(__dirname, '../certs');
const httpsKeyPath = path.join(certDirectory, 'localhost-key.pem');
const httpsCertPath = path.join(certDirectory, 'localhost.pem');

if (!fs.existsSync(httpsKeyPath) || !fs.existsSync(httpsCertPath)) {
  throw new Error(
    `HTTPS certificates not found. Expected to find:\n` +
      `  - ${httpsKeyPath}\n` +
      `  - ${httpsCertPath}\n` +
      `Generate them with mkcert or the provided scripts before starting Vite.`
  );
}

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  server: {
    port: 5173,
    host: '0.0.0.0',
    https: {
      key: fs.readFileSync(httpsKeyPath),
      cert: fs.readFileSync(httpsCertPath),
    },
    proxy: {
      '/api': {
        target: 'https://localhost:4000',
        changeOrigin: true,
        secure: false, // Allow self-signed certificates
        rewrite: (path) => {
          // Remove /api prefix and ensure path starts with /
          const rewritten = path.replace(/^\/api/, '');
          return rewritten || '/';
        },
        configure: (proxy, _options) => {
          proxy.on('proxyReq', (proxyReq, req, _res) => {
            // Ensure Authorization header is forwarded
            if (req.headers.authorization) {
              proxyReq.setHeader('Authorization', req.headers.authorization);
            }
            // Log proxy requests for debugging (dev only)
            if (process.env.NODE_ENV !== 'production') {
              console.log('[Vite Proxy]', req.method, req.url, '->', proxyReq.path);
            }
          });
          proxy.on('error', (err, req, res) => {
            console.error('[Vite Proxy Error]', err.message, 'for', req.url);
          });
          proxy.on('proxyRes', (proxyRes, req, res) => {
            // Log proxy responses for debugging (dev only)
            if (process.env.NODE_ENV !== 'production') {
              console.log('[Vite Proxy Response]', req.method, req.url, '->', proxyRes.statusCode);
            }
          });
        },
      },
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: true,
  },
});

