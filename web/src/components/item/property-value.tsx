import { parseVaultDate, type FieldType, type FieldValue } from "@brain/shared";

import { isPlaceholder } from "../collection/presentation.ts";
import { Hint } from "../ui/hint.tsx";
import { relativeAge } from "../../lib/format.ts";
import { Markdown, type MarkdownProps } from "../markdown/markdown.tsx";
import { Badge } from "../ui/badge.tsx";
import { Switch } from "../ui/switch.tsx";

function isRaw(value: FieldValue): value is { raw: string } {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isBoolean(value: FieldValue): value is boolean {
  return typeof value === "boolean";
}

function isNumber(value: FieldValue): value is number {
  return typeof value === "number";
}

export function PropertyValue({
  value,
  type,
  today,
  resolve,
  label,
}: {
  value: FieldValue | undefined;
  type?: FieldType;
  today: string;
  resolve: MarkdownProps["resolve"];
  label: string;
}) {
  if (isPlaceholder(value)) return <span className="text-muted-foreground">Not added</span>;

  if (
    value === undefined ||
    value === null ||
    value === "" ||
    (Array.isArray(value) && value.length === 0)
  ) {
    return <span className="text-muted-foreground">—</span>;
  }

  if (Array.isArray(value)) {
    return (
      <div className="flex flex-wrap gap-2">
        {value.map((entry, index) => (
          <Badge variant="secondary" key={`${index}:${entry}`}>
            <PropertyValue value={entry} today={today} resolve={resolve} label={label} />
          </Badge>
        ))}
      </div>
    );
  }

  if (isRaw(value)) {
    return (
      <pre className="overflow-x-auto rounded-md bg-muted p-3 font-mono text-sm">{value.raw}</pre>
    );
  }

  if (isBoolean(value)) {
    return <Switch disabled checked={value} aria-label={label} />;
  }

  if (isNumber(value)) {
    return <span className="font-mono tabular-nums">{value}</span>;
  }

  if (type === "date" || (!type && parseVaultDate(value))) {
    return (
      <Hint text={value}>
        <time dateTime={value}>{relativeAge(value, today)}</time>
      </Hint>
    );
  }

  if (type === "enum") {
    return <Badge variant="secondary">{value}</Badge>;
  }

  return <Markdown text={value} resolve={resolve} />;
}
