import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// Dev-only proxy: the FastAPI backend runs on 127.0.0.1:8000 locally.
// Production uses VITE_API_BASE_URL (see .env.example); an empty value
// means same-origin (/api/v1 served by the same host).
export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: true,
      },
    },
  },
});
