import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";

import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end runs against a fresh copy of `examples/vault/` in `data/e2e/vault`, served by the real server
 * (port 3101) behind the Vite dev server (port 5174). The copy is made once, in the main process.
 */
const root = import.meta.dirname;
const vault = join(root, "data", "e2e", "vault");
const dataPath = join(root, "data", "e2e", "app");
const serverPort = "3101";
const webPort = 5174;

/** Visual tests freeze time: the server's Today, the vault's first commit and the browser clock agree. */
export const FIXED_NOW = "2026-10-12T09:00:00.000Z";

if (process.env.TEST_WORKER_INDEX === undefined) {
  rmSync(join(root, "data", "e2e"), { recursive: true, force: true });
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
  fullyParallel: false,
  workers: 1,
  timeout: 30_000,
  use: { baseURL: `http://127.0.0.1:${webPort}`, trace: "retain-on-failure" },
  expect: { toHaveScreenshot: { maxDiffPixelRatio: 0.01, animations: "disabled", caret: "hide" } },
  snapshotPathTemplate: "{testDir}/__screenshots__/{testFilePath}/{arg}{ext}",
  projects: [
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
      },
      reuseExistingServer: false,
      timeout: 180_000,
      stderr: "pipe",
    },
    {
      command: `pnpm --filter @brain/web exec vp build && pnpm --filter @brain/web exec vp preview --host 127.0.0.1 --port ${webPort} --strictPort`,
      url: `http://127.0.0.1:${webPort}`,
      env: { PORT: serverPort, BRAIN_E2E: "1" },
      reuseExistingServer: false,
      timeout: 180_000,
      stderr: "pipe",
    },
  ],
});
