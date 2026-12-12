import { expect, it } from "vite-plus/test";
import { toolEnvironment } from "../../src/index/environment.ts";

it("passes only the documented tool environment, excluding credentials and executable injection", () => {
  expect(
    toolEnvironment({
      PATH: "/usr/bin",
      HOME: "/home/brain",
      LANG: "C",
      TZ: "UTC",
      GH_TOKEN: "secret",
      GIT_SSH_COMMAND: "secret",
      NODE_OPTIONS: "--require malicious",
      PYTHONPATH: "malicious",
      ENV: "malicious",
      BASH_ENV: "malicious",
    }),
  ).toEqual({ PATH: "/usr/bin", HOME: "/home/brain", LANG: "C", TZ: "UTC" });
});
