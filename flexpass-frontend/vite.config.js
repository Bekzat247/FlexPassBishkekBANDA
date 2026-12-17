import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Сайт FlexPass — отдельный репозиторий. Данные — через API бэкенда (репозиторий flexpass-backend):
// адрес — VITE_API_URL в .env.local, по умолчанию http://127.0.0.1:8000 (src/lib/api.js).
// allowedHosts: сайт можно открыть и через Cloudflare quick tunnel (…trycloudflare.com) — например, с телефона.
const TUNNELS = [".trycloudflare.com"];

export default defineConfig({
  base: "/",
  plugins: [react()],
  server: { allowedHosts: TUNNELS },
  preview: { allowedHosts: TUNNELS },
  // Весь сайт — один файл JS (~880 КБ, ~280 КБ при передаче, три языка): для демо это нормально, не предупреждать
  build: { chunkSizeWarningLimit: 1000 },
  test: {
    environment: "node", // проверяем чистые функции (src/lib/*.test.js), браузер не нужен
  },
});
