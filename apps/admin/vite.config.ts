import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';


const api = process.env.API_URL ?? 'http://localhost:4000';

// In production all three apps share one address; this one lives under /ops/.
const base = '/ops/';

export default defineConfig(({ command }) => ({
  base: command === 'build' ? base : '/',
  plugins: [
    react(),
  ],
  server: {
    port: 5175,
    strictPort: true,
    host: true,
    proxy: {
      '/api': api,
      '/socket.io': { target: api, ws: true },
    },
  },
}));
