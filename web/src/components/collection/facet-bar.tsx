import type { Collection, Filter, GraphNode, ItemSummary } from "@brain/shared";
import { ChevronDown, ListFilter, X } from "lucide-react";
import { useState } from "react";

import { formatCount } from "../../lib/format.ts";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu.tsx";
import {
  chosenValues,
  describe,
  facetOptions,
  facetsOf,
  withChoice,
  type Facet,
} from "./facets.ts";
import { fieldLabel } from "./presentation.ts";

/** Filters on screen before the rest move into "More". */
const SHOWN = 4;

function FacetMenu({
  facet,
  conditions,
  startOpen,
  onChoose,
}: {
  facet: Facet;
  /** The conditions on this field; usually one or none. */
  conditions: Filter[];
  startOpen: boolean;
  onChoose: (values: string[]) => void;
}) {
  const [open, setOpen] = useState(startOpen);
  const name = fieldLabel(facet.field.name);
  const chosen = chosenValues(conditions, facet.options);
  const summary = describe(conditions, facet.options);

  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          data-facet
          data-active={conditions.length > 0 || undefined}
          aria-label={summary ? `${name}: ${summary}` : `Filter by ${name.toLocaleLowerCase()}`}
        >
          <span>{name}</span>
          {summary && <span data-facet-value>{summary}</span>}
          <ChevronDown aria-hidden="true" className="size-3.5 shrink-0" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        <DropdownMenuLabel>{name}</DropdownMenuLabel>
        {facet.options.map(({ value, label, count }) => (
          <DropdownMenuCheckboxItem
            key={value}
            checked={chosen.includes(value)}
            // The menu stays open: choosing two or three values is one gesture.
            onSelect={(event) => event.preventDefault()}
            onCheckedChange={(checked) =>
              onChoose(checked ? [...chosen, value] : chosen.filter((entry) => entry !== value))
            }
          >
            <span className="min-w-0 flex-1 truncate">{label}</span>
            <span className="pl-4 text-xs tabular-nums text-muted-foreground">
              {formatCount(count)}
            </span>
          </DropdownMenuCheckboxItem>
        ))}
        {conditions.length > 0 && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => onChoose([])}>
              <X aria-hidden="true" />
              Any {name.toLocaleLowerCase()}
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * One button per field worth filtering by, each with its values and how many items have them. What is
 * chosen shows on the button itself, so the filters in force can be read without opening anything.
 */
export function FacetBar({
  collection,
  items,
  targets,
  conditions,
  matching,
  onChange,
}: {
  collection: Collection;
  items: ItemSummary[];
  targets?: GraphNode[];
  conditions: Filter[];
  /** The items the other filters leave: what the counts of one field are taken from. */
  matching: (conditions: Filter[]) => ItemSummary[];
  onChange: (conditions: Filter[]) => void;
}) {
  const [added, setAdded] = useState<string | null>(null);
  const all = facetsOf(collection, items, targets);
  const used = new Set(conditions.map((condition) => condition.field));

  // A filter from a link or typed by hand may use a field that would not be offered.
  const linked = collection.fields.flatMap((field) =>
    used.has(field.name) && !all.some((facet) => facet.field.name === field.name)
      ? [{ field, options: facetOptions(field, items, targets) }]
      : [],
  );

  const isShown = (facet: Facet, index: number) =>
    index < SHOWN || used.has(facet.field.name) || facet.field.name === added;

  const shown = [...all.filter(isShown), ...linked];
  const more = all.filter((facet, index) => !isShown(facet, index));

  return (
    <div data-facet-bar role="group" aria-label="Filters">
      {shown.map((facet) => {
        const name = facet.field.name;
        const others = conditions.filter((condition) => condition.field !== name);
        const counted = facetOptions(facet.field, matching(others), targets);

        const options = facet.options.map((option) => ({
          ...option,
          count: counted.find((entry) => entry.value === option.value)?.count ?? 0,
        }));

        return (
          <FacetMenu
            key={name}
            facet={{ field: facet.field, options }}
            startOpen={name === added}
            conditions={conditions.filter((condition) => condition.field === name)}
            onChoose={(values) => onChange(withChoice(conditions, name, values))}
          />
        );
      })}
      {more.length > 0 && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" data-facet>
              <ListFilter aria-hidden="true" className="size-3.5 shrink-0" />
              More filters
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            {more.map(({ field }) => (
              <DropdownMenuItem key={field.name} onSelect={() => setAdded(field.name)}>
                {fieldLabel(field.name)}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      {conditions.length > 0 && (
        <button type="button" data-facet-clear onClick={() => onChange([])}>
          Clear filters
        </button>
      )}
    </div>
  );
}
