import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { resolve } from "node:path";

const localApiTarget = process.env.B50_LOCAL_API_TARGET || "http://127.0.0.1:9075";
const injectLocalDesktopBridge = Boolean(process.env.B50_LOCAL_API_TARGET);

function localDesktopBridgePlugin(): Plugin {
  return {
    name: "b50-local-desktop-bridge-inject",
    apply: "serve",
    transformIndexHtml(html) {
      if (!injectLocalDesktopBridge || html.includes("__B50_DESKTOP_API__")) {
        return html;
      }
      const snippet = `<script>window.__B50_DESKTOP_API__ = Object.freeze({ baseUrl: "/local-api", version: "local-dev", githubRequired: false });</script>`;
      if (html.includes("</head>")) {
        return html.replace("</head>", `  ${snippet}\n</head>`);
      }
      return `${snippet}\n${html}`;
    },
  };
}

export default defineConfig({
  base: process.env.VITE_BASE ?? "/",
  plugins: [react(), tailwindcss(), localDesktopBridgePlugin()],
  resolve: {
    alias: {
      "@engine": resolve(__dirname, "../vendor/maimai-chart-engine/src/index.ts"),
      "@shared-types": resolve(__dirname, "../src/types.ts"),
      "@shared-highlight": resolve(__dirname, "../src/highlight.ts"),
      "@skin-types": resolve(__dirname, "../src/skin-types.ts"),
      "@skin-renderer": resolve(__dirname, "../src/skin-renderer.ts"),
      "ts-pattern": resolve(__dirname, "node_modules/ts-pattern"),
    },
  },
  server: {
    fs: {
      allow: [resolve(__dirname, "..")],
    },
    proxy: {
      "/local-api": {
        target: localApiTarget,
        changeOrigin: false,
      },
    },
  },
  build: {
    outDir: "dist",
    sourcemap: false,
  },
});
