import "./search-dialog.css";

import { useNavigate } from "@tanstack/react-router";
import { ACCENTS, AccentNameSchema, BACKGROUNDS } from "@brain/shared";
import { CircleDot, ClipboardList, ListPlus, Paintbrush, Palette, Wand2 } from "lucide-react";
import { useEffect, useState } from "react";

import { useCreateTask } from "../../lib/tasks.ts";
import { useDashboards, useTheme } from "../../lib/cockpit.tsx";
import { VaultIcon } from "../cockpit/vault-icon.tsx";
import { collectionDotClass } from "../../lib/collections.ts";
import { useMeta, useSearch } from "../../lib/queries.ts";
import { useSearchDialog } from "../../lib/search-dialog.tsx";
import { Input } from "../ui/input.tsx";
import { Button } from "../ui/button.tsx";
import {
  CommandDialog,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from "../ui/command.tsx";

export function SearchDialog() {
  const { isOpen } = useSearchDialog();

  return isOpen ? <SearchPalette /> : null;
}

function SearchPalette() {
  const { isOpen, close } = useSearchDialog();
  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  const results = useSearch(debounced);
  const meta = useMeta();
  const navigate = useNavigate();
  const { dashboards } = useDashboards();
  const createTask = useCreateTask();
  const theme = useTheme();
  const needle = query.trim().toLowerCase();
  const matches = (text: string) => needle === "" || text.toLowerCase().includes(needle);
  const looks = needle.length >= 2;

  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(query), 150);

    return () => window.clearTimeout(timer);
  }, [query]);

  return (
    <CommandDialog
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
        <Button variant="ghost" onClick={close}>
          Close search
        </Button>
        <CommandInput asChild value={query} onValueChange={setQuery}>
          <Input
            role="textbox"
            aria-labelledby={undefined}
            aria-expanded={undefined}
            aria-label="Search your vault"
            placeholder="Search your vault…"
            autoFocus
          />
        </CommandInput>
        <CommandList>
          <CommandGroup heading="Items" forceMount>
            {(results.isPending || query !== debounced) && (
              <p role="status" className="p-3 text-sm">
                Searching…
              </p>
            )}
            {results.isError && (
              <p role="alert" className="p-3 text-sm">
                Could not search your vault.
              </p>
            )}
            {results.isSuccess && results.data.length === 0 && (
              <p role="status" className="p-3 text-sm">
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
                    aria-label={collection?.label ?? "Notes"}
                  />
                  <span className="min-w-0">
                    <span className="block font-medium">{item.title}</span>
                    <span className="block break-all font-mono text-xs text-muted-foreground">
                      {item.path}
                    </span>
                    <span className="block text-sm text-subtle-foreground">{item.snippet}</span>
                  </span>
                </CommandItem>
              );
            })}
          </CommandGroup>
          <CommandGroup heading="Actions" forceMount>
            {meta.isPending && (
              <p role="status" className="p-3 text-sm">
                Loading actions…
              </p>
            )}
            {meta.isError && (
              <p role="alert" className="p-3 text-sm">
                Could not load actions.
              </p>
            )}
            {matches("go issues backlog ideas bugs features") && (
              <CommandItem
                forceMount
                value="go:issues"
                onSelect={() => {
                  close();
                  void navigate({ to: "/issues" });
                }}
              >
                <CircleDot />
                Go to Issues
              </CommandItem>
            )}
            {matches("go incarichi delegations deleghe team") && (
              <CommandItem
                forceMount
                value="go:delegations"
                onSelect={() => {
                  close();
                  void navigate({ to: "/delegations" });
                }}
              >
                <ClipboardList />
                Go to Incarichi
              </CommandItem>
            )}
            {meta.data?.collections
              .filter((collection) => matches(`go ${collection.label} ${collection.name}`))
              .map((collection) => (
                <CommandItem
                  forceMount
                  key={collection.name}
                  value={`go:${collection.name}`}
                  onSelect={() => {
                    close();
                    void navigate({ to: "/c/$name", params: { name: collection.name } });
                  }}
                >
                  Go to {collection.label}
                </CommandItem>
              ))}
          </CommandGroup>
          <CommandGroup heading="Spaces" forceMount>
            {dashboards
              .filter((dashboard) => matches(`space ${dashboard.meta.title}`))
              .map((dashboard, index) => (
                <CommandItem
                  forceMount
                  key={dashboard.path}
                  value={`space:${dashboard.name}`}
                  onSelect={() => {
                    close();

                    if (index === 0) void navigate({ to: "/" });
                    else void navigate({ to: "/d/$name", params: { name: dashboard.name } });
                  }}
                >
                  <VaultIcon name={dashboard.meta.icon} />
                  Open {dashboard.meta.title}
                </CommandItem>
              ))}
            {matches("customize theme look appearance") && (
              <CommandItem
                forceMount
                value="customize"
                onSelect={() => {
                  close();
                  void navigate({ to: "/customize" });
                }}
              >
                <Paintbrush />
                Customize the look
              </CommandItem>
            )}
          </CommandGroup>
          {looks && (
            <CommandGroup heading="Look" forceMount>
              {Object.keys(ACCENTS)
                .filter((name) => matches(`accent ${name} colour color`))
                .map((name) => (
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
              {BACKGROUNDS.filter((name) => matches(`background atmosphere ${name}`)).map(
                (background) => (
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
                ),
              )}
            </CommandGroup>
          )}
          <CommandSeparator alwaysRender />
          {query.trim() && (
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
