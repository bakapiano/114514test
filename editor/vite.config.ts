import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { resolve } from "node:path";

export default defineConfig({
  base: process.env.VITE_BASE ?? "/",
  plugins: [react(), tailwindcss()],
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
  },
  build: {
    outDir: "dist",
    sourcemap: false,
  },
});
