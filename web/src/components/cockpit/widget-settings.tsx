import {
  WIDGET_SIZES,
  type Meta,
  type WidgetBlock,
  type WidgetSize,
  type YamlRecord,
  type YamlValue,
} from "@brain/shared";
import { Plus, X } from "lucide-react";
import { useEffect, useId, useState, type ReactNode } from "react";

import { useLinkTargets } from "../../lib/queries.ts";
import { cn } from "../../lib/utils.ts";
import { Input } from "../ui/input.tsx";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "../ui/sheet.tsx";
import { Switch } from "../ui/switch.tsx";
import { Textarea } from "../ui/textarea.tsx";
import { WIDGET_MAP } from "./widgets/registry.tsx";
import { record, str, strings, textOf, type OptionField } from "./widgets/types.ts";

const SIZE_LABEL = { s: "S", m: "M", l: "L", xl: "XL", full: "Full" } satisfies Record<
  WidgetSize,
  string
>;

export interface SegmentOption<T> {
  value: T;
  label: ReactNode;
}

export function Segmented<T extends string | number>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: Array<SegmentOption<T>>;
  onChange: (value: T) => void;
  label: string;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className="flex w-full gap-1 rounded-full bg-raised p-1"
    >
      {options.map((option) => (
        <button
          key={String(option.value)}
          type="button"
          role="radio"
          aria-checked={option.value === value}
          onClick={() => onChange(option.value)}
          className={cn(
            "h-8 flex-1 rounded-full text-xs font-medium capitalize text-muted-foreground transition-colors hover:text-foreground",
            option.value === value && "bg-raised-strong text-foreground",
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

function Row({
  label,
  help,
  children,
  htmlFor,
}: {
  label: string;
  help?: string;
  children: ReactNode;
  htmlFor?: string;
}) {
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={htmlFor} className="text-xs font-medium text-subtle-foreground">
        {label}
      </label>
      {children}
      {help && <p className="text-xs text-muted-foreground">{help}</p>}
    </div>
  );
}

interface Choice {
  value: string;
  label: string;
}

function NativeSelect({
  id,
  value,
  onChange,
  options,
  label,
}: {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  options: Choice[];
  label?: string;
}) {
  return (
    <select
      id={id}
      aria-label={label}
      className="app-control w-full"
      value={value}
      onChange={(event) => onChange(event.target.value)}
    >
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  );
}

function WhereEditor({
  value,
  collectionName,
  meta,
  onChange,
}: {
  value: YamlRecord;
  collectionName: string;
  meta: Meta;
  onChange: (value: YamlRecord) => void;
}) {
  const collection = meta.collections.find((entry) => entry.name === collectionName);
  const entries = Object.entries(value);

  if (!collection)
    return <p className="text-xs text-muted-foreground">Choose a collection first.</p>;

  const free = collection.fields.find((field) => !(field.name in value));

  return (
    <div className="flex flex-col gap-2">
      {entries.map(([key, expected], index) => {
        const field = collection.fields.find((entry) => entry.name === key);

        return (
          <div key={key} className="flex items-center gap-2">
            <NativeSelect
              label="Field"
              value={key}
              onChange={(next) => {
                const copy = Object.entries(value);

                copy[index] = [next, ""];
                onChange(Object.fromEntries(copy));
              }}
              options={collection.fields.map((entry) => ({ value: entry.name, label: entry.name }))}
            />
            <span className="text-muted-foreground">=</span>
            {field?.values ? (
              <NativeSelect
                label="Value"
                value={textOf(expected)}
                onChange={(next) => onChange({ ...value, [key]: next })}
                options={[
                  { value: "", label: "—" },
                  ...field.values.map((entry) => ({ value: entry, label: entry })),
                ]}
              />
            ) : field?.type === "boolean" ? (
              <NativeSelect
                label="Value"
                value={textOf(expected)}
                onChange={(next) => onChange({ ...value, [key]: next === "true" })}
                options={[
                  { value: "true", label: "true" },
                  { value: "false", label: "false" },
                ]}
              />
            ) : (
              <Input
                aria-label="Value"
                value={textOf(expected)}
                onChange={(event) => onChange({ ...value, [key]: event.target.value })}
              />
            )}
            <button
              type="button"
              aria-label={`Remove ${key}`}
              onClick={() =>
                onChange(Object.fromEntries(entries.filter((_, other) => other !== index)))
              }
              className="flex size-8 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-raised hover:text-foreground"
            >
              <X className="size-3.5" />
            </button>
          </div>
        );
      })}
      {free && (
        <button
          type="button"
          onClick={() => onChange({ ...value, [free.name]: free.values?.[0] ?? "" })}
          className="inline-flex items-center gap-1.5 self-start rounded-full px-3 py-1.5 text-xs text-muted-foreground hover:bg-raised hover:text-foreground"
        >
          <Plus className="size-3.5" /> Add condition
        </button>
      )}
    </div>
  );
}

/** Text that is applied while typing, without fighting the cursor when the saved value changes. */
function DraftInput({
  value,
  onCommit,
  multiline,
  placeholder,
  type,
  id,
}: {
  value: string;
  onCommit: (value: string) => void;
  multiline?: boolean;
  placeholder?: string;
  type?: string;
  id?: string;
}) {
  const [draft, setDraft] = useState(value);
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) setDraft(value);
  }, [value, focused]);

  useEffect(() => {
    if (draft === value) return undefined;

    const timer = setTimeout(() => onCommit(draft), 450);

    return () => clearTimeout(timer);
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- commit only when the draft settles
  }, [draft]);

  const common = {
    id,
    value: draft,
    placeholder,
    onFocus: () => setFocused(true),
    onBlur: () => {
      setFocused(false);

      if (draft !== value) onCommit(draft);
    },
  };

  return multiline ? (
    <Textarea {...common} rows={5} onChange={(event) => setDraft(event.target.value)} />
  ) : (
    <Input {...common} type={type} onChange={(event) => setDraft(event.target.value)} />
  );
}

function linksText(value: YamlValue | undefined): string {
  return (Array.isArray(value) ? value : [])
    .map((entry) => {
      const line = str(entry);

      if (line) return line;

      const object = record(entry);
      const icon = str(object.icon);

      return `${str(object.label)} | ${str(object.url)}${icon ? ` | ${icon}` : ""}`;
    })
    .join("\n");
}

function linksValue(text: string): YamlValue {
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line): YamlRecord => {
      const [label = "", url = "", icon = ""] = line.split("|").map((part) => part.trim());

      return icon ? { label, url, icon } : { label, url };
    });
}

