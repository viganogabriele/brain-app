import type { AgentEvent } from "@brain/shared";
import { z } from "zod";

import {
  agentError,
  displayPath,
  oneLine,
  retryTime,
  runToolKind,
  type AgentProvider,
  type RunRequest,
} from "./provider.ts";
import { exitMessage, missingBinary, spawnAgent } from "./spawn.ts";

const unavailable =
  /usage limit|rate limit|limit reached|log ?in|authenticat|credit|overloaded|unavailable/i;

const Content = z.object({
  type: z.string(),
  text: z.string().optional(),
  id: z.string().optional(),
  name: z.string().optional(),
  input: z
    .object({
      file_path: z.string().optional(),
      path: z.string().optional(),
      pattern: z.string().optional(),
      command: z.string().optional(),
    })
    .optional(),
});

const StreamLine = z.object({
  type: z.string(),
  subtype: z.string().optional(),
  session_id: z.string().optional(),
  message: z.object({ content: z.array(Content).optional() }).optional(),
  rate_limit_info: z.object({ status: z.string(), resetsAt: z.number().optional() }).optional(),
  is_error: z.boolean().optional(),
  result: z.string().optional(),
  errors: z.array(z.string()).optional(),
  api_error_status: z.number().nullable().optional(),
});

export function claudeArgs(request: RunRequest, defaultModel: string): string[] {
  const args = ["-p", "--output-format", "stream-json", "--verbose"];

  if (request.model) {
    args.push("--model", request.model);

    if (request.model !== defaultModel) {
      args.push("--fallback-model", defaultModel);
    }
  }

  if (request.sessionId) {
    args.push("--resume", request.sessionId);
  }

  const rules = request.allowedTools.filter((rule) => /^(?:Read|Edit|Write|Glob|Grep)$/.test(rule));

  const tools = [...new Set(rules.map((rule) => rule.replace(/\(.*\)$/, "")))];
  args.push("--append-system-prompt", request.appendSystemPrompt, "--tools", tools.join(","));

  if (rules.length) {
    args.push(
      "--allowedTools",
      ...rules.filter((rule) => rule !== "Write").map((rule) => `${rule}(./**)`),
    );
  }

  args.push(
    "--permission-mode",
    "dontAsk",
    "--strict-mcp-config",
    "--mcp-config",
    '{"mcpServers":{}}',
    "--setting-sources",
    "",
    "--settings",
    JSON.stringify({
      attribution: { commit: "", pr: "" },
      includeCoAuthoredBy: false,
      disableAllHooks: true,
      permissions: {
        blockReadsOutsideWorkingDirectories: true,
        deny: [
          "Bash",
          "Read(~/.ssh/**)",
          "Read(~/.claude/**)",
          "Read(~/.codex/**)",
          "Read(./.git)",
          "Read(./.git/**)",
          "Read(./.claude/**)",
          "Edit(./.git)",
          "Edit(./.git/**)",
          "Edit(./.claude/**)",
          "Edit(./.codex/**)",
          "Edit(~/.ssh/**)",
          "Edit(~/.claude/**)",
          "Edit(~/.codex/**)",
        ],
      },
      sandbox: {
        enabled: true,
        allowUnsandboxedCommands: false,
        filesystem: {
          denyRead: ["~/.ssh", "~/.claude", "~/.codex"],
          denyWrite: ["~/.ssh", "~/.claude", "~/.codex"],
        },
      },
    }),
    "--",
    request.prompt,
  );

  return args;
}

export function createClaudeProvider(options: {
  defaultModel: string;
  bin?: string;
  env?: NodeJS.ProcessEnv;
}): AgentProvider {
  return {
    name: "claude",
    async *run(request) {
      if (request.signal.aborted) {
        return;
      }

      const child = spawnAgent({
        bin: options.bin ?? "claude",
        args: claudeArgs(request, options.defaultModel),
        cwd: request.cwd,
        env: options.env,
        signal: request.signal,
      });

      let rejected = false;
      let retryAfter: string | null = null;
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

          if (terminal) {
            continue;
          }

          if (record.type === "system" && record.subtype === "init" && record.session_id) {
            yield { type: "session", sessionId: record.session_id };
          } else if (
            record.type === "rate_limit_event" &&
            record.rate_limit_info?.status === "rejected"
          ) {
            rejected = true;
            const epoch = record.rate_limit_info.resetsAt;
            retryAfter = epoch === undefined ? null : new Date(epoch * 1000).toISOString();
          } else if (record.type === "assistant") {
            for (const content of record.message?.content ?? []) {
              if (request.signal.aborted) {
                return;
              }

              if (content.type === "text" && content.text !== undefined) {
                yield { type: "text", text: content.text };
              } else if (content.type === "tool_use" && content.id && content.name) {
                const input = content.input;
                const path = input?.file_path ?? input?.path;

                const summary =
                  input?.pattern ??
                  (path === undefined
                    ? (input?.command ?? content.name)
                    : displayPath(request.cwd, path));

                yield {
                  type: "tool",
                  step: {
                    id: content.id,
                    name: content.name,
                    kind: runToolKind(
                      content.name,
                      input?.command ?? summary,
                      request.allowedTools,
                    ),
                    summary: oneLine(summary),
                  },
                };
              }
            }
          } else if (record.type === "result") {
            const message = record.result || record.errors?.join("\n") || "Claude run failed";
            terminal =
              rejected || record.is_error !== false
                ? agentError(
                    message,
                    rejected ||
                      [401, 403, 429, 503, 529].includes(record.api_error_status ?? 0) ||
                      unavailable.test(message),
                    retryAfter ?? retryTime(message),
                  )
                : { type: "done" };
          }
        }

        const result = await child.result;

        if (!request.signal.aborted) {
          const message = exitMessage(result);
          yield (
            terminal ??
              agentError(
                message,
                rejected ||
                  missingBinary(result) ||
                  (result.code !== 0 && unavailable.test(message)),
                retryAfter ?? retryTime(message),
              )
          );
        }
      } catch (error) {
        if (!request.signal.aborted) {
          yield agentError(error instanceof Error ? error.message : "Invalid Claude stream", false);
        }
      } finally {
        child.stop();
        await child.result;
      }
    },
  };
}
