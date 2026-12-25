import path from 'path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { linkPage } from './go/buildLinkPage';

export default defineConfig(() => {
  // The commit being built, so reported errors say which release they're from.
  const release = { __APP_RELEASE__: JSON.stringify((process.env.VERCEL_GIT_COMMIT_SHA || '').slice(0, 12)) };
  return {
    server: {
      port: 3000,
      host: '0.0.0.0',
    },
    plugins: [react(), linkPage(release)],
    build: {
      rollupOptions: {
        output: {
          entryFileNames: `assets/[name]-[hash]-${Date.now()}.js`,
          chunkFileNames: `assets/[name]-[hash]-${Date.now()}.js`,
          assetFileNames: `assets/[name]-[hash].[ext]`,
          manualChunks: {
            vendor: ['react', 'react-dom'],
            router: ['react-router-dom'],
            framer: ['framer-motion'],
            charts: ['recharts'],
            icons: ['lucide-react'],
            supabase: ['@supabase/supabase-js'],
          },
        },
      },
    },
    // SECURITY: Never inline GEMINI_API_KEY (or any secret) into the client
    // bundle via `define`. All AI calls go through /api/ai/* server endpoints.
    define: release,
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      }
    },
    test: {
      globals: true,
      environment: 'jsdom',
      setupFiles: ['./test/setup.ts'],
      // e2e/ holds Playwright specs; they run with `npm run test:e2e`, not vitest.
      exclude: ['**/node_modules/**', '**/dist/**', 'e2e/**'],
    },
  };
});
