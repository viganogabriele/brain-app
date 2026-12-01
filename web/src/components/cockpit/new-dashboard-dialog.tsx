import {
  DASHBOARD_NAME,
  dashboardPath,
  joinFrontmatter,
  newWidget,
  serializeWidget,
} from "@brain/shared";
import { useNavigate } from "@tanstack/react-router";
import { useState, type ReactNode } from "react";

import { useDashboards, useSaveCockpitFile } from "../../lib/cockpit.tsx";
import { cn } from "../../lib/utils.ts";
import { Button } from "../ui/button.tsx";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "../ui/dialog.tsx";
import { Input } from "../ui/input.tsx";
import { ICON_SUGGESTIONS, VaultIcon } from "./vault-icon.tsx";

/** One ```widget block, as Markdown. */
const widget: (...args: Parameters<typeof newWidget>) => string = (...args) =>
  serializeWidget(newWidget(...args));

interface Template {
  id: string;
  label: string;
  description: string;
  blocks: () => string[];
}

const TEMPLATES: Template[] = [
  {
    id: "blank",
    label: "Blank canvas",
    description: "A greeting and room to build",
    blocks: () => [widget("hero", { style: "compact" }, { size: "full" })],
  },
  {
    id: "focus",
    label: "Deep focus",
    description: "Tasks, a timer, capture, nothing else",
    blocks: () => [
      widget("hero", { style: "compact" }, { size: "full" }),
      widget("focus-timer", { minutes: 25 }, { size: "m", height: 2 }),
      widget("tasks", { show: "due", limit: 8 }, { size: "xl", height: 2 }),
      widget("capture", {}, { size: "full" }),
    ],
  },
  {
    id: "review",
    label: "Weekly review",
    description: "What changed, what is stale, what to resurface",
    blocks: () => [
      widget("hero", { style: "compact" }, { size: "full" }),
      widget("activity", { days: 91 }, { size: "xl" }),
      widget("problems", {}, { size: "m" }),
      "## Look back",
      widget("stale", { limit: 5 }, { size: "l", height: 2 }),
      widget("resurface", { count: 4 }, { size: "l", height: 2 }),
      widget(
        "ask",
        {
          prompts: [
            "Write my weekly review from this week's changes",
            "What did I neglect this week?",
            "What should next week's priorities be?",
          ],
        },
        { size: "full" },
      ),
    ],
  },
];

function slugify(title: string): string {
  return title
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
}

export function NewDashboardDialog({ trigger }: { trigger: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [icon, setIcon] = useState<string>("rocket");
  const [template, setTemplate] = useState("blank");
  const { dashboards } = useDashboards();
  const save = useSaveCockpitFile();
  const navigate = useNavigate();
  const name = slugify(title);
  const taken = dashboards.some((dashboard) => dashboard.name === name);
  const valid = DASHBOARD_NAME.test(name) && !taken;

  async function create() {
    if (!valid) return;

    try {
      // The generated home lives only in memory until saved: keep it before adding a sibling.
      for (const dashboard of dashboards) {
        if (!dashboard.file.exists) {
          await save.mutateAsync({ path: dashboard.path, content: dashboard.file.source });
        }
      }

      const chosen = TEMPLATES.find((entry) => entry.id === template) ?? TEMPLATES[0];

      const body = (chosen?.blocks() ?? []).join("\n\n");

      await save.mutateAsync({
        path: dashboardPath(name),
        content: joinFrontmatter(
          {
            title: title.trim(),
            icon,
            order: (dashboards.at(-1)?.meta.order ?? 0) + 10,
          },
          body,
        ),
      });
    } catch {
      // The save reported it; the dialog stays open.
      return;
    }

    setOpen(false);
    setTitle("");
    void navigate({ to: "/d/$name", params: { name } });
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>New space</DialogTitle>
          <DialogDescription>
            A dashboard of its own, saved as{" "}
            <code className="font-mono text-foreground">{dashboardPath(name || "…")}</code>. Edit it
            here or in any editor.
          </DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-6"
          onSubmit={(event) => {
            event.preventDefault();
            void create();
          }}
        >
          <label className="flex flex-col gap-2 text-sm">
            <span className="text-muted-foreground">Name</span>
            <Input
              autoFocus
              value={title}
              placeholder="Work, Study, Side projects…"
              onChange={(event) => setTitle(event.target.value)}
              aria-invalid={title !== "" && !valid}
            />
            {taken && <span className="text-xs text-destructive">That name is already used</span>}
            {title.trim() !== "" && name === "" && (
              <span className="text-xs text-destructive">
                The file name is made from letters a–z and digits: add some
              </span>
            )}
          </label>
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 text-sm text-muted-foreground">Icon</legend>
            <div className="grid grid-cols-10 gap-1.5">
              {ICON_SUGGESTIONS.map((suggestion) => (
                <button
                  key={suggestion}
                  type="button"
                  aria-label={suggestion}
                  aria-pressed={icon === suggestion}
                  onClick={() => setIcon(suggestion)}
                  className={cn(
                    "flex aspect-square items-center justify-center rounded-xl text-subtle-foreground transition-colors hover:bg-raised-strong hover:text-foreground",
                    icon === suggestion && "bg-primary-soft text-primary",
                  )}
                >
                  <VaultIcon name={suggestion} className="size-4" />
                </button>
              ))}
            </div>
          </fieldset>
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 text-sm text-muted-foreground">Start from</legend>
            <div className="grid gap-2 sm:grid-cols-3">
              {TEMPLATES.map((entry) => (
                <button
                  key={entry.id}
                  type="button"
                  aria-pressed={template === entry.id}
                  onClick={() => setTemplate(entry.id)}
                  className={cn(
                    "flex flex-col gap-1 rounded-2xl border bg-raised p-4 text-left transition-colors hover:bg-raised-strong",
                    template === entry.id && "border-primary/60 bg-primary-soft",
                  )}
                >
                  <span className="text-sm font-medium">{entry.label}</span>
                  <span className="text-xs text-muted-foreground">{entry.description}</span>
                </button>
              ))}
            </div>
          </fieldset>
          <DialogFooter>
            <Button type="submit" disabled={!valid || save.isPending}>
              Create space
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
