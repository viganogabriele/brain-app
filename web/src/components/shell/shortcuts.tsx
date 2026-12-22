import { useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";

import { useDashboards } from "../../lib/cockpit.tsx";
import { useNewTask } from "./new-task.tsx";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "../ui/dialog.tsx";

const GROUPS: Array<{ title: string; keys: Array<[string, string]> }> = [
  {
    title: "Anywhere",
    keys: [
      ["c", "New task, linked to the page you are on"],
      ["⌘ K", "Search, jump, switch accent or background"],
      ["⌘ ,", "Settings"],
      ["?", "These shortcuts"],
    ],
  },
  {
    title: "Go to",
    keys: [
      ["g h", "Home"],
      ["g t", "Tasks"],
      ["g s", "Study"],
      ["g i", "Issues"],
      ["g l", "Delegations"],
      ["g d", "Today"],
      ["g g", "Graph"],
      ["g n", "Notes"],
      ["g c", "Settings"],
      ["1 – 9", "Home and spaces, in sidebar order"],
    ],
  },
  {
    title: "Studying",
    keys: [["Space", "Start or pause the timer"]],
  },
  {
    title: "On the graph",
    keys: [["Space", "Hold and drag to move the view"]],
  },
  {
    title: "On a dashboard",
    keys: [
      ["e", "Edit the layout"],
      ["Esc", "Stop editing"],
    ],
  },
];

const GO_TO = new Map<
  string,
  | "/"
  | "/tasks"
  | "/study"
  | "/issues"
  | "/delegations"
  | "/today"
  | "/graph"
  | "/notes"
  | "/customize"
>([
  ["h", "/"],
  ["t", "/tasks"],
  ["s", "/study"],
  ["i", "/issues"],
  ["l", "/delegations"],
  ["d", "/today"],
  ["g", "/graph"],
  ["n", "/notes"],
  ["c", "/customize"],
]);

/** Single-key shortcuts stay out of fields, dialogs, menus and lists that read keys themselves. */
/** Whether a key press belongs to a field, a dialog or a menu rather than to the page. */
export function typing(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable ||
      target.closest(
        "input, textarea, select, [contenteditable], [role=dialog], [role=alertdialog], [role=menu], [role=listbox], [cmdk-root]",
      ) !== null)
  );
}

/** Keyboard navigation for the whole app, and the `?` overlay that lists it. */
export function Shortcuts() {
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  const { dashboards } = useDashboards();
  const newTask = useNewTask();
  const pending = useRef<number | null>(null);
  const chord = useRef(false);

  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        event.repeat ||
        event.defaultPrevented ||
        typing(event.target)
      )
        return;

      if (event.key === "?") {
        event.preventDefault();
        setOpen(true);

        return;
      }

      if (chord.current) {
        chord.current = false;

        if (pending.current !== null) window.clearTimeout(pending.current);

        const to = GO_TO.get(event.key.toLowerCase());

        if (to) {
          event.preventDefault();
          void navigate({ to });
        }

        return;
      }

      if (event.key === "g") {
        chord.current = true;

        if (pending.current !== null) window.clearTimeout(pending.current);

        pending.current = window.setTimeout(() => {
          chord.current = false;
        }, 900);

        return;
      }

      if (event.key === "c") {
        event.preventDefault();
        newTask();

        return;
      }

      const index = Number(event.key) - 1;
      const dashboard = /^[1-9]$/.test(event.key) ? dashboards[index] : undefined;

      if (dashboard) {
        event.preventDefault();

        if (index === 0) void navigate({ to: "/" });
        else void navigate({ to: "/d/$name", params: { name: dashboard.name } });
      }
    };

    window.addEventListener("keydown", keydown);

    return () => {
      window.removeEventListener("keydown", keydown);
      chord.current = false;

      if (pending.current !== null) window.clearTimeout(pending.current);
    };
  }, [dashboards, navigate, newTask]);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Keyboard shortcuts</DialogTitle>
          <DialogDescription>Everything is a few keys away.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-6 sm:grid-cols-2">
          {GROUPS.map((group) => (
            <section key={group.title} className="flex flex-col gap-2">
              <h3 className="eyebrow-label">{group.title}</h3>
              <dl className="flex flex-col gap-1.5">
                {group.keys.map(([keys, label]) => (
                  <div key={keys} className="flex items-center justify-between gap-4 text-sm">
                    <dt className="text-subtle-foreground">{label}</dt>
                    <dd className="flex shrink-0 gap-1">
                      {keys.split(" ").map((key) => (
                        <kbd key={key} className="kbd">
                          {key}
                        </kbd>
                      ))}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
