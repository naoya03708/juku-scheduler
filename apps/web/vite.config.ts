import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

// 開発中は、/api を wrangler dev（api）に中継する。本番は、同じホストで api と静的配信を振り分ける
export default defineConfig({
  plugins: [react()],
  server: {
    host: "0.0.0.0",
    port: 5173,
    proxy: { "/api": "http://localhost:8787" },
  },
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./src/test-setup.ts"],
  },
});
