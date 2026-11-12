import { parseVaultDate, type Collection, type GraphNode, type ItemSummary } from "@brain/shared";
import { useState } from "react";

import { fieldText } from "../fields/field-value-view.tsx";
import { Button } from "../ui/button.tsx";
import { ItemCard } from "./item-card.tsx";
import { agendaField, isEventCollection } from "./presentation.ts";

export function CollectionOverview({
  collection,
  items,
  today,
  targets,
}: {
  collection: Collection;
  items: ItemSummary[];
  today: string;
  targets?: GraphNode[];
}) {
  const [limit, setLimit] = useState(24);
  const events = isEventCollection(collection);
  const dateField = agendaField(collection)?.name;

  return (
    <div className="space-y-5">
      <div className={events ? "event-list" : "overview-grid"}>
        {items.slice(0, limit).map((item) => {
          const date = dateField ? fieldText(item.fields[dateField]) : "";
          const parsed = parseVaultDate(date);

          const validDate = parsed
            ? new Date(Date.UTC(parsed.year, (parsed.month ?? 1) - 1, parsed.day ?? 1))
            : null;

          return (
            <div
              key={item.path}
              className={events ? "event-row" : undefined}
              data-overview-cell={events ? undefined : ""}
            >
              {events && (
                <div className="event-date" aria-label={date || "No date"}>
                  <span>
                    {validDate
                      ? new Intl.DateTimeFormat("en-GB", {
                          month: "short",
                          timeZone: "UTC",
                        }).format(validDate)
                      : ""}
                  </span>
                  <strong>{parsed?.day ?? "—"}</strong>
                  <span>{validDate ? validDate.getUTCFullYear() : date}</span>
                </div>
              )}
              <div className="flex min-w-0 flex-1">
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
                  targets={targets}
                />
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
