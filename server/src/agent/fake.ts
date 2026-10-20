import { mkdir, rm, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, relative, resolve } from "node:path";
import { setTimeout } from "node:timers/promises";

import type { AgentEvent, ProviderName } from "@brain/shared";

import type { AgentProvider, RunRequest } from "./provider.ts";

export type FakeStep =
  | { kind: "event"; event: AgentEvent }
  | { kind: "write"; path: string; content: string }
  | { kind: "delete"; path: string }
  | { kind: "wait"; ms: number };

function scriptPath(cwd: string, path: string): string {
  const full = resolve(cwd, path);
  const local = relative(cwd, full);

  if (isAbsolute(path) || local === ".." || local.startsWith("../")) {
    throw new Error("Fake script paths must be inside cwd");
  }

  return full;
}

export function createFakeProvider(
  script: (request: RunRequest, call: number) => FakeStep[],
  name: ProviderName = "fake",
): AgentProvider {
  let call = 0;

  return {
    name,
    async *run(request) {
      if (request.signal.aborted) {
        return;
      }

      for (const step of script(request, call++)) {
        if (request.signal.aborted) {
          return;
        }

        switch (step.kind) {
          case "event":
            yield step.event;
            break;
          case "write": {
            const path = scriptPath(request.cwd, step.path);
            await mkdir(dirname(path), { recursive: true });
            await writeFile(path, step.content);
            break;
          }

          case "delete":
            await rm(scriptPath(request.cwd, step.path), { force: true });
            break;
          case "wait":
            try {
              await setTimeout(step.ms, undefined, { signal: request.signal });
            } catch (error) {
              if (!request.signal.aborted) {
                throw error;
              }
            }

            break;
        }
      }
    },
  };
}
