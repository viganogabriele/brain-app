import { useId, useState, type KeyboardEvent } from "react";

import { useGraph } from "../../lib/queries.ts";
import { findTarget, wikilinkFor, type LinkTarget } from "./values.ts";

const MAX_OPTIONS = 8;

export const controlClass =
  "min-h-11 w-full min-w-0 rounded-md border border-input bg-muted px-3 text-sm md:min-h-9";

export const smallButtonClass =
  "inline-flex min-h-11 min-w-11 items-center justify-center rounded-md border px-3 text-sm hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 md:min-h-9 md:min-w-9";

function matching(targets: LinkTarget[], query: string): LinkTarget[] {
  const needle = query.trim().toLowerCase();

  return targets
    .filter(
      (entry) =>
        needle === "" ||
        entry.title.toLowerCase().includes(needle) ||
        entry.slug.toLowerCase().includes(needle),
    )
    .toSorted((a, b) => a.title.localeCompare(b.title))
    .slice(0, MAX_OPTIONS);
}

/**
 * A combobox over the graph's nodes. Choosing one calls `onPick` with `[[slug]]`. With `allowFree`, Enter on
 * text that matches no highlighted option calls `onPick` with the text as typed.
 */
export function LinkPicker({
  name,
  text,
  onText,
  onPick,
  onCancel,
  onStartEditing,
  allowFree,
  placeholder,
}: {
  name: string;
  text: string;
  onText: (text: string) => void;
  onPick: (raw: string) => void;
  onCancel: () => void;
  onStartEditing?: () => void;
  allowFree: boolean;
  placeholder?: string;
}) {
  const graph = useGraph();
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(allowFree ? -1 : 0);
  const targets = graph.data?.nodes ?? [];
  const options = open ? matching(targets, text) : [];
  const current = Math.min(active, options.length - 1);

  function pick(option: LinkTarget) {
    setOpen(false);
    onPick(wikilinkFor(option, targets));
  }

  function keydown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setOpen(true);

      if (options.length > 0) {
        const step = event.key === "ArrowDown" ? 1 : -1;
        setActive((Math.max(current, -1) + step + options.length) % options.length);
      }
    } else if (event.key === "Enter") {
      event.preventDefault();
      const option = options[current];

      if (option) {
        pick(option);
      } else if (allowFree && text.trim() !== "") {
        setOpen(false);
        onPick(text.trim());
      }
    } else if (event.key === "Escape") {
      setOpen(false);
      onCancel();
    }
  }

  const option = options[current];

  return (
    <div className="relative min-w-0 flex-1">
      <input
        type="text"
        role="combobox"
        aria-label={name}
        aria-autocomplete="list"
        aria-expanded={open && options.length > 0}
        aria-controls={listId}
        aria-activedescendant={option ? `${listId}-${option.id}` : undefined}
        className={controlClass}
        placeholder={placeholder}
        value={text}
        onFocus={() => {
          onStartEditing?.();
          setOpen(true);
        }}
        onChange={(event) => {
          onText(event.target.value);
          setOpen(true);
          setActive(allowFree ? -1 : 0);
        }}
        onBlur={() => {
          setOpen(false);

          if (!allowFree) onCancel();
        }}
        onKeyDown={keydown}
      />
      <ul
        id={listId}
        role="listbox"
        aria-label={`${name} suggestions`}
        hidden={options.length === 0}
        className="absolute z-20 mt-1 max-h-60 w-full overflow-y-auto rounded-md border bg-popover p-1 text-popover-foreground shadow-md"
        onMouseDown={(event) => event.preventDefault()}
      >
        {options.map((entry, index) => (
          <li key={entry.id} role="presentation">
            <button
              type="button"
              role="option"
              id={`${listId}-${entry.id}`}
              tabIndex={-1}
              aria-selected={index === current}
              className="flex min-h-11 w-full items-center gap-2 rounded-sm px-2 text-left text-sm hover:bg-accent aria-selected:bg-accent md:min-h-9"
              onClick={() => pick(entry)}
            >
              <span>{entry.title}</span>
              <span className="font-mono text-xs text-muted-foreground">{entry.slug}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function useLinkTargets(): LinkTarget[] {
  return useGraph().data?.nodes ?? [];
}

export function linkLabel(text: string, targets: LinkTarget[]): string {
  return findTarget(text, targets)?.title ?? text;
}
