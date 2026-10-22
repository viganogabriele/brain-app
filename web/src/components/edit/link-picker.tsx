import { useId, useState, type KeyboardEvent } from "react";

import { useLinkTargets as useReadLinkTargets } from "../../lib/queries.ts";
import { findTarget, wikilinkFor, type LinkTarget } from "./values.ts";

import "./edit.css";
import { Input } from "../ui/input.tsx";

const MAX_OPTIONS = 8;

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
 * A combobox over vault link targets. Choosing one calls `onPick` with `[[slug]]`. With `allowFree`, Enter on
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
  const targets = useReadLinkTargets().data ?? [];
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(allowFree ? -1 : 0);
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
      <Input
        type="text"
        role="combobox"
        aria-label={name}
        aria-autocomplete="list"
        aria-expanded={open && options.length > 0}
        aria-controls={listId}
        aria-activedescendant={option ? `${listId}-${option.id}` : undefined}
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
        data-edit-link-options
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
              className="flex min-h-11 w-full items-center gap-2 rounded-sm px-2 text-left text-sm hover:bg-accent aria-selected:bg-accent "
              onClick={() => pick(entry)}
            >
              <span className="min-w-0 flex-1 truncate">{entry.title}</span>
              <span className="max-w-24 truncate font-mono text-xs text-muted-foreground">
                {entry.slug}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function useLinkTargets(): LinkTarget[] {
  return useReadLinkTargets().data ?? [];
}

export function linkLabel(text: string, targets: LinkTarget[]): string {
  return findTarget(text, targets)?.title ?? text;
}
