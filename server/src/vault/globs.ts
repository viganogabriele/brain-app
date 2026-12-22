import picomatch from "picomatch";

import type { VaultRules } from "./types.ts";

export interface CompiledRules {
  isIgnored(path: string): boolean;
  isPrivatePath(path: string): boolean;
  isReadonly(path: string): boolean;
}

const isNegated = (pattern: string) => /^!(?!\()/.test(pattern);

/**
 * `private` and `readonly` also cover everything inside a folder they name, with or without a slash around
 * the name. A negated glob names what is left out, so it is only tested against the whole path.
 */
function compileCovering(patterns: string[]): (path: string) => boolean {
  const matches = compile(patterns.filter(isNegated));

  const covers = compile(
    patterns.flatMap((pattern) =>
      isNegated(pattern) ? [] : [pattern.replace(/^\.?\/|\/+$/g, "")],
    ),
  );

  return (path) => {
    const segments = path.split("/");

    return (
      matches(path) || segments.some((_, index) => covers(segments.slice(0, index + 1).join("/")))
    );
  };
}

function compile(patterns: string[]): (path: string) => boolean {
  const matchers = patterns.flatMap((pattern) =>
    // picomatch throws on an empty glob.
    pattern === ""
      ? []
      : [{ basename: !pattern.includes("/"), matches: picomatch(pattern, { dot: true }) }],
  );

  return (path) =>
    matchers.some(({ basename, matches }) =>
      matches(basename ? path.slice(path.lastIndexOf("/") + 1) : path),
    );
}

export function compileRules(rules: VaultRules): CompiledRules {
  return {
    isIgnored: compile(rules.ignore),
    isPrivatePath: compileCovering(rules.private),
    isReadonly: compileCovering(rules.readonly),
  };
}
