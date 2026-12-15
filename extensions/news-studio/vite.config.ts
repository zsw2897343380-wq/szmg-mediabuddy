import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "node:path";

export default defineConfig({
  base: "/news-studio/",
  plugins: [react()],
  build: {
    outDir: path.resolve(__dirname, "../../src/octop/extensions/news_studio/static"),
    emptyOutDir: true,
    sourcemap: false,
  },
  server: {
    port: 5190,
    proxy: {
      "/api": {
        target: "http://127.0.0.1:8088",
        changeOrigin: true,
      },
    },
  },
});
