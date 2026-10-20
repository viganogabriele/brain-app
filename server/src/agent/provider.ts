import { isAbsolute, relative } from "node:path";

import type { AgentEvent, ProviderName, ToolKind } from "@brain/shared";

export interface RunRequest {
  cwd: string;
  prompt: string;
  sessionId?: string;
  model: string | null;
  appendSystemPrompt: string;
  allowedTools: string[];
  signal: AbortSignal;
}

export interface AgentProvider {
  readonly name: ProviderName;
  run(request: RunRequest): AsyncIterable<AgentEvent>;
}

export function commandText(input: string): string {
  return input.replace(/^\S*(?:bash|sh|zsh)\s+-[a-z]*c\s+(["'])([\s\S]*)\1$/, "$2");
}

export function toolKind(name: string, input: string): ToolKind {
  switch (name) {
    case "Read":
      return "read";
    case "Edit":
    case "MultiEdit":
      return "edit";
    case "Write":
      return "write";
    case "Glob":
    case "Grep":
      return "search";
    case "Bash":
    case "command_execution": {
      const command = commandText(input);

      if (
        /^(?:(?:\S*\/)?(?:python3?|node|bash|sh)\s+)?(?:\S*\/)?check(?:\.[\w-]+)?(?:\s|$)/.test(
          command,
        )
      ) {
        return "check";
      }

      if (/(?:^|&&\s*|;\s*|\|\s*)(?:\S*\/)?rg(?:\s|$)/.test(command)) {
        return "search";
      }

      if (/(?:^|&&\s*|;\s*|\|\s*)(?:\S*\/)?(?:(?:cat|ls)(?:\s|$)|sed\s+-n(?:\s|$))/.test(command)) {
        return "read";
      }

      return "other";
    }

    default:
      return "other";
  }
}

export function runToolKind(name: string, input: string, allowedTools: string[]): ToolKind {
  if (
    (name === "Bash" || name === "command_execution") &&
    allowedTools.includes(`Bash(${commandText(input)})`)
  ) {
    return "check";
  }

  return toolKind(name, input);
}

export function displayPath(cwd: string, path: string): string {
  return isAbsolute(path) ? relative(cwd, path) : path;
}

export function oneLine(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

export function retryTime(message: string, now = Date.now()): string | null {
  const duration =
    /(?:try again|resets?|retry)\s+in\s+(\d+(?:\.\d+)?)\s*(seconds?|minutes?|hours?)/i.exec(
      message,
    );

  if (duration) {
    const unit = duration[2]?.toLowerCase();

    const factor = unit?.startsWith("hour")
      ? 3_600_000
      : unit?.startsWith("minute")
        ? 60_000
        : 1000;

    return new Date(now + Number(duration[1]) * factor).toISOString();
  }

  const absolute = /(?:try again at|resets?(?: at| on)?|retry at)\s+(.+)/i.exec(message)?.[1];

  if (!absolute) {
    return null;
  }

  const iso =
    /\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:\s*(?:Z|[+-]\d{2}:?\d{2}|UTC))?/i.exec(
      absolute,
    )?.[0];

  const parsed = Date.parse(iso ?? absolute);

  if (Number.isFinite(parsed)) {
    return new Date(parsed).toISOString();
  }

  const clock = /^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?(?:\s*\(([^)]+)\)|\s+(UTC|GMT))?\s*[.!]?$/i.exec(
    absolute.trim(),
  );

  if (!clock) {
    return null;
  }

  let hour = Number(clock[1]);
  const minute = Number(clock[2] ?? 0);
  const period = clock[3]?.toLowerCase();

  if (hour > (period ? 12 : 23) || (period && hour === 0) || minute > 59) {
    return null;
  }

  if (period) {
    hour = (hour % 12) + (period === "pm" ? 12 : 0);
  }

  try {
    const format = new Intl.DateTimeFormat("en-US", {
      timeZone: clock[4] ?? clock[5] ?? Intl.DateTimeFormat().resolvedOptions().timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    });

    function wallTime(epoch: number): number {
      const parts = format.formatToParts(epoch);

      const part = (type: Intl.DateTimeFormatPartTypes) =>
        Number(parts.find((item) => item.type === type)?.value);

      return Date.UTC(
        part("year"),
        part("month") - 1,
        part("day"),
        part("hour"),
        part("minute"),
        part("second"),
      );
    }

    const current = wallTime(now);
    const target = new Date(current);
    target.setUTCHours(hour, minute, 0, 0);

    if (target.getTime() <= current) {
      target.setUTCDate(target.getUTCDate() + 1);
    }

    let reset = target.getTime();

    for (let attempt = 0; attempt < 3; attempt++) {
      reset += target.getTime() - wallTime(reset);
    }

    return new Date(reset).toISOString();
  } catch {
    return null;
  }
}

export function agentError(
  message: string,
  unavailable: boolean,
  retryAfter = retryTime(message),
): AgentEvent {
  return { type: "error", kind: unavailable ? "unavailable" : "other", message, retryAfter };
}
