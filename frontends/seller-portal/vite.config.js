import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Dev server: run the gateway on :8080 (docker compose up api-gateway ...) and `npm run dev`.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 3001,
    proxy: {
      '/api': { target: 'http://localhost:8080', headers: { 'X-Portal': 'seller' } },
    },
  },
});
