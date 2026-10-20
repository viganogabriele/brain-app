import { defineConfig } from "vite-plus";

const agentFolders = [
  ".agent/**",
  ".agents/**",
  ".claude/**",
  ".codex/**",
  ".cursor/**",
  ".gemini/**",
  ".opencode/**",
];

const generated = [
  "**/dist/**",
  "**/node_modules/**",
  "web/src/routeTree.gen.ts",
  "tools/oxlint/anti-slop/**",
  "examples/vault/**",
  "playwright-report/**",
  "test-results/**",
  "data/**",
];

export default defineConfig({
  lint: {
    plugins: ["typescript", "unicorn", "oxc", "import"],
    categories: { correctness: "error", suspicious: "error" },
    options: { typeAware: true, typeCheck: true },
    ignorePatterns: [...agentFolders, ...generated],
    jsPlugins: [
      { name: "anti-slop", specifier: "./tools/oxlint/anti-slop/index.ts" },
      "@shadcn/lint",
    ],
    rules: {
      "oxc/no-accumulating-spread": "error",
      "anti-slop/no-array-filter-map": "error",
      "anti-slop/no-reduce-accumulator-copy": "error",
      "anti-slop/no-chained-type-assertions": "error",
      "anti-slop/no-conditional-empty-object-spread": "error",
      "anti-slop/no-known-value-widening": "error",
      "anti-slop/no-module-mocking": "error",
      "anti-slop/no-object-parameters": "error",
      "anti-slop/no-reflect-apply": "error",
      "anti-slop/no-reflect-get": "error",
      "anti-slop/no-runtime-typeof": ["error", { allowInTypeGuards: true }],
      "anti-slop/no-shape-in-symbol-names": "error",
      "anti-slop/no-unknown-parameters": "error",
      "anti-slop/no-unknown-returns": "error",
      "anti-slop/no-unknown-type-aliases": "error",
      "anti-slop/no-unsafe-dictionary-type": "error",
      "anti-slop/no-widen-then-assert": "error",
      "anti-slop/require-readable-spacing": "error",
      "anti-slop/require-safety-comment-for-type-assertion": "error",
      "typescript/no-explicit-any": "error",
      "typescript/no-non-null-assertion": "error",
      "typescript/no-floating-promises": "error",
      "no-console": ["error", { allow: ["warn", "error", "info"] }],
      "import/no-unassigned-import": ["error", { allow: ["**/*.css"] }],
    },
    overrides: [
      {
        files: ["web/**"],
        plugins: ["typescript", "unicorn", "oxc", "import", "react", "jsx-a11y"],
        rules: {
          "react/rules-of-hooks": "error",
          "react/exhaustive-deps": "error",
          "shadcn/no-raw-colors": "error",
          "shadcn/no-arbitrary-values": "error",
          "shadcn/no-inline-styles": "error",
          "shadcn/no-unknown-classes": "error",
          "shadcn/require-static-classes": "error",
          "shadcn/no-restyle": "error",
        },
      },
      {
        files: ["web/src/components/ui/**"],
        rules: { "shadcn/no-restyle": "off", "shadcn/no-arbitrary-values": "off" },
      },
      { files: ["server/**", "scripts/**", "e2e/**"], env: { node: true } },
    ],
  },
  fmt: {
    printWidth: 100,
    ignorePatterns: [...agentFolders, ...generated, "pnpm-lock.yaml", "SPEC.md"],
  },
  test: {
    projects: ["shared", "server", "web"],
  },
});
