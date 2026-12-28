import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // The proxy keeps web and API on one origin, so the refresh cookie works as in production.
  server: { port: 5173, strictPort: true, proxy: { '/api': 'http://localhost:4000' } },
});
