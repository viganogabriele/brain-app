import type { FieldDef, FieldValue, GraphNode } from "@brain/shared";
import { Link } from "@tanstack/react-router";

import { relativeAge } from "../../lib/format.ts";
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
  if (value === null || value === undefined || value === "")
    return <span aria-label="Empty">—</span>;

  if (isRaw(value)) {
    return <pre className="overflow-auto font-mono text-sm">{value.raw}</pre>;
  }

  if (field.type === "date") {
    const text = fieldText(value);

    return (
      <time dateTime={text} title={text}>
        {relativeAge(text, today)}
      </time>
    );
  }

  if (field.type === "boolean") {
    return <input type="checkbox" aria-label={field.name} checked={value === true} disabled />;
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

  if (Array.isArray(value)) {
    return (
      <span className="inline-flex flex-wrap gap-1">
        {value.map((entry, index) => (
          <Badge key={`${index}:${entry}`} variant="secondary">
            {String(entry ?? "—")}
          </Badge>
        ))}
      </span>
    );
  }

  if (field.type === "enum" || field.type === "list")
    return <Badge variant="secondary">{String(value)}</Badge>;

  return (
    <span className={field.type === "number" ? "font-mono tabular-nums" : undefined}>
      {String(value)}
    </span>
  );
}
