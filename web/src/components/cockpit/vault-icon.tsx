import { DynamicIcon, iconNames, type IconName } from "lucide-react/dynamic";
import { Circle, type LucideProps } from "lucide-react";

const known = new Set<string>(iconNames);

function isIconName(name: string): name is IconName {
  return known.has(name);
}

/** A lucide icon named in a vault file (`icon: sparkles`). Unknown names fall back to a dot. */
export function VaultIcon({ name, ...props }: { name: string | null | undefined } & LucideProps) {
  const icon = (name ?? "").trim().toLowerCase();

  if (!isIconName(icon)) return <Circle aria-hidden="true" {...props} />;

  return (
    <DynamicIcon
      aria-hidden="true"
      name={icon}
      fallback={() => <span className="inline-block size-4" />}
      {...props}
    />
  );
}

export const ICON_SUGGESTIONS = [
  "sparkles",
  "layout-dashboard",
  "brain",
  "rocket",
  "briefcase",
  "graduation-cap",
  "heart",
  "flame",
  "target",
  "compass",
  "orbit",
  "atom",
  "zap",
  "moon",
  "sun",
  "coffee",
  "book-open",
  "pen-line",
  "users",
  "calendar-days",
  "code",
  "music",
  "dumbbell",
  "leaf",
  "globe",
  "camera",
  "megaphone",
  "lightbulb",
  "gem",
  "mountain",
] as const;
