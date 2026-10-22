import type { Collection } from "@brain/shared";
import {
  BookOpen,
  CalendarDays,
  Circle,
  FileText,
  Folder,
  ListChecks,
  Notebook,
  Users,
} from "lucide-react";
import { IconBadge } from "../ui/icon-badge.tsx";
import { collectionDotClass } from "../../lib/collections.ts";

const icons = {
  "book-open": BookOpen,
  "calendar-days": CalendarDays,
  circle: Circle,
  "file-text": FileText,
  folder: Folder,
  "list-checks": ListChecks,
  notebook: Notebook,
  users: Users,
};

export function CollectionIdentity({ collection }: { collection: Collection }) {
  const icon = Object.entries(icons).find(([name]) => name === collection.icon)?.[1] ?? Folder;

  return (
    <span className="relative inline-flex shrink-0">
      <IconBadge icon={icon} tone="muted" size="lg" />
      <span
        aria-hidden="true"
        className={`absolute right-0 bottom-0 size-3 rounded-full border-2 border-background ${collectionDotClass[collection.color]}`}
      />
    </span>
  );
}
