import { daysBetween, lastDay, parseVaultDate } from "@brain/shared";

export function relativeAge(value: string, today: string): string {
  const date = parseVaultDate(value);
  const reference = parseVaultDate(today);

  if (!date || !reference) {
    return value;
  }

  const days = daysBetween(lastDay(date), lastDay(reference));

  // A value that names only a month or a year is that period, not its last day.
  if (days < 0 && date.year === reference.year) {
    if (date.month === null) return "This year";

    if (date.day === null && date.month === reference.month) return "This month";
  }

  if (days <= 0) {
    if (days === 0) return "Today";

    return days === -1 ? "Tomorrow" : `In ${formatCount(-days)} days`;
  }

  const months = (reference.year - date.year) * 12 + (reference.month ?? 12) - (date.month ?? 12);
  const elapsedMonths = months - ((reference.day ?? 31) < (date.day ?? 1) ? 1 : 0);
  const years = Math.floor(elapsedMonths / 12);

  if (years > 0) {
    return `${years} ${years === 1 ? "year" : "years"} ago`;
  }

  if (elapsedMonths > 0) {
    return `${elapsedMonths} ${elapsedMonths === 1 ? "month" : "months"} ago`;
  }

  return `${days} ${days === 1 ? "day" : "days"} ago`;
}

export function formatDay(value: string, today: string): string {
  const date = parseVaultDate(value);

  if (!date) {
    return value;
  }

  if (date.day === null) {
    if (date.month === null) {
      return value;
    }

    return new Intl.DateTimeFormat("en-GB", {
      month: "short",
      year: "numeric",
      timeZone: "UTC",
    }).format(new Date(`${value}-01T00:00:00Z`));
  }

  const days = daysBetween(today, value);

  if (days === 0) {
    return "Today";
  }

  if (days === 1) {
    return "Tomorrow";
  }

  return new Intl.DateTimeFormat("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  })
    .format(new Date(`${value}T00:00:00Z`))
    .replace(",", "");
}

export function formatCount(count: number): string {
  return new Intl.NumberFormat("en-GB").format(count);
}
