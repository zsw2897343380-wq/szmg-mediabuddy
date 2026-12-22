import { fileURLToPath, URL } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");

  return {
    base: "./",
    plugins: [react()],
    resolve: {
      alias: {
        "@": fileURLToPath(new URL("./src", import.meta.url)),
      },
    },
    build: {
      outDir: "../../src/octop/extensions/media_buddy/static",
      emptyOutDir: true,
      sourcemap: false,
    },
    server: {
      host: true,
      port: 5190,
      // Windows 上保存文件可能先清空再写入，等写入稳定后再转换模块。
      watch: {
        awaitWriteFinish: { stabilityThreshold: 150, pollInterval: 30 },
      },
      proxy: {
        "/ns-api": {
          target: "https://teaistudioapi.sztv.com.cn",
          changeOrigin: true,
          rewrite: (path) => path.replace(/^\/ns-api(?=\/|$)/, ""),
        },
      },
    },
    preview: {
      host: true,
      port: 5191,
    },
  };
});
