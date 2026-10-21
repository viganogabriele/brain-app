import type { AgentEvent } from "@brain/shared";
import { z } from "zod";

import {
  agentError,
  displayPath,
  oneLine,
  runToolKind,
  type AgentProvider,
  type RunRequest,
} from "./provider.ts";
import { exitMessage, missingBinary, spawnAgent } from "./spawn.ts";

const unavailable = /usage limit|rate limit|hit your limit|log ?in|auth|quota|try again (at|in)/i;

const StreamLine = z.object({
  type: z.string(),
  thread_id: z.string().optional(),
  message: z.string().optional(),
  error: z.object({ message: z.string() }).optional(),
  item: z
    .object({
      id: z.string(),
      type: z.string(),
      text: z.string().optional(),
      command: z.string().optional(),
      changes: z.array(z.object({ path: z.string(), kind: z.string() })).optional(),
    })
    .optional(),
});

export function codexArgs(request: RunRequest, model: string | null): string[] {
  const args = request.sessionId
    ? ["exec", "resume", request.sessionId, "--json"]
    : ["exec", "--json", "-C", request.cwd, "-s", "workspace-write", "--skip-git-repo-check"];

  if (model) {
    args.push(`--model=${model}`);
  }

  args.push("-c", "sandbox_workspace_write.network_access=false");

  if (request.sessionId) {
    args.push("-c", 'sandbox_mode="workspace-write"');
  }

  args.push("-");

  return args;
}

export function createCodexProvider(
  options: {
    bin?: string;
    env?: NodeJS.ProcessEnv;
    model?: string | null;
  } = {},
): AgentProvider {
  return {
    name: "codex",
    async *run(request) {
      if (request.signal.aborted) {
        return;
      }

      const child = spawnAgent({
        bin: options.bin ?? "codex",
        args: codexArgs(request, options.model ?? null),
        cwd: request.cwd,
        env: options.env,
        signal: request.signal,
        input: `${request.appendSystemPrompt}\n\n${request.prompt}`,
      });

      let hasText = false;
      let terminal: AgentEvent | undefined;

      try {
        for await (const line of child.lines) {
          if (request.signal.aborted) {
            return;
          }

          if (!line.trim()) {
            continue;
          }

          const record = StreamLine.parse(JSON.parse(line));

          if (record.type === "thread.started" && record.thread_id && !terminal) {
            yield { type: "session", sessionId: record.thread_id };
          } else if (record.type === "error" || record.type === "turn.failed") {
            const message = record.message ?? record.error?.message ?? "Codex run failed";
            const next = agentError(message, unavailable.test(message));

            if (terminal?.type !== "error" || terminal.kind !== "unavailable") {
              terminal = next;
            }
          } else if (record.type === "turn.completed" && !terminal) {
            terminal = { type: "done" };
          } else if (record.type === "item.completed" && record.item && !terminal) {
            const item = record.item;

            if (item.type === "agent_message" && item.text !== undefined) {
              yield { type: "text", text: `${hasText ? "\n\n" : ""}${item.text}` };
              hasText = true;
            } else if (item.type === "command_execution" && item.command) {
              yield {
                type: "tool",
                step: {
                  id: item.id,
                  name: item.type,
                  kind: runToolKind(item.type, item.command, request.allowedTools),
                  summary: oneLine(
                    item.command
                      .replace(/^\S*\/(?:ba|z)?sh -lc /, "")
                      .replace(/^(["'])(.*)\1$/, "$2"),
                  ),
                },
              };
            } else if (item.type === "file_change") {
              for (const [index, change] of (item.changes ?? []).entries()) {
                if (request.signal.aborted) {
                  return;
                }

                const path = displayPath(request.cwd, change.path);
                yield {
                  type: "tool",
                  step: {
                    id: `${item.id}:${index}`,
                    name: item.type,
                    kind:
                      change.kind === "add" ? "write" : change.kind === "update" ? "edit" : "other",
                    summary: oneLine(change.kind === "delete" ? `delete ${path}` : path),
                  },
                };
              }
            }
          }
        }

        const result = await child.result;

        if (!request.signal.aborted) {
          const message = exitMessage(result);
          yield terminal ?? agentError(message, missingBinary(result) || unavailable.test(message));
        }
      } catch (error) {
        if (!request.signal.aborted) {
          yield agentError(error instanceof Error ? error.message : "Invalid Codex stream", false);
        }
      } finally {
        child.stop();
        await child.result;
      }
    },
  };
}
