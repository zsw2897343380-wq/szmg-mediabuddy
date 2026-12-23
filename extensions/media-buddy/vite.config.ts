import { fileURLToPath, URL } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";

const clusterGateway = "http://smart-production-platform-boot.szmg-project";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  const gateway =
    env.OCTOP_MEDIA_BUDDY_GATEWAY?.trim() ||
    "https://teaistudioapi.sztv.com.cn";
  const url = new URL(gateway);
  if (
    (url.protocol !== "https:" &&
      gateway.replace(/\/+$/, "") !== clusterGateway) ||
    url.username ||
    url.password ||
    /[?#]/.test(gateway)
  ) {
    throw new Error("Invalid OCTOP_MEDIA_BUDDY_GATEWAY");
  }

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
          target: url.href.replace(/\/+$/, ""),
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
