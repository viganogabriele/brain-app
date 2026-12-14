import {
  isDays,
  isFieldString,
  staleDays,
  addDays,
  daysBetween,
  lastDay,
  parseVaultDate,
} from "@brain/shared";
import type { AgendaEntry, ItemSummary, StaleEntry, FieldValue } from "@brain/shared";
import type { VaultModel } from "../vault/types.ts";

function isDateValue(value: FieldValue | undefined): value is string | number {
  return typeof value === "string" || typeof value === "number";
}

function dateOf(value: FieldValue | undefined) {
  return isDateValue(value) ? parseVaultDate(String(value)) : null;
}

export function agendaEntries(
  items: ItemSummary[],
  model: VaultModel,
  today: string,
): AgendaEntry[] {
  return items
    .flatMap((item) => {
      const collection = model.collections.find((candidate) => candidate.name === item.collection);

      if (!collection) return [];

      return collection.fields.flatMap((field) => {
        const date = dateOf(item.fields[field.name]);

        if (!field.agenda || !date?.day) return [];

        return [
          {
            item,
            field: field.name,
            day: date.text,
            overdue: date.text < today,
            done: collection.doneField !== null && item.fields[collection.doneField] === true,
          },
        ];
      });
    })
    .toSorted(
      (a, b) =>
        a.day.localeCompare(b.day) ||
        a.item.title.localeCompare(b.item.title) ||
        a.item.path.localeCompare(b.item.path),
    );
}

export function todayEntries(
  entries: AgendaEntry[],
  model: VaultModel,
  today: string,
): AgendaEntry[] {
  const end = addDays(today, 13);

  return entries.filter(
    (entry) =>
      !entry.done &&
      ((entry.day >= today && entry.day <= end) ||
        (entry.overdue &&
          model.collections.some(
            (collection) =>
              collection.name === entry.item.collection && collection.doneField !== null,
          ))),
  );
}

export function staleEntries(items: ItemSummary[], model: VaultModel, today: string): StaleEntry[] {
  return items
    .flatMap((item) => {
      const collection = model.collections.find((candidate) => candidate.name === item.collection);

      if (!collection || (collection.doneField && item.fields[collection.doneField] === true))
        return [];

      return collection.fields.flatMap((field) => {
        const threshold = staleDays(field.staleAfterDays, item.fields);

        if (threshold === null) return [];
        const date = dateOf(item.fields[field.name]);

        if (!date) return [];
        const ageDays = daysBetween(lastDay(date), today);

        if (ageDays <= threshold) return [];
        const entry: StaleEntry = { item, field: field.name, date: date.text, ageDays };
        const rule = field.staleAfterDays;

        if (rule !== null && !isDays(rule)) {
          const tier = item.fields[rule.by];
          const levels = collection.fields.find((def) => def.name === rule.by)?.values;

          if (isFieldString(tier)) {
            entry.tier = tier;
            entry.priority = levels?.indexOf(tier) ?? -1;
          }
        }

        return [entry];
      });
    })
    .toSorted((a, b) => b.ageDays - a.ageDays || a.item.title.localeCompare(b.item.title));
}
