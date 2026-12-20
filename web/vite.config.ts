import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Сборка живёт под подпутём (Caddy срезает /tgLang), dev-сервер — на корне
export default defineConfig(({ command }) => ({
  base: command === 'build' ? (process.env.VITE_BASE ?? '/tgLang/') : '/',
  plugins: [react()],
  server: {
    host: true,
    allowedHosts: true,
    proxy: { '/api': { target: 'http://localhost:3000', rewrite: (p) => p.replace(/^\/api/, '') } },
  },
}));
