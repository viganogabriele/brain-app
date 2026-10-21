import { readFileSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import tailwindcss from "@tailwindcss/vite";
import { tanstackRouter } from "@tanstack/router-plugin/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite-plus";

const apiTarget = `http://127.0.0.1:${process.env.PORT ?? "3000"}`;

export default defineConfig(({ mode }) => ({
  plugins: [
    {
      name: "stamp-service-worker",
      apply: "build",
      closeBundle() {
        const path = `${import.meta.dirname}/dist/sw.js`;

        if (mode !== "test")
          writeFileSync(path, readFileSync(path, "utf8").replace("__BUILD_ID__", randomUUID()));
      },
    },
    mode !== "test" && tanstackRouter({ target: "react", autoCodeSplitting: true }),
    react(),
    tailwindcss(),
  ],
  cacheDir: process.env.BRAIN_E2E ? "node_modules/.vite-e2e" : "node_modules/.vite",
  resolve: { alias: { "@": `${import.meta.dirname}/src` } },
  server: {
    port: 5173,
    proxy: { "/api": { target: apiTarget, changeOrigin: false } },
  },
  build: { outDir: "dist", emptyOutDir: true },
  test: {
    name: "web",
    include: ["test/**/*.test.{ts,tsx}", "src/**/*.test.{ts,tsx}"],
    environment: "jsdom",
    setupFiles: ["./test/setup.ts"],
  },
}));