function clampNumber(text: string, min: number | undefined, max: number | undefined) {
  const number = Number(text);

  if (!Number.isFinite(number)) return undefined;

  return Math.min(
    max ?? Number.POSITIVE_INFINITY,
    Math.max(min ?? Number.NEGATIVE_INFINITY, number),
  );
}

function OptionInput({
  field,
  options,
  meta,
  onChange,
}: {
  field: OptionField;
  options: YamlRecord;
  meta: Meta;
  onChange: (key: string, value: YamlValue | undefined) => void;
}): ReactNode {
  const id = useId();
  const targets = useLinkTargets();
  const value = options[field.key];
  const set = (next: YamlValue | undefined) => onChange(field.key, next);

  switch (field.kind) {
    case "text":
    case "textarea":
      return (
        <Row label={field.label} help={field.help} htmlFor={id}>
          <DraftInput
            id={id}
            multiline={field.kind === "textarea"}
            value={str(value)}
            placeholder={field.placeholder}
            onCommit={set}
          />
        </Row>
      );
    case "number":
      return (
        <Row label={field.label} help={field.help} htmlFor={id}>
          <DraftInput
            id={id}
            type="number"
            value={str(value)}
            onCommit={(next) =>
              set(next === "" ? undefined : clampNumber(next, field.min, field.max))
            }
          />
        </Row>
      );
    case "boolean":
      return (
        <div className="flex items-center justify-between gap-4">
          <label htmlFor={id} className="text-sm text-subtle-foreground">
            {field.label}
          </label>
          <Switch
            id={id}
            checked={value === undefined ? (field.fallback ?? true) : value === true}
            onCheckedChange={(checked) => set(checked)}
          />
        </div>
      );
    case "select":
      return (
        <Row label={field.label} help={field.help} htmlFor={id}>
          <NativeSelect
            id={id}
            value={str(value, field.options[0]?.value ?? "")}
            // An empty choice ("every origin") removes the option instead of writing `key: ""`.
            onChange={(next) => set(next === "" ? undefined : next)}
            options={field.options}
          />
        </Row>
      );
    case "collection":
      return (
        <Row label={field.label} help={field.help} htmlFor={id}>
          <NativeSelect
            id={id}
            value={str(value)}
            onChange={(next) => set(next || undefined)}
            options={[
              { value: "", label: field.optional ? "—" : "Choose…" },
              ...meta.collections.map((collection) => ({
                value: collection.name,
                label: collection.label,
              })),
            ]}
          />
        </Row>
      );
    case "field": {
      const collection = meta.collections.find(
        (entry) => entry.name === str(options[field.collectionKey]),
      );

      const fields = (collection?.fields ?? []).filter(
        (entry) => !field.types || field.types.includes(entry.type),
      );

      return (
        <Row label={field.label} help={field.help} htmlFor={id}>
          <NativeSelect
            id={id}
            value={str(value)}
            onChange={(next) => set(next || undefined)}
            options={[
              {
                value: "",
                label: collection
                  ? field.optional
                    ? "—"
                    : "Choose…"
                  : "Choose a collection first",
              },
              ...fields.map((entry) => ({
                value: entry.name,
                label: `${entry.name} · ${entry.type}`,
              })),
            ]}
          />
        </Row>
      );
    }

    case "collections": {
      const chosen = strings(value);

      const choices = [
        ...meta.collections.map((collection) => ({
          value: collection.name,
          label: collection.label,
        })),
        { value: "notes", label: "Notes" },
      ];

      return (
        <Row label={field.label} help={field.help}>
          <div className="flex flex-wrap gap-1.5">
            {choices.map((choice) => {
              const on = chosen.includes(choice.value);

              return (
                <button
                  key={choice.value}
                  type="button"
                  aria-pressed={on}
                  onClick={() =>
                    set(
                      on
                        ? chosen.filter((entry) => entry !== choice.value)
                        : [...chosen, choice.value],
                    )
                  }
                  className={cn(
                    "rounded-full border px-3 py-1 text-xs transition-colors",
                    on
                      ? "border-primary/50 bg-primary-soft text-primary"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {choice.label}
                </button>
              );
            })}
          </div>
          {chosen.length === 0 && (
            <p className="text-xs text-muted-foreground">None chosen: all of them.</p>
          )}
        </Row>
      );
    }

    case "lines":
      return (
        <Row label={field.label} help={field.help} htmlFor={id}>
          <DraftInput
            id={id}
            multiline
            value={strings(value).join("\n")}
            placeholder={field.placeholder}
            onCommit={(next) =>
              set(
                next
                  .split("\n")
                  .map((line) => line.trim())
                  .filter(Boolean),
              )
            }
          />
        </Row>
      );
    case "links":
      return (
        <Row label={field.label} help={field.help} htmlFor={id}>
          <DraftInput
            id={id}
            multiline
            value={linksText(value)}
            placeholder={"GitHub | https://github.com\nReading list | [[reading]]"}
            onCommit={(next) => set(linksValue(next))}
          />
        </Row>
      );
    case "where":
      return (
        <Row label={field.label} help={field.help}>
          <WhereEditor
            value={record(value)}
            collectionName={str(options[field.collectionKey])}
            meta={meta}
            onChange={(next) => set(Object.keys(next).length ? next : undefined)}
          />
        </Row>
      );
    case "item":
      return (
        <Row label={field.label} help={field.help} htmlFor={id}>
          <DraftInput id={id} value={str(value)} placeholder="slug of a note" onCommit={set} />
          <div className="flex max-h-40 flex-wrap gap-1.5 overflow-y-auto">
            {(targets.data ?? [])
              .filter((node) => !node.collection)
              .slice(0, 30)
              .map((node) => (
                <button
                  key={node.id}
                  type="button"
                  onClick={() => set(node.slug)}
                  className={cn(
                    "rounded-full border px-2.5 py-1 text-xs text-muted-foreground hover:text-foreground",
                    str(value) === node.slug && "border-primary/50 bg-primary-soft text-primary",
                  )}
                >
                  {node.title}
                </button>
              ))}
          </div>
        </Row>
      );
    case "date":
      return (
        <Row label={field.label} help={field.help} htmlFor={id}>
          <Input
            id={id}
            type="date"
            value={str(value)}
            onChange={(event) => set(event.target.value || undefined)}
          />
        </Row>
      );
    default:
      return null;
  }
}

/** Sets one option, keeping the others (and their order); `undefined` removes it. */
function withOption(options: YamlRecord, key: string, value: YamlValue | undefined): YamlRecord {
  const entries: Array<[string, YamlValue | undefined]> = Object.entries(options);

  const next: Array<[string, YamlValue | undefined]> = entries.some(([name]) => name === key)
    ? entries.map(([name, entry]): [string, YamlValue | undefined] => [
        name,
        name === key ? value : entry,
      ])
    : [...entries, [key, value]];

  return Object.fromEntries(
    next.flatMap(([name, entry]): Array<[string, YamlValue]> =>
      entry === undefined ? [] : [[name, entry]],
    ),
  );
}

export function WidgetSettings({
  block,
  meta,
  open,
  onOpenChange,
  onChange,
}: {
  block: WidgetBlock | null;
  meta: Meta;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onChange: (block: WidgetBlock) => void;
}) {
  const definition = block ? WIDGET_MAP.get(block.type) : undefined;

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent data-wide>
        {block && (
          <>
            <SheetHeader>
              <SheetTitle>
                <span className="flex items-center gap-3">
                  {definition && (
                    <span className="flex size-9 items-center justify-center rounded-xl bg-primary-soft text-primary">
                      <definition.icon className="size-4" />
                    </span>
                  )}
                  {definition?.label ?? block.type}
                </span>
              </SheetTitle>
              <SheetDescription>
                {definition?.description ?? "Unknown widget type"}. Changes are written to the
                dashboard file as you go.
              </SheetDescription>
            </SheetHeader>
            <div className="flex flex-1 flex-col gap-6 overflow-y-auto border-t px-6 py-6">
              <Row label="Title">
                <DraftInput
                  value={block.title ?? ""}
                  placeholder={definition?.title?.(block.options, meta) || definition?.label}
                  onCommit={(title) => onChange({ ...block, title: title.trim() || null })}
                />
              </Row>
              <Row label="Width">
                <Segmented
                  label="Width"
                  value={block.size}
                  onChange={(size) => onChange({ ...block, size })}
                  options={WIDGET_SIZES.map((size) => ({ value: size, label: SIZE_LABEL[size] }))}
                />
              </Row>
              <Row label="Height">
                <Segmented
                  label="Height"
                  value={block.height}
                  onChange={(height) => onChange({ ...block, height })}
                  options={[1, 2, 3, 4].map((height) => ({ value: height, label: `${height}×` }))}
                />
              </Row>
              {definition && definition.fields.length > 0 && <div className="h-px bg-border" />}
              {definition?.fields.map((field) => (
                <OptionInput
                  key={field.key}
                  field={field}
                  options={block.options}
                  meta={meta}
                  onChange={(key, value) => {
                    let options = withOption(block.options, key, value);

                    // Fields and filters chosen for another collection do not apply to the new one.
                    if (field.kind === "collection" && value !== block.options[key]) {
                      for (const dependent of definition?.fields ?? []) {
                        if (
                          (dependent.kind === "field" || dependent.kind === "where") &&
                          dependent.collectionKey === key
                        ) {
                          options = withOption(options, dependent.key, undefined);
                        }
                      }
                    }

                    onChange({ ...block, options });
                  }}
                />
              ))}
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
