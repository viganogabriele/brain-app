import { Email, emailAddress } from "./email.tsx";
import { findTarget, isRaw } from "../edit/values.ts";
import { parseWikilinks, type FieldDef, type FieldValue, type GraphNode } from "@brain/shared";
import { Link } from "@tanstack/react-router";
import { Check } from "lucide-react";

import { relativeAge } from "../../lib/format.ts";
import { Hint } from "../ui/hint.tsx";
import { Checkbox } from "../ui/checkbox.tsx";
import { Badge } from "../ui/badge.tsx";
import { EnumValue } from "./enum-value.tsx";

export function isNumber(value: FieldValue | undefined): value is number {
  return typeof value === "number";
}

export function isText(value: FieldValue | undefined): value is string {
  return typeof value === "string";
}

export function fieldText(value: FieldValue | undefined): string {
  if (value === null || value === undefined) return "";

  if (Array.isArray(value)) return value.map(String).join(", ");

  if (isRaw(value)) return value.raw;

  return String(value);
}

/** A value as plain words: links show the title of the page they point to. */
export function readableText(text: string, targets: Pick<GraphNode, "id" | "slug" | "title">[]) {
  let words = "";
  let end = 0;

  for (const link of parseWikilinks(text)) {
    words += text.slice(end, link.index);
    words += link.alias ?? findTarget(link.target, targets)?.title ?? link.target;
    end = link.index + link.raw.length;
  }

  return words + text.slice(end);
}

function displayUrl(value: string) {
  try {
    const url = new URL(value);
    const path = url.pathname === "/" ? "" : url.pathname;
    const readablePath = path.length > 48 ? `${path.slice(0, 47)}…` : path;

    return `${url.hostname}${readablePath}`;
  } catch {
    return value;
  }
}

function LinkedText({
  text,
  targets,
}: {
  text: string;
  targets: Pick<GraphNode, "id" | "slug" | "title">[];
}) {
  const links = parseWikilinks(text);
  let end = 0;

  return (
    <>
      {links.map((link) => {
        const plain = text.slice(end, link.index);
        end = link.index + link.raw.length;
        const resolved = findTarget(link.target, targets);

        return (
          <span key={link.index}>
            {plain}
            {resolved ? (
              <Link
                className="rounded-sm text-primary hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                to="/items/$"
                params={{ _splat: resolved.id }}
              >
                {link.alias ?? resolved.title}
              </Link>
            ) : (
              <span
                className="text-destructive underline decoration-dotted"
                aria-label="Unresolved link"
              >
                {link.alias ?? link.target}
              </span>
            )}
          </span>
        );
      })}
      {text.slice(end)}
    </>
  );
}

export function FieldValueView({
  field,
  value,
  today,
  compact = false,
  targets = [],
}: {
  compact?: boolean;
  field: FieldDef;
  value: FieldValue | undefined;
  today: string;
  targets?: Pick<GraphNode, "id" | "slug" | "title">[];
}) {
  if (value === null || value === undefined || value === "")
    return <span aria-label="Empty">—</span>;

  if (isRaw(value)) {
    return <pre className="overflow-auto font-mono text-sm">{value.raw}</pre>;
  }

  if (isText(value) && emailAddress.safeParse(value).success)
    return <Email address={value} compact={compact} />;

  if (field.type === "date") {
    const text = fieldText(value);

    return (
      <Hint text={text}>
        <time dateTime={text}>{relativeAge(text, today)}</time>
      </Hint>
    );
  }

  if (field.type === "boolean" && compact)
    return value === true ? (
      <Check role="img" aria-label="Yes" className="size-4 text-primary" />
    ) : (
      <span className="text-muted-foreground">No</span>
    );

  if (field.type === "boolean") {
    return <Checkbox aria-label={field.name} checked={value === true} disabled />;
  }

  if (field.type === "link") {
    const text = fieldText(value);
    const match = /^\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|([^\]]+))?\]\]$/.exec(text);
    const target = match?.[1] ?? text;

    const resolved = findTarget(target, targets);

    if (!resolved) return <Badge variant="outline">{match?.[2] ?? target}</Badge>;

    return (
      <Link
        className="inline-flex max-w-full min-h-11 items-center rounded-full bg-raised px-3 text-sm text-subtle-foreground hover:bg-accent hover:text-foreground md:min-h-8"
        to="/items/$"
        params={{ _splat: resolved.id }}
      >
        <span className="truncate">{resolved.title}</span>
      </Link>
    );
  }

  if (field.type === "text" && isText(value) && /^https?:\/\//i.test(value)) {
    return (
      <a
        className="max-w-full break-words text-primary underline-offset-2 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        href={value}
        target="_blank"
        rel="noreferrer"
        aria-label={`URL: ${value}`}
      >
        {displayUrl(value)}
        <span className="sr-only"> (opens in a new tab)</span>
      </a>
    );
  }

  if (Array.isArray(value)) {
    const shown = compact ? value.slice(0, 2) : value;

    return (
      <span className={compact ? "flex min-w-0 gap-1" : "inline-flex flex-wrap gap-1"}>
        {shown.map((entry, index) => (
          <Badge key={`${index}:${entry}`} variant="secondary">
            <LinkedText text={String(entry ?? "—")} targets={targets} />
          </Badge>
        ))}
        {shown.length < value.length && (
          <span className="text-xs text-muted-foreground">+{value.length - shown.length}</span>
        )}
      </span>
    );
  }

  if (field.type === "enum") return <EnumValue field={field} value={String(value)} />;

  if (field.type === "list")
    return (
      <Badge variant="secondary">
        <LinkedText text={String(value)} targets={targets} />
      </Badge>
    );

  return (
    <span
      className={`${field.type === "text" ? (compact ? "block truncate" : "line-clamp-3 break-words") : ""} ${field.type === "number" ? "tabular-nums" : ""}`}
      aria-label={field.type === "text" ? String(value) : undefined}
    >
      <LinkedText text={String(value)} targets={targets} />
    </span>
  );
}
