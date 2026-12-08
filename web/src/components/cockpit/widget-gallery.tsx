import { newWidget, type Meta, type WidgetBlock, type YamlRecord } from "@brain/shared";
import { Heading } from "lucide-react";
import { motion } from "motion/react";
import { useState } from "react";

import { cn } from "../../lib/utils.ts";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "../ui/dialog.tsx";
import { WIDGETS } from "./widgets/registry.tsx";
import type { WidgetDefinition } from "./widgets/types.ts";

const GROUPS = ["Overview", "Vault", "Time", "Capture", "Mind"] as const;

function initialOptions(definition: WidgetDefinition, meta: Meta): YamlRecord {
  const options: YamlRecord = { ...definition.defaults };
  const fields = definition.fields;
  const collection = meta.collections.find((entry) => !entry.doneField);

  if (
    fields.some((field) => field.key === "collection" && field.kind === "collection") &&
    collection
  ) {
    if (definition.type !== "countdown") options.collection = collection.name;

    const groupField = fields.find((field) => field.kind === "field" && field.key === "field");

    if (groupField && groupField.kind === "field" && definition.type !== "countdown") {
      const candidate = collection.fields.find(
        (field) => !groupField.types || groupField.types.includes(field.type),
      );

      if (candidate && definition.type === "breakdown") options.field = candidate.name;
    }
  }

  return options;
}

export function WidgetGallery({
  open,
  onOpenChange,
  meta,
  onAdd,
  onAddHeading,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  meta: Meta;
  onAdd: (block: WidgetBlock) => void;
  onAddHeading: () => void;
}) {
  const [group, setGroup] = useState<(typeof GROUPS)[number] | "All">("All");

  const list = WIDGETS.filter(
    (widget) => (group === "All" || widget.group === group) && (widget.available?.(meta) ?? true),
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent data-wide>
        <DialogHeader>
          <DialogTitle>Add to this space</DialogTitle>
          <DialogDescription>
            Each widget is a <code className="font-mono text-foreground">```widget</code> block in
            the dashboard's Markdown file.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap gap-1.5">
          {(["All", ...GROUPS] as const).map((entry) => (
            <button
              key={entry}
              type="button"
              autoFocus={entry === "All"}
              aria-pressed={group === entry}
              onClick={() => setGroup(entry)}
              className={cn(
                "relative isolate rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors",
                group === entry ? "text-foreground" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {group === entry && (
                <motion.span
                  layoutId="gallery-tab"
                  className="absolute inset-0 -z-10 rounded-full bg-raised-strong"
                />
              )}
              {entry}
            </button>
          ))}
        </div>
        <motion.ul
          layout
          className="grid max-h-96 grid-cols-1 gap-2.5 overflow-y-auto pr-1 sm:grid-cols-2"
        >
          {list.map((definition, index) => (
            <motion.li
              key={definition.type}
              layout
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0, transition: { delay: index * 0.02 } }}
            >
              <button
                type="button"
                data-spotlight
                onClick={() => {
                  onAdd(
                    newWidget(definition.type, initialOptions(definition, meta), {
                      size: definition.size,
                      height: definition.height,
                    }),
                  );
                  onOpenChange(false);
                }}
                className="flex w-full items-start gap-3 rounded-2xl border bg-raised p-4 text-left transition-colors hover:bg-raised-strong"
              >
                <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary">
                  <definition.icon className="size-5" />
                </span>
                <span className="min-w-0">
                  <span className="flex items-center gap-2 text-sm font-medium">
                    {definition.label}
                    <span className="font-mono text-3xs text-muted-foreground">
                      {definition.type}
                    </span>
                  </span>
                  <span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">
                    {definition.description}
                  </span>
                </span>
              </button>
            </motion.li>
          ))}
          {(group === "All" || group === "Overview") && (
            <li>
              <button
                type="button"
                onClick={() => {
                  onAddHeading();
                  onOpenChange(false);
                }}
                className="flex w-full items-start gap-3 rounded-2xl border border-dashed p-4 text-left transition-colors hover:bg-raised"
              >
                <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-raised-strong text-subtle-foreground">
                  <Heading className="size-5" />
                </span>
                <span>
                  <span className="block text-sm font-medium">Section heading</span>
                  <span className="mt-0.5 block text-xs text-muted-foreground">
                    Plain Markdown between widgets: a `## Heading` and a line of text
                  </span>
                </span>
              </button>
            </li>
          )}
        </motion.ul>
      </DialogContent>
    </Dialog>
  );
}
