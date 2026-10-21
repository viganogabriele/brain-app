import {
  linkKey,
  parseWikilinks,
  type FieldDef,
  type FieldValue,
  type GraphNode,
} from "@brain/shared";
import { Link } from "@tanstack/react-router";

import { isPlaceholder } from "../collection/presentation.ts";
import { relativeAge } from "../../lib/format.ts";
import { Hint } from "../ui/hint.tsx";
import { Checkbox } from "../ui/checkbox.tsx";
import { Badge } from "../ui/badge.tsx";

export function isNumber(value: FieldValue | undefined): value is number {
  return typeof value === "number";
}

export function isText(value: FieldValue | undefined): value is string {
  return typeof value === "string";
}

function isRaw(value: FieldValue | undefined): value is { raw: string } {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function fieldText(value: FieldValue | undefined): string {
  if (value === null || value === undefined) return "";

  if (Array.isArray(value)) return value.map(String).join(", ");

  if (isRaw(value)) return value.raw;

  return String(value);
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
        const key = linkKey(link.target);

        const resolved = targets.find(
          (entry) => linkKey(key.includes("/") ? entry.id : entry.slug) === key,
        );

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
  targets = [],
}: {
  field: FieldDef;
  value: FieldValue | undefined;
  today: string;
  targets?: Pick<GraphNode, "id" | "slug" | "title">[];
}) {
  if (isPlaceholder(value)) return <span className="text-muted-foreground">Not added</span>;

  if (value === null || value === undefined || value === "")
    return <span aria-label="Empty">—</span>;

  if (isRaw(value)) {
    return <pre className="overflow-auto font-mono text-sm">{value.raw}</pre>;
  }

  if (field.type === "date") {
    const text = fieldText(value);

    return (
      <Hint text={text}>
        <time dateTime={text}>{relativeAge(text, today)}</time>
      </Hint>
    );
  }

  if (field.type === "boolean") {
    return <Checkbox aria-label={field.name} checked={value === true} disabled />;
  }

  if (field.type === "link") {
    const text = fieldText(value);
    const match = /^\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|([^\]]+))?\]\]$/.exec(text);
    const target = match?.[1] ?? text;

    const resolved = targets.find(
      (entry) =>
        entry.id.replace(/\.md$/, "").toLowerCase() === target.toLowerCase() ||
        entry.slug.toLowerCase() === target.toLowerCase(),
    );

    if (!resolved) return <Badge variant="outline">{match?.[2] ?? target}</Badge>;

    return (
      <Link
        className="inline-flex min-h-11 items-center rounded-md border px-2 text-primary"
        to="/items/$"
        params={{ _splat: resolved.id }}
      >
        {resolved.title}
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
    return (
      <span className="inline-flex flex-wrap gap-1">
        {value.map((entry, index) => (
          <Badge key={`${index}:${entry}`} variant="secondary">
            <LinkedText text={String(entry ?? "—")} targets={targets} />
          </Badge>
        ))}
      </span>
    );
  }

  if (field.type === "enum") return <Badge variant="secondary">{String(value)}</Badge>;

  if (field.type === "list")
    return (
      <Badge variant="secondary">
        <LinkedText text={String(value)} targets={targets} />
      </Badge>
    );

  return (
    <span
      className={`${field.type === "text" ? "line-clamp-3 break-words" : ""} ${field.type === "number" ? "font-mono tabular-nums" : ""}`}
      aria-label={field.type === "text" ? String(value) : undefined}
    >
      <LinkedText text={String(value)} targets={targets} />
    </span>
  );
}
