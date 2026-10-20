import picomatch from "picomatch";

import type { VaultRules } from "./types.ts";

export interface CompiledRules {
  isIgnored(path: string): boolean;
  isPrivatePath(path: string): boolean;
  isReadonly(path: string): boolean;
}

function compile(patterns: string[]): (path: string) => boolean {
  const matchers = patterns.map((pattern) => ({
    basename: !pattern.includes("/"),
    matches: picomatch(pattern, { dot: true }),
  }));

  return (path) =>
    matchers.some(({ basename, matches }) =>
      matches(basename ? path.slice(path.lastIndexOf("/") + 1) : path),
    );
}

export function compileRules(rules: VaultRules): CompiledRules {
  return {
    isIgnored: compile(rules.ignore),
    isPrivatePath: compile(rules.private),
    isReadonly: compile(rules.readonly),
  };
}
