import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv } from 'vite';

const projectRoot = fileURLToPath(new URL('..', import.meta.url));

/** Same policy that nginx.conf sends in production. */
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' https://fonts.googleapis.com",
  "font-src https://fonts.gstatic.com",
  "img-src 'self' data: blob:",
  "frame-src 'self' blob:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'"
].join('; ');

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()'
};

export default defineConfig(({ mode }) => {
  // Ports come from the shared ../.env. Only this config file reads it; nothing is exposed to the browser.
  const env = loadEnv(mode, projectRoot, '');
  const frontendPort = Number(env.FRONTEND_PORT || 5173);
  const backendUrl = `http://127.0.0.1:${env.BACKEND_PORT || 8080}`;

  // The browser only ever talks to this server. /api is forwarded to the backend, so cookies
  // stay same-origin and the backend never needs to allow cross-origin requests.
  const proxy = { '/api': { target: backendUrl, changeOrigin: false, xfwd: true } };

  // The dev server adds a live-reload websocket and an error overlay that uses inline styles.
  const devCsp = CSP
    .replace("connect-src 'self'", `connect-src 'self' ws://localhost:${frontendPort}`)
    .replace("style-src 'self'", "style-src 'self' 'unsafe-inline'");

  return {
    server: {
      host: 'localhost',
      port: frontendPort,
      strictPort: true,
      proxy,
      headers: { ...SECURITY_HEADERS, 'Content-Security-Policy': devCsp }
    },
    preview: {
      host: 'localhost',
      port: frontendPort,
      strictPort: true,
      proxy,
      headers: { ...SECURITY_HEADERS, 'Content-Security-Policy': CSP }
    },
    build: {
      outDir: 'dist',
      emptyOutDir: true
    }
  };
});
