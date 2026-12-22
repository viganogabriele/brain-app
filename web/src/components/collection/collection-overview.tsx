import { parseVaultDate, type Collection, type GraphNode, type ItemSummary } from "@brain/shared";
import { useState } from "react";

import { fieldText } from "../fields/field-value-view.tsx";
import { Button } from "../ui/button.tsx";
import { ItemCard } from "./item-card.tsx";
import { agendaField, isEventCollection } from "./presentation.ts";

const month = (number: number) =>
  new Intl.DateTimeFormat("en-GB", { month: "short", timeZone: "UTC" }).format(
    new Date(Date.UTC(2000, number - 1, 1)),
  );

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

          return (
            <div
              key={item.path}
              className={events ? "event-row" : undefined}
              data-overview-cell={events ? undefined : ""}
            >
              {events && (
                <div className="event-date" aria-label={date || "No date"}>
                  {parsed && <span>{parsed.month && parsed.day ? month(parsed.month) : ""}</span>}
                  <strong>
                    {parsed?.month ? (parsed.day ?? month(parsed.month)) : (parsed?.year ?? "—")}
                  </strong>
                  <span>{parsed?.month ? parsed.year : parsed ? "" : date}</span>
                </div>
              )}
              <div className="flex min-w-0 flex-1">
                <ItemCard
                  item={item}
                  collection={collection}
                  omitField={events ? dateField : undefined}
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
