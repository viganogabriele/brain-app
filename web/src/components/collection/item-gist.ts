import type { Collection, FieldDef, GraphNode, ItemSummary } from "@brain/shared";

import { fieldText, readableText } from "../fields/field-value-view.tsx";
import { relativeAge } from "../../lib/format.ts";
import {
  fieldLabel,
  isBlank,
  isPlaceholder,
  overviewFields,
  visibleFields,
} from "./presentation.ts";

/** What an item says about itself in a list, whatever collection it is in. */
export interface ItemGist {
  states: Array<{ field: FieldDef; value: string }>;
  about: string[];
  /** Its most telling date in words: "Last contact 3 months ago". */
  date: string | null;
}

/** Text longer than this is prose, and an excerpt says it better. */
const SHORT = 90;

/** "Last contact 3 months ago"; a field called just "date" needs no name. */
function dateWords(field: FieldDef, age: string): string {
  return field.name === "date" ? age : `${fieldLabel(field.name)} ${age.toLocaleLowerCase()}`;
}

export function gistOf(
  item: ItemSummary,
  collection: Collection,
  today: string,
  { omitField, targets = [] }: { omitField?: string; targets?: GraphNode[] } = {},
): ItemGist {
  const gist: ItemGist = { states: [], about: [], date: null };

  const say = (field: FieldDef) => {
    const text = readableText(fieldText(item.fields[field.name]), targets);

    if (text.length <= SHORT) gist.about.push(text);
  };

  for (const field of overviewFields(collection, omitField, 4)) {
    const value = item.fields[field.name];

    if (isBlank(value) || isPlaceholder(value) || field.type === "boolean") continue;

    if (field.type === "enum") gist.states.push({ field, value: fieldText(value) });
    else if (field.type === "date")
      gist.date ??= dateWords(field, relativeAge(fieldText(value), today));
    else say(field);
  }

  if (gist.about.length) return gist;

  // The schema's summary holds only states and dates: the first short texts say the rest.
  for (const field of visibleFields(collection)) {
    const value = item.fields[field.name];

    if (gist.about.length === 2) break;

    if (
      field.type === "text" &&
      field.name !== collection.titleField &&
      field.name !== omitField &&
      !isBlank(value) &&
      !isPlaceholder(value) &&
      !/^https?:/i.test(fieldText(value))
    )
      say(field);
  }

  return gist;
}
