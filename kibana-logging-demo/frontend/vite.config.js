import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: parseInt(process.env.VITE_PORT, 10),
    strictPort: true,
    host: process.env.VITE_HOST,
    proxy: {
      '/api': {
        target: process.env.VITE_API_TARGET,
        changeOrigin: true,
      },
    },
  },
});
