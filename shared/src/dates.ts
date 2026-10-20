/**
 * Vault dates (SPEC §2.2): `YYYY`, `YYYY-MM` or `YYYY-MM-DD`, kept as written. Only full dates reach the
 * agenda and the calendar; partial dates still sort, show relative age and count for staleness (by the
 * last day of the period they name).
 */
export interface VaultDate {
  text: string;
  year: number;
  month: number | null;
  day: number | null;
}

const DATE = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/;

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** Parses a vault date; null when `text` is not one (including impossible days like `2026-02-30`). */
export function parseVaultDate(text: string): VaultDate | null {
  const match = DATE.exec(text.trim());

  if (!match) {
    return null;
  }

  const year = Number(match[1]);
  const month = match[2] === undefined ? null : Number(match[2]);
  const day = match[3] === undefined ? null : Number(match[3]);

  if (month !== null && (month < 1 || month > 12)) {
    return null;
  }

  if (month !== null && day !== null && (day < 1 || day > daysInMonth(year, month))) {
    return null;
  }

  return { text: text.trim(), year, month, day };
}

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

/** `YYYY-MM-DD` of the first day the date covers. */
export function firstDay(date: VaultDate): string {
  return `${date.year}-${pad(date.month ?? 1)}-${pad(date.day ?? 1)}`;
}

/** `YYYY-MM-DD` of the last day the date covers. */
export function lastDay(date: VaultDate): string {
  const month = date.month ?? 12;
  const day = date.day ?? daysInMonth(date.year, month);

  return `${date.year}-${pad(month)}-${pad(day)}`;
}

/** Whole days from `from` to `to`, both `YYYY-MM-DD`; negative when `to` is earlier. */
export function daysBetween(from: string, to: string): number {
  const start = Date.parse(`${from}T00:00:00Z`);
  const end = Date.parse(`${to}T00:00:00Z`);

  return Math.round((end - start) / 86_400_000);
}

/** `YYYY-MM-DD` plus `days` (may be negative). */
export function addDays(day: string, days: number): string {
  const time = Date.parse(`${day}T00:00:00Z`) + days * 86_400_000;

  return new Date(time).toISOString().slice(0, 10);
}

/** Today's date in `timeZone` as `YYYY-MM-DD`. */
export function todayIn(timeZone: string, now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);

  return parts;
}
