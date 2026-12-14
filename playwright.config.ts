import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";

import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end runs against a fresh copy of `examples/vault/` in `data/e2e/vault`, served by the real server
 * (port 3101) behind Vite preview (port 5174). The compatibility suite uses its own copy and serves
 * the production build directly through Hono on port 3102, including its CSP and cache headers.
 */
const root = import.meta.dirname;
const compatibility = process.env.BRAIN_COMPAT === "1";
const workspace = join(root, "data", compatibility ? "compat" : "e2e");
const vault = join(workspace, "vault");
const dataPath = join(workspace, "app");
const serverPort = compatibility ? "3102" : "3101";
const webPort = 5174;

/** Visual tests freeze time: the server's Today, the vault's first commit and the browser clock agree. */
export const FIXED_NOW = "2026-10-12T09:00:00.000Z";

if (process.env.TEST_WORKER_INDEX === undefined) {
  rmSync(workspace, { recursive: true, force: true });
  mkdirSync(dataPath, { recursive: true });
  cpSync(join(root, "examples", "vault"), vault, { recursive: true });
  execFileSync("git", ["init", "-q", "-b", "main"], { cwd: vault });
  execFileSync("git", ["add", "-A"], { cwd: vault });
  execFileSync("git", ["commit", "-q", "-m", "external: e2e vault"], {
    cwd: vault,
    env: {
      ...process.env,
      GIT_AUTHOR_DATE: "2026-10-12T08:00:00Z",
      GIT_COMMITTER_DATE: "2026-10-12T08:00:00Z",
    },
  });
}

process.env.E2E_VAULT = vault;

export default defineConfig({
  testDir: "e2e",
  grep: compatibility ? /@compat/ : undefined,
  fullyParallel: false,
  workers: 1,
  timeout: 30_000,
  use: {
    baseURL: `http://127.0.0.1:${compatibility ? serverPort : webPort}`,
    trace: "retain-on-failure",
  },
  expect: { toHaveScreenshot: { maxDiffPixelRatio: 0.01, animations: "disabled", caret: "hide" } },
  snapshotPathTemplate: "{testDir}/__screenshots__/{testFilePath}/{arg}{ext}",
  outputDir: compatibility ? "test-results/compat" : "test-results",
  projects: compatibility
    ? [
        {
          name: "webkit-small",
          use: { ...devices["iPhone SE"], viewport: { width: 320, height: 568 } },
        },
        { name: "webkit-landscape", use: { ...devices["iPhone 13 landscape"] } },
        {
          name: "firefox-tablet",
          use: { ...devices["Desktop Firefox"], viewport: { width: 768, height: 1024 } },
        },
      ]
    : [
        // Runs first, on the untouched example vault: the screenshots must not depend on other tests' writes.
        { name: "visual", testMatch: /visual\.spec\.ts/, use: { ...devices["Desktop Chrome"] } },
        {
          name: "desktop",
          testIgnore: /visual\.spec\.ts/,
          dependencies: ["visual"],
          use: { ...devices["Desktop Chrome"] },
        },
        {
          name: "phone",
          testIgnore: /visual\.spec\.ts/,
          dependencies: ["visual"],
          use: { ...devices["Pixel 7"], viewport: { width: 390, height: 844 } },
        },
      ],
  webServer: [
    {
      command: "node server/src/main.ts",
      url: `http://127.0.0.1:${serverPort}/api/meta`,
      env: {
        VAULT_PATH: vault,
        DATA_PATH: dataPath,
        PORT: serverPort,
        TZ: "UTC",
        BRAIN_FIXED_NOW: FIXED_NOW,
        WEB_DIST: compatibility ? join(root, "web/dist") : "",
      },
      reuseExistingServer: false,
      timeout: 180_000,
      stderr: "pipe",
    },
    ...(compatibility
      ? []
      : [
          {
            command: `pnpm --filter @brain/web exec vp build && pnpm --filter @brain/web exec vp preview --host 127.0.0.1 --port ${webPort} --strictPort`,
            url: `http://127.0.0.1:${webPort}`,
            env: { PORT: serverPort, BRAIN_E2E: "1" },
            reuseExistingServer: false,
            timeout: 180_000,
            stderr: "pipe" as const,
          },
        ]),
  ],
});
