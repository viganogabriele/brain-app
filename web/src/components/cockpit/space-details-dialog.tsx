import type { Collection, DashboardMeta } from "@brain/shared";
import { useState } from "react";

import { cn } from "../../lib/utils.ts";
import { CollectionIdentity } from "../collection/collection-identity.tsx";
import { Button } from "../ui/button.tsx";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../ui/dialog.tsx";
import { Input } from "../ui/input.tsx";
import { ICON_SUGGESTIONS, VaultIcon } from "./vault-icon.tsx";

/** Title, description, icon and collections of a space: its dashboard file's frontmatter. */
export function SpaceDetailsDialog({
  meta,
  path,
  open,
  onOpenChange,
  onSave,
  collections,
  owned,
  taken = {},
}: {
  meta: DashboardMeta;
  path: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSave: (meta: DashboardMeta) => void;
  /** Every collection of the vault, to choose from; left out for the home page, which owns none. */
  collections?: Collection[];
  /** The collections this space holds now, chosen here or read from its widgets. */
  owned: string[];
  /** Collections another space already lists in its own file, with that space's title. */
  taken?: Record<string, string>;
}) {
  const [draft, setDraft] = useState(meta);
  const chosen = draft.collections ?? owned;
  const [wasOpen, setWasOpen] = useState(open);

  // Each opening starts from the file as it is now: a cancelled edit, or a rename made in an editor
  // or by the agent meanwhile, must not linger. (Radix reports only closes for a controlled dialog.)
  if (open !== wasOpen) {
    setWasOpen(open);

    if (open) setDraft(meta);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Space details</DialogTitle>
          <DialogDescription>
            The frontmatter of <code className="font-mono text-foreground">{path}</code>. Any
            lucide.dev icon name works; these are a few.
          </DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-6"
          onSubmit={(event) => {
            event.preventDefault();
            onSave({ ...draft, title: draft.title.trim() || meta.title });
            onOpenChange(false);
          }}
        >
          <label className="flex flex-col gap-2 text-sm">
            <span className="text-muted-foreground">Title</span>
            <Input
              value={draft.title}
              onChange={(event) => setDraft({ ...draft, title: event.target.value })}
            />
          </label>
          <label className="flex flex-col gap-2 text-sm">
            <span className="text-muted-foreground">Description</span>
            <Input
              value={draft.description}
              placeholder="Shown under the title when the space has no greeting"
              onChange={(event) => setDraft({ ...draft, description: event.target.value })}
            />
          </label>
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 text-sm text-muted-foreground">Icon</legend>
            <div className="grid grid-cols-10 gap-1.5">
              {[...new Set([draft.icon, ...ICON_SUGGESTIONS])].slice(0, 30).map((icon) => (
                <button
                  key={icon}
                  type="button"
                  aria-label={icon}
                  aria-pressed={draft.icon === icon}
                  onClick={() => setDraft({ ...draft, icon })}
                  className={cn(
                    "flex aspect-square items-center justify-center rounded-xl text-subtle-foreground transition-colors hover:bg-raised-strong hover:text-foreground",
                    draft.icon === icon && "bg-primary-soft text-primary",
                  )}
                >
                  <VaultIcon name={icon} className="size-4" />
                </button>
              ))}
            </div>
            <Input
              aria-label="Icon name"
              value={draft.icon}
              onChange={(event) => setDraft({ ...draft, icon: event.target.value.trim() })}
            />
          </fieldset>
          {collections && collections.length > 0 && (
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-2 text-sm text-muted-foreground">
                Collections in this space, shown under it in the sidebar
              </legend>
              <div className="flex flex-wrap gap-2">
                {collections.map((collection) => {
                  const active = chosen.includes(collection.name);
                  const holder = active ? undefined : taken[collection.name];

                  return (
                    <Button
                      key={collection.name}
                      type="button"
                      size="sm"
                      variant={active ? "soft" : "outline"}
                      aria-pressed={active}
                      disabled={holder !== undefined}
                      onClick={() =>
                        setDraft({
                          ...draft,
                          collections: active
                            ? chosen.filter((name) => name !== collection.name)
                            : [...chosen, collection.name],
                        })
                      }
                    >
                      <CollectionIdentity collection={collection} className="size-4" />
                      {holder ? `${collection.label} · in ${holder}` : collection.label}
                    </Button>
                  );
                })}
              </div>
            </fieldset>
          )}
          <DialogFooter>
            <Button type="submit">Save</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
