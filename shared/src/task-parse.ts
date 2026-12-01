import { addDays, daysBetween, parseVaultDate } from "./dates.ts";
import type { TaskPriority } from "./tasks.ts";

/**
 * Natural-language quick add for app tasks: "Call Anna tomorrow !high #work" becomes a title, a due
 * date, a priority and a list. English and Italian. Dates are computed from the vault's `today`
 * (`YYYY-MM-DD`); weeks start on Monday. Pure and deterministic, so the web parses while typing and the
 * tests pin every phrase.
 */
export type TaskTokenKind = "due" | "priority" | "list";

export interface TaskToken {
  kind: TaskTokenKind;
  /** Offsets of the recognised text (prefix such as "by " included) in the input. */
  start: number;
  end: number;
  text: string;
  /** Stable identity of the phrase, used to keep it literal once the user dismisses it. */
  key: string;
  due?: string;
  priority?: TaskPriority;
  listId?: string;
}

export interface ParsedTaskInput {
  /** The input without recognised phrases; may be empty when everything was a phrase. */
  title: string;
  due: string | null;
  /** Null when the input names no priority. */
  priority: TaskPriority | null;
  listId: string | null;
  /** Recognised phrases in input order. */
  tokens: TaskToken[];
}

export interface TaskParseOptions {
  today: string;
  lists?: readonly { id: string; name: string }[];
  /** Token keys the user chose to keep as literal text. */
  ignore?: ReadonlySet<string> | readonly string[];
}

const L = "\\p{L}\\p{N}";
const BEFORE = `(?<![${L}])`;
const AFTER = `(?![${L}'’])`;
const PREFIX = "(?:(?:on|by|due|entro|per|il)\\s+)?";

const WEEKDAYS: Array<[number, string]> = [
  [0, "monday|luned[iì]"],
  [1, "tuesday|marted[iì]"],
  [2, "wednesday|mercoled[iì]"],
  [3, "thursday|gioved[iì]"],
  [4, "friday|venerd[iì]"],
  [5, "saturday|sabato"],
  [6, "sunday|domenica"],
];

const MONTHS_EN: Array<[number, string]> = [
  [1, "january|jan"],
  [2, "february|feb"],
  [3, "march|mar"],
  [4, "april|apr"],
  [5, "may"],
  [6, "june|jun"],
  [7, "july|jul"],
  [8, "august|aug"],
  [9, "september|sept|sep"],
  [10, "october|oct"],
  [11, "november|nov"],
  [12, "december|dec"],
];

const MONTHS_IT: Array<[number, string]> = [
  [1, "gennaio|gen"],
  [2, "febbraio|feb"],
  [3, "marzo|mar"],
  [4, "aprile|apr"],
  [5, "maggio|mag"],
  [6, "giugno|giu"],
  [7, "luglio|lug"],
  [8, "agosto|ago"],
  [9, "settembre|sett|set"],
  [10, "ottobre|ott"],
  [11, "novembre|nov"],
  [12, "dicembre|dic"],
];

const NUMBERS = new Map(
  Object.entries({
    a: 1,
    an: 1,
    one: 1,
    two: 2,
    three: 3,
    four: 4,
    five: 5,
    six: 6,
    seven: 7,
    eight: 8,
    nine: 9,
    ten: 10,
    un: 1,
    "un'": 1,
    uno: 1,
    una: 1,
    due: 2,
    tre: 3,
    quattro: 4,
    cinque: 5,
    sei: 6,
    sette: 7,
    otto: 8,
    nove: 9,
    dieci: 10,
  }),
);

const alternatives = (entries: Array<[number, string]>) =>
  entries.map(([, names]) => names).join("|");

function lookup(entries: Array<[number, string]>, word: string): number | null {
  const lower = word.toLowerCase().replace(/\.$/, "");

  for (const [value, names] of entries) {
    if (new RegExp(`^(?:${names})$`, "iu").test(lower)) return value;
  }

  return null;
}

