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
    proxy: {
      "/share": { target: apiTarget, changeOrigin: false },
      "/mcp": { target: apiTarget, changeOrigin: false },
      "/api": { target: apiTarget, changeOrigin: false },
    },
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
    // The 3D graph (three.js) and the source editor (CodeMirror) load only when opened, as their own
    // chunks; they are large by nature. Everything on the first paint stays well under this.
    chunkSizeWarningLimit: 1600,
    // Fonts and images are files, never data: URLs, so the CSP needs no `data:` for fonts.
    assetsInlineLimit: 0,
    rolldownOptions: {
      output: {
        // Libraries change less often than the app: their own chunks stay cached across releases.
        codeSplitting: {
          groups: [
            // Its own chunk, imported first by the entry: it must run before any library adds a
            // <style> (the entry chunk's own code runs after every chunk it imports).
            { name: "csp", test: /src[\\/]lib[\\/]csp-nonce\.ts/, priority: 100 },
            { name: "react", test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/ },
            { name: "tanstack", test: /node_modules[\\/]@tanstack[\\/]/ },
            { name: "radix", test: /node_modules[\\/](radix-ui|@radix-ui)[\\/]/ },
            {
              name: "motion",
              test: /node_modules[\\/](motion|motion-dom|motion-utils|framer-motion)[\\/]/,
            },
            {
              name: "markdown",
              test: /node_modules[\\/](react-markdown|remark-[^\\/]+|mdast-[^\\/]+|micromark[^\\/]*|unified|hast-[^\\/]+)[\\/]/,
            },
          ],
        },
      },
    },
  },
  test: {
    name: "web",
    include: ["test/**/*.test.{ts,tsx}", "src/**/*.test.{ts,tsx}"],
    environment: "jsdom",
    setupFiles: ["./test/setup.ts"],
  },
}));
