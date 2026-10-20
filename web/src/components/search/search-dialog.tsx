import "./search-dialog.css";

import { useNavigate } from "@tanstack/react-router";
import { Sparkles } from "lucide-react";
import { useEffect, useState } from "react";

import { useChatDock } from "../../lib/chat-dock.tsx";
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
  const chat = useChatDock();
  const navigate = useNavigate();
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
            {meta.data?.collections.map((collection) => (
              <CommandGroup forceMount key={collection.name}>
                <CommandItem
                  forceMount
                  value={`go:${collection.name}`}

                  onSelect={() => {
                    close();
                    void navigate({ to: "/c/$name", params: { name: collection.name } });
                  }}
                >
                  Go to {collection.label}
                </CommandItem>
                <CommandItem forceMount disabled value={`new:${collection.name}`}>
                  New {collection.label}
                </CommandItem>
              </CommandGroup>
            ))}
          </CommandGroup>
          <CommandSeparator alwaysRender />
          <CommandGroup forceMount>
            <CommandItem
              forceMount
              value="ask"

              onSelect={() => {
                chat.prefill(query);
                chat.open();
                close();

                if (window.matchMedia?.("(max-width: 767px)").matches)
                  void navigate({ to: "/chat" });
              }}
            >
              <Sparkles />
              Ask: {query}
            </CommandItem>
          </CommandGroup>
        </CommandList>
      </div>
    </CommandDialog>
  );
}
