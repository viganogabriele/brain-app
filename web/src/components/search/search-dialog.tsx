import "./search-dialog.css";

import { useNavigate } from "@tanstack/react-router";
import { ACCENTS, AccentNameSchema, BACKGROUNDS } from "@brain/shared";
import {
  Bot,
  CircleDot,
  ClipboardList,
  Files,
  FileText,
  GitFork,
  ListChecks,
  ListPlus,
  Palette,
  Sun,
  TriangleAlert,
  Wand2,
} from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";

import { useCreateTask } from "../../lib/tasks.ts";
import { useDashboards, useTheme } from "../../lib/cockpit.tsx";
import { VaultIcon } from "../cockpit/vault-icon.tsx";
import { CollectionIdentity } from "../collection/collection-identity.tsx";
import { collectionDotClass } from "../../lib/collections.ts";
import { useDelegations, useMeta, useSearch } from "../../lib/queries.ts";
import { useSearchDialog } from "../../lib/search-dialog.tsx";
import { Input } from "../ui/input.tsx";
import { Button } from "../ui/button.tsx";
import {
  CommandDialog,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "../ui/command.tsx";

/** The app's own pages, with words that also find them. */
const TASK_PAGES = [
  { to: "/tasks", label: "Tasks", Icon: ListChecks, words: "todo" },
  { to: "/today", label: "Today", Icon: Sun, words: "agenda" },
  { to: "/issues", label: "Issues", Icon: CircleDot, words: "backlog ideas bugs features" },
  { to: "/delegations", label: "Delegations", Icon: ClipboardList, words: "people teams register" },
  { to: "/graph", label: "Graph", Icon: GitFork, words: "links map" },
] as const;

const OTHER_PAGES = [
  { to: "/notes", label: "Notes", Icon: FileText, words: "" },
  { to: "/documents", label: "Documents", Icon: Files, words: "files" },
  { to: "/customize", label: "Appearance", Icon: Palette, words: "customize theme look settings" },
  { to: "/access", label: "AI agents", Icon: Bot, words: "mcp tokens settings" },
  { to: "/problems", label: "Problems", Icon: TriangleAlert, words: "settings checks" },
] as const;

/** A row the reader moved to, and the list it was chosen from. */
interface Picked {
  value: string;
  query: string;
  rows: unknown;
}

interface Destination {
  value: string;
  label: string;
  words: string;
  icon: ReactNode;
  go: () => Promise<void>;
}

export function SearchDialog() {
  const { isOpen } = useSearchDialog();

  return isOpen ? <SearchPalette /> : null;
}

function SearchPalette() {
  const { isOpen, close } = useSearchDialog();
  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  const results = useSearch(debounced);
  const [picked, setPicked] = useState<Picked | null>(null);
  const meta = useMeta();
  const navigate = useNavigate();
  const { dashboards } = useDashboards();
  const createTask = useCreateTask();
  const theme = useTheme();
  const needle = query.trim().toLowerCase();
  const matches = (text: string) => needle === "" || text.toLowerCase().includes(needle);
  const register = useDelegations(true).data;
  const looks = needle.length >= 2;

  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(query), 150);

    return () => window.clearTimeout(timer);
  }, [query]);

  const searching = results.isPending || query !== debounced;

  const page = ({ to, label, Icon, words }: (typeof TASK_PAGES | typeof OTHER_PAGES)[number]) => ({
    value: `page:${to}`,
    label,
    words,
    icon: <Icon aria-hidden="true" />,
    go: () => navigate({ to }),
  });

  const [home, ...spaces] = dashboards.map((dashboard, index) => ({
    value: `space:${dashboard.name}`,
    label: dashboard.meta.title,
    words: "space",
    icon: <VaultIcon name={dashboard.meta.icon} />,
    go: () =>
      index === 0
        ? navigate({ to: "/" })
        : navigate({ to: "/d/$name", params: { name: dashboard.name } }),
  }));

  const collections = (meta.data?.collections ?? []).map((collection) => ({
    value: `go:${collection.name}`,
    label: collection.label,
    words: collection.name,
    icon: <CollectionIdentity collection={collection} className="size-4" />,
    go: () => navigate({ to: "/c/$name", params: { name: collection.name } }),
  }));

  const groups: Array<{ heading: string; rows: Destination[] }> = [
    { heading: "Pages", rows: [...(home ? [home] : []), ...TASK_PAGES.map(page)] },
    { heading: "Spaces", rows: spaces },
    { heading: "Collections", rows: collections },
    { heading: "More", rows: OTHER_PAGES.map(page) },
  ].map(({ heading, rows }) => ({
    heading,
    // The register is a page of its own only for vaults that keep one.
    rows: rows.filter(
      ({ value, label, words }) =>
        (value !== "page:/delegations" || register?.found) && matches(`${label} ${words}`),
    ),
  }));

  const destinations = groups.flatMap(({ rows }) => rows);

  const accents = looks
    ? Object.keys(ACCENTS).filter((name) => matches(`accent ${name} colour color`))
    : [];

  const backgrounds = looks
    ? BACKGROUNDS.filter((name) => matches(`background atmosphere ${name}`))
    : [];

  const values = [
    ...destinations.map(({ value }) => value),
    ...(needle === "" ? [] : (results.data ?? []).map((item) => `item:${item.path}`)),
    ...accents.map((name) => `accent:${name}`),
    ...backgrounds.map((name) => `background:${name}`),
    ...(needle === "" || searching ? [] : ["add-task"]),
  ];

  // The top row is what Enter opens, until the reader moves within the rows now on screen.
  const isPicked =
    picked !== null &&
    picked.query === query &&
    picked.rows === results.data &&
    values.includes(picked.value);

  return (
    <CommandDialog
      selected={isPicked ? picked.value : (values[0] ?? "")}
      onSelectedChange={(value) => setPicked({ value, query, rows: results.data })}
      title="Search"
      description="Search your vault or choose an action."
      open={isOpen}
      onOpenChange={(open) => {
        if (!open) close();
      }}
      showCloseButton={false}
    >
      <div
        data-search-palette
        className="flex min-h-0 flex-1 flex-col [&_button]:min-h-11 [&_button]:min-w-11 [&_[cmdk-item]]:min-h-11"
      >
        <div data-search-field>
          <CommandInput asChild value={query} onValueChange={setQuery}>
            <Input
              role="textbox"
              aria-labelledby={undefined}
              aria-expanded={undefined}
              aria-label="Search your vault"
              placeholder="Search or jump to…"
              autoFocus
            />
          </CommandInput>
          <Button data-search-close variant="ghost" onClick={close}>
            Cancel
          </Button>
        </div>
        <CommandList>
          {meta.isError && (
            <p role="alert" className="p-3 text-sm">
              Could not load your collections.
            </p>
          )}
          {groups.map(({ heading, rows }) =>
            rows.length > 0 ? (
              <CommandGroup key={heading} heading={heading} forceMount>
                {rows.map(({ value, label, icon, go }) => (
                  <CommandItem
                    forceMount
                    key={value}
                    value={value}
                    onSelect={() => {
                      close();
                      void go();
                    }}
                  >
                    {icon}
                    {label}
                  </CommandItem>
                ))}
              </CommandGroup>
            ) : null,
          )}
          {needle !== "" && (
            <CommandGroup heading="Items" forceMount>
              {searching && results.data === undefined && (
                <p role="status" className="p-3 text-sm text-muted-foreground">
                  Searching…
                </p>
              )}
              {results.isError && (
                <p role="alert" className="p-3 text-sm">
                  Could not search your vault.
                </p>
              )}
              {!searching && results.isSuccess && results.data.length === 0 && (
                <p role="status" className="p-3 text-sm text-muted-foreground">
                  No items found
                </p>
              )}
              {results.data?.map((item) => {
                const collection = meta.data?.collections.find(
                  (entry) => entry.name === item.collection,
                );

                return (
                  <CommandItem
                    forceMount
                    key={item.path}
                    value={`item:${item.path}`}
                    onSelect={() => {
                      close();
                      void navigate({ to: "/items/$", params: { _splat: item.path } });
                    }}
                  >
                    <span
                      className={`size-2 shrink-0 rounded-full ${collectionDotClass[collection?.color ?? "white"]}`}
                      aria-hidden="true"
                    />
                    <span data-search-result>
                      <span className="font-medium">{item.title}</span>
                      {item.snippet && (
                        <span className="text-xs text-muted-foreground">{item.snippet}</span>
                      )}
                    </span>
                    <span className="shrink-0 text-xs text-muted-foreground">
                      {collection?.label ?? "Notes"}
                    </span>
                  </CommandItem>
                );
              })}
            </CommandGroup>
          )}
          {accents.length + backgrounds.length > 0 && (
            <CommandGroup heading="Look" forceMount>
              {accents.map((name) => (
                <CommandItem
                  forceMount
                  key={name}
                  value={`accent:${name}`}
                  onSelect={() => {
                    const accent = AccentNameSchema.parse(name);

                    close();
                    // A failed save is reported by the cockpit write's own toast.
                    theme.save({ ...theme.saved, accent }).catch(() => {});
                  }}
                >
                  <Palette />
                  Accent: {name}
                </CommandItem>
              ))}
              {backgrounds.map((background) => (
                <CommandItem
                  forceMount
                  key={background}
                  value={`background:${background}`}
                  onSelect={() => {
                    close();
                    theme.save({ ...theme.saved, background }).catch(() => {});
                  }}
                >
                  <Wand2 />
                  Background: {background}
                </CommandItem>
              ))}
            </CommandGroup>
          )}
          {/* Offered only once the search has answered: Enter takes the first row, and it must
              open what was found rather than file the query as a task. */}
          {needle !== "" && !searching && (
            <CommandGroup forceMount>
              <CommandItem
                forceMount
                value="add-task"
                onSelect={() => {
                  createTask.mutate({
                    title: query.trim(),
                    notes: "",
                    due: null,
                    priority: "normal",
                    listId: null,
                  });
                  close();
                }}
              >
                <ListPlus />
                Add task: {query.trim()}
              </CommandItem>
            </CommandGroup>
          )}
        </CommandList>
      </div>
    </CommandDialog>
  );
}
