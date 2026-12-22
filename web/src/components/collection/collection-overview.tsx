import {
  firstDay,
  parseVaultDate,
  type Collection,
  type FieldDef,
  type GraphNode,
  type ItemSummary,
} from "@brain/shared";
import { Link } from "@tanstack/react-router";
import { useState } from "react";

import { EditItemDialog } from "../edit/edit-item-dialog.tsx";
import { EnumValue } from "../fields/enum-value.tsx";
import { fieldText, isNumber } from "../fields/field-value-view.tsx";
import { Button } from "../ui/button.tsx";
import { ItemCard } from "./item-card.tsx";
import { gistOf } from "./item-gist.ts";
import { fieldLabel, metricFields, timelineField } from "./presentation.ts";

const utc = (options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("en-GB", { ...options, timeZone: "UTC" });

const shortMonth = utc({ month: "short" });
const longMonth = utc({ month: "long", year: "numeric" });
const compact = new Intl.NumberFormat("en-GB", { notation: "compact", maximumFractionDigits: 1 });

interface Period {
  label: string;
  items: ItemSummary[];
}

const isUpcoming = (item: ItemSummary, field: string, today: string) => {
  const date = parseVaultDate(fieldText(item.fields[field]));

  return date !== null && firstDay(date) > today;
};

/** From newest to oldest, but what is still to come goes first and starts from the nearest. */
function inTime(items: ItemSummary[], field: string, today: string): ItemSummary[] {
  const upcoming = items.filter((item) => isUpcoming(item, field, today));

  return [...upcoming.toReversed(), ...items.filter((item) => !isUpcoming(item, field, today))];
}

/** Items in the order they come, cut wherever the month changes. */
function periodsOf(items: ItemSummary[], field: string, today: string): Period[] {
  const upcoming: ItemSummary[] = [];
  const periods: Period[] = [];

  for (const item of items) {
    if (isUpcoming(item, field, today)) {
      upcoming.push(item);
      continue;
    }

    const date = parseVaultDate(fieldText(item.fields[field]));

    const label = !date
      ? "No date"
      : date.month
        ? longMonth.format(new Date(Date.UTC(date.year, date.month - 1, 1)))
        : String(date.year);

    const last = periods.at(-1);

    if (last?.label === label) last.items.push(item);
    else periods.push({ label, items: [item] });
  }

  return upcoming.length ? [{ label: "Coming up", items: upcoming }, ...periods] : periods;
}

function DateBlock({ value }: { value: string }) {
  const date = parseVaultDate(value);
  const month = date?.month ? shortMonth.format(new Date(Date.UTC(2000, date.month - 1, 1))) : "";

  return (
    <div data-timeline-date role="img" aria-label={value || "No date"}>
      <strong>{date?.day ?? (month || date?.year || "—")}</strong>
      {date?.day ? <span>{month}</span> : month && date ? <span>{date.year}</span> : null}
    </div>
  );
}

function TimelineRow({
  item,
  collection,
  field,
  metrics,
  today,
  targets,
}: {
  item: ItemSummary;
  collection: Collection;
  field: string;
  metrics: FieldDef[];
  today: string;
  targets?: GraphNode[];
}) {
  const gist = gistOf(item, collection, today, { omitField: field, targets });

  return (
    <article data-timeline-row>
      <DateBlock value={fieldText(item.fields[field])} />
      <div data-timeline-body>
        <Link data-item-title to="/items/$" params={{ _splat: item.path }}>
          {item.title}
        </Link>
        {gist.about.length > 0 && <p data-item-about>{gist.about.join(" · ")}</p>}
        {item.excerpt && <p data-item-excerpt>{item.excerpt}</p>}
      </div>
      <div data-timeline-side>
        {metrics.map((metric) => {
          const value = item.fields[metric.name];

          return isNumber(value) ? (
            <span key={metric.name} data-metric>
              <strong>{compact.format(value)}</strong>
              {fieldLabel(metric.name).toLocaleLowerCase()}
            </span>
          ) : null;
        })}
        {gist.states.map((state) => (
          <EnumValue key={state.field.name} {...state} />
        ))}
      </div>
      <div data-hover-actions>
        <EditItemDialog item={item} collection={collection} />
      </div>
    </article>
  );
}

/** The collection as cards, or as a timeline when its items happened on a date. */
export function CollectionOverview({
  collection,
  items,
  today,
  sort,
  targets,
}: {
  collection: Collection;
  items: ItemSummary[];
  today: string;
  sort?: string;
  targets?: GraphNode[];
}) {
  const [limit, setLimit] = useState(30);
  const field = timelineField(collection)?.name;
  const byDate = !sort || sort === `-${field}`;
  const shown = (field && byDate ? inTime(items, field, today) : items).slice(0, limit);

  const periods = !field
    ? []
    : byDate
      ? periodsOf(shown, field, today)
      : [{ label: "", items: shown }];

  const metrics = metricFields(collection, items).slice(0, 2);

  return (
    <div className="space-y-5">
      {field ? (
        <div data-timeline>
          {periods.map((period, index) => (
            <section key={`${index}:${period.label}`} aria-label={period.label || collection.label}>
              {period.label && <h2>{period.label}</h2>}
              <div className="surface-panel">
                {period.items.map((item) => (
                  <TimelineRow
                    key={item.path}
                    item={item}
                    collection={collection}
                    field={field}
                    metrics={metrics}
                    today={today}
                    targets={targets}
                  />
                ))}
              </div>
            </section>
          ))}
        </div>
      ) : (
        <div className="overview-grid">
          {shown.map((item) => (
            <ItemCard
              key={item.path}
              item={item}
              collection={collection}
              today={today}
              targets={targets}
            />
          ))}
        </div>
      )}
      {items.length > limit && (
        <Button variant="outline" onClick={() => setLimit(limit + 30)}>
          Show more ({items.length - limit} remaining)
        </Button>
      )}
    </div>
  );
}
