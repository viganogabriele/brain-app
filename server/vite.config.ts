import { defineConfig } from "vite-plus";

export default defineConfig({
  test: {
    name: "server",
    include: ["test/**/*.test.ts"],
    environment: "node",
    testTimeout: 20_000,
  },
  pack: {
    entry: ["src/main.ts"],
    format: ["esm"],
    platform: "node",
    outDir: "dist",
    dts: false,
  },
});
