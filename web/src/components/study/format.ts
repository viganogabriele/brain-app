const dayFormat = new Intl.DateTimeFormat("en-GB", {
  weekday: "short",
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});

const dayWithYear = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

/** "Today", "Yesterday", "Mon 14 Dec", or with the year when it is another one. */
export function dayLabel(day: string, today: string): string {
  const date = new Date(`${day}T00:00:00Z`);

  if (day === today) return "Today";

  if (Date.parse(today) - date.getTime() === 86_400_000) return "Yesterday";

  return (day.slice(0, 4) === today.slice(0, 4) ? dayFormat : dayWithYear).format(date);
}

export const examDate = (day: string) => dayWithYear.format(new Date(`${day}T00:00:00Z`));
