import path from 'path';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', '');
  return {
    server: {
      port: 3000,
      host: '0.0.0.0',
    },
    plugins: [react()],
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
    // The commit being built, so reported errors say which release they're from.
    define: {
      __APP_RELEASE__: JSON.stringify((process.env.VERCEL_GIT_COMMIT_SHA || '').slice(0, 12)),
    },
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
