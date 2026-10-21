import { parseVaultDate, type Collection, type Graph, type ItemSummary } from "@brain/shared";
import { Link } from "@tanstack/react-router";
import { useState } from "react";

import { useMeta } from "../../lib/queries.ts";
import { fieldText } from "../fields/field-value-view.tsx";
import { Button } from "../ui/button.tsx";
import { ItemCard } from "./item-card.tsx";
import { isEventCollection, isPeople } from "./presentation.ts";

export function CollectionOverview({
  collection,
  items,
  today,
  graph,
}: {
  collection: Collection;
  items: ItemSummary[];
  today: string;
  graph?: Graph;
}) {
  const [limit, setLimit] = useState(24);
  const events = isEventCollection(collection);
  const meta = useMeta();

  const contactCollections = new Set(
    meta.data?.collections.filter(isPeople).map((entry) => entry.name),
  );

  const dateField = collection.fields.find((field) => field.type === "date")?.name;

  return (
    <div className="space-y-5">
      <div className={events ? "event-list" : "overview-grid"}>
        {items.slice(0, limit).map((item) => {
          const date = dateField ? fieldText(item.fields[dateField]) : "";
          const parsed = parseVaultDate(date);
          const validDate = parsed?.day ? new Date(`${date}T00:00:00Z`) : null;

          const neighbours = new Set(
            graph?.edges.flatMap((edge) =>
              edge.source === item.path
                ? [edge.target]
                : edge.target === item.path
                  ? [edge.source]
                  : [],
            ),
          );

          const people =
            graph?.nodes.filter(
              (node) => neighbours.has(node.id) && contactCollections.has(node.collection ?? ""),
            ) ?? [];

          return (
            <div key={item.path} className={events ? "event-row" : "min-w-0"}>
              {events && (
                <div className="event-date" aria-label={date || "Date to be decided"}>
                  <span>
                    {validDate
                      ? new Intl.DateTimeFormat("en-GB", {
                          month: "short",
                          timeZone: "UTC",
                        }).format(validDate)
                      : "Date"}
                  </span>
                  <strong>{validDate ? validDate.getUTCDate() : "—"}</strong>
                  <span>{validDate ? validDate.getUTCFullYear() : date || "To plan"}</span>
                </div>
              )}
              <div className="min-w-0 flex-1">
                <ItemCard
                  item={item}
                  collection={
                    events && dateField
                      ? {
                          ...collection,
                          summary: collection.summary.filter((name) => name !== dateField),
                          fields: collection.fields.filter((field) => field.name !== dateField),
                        }
                      : collection
                  }
                  today={today}
                  targets={graph?.nodes}
                />
                {people.length > 0 && (
                  <div className="related-people">
                    <span className="text-xs text-muted-foreground">With</span>
                    {people.slice(0, 4).map((person) => (
                      <Link
                        key={person.id}
                        to="/items/$"
                        params={{ _splat: person.id }}
                        className="inline-flex min-h-11 items-center rounded-md px-2 text-xs hover:bg-muted hover:text-primary"
                      >
                        {person.title}
                      </Link>
                    ))}
                    {people.length > 4 && (
                      <span className="text-xs text-muted-foreground">+{people.length - 4}</span>
                    )}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
      {items.length > limit && (
        <Button variant="outline" onClick={() => setLimit(limit + 24)}>
          Show more ({items.length - limit} remaining)
        </Button>
      )}
    </div>
  );
}