/** Monday = 0 … Sunday = 6. */
function weekdayOf(day: string): number {
  return (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7;
}

function startOfWeek(day: string): string {
  return addDays(day, -weekdayOf(day));
}

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

function addMonths(day: string, months: number): string {
  const [year = 0, month = 1, date = 1] = day.split("-").map(Number);
  const index = year * 12 + (month - 1) + months;
  const nextYear = Math.floor(index / 12);
  const nextMonth = (index % 12) + 1;
  const last = new Date(Date.UTC(nextYear, nextMonth, 0)).getUTCDate();

  return `${nextYear}-${pad(nextMonth)}-${pad(Math.min(date, last))}`;
}

/** A calendar date, or null for impossible ones. Without a year, the next such date from `today`. */
function calendarDate(today: string, month: number, day: number, year?: number): string | null {
  const explicit = year !== undefined;
  const fullYear = explicit ? (year < 100 ? 2000 + year : year) : Number(today.slice(0, 4));
  const candidate = `${fullYear}-${pad(month)}-${pad(day)}`;
  const parsed = parseVaultDate(candidate);

  if (!parsed || parsed.day === null) {
    // 29 February without a year may exist next time round.
    if (!explicit && month === 2 && day === 29) {
      for (let next = fullYear + 1; next <= fullYear + 4; next += 1) {
        const leap = `${next}-02-29`;

        if (parseVaultDate(leap)) return leap;
      }
    }

    return null;
  }

  if (!explicit && daysBetween(today, candidate) < 0)
    return calendarDate(today, month, day, fullYear + 1);

  return candidate;
}

interface DateRule {
  pattern: string;
  resolve: (match: RegExpExecArray, today: string) => string | null;
}

const DATE_RULES: DateRule[] = [
  {
    pattern: "(?:the\\s+)?day\\s+after\\s+tomorrow|dopodomani",
    resolve: (_, today) => addDays(today, 2),
  },
  { pattern: "today|tonight|oggi|stasera|stamattina|stanotte", resolve: (_, today) => today },
  { pattern: "tomorrow|tmrw|tmr|domani", resolve: (_, today) => addDays(today, 1) },
  {
    pattern: "next\\s+week|(?:la\\s+)?(?:settimana\\s+prossima|prossima\\s+settimana)",
    resolve: (_, today) => addDays(startOfWeek(today), 7),
  },
  {
    pattern: "next\\s+month|(?:il\\s+)?(?:mese\\s+prossimo|prossimo\\s+mese)",
    resolve: (_, today) => `${addMonths(today, 1).slice(0, 7)}-01`,
  },
  {
    pattern:
      "(this|next)\\s+weekend|(questo|nel|il\\s+prossimo|prossimo)\\s+(?:weekend|fine\\s+settimana)|(?:weekend|fine\\s+settimana)\\s+(prossimo)",
    resolve: (match, today) => {
      const next = /next|prossimo/i.test(match[0]);
      const saturday = addDays(startOfWeek(today), next ? 12 : 5);

      // On a weekend day "this weekend" is today.
      return daysBetween(today, saturday) < 0 ? today : saturday;
    },
  },
  {
    pattern: `(?:(next|this|coming|prossimo|questo)\\s+)?(${alternatives(WEEKDAYS)})(?:\\s+(prossim[oa]))?`,
    resolve: (match, today) => {
      const target = lookup(WEEKDAYS, match[2] ?? "");

      if (target === null) return null;

      const qualifier = (match[1] ?? "").toLowerCase();

      // "next friday" / "venerdì prossimo": that day in the week after this one.
      if (qualifier === "next" || qualifier === "prossimo" || match[3])
        return addDays(startOfWeek(today), 7 + target);

      // A bare weekday is the next one ahead (never today).
      const ahead = (target - weekdayOf(today) + 7) % 7 || 7;

      return addDays(today, ahead);
    },
  },
  {
    pattern: `(?:in|tra|fra)\\s+(\\d{1,3}|${[...NUMBERS.keys()].join("|")})\\s*(days?|d|weeks?|w|months?|giorn[oi]|settiman[ae]|mes[ei])`,
    resolve: (match, today) => {
      const word = (match[1] ?? "").toLowerCase();
      const count = /^\d+$/.test(word) ? Number(word) : (NUMBERS.get(word) ?? null);
      const unit = (match[2] ?? "").toLowerCase();

      if (count === null) return null;

      if (/^(?:months?|mes[ei])$/.test(unit)) return addMonths(today, count);

      return addDays(today, /^(?:weeks?|w|settiman[ae])$/.test(unit) ? count * 7 : count);
    },
  },
  {
    pattern: "(\\d{4})-(\\d{2})-(\\d{2})",
    resolve: (match, today) =>
      calendarDate(today, Number(match[2]), Number(match[3]), Number(match[1])),
  },
  {
    // Day first, as written in Italy: 12/3 is 12 March.
    pattern: "(\\d{1,2})/(\\d{1,2})(?:/(\\d{4}|\\d{2}))?",
    resolve: (match, today) =>
      calendarDate(
        today,
        Number(match[2]),
        Number(match[1]),
        match[3] === undefined ? undefined : Number(match[3]),
      ),
  },
  {
    pattern: `(\\d{1,2})(?:st|nd|rd|th|°)?\\s+(?:of\\s+)?(${alternatives(MONTHS_EN)}|${alternatives(MONTHS_IT)})\\.?(?:\\s+(\\d{4}))?`,
    resolve: (match, today) => {
      const month = lookup(MONTHS_EN, match[2] ?? "") ?? lookup(MONTHS_IT, match[2] ?? "");

      return month === null
        ? null
        : calendarDate(
            today,
            month,
            Number(match[1]),
            match[3] === undefined ? undefined : Number(match[3]),
          );
    },
  },
  {
    pattern: `(${alternatives(MONTHS_EN)})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(\\d{4}))?`,
    resolve: (match, today) => {
      const month = lookup(MONTHS_EN, match[1] ?? "");

      return month === null
        ? null
        : calendarDate(
            today,
            month,
            Number(match[2]),
            match[3] === undefined ? undefined : Number(match[3]),
          );
    },
  },
];

const DATE_PATTERNS = DATE_RULES.map(
  (rule) => new RegExp(`${BEFORE}${PREFIX}(?:${rule.pattern})${AFTER}`, "giu"),
);

const PRIORITY = new RegExp(
  `(?<=^|\\s)(!{1,3}|!(?:high|hi|h|alta|urgent|urgente|1|normal|normale|n|2|low|lo|l|bassa|3))(?=$|\\s|[,.;:])`,
  "giu",
);

const LIST = new RegExp(`(?<=^|\\s)#([${L}_-]+)`, "gu");

function priorityOf(token: string): TaskPriority {
  const word = token.slice(1).toLowerCase();

  if (/^(?:normal|normale|n|2)$/.test(word)) return "normal";

  if (/^(?:low|lo|l|bassa|3)$/.test(word)) return "low";

  return "high";
}

const squash = (name: string) => name.toLowerCase().replace(/[\s_-]+/g, "");

export function taskTokenKey(kind: TaskTokenKind, text: string): string {
  return `${kind}:${text.toLowerCase().replace(/\s+/g, " ").trim()}`;
}

/** Parses a quick-add line; see the module comment. */
export function parseTaskInput(text: string, options: TaskParseOptions): ParsedTaskInput {
  const ignore = new Set(options.ignore ?? []);
  const candidates: TaskToken[] = [];

  const push = (kind: TaskTokenKind, start: number, raw: string, extra: Partial<TaskToken>) =>
    candidates.push({
      kind,
      start,
      end: start + raw.length,
      text: raw,
      key: taskTokenKey(kind, raw),
      ...extra,
    });

  for (const [index, pattern] of DATE_PATTERNS.entries()) {
    const rule = DATE_RULES[index];

    for (const match of text.matchAll(pattern)) {
      const due = rule?.resolve(match, options.today);

      if (due) push("due", match.index, match[0], { due });
    }
  }

  for (const match of text.matchAll(PRIORITY)) {
    push("priority", match.index, match[0], { priority: priorityOf(match[0]) });
  }

  for (const match of text.matchAll(LIST)) {
    const wanted = squash(match[1] ?? "");
    const list = options.lists?.find((entry) => squash(entry.name) === wanted);

    if (list) push("list", match.index, match[0], { listId: list.id });
  }

  // Earliest first, then longest: "the day after tomorrow" wins over its "tomorrow".
  candidates.sort((a, b) => a.start - b.start || b.end - a.end);

  const taken: Array<[number, number]> = [];
  const seen = new Set<TaskTokenKind>();
  const tokens: TaskToken[] = [];

  for (const candidate of candidates) {
    if (taken.some(([start, end]) => candidate.start < end && candidate.end > start)) continue;

    // A dismissed phrase stays literal and keeps its words from being read again.
    if (ignore.has(candidate.key)) {
      taken.push([candidate.start, candidate.end]);
      continue;
    }

    if (seen.has(candidate.kind)) continue;
    seen.add(candidate.kind);
    taken.push([candidate.start, candidate.end]);
    tokens.push(candidate);
  }

  tokens.sort((a, b) => a.start - b.start);

  let title = "";
  let cursor = 0;

  for (const token of tokens) {
    title += `${text.slice(cursor, token.start)} `;
    cursor = token.end;
  }

  title += text.slice(cursor);

  return {
    title: title
      .replace(/\s+/g, " ")
      .replace(/\s+([,.;:!?])/g, "$1")
      .replace(/^[\s,;:–—-]+|[\s,;:–—-]+$/gu, "")
      .trim(),
    due: tokens.find((token) => token.kind === "due")?.due ?? null,
    priority: tokens.find((token) => token.kind === "priority")?.priority ?? null,
    listId: tokens.find((token) => token.kind === "list")?.listId ?? null,
    tokens,
  };
}
