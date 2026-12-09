import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// Dev-only proxy: the FastAPI backend runs on 127.0.0.1:8000 locally.
// Production uses VITE_API_BASE_URL (see .env.example); an empty value
// means same-origin (/api/v1 served by the same host).
// Build output: frontend/dist at the repo root, where backend/app/main.py
// serves it from (project_root / "frontend" / "dist").
export default defineConfig({
  plugins: [react()],
  build: {
    outDir: '../dist',
  },
  server: {
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: true,
      },
    },
  },
});
