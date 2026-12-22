import type { TaskList } from "@brain/shared";
import { useQueryClient } from "@tanstack/react-query";
import { useLocation } from "@tanstack/react-router";
import { createContext, useCallback, useContext, useState, type ReactNode } from "react";

import { TaskDialog } from "../tasks/task-dialog.tsx";

const NewTaskContext = createContext<() => void>(() => undefined);

/** Opens the new-task dialog from anywhere. */
export function useNewTask(): () => void {
  return useContext(NewTaskContext);
}

/** A file name can hold a bare `%`, which the address then shows as it is. */
function itemPath(encoded: string): string {
  try {
    return decodeURIComponent(encoded);
  } catch {
    return encoded;
  }
}

/**
 * The one "new task" dialog of the app: the + in the navigation and the `c` key open it. On an item's
 * page the new task starts linked to that item, and on a list it starts in that list.
 */
export function NewTaskProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const pathname = useLocation({ select: (location) => location.pathname });
  const list = useLocation({ select: (location) => location.search.list });
  const client = useQueryClient();
  const show = useCallback(() => setOpen(true), []);

  const item = pathname.startsWith("/items/") ? itemPath(pathname.slice("/items/".length)) : null;

  // The Tasks page has already loaded the lists; the shell does not ask for them on every other page.
  const listId =
    open && pathname === "/tasks"
      ? client.getQueryData<TaskList[]>(["tasks", "lists"])?.find((entry) => entry.id === list)?.id
      : undefined;

  return (
    <NewTaskContext.Provider value={show}>
      {children}
      <TaskDialog
        open={open}
        onOpenChange={setOpen}
        trigger={false}
        defaultListId={listId ?? null}
        defaultAttachments={item?.endsWith(".md") ? [item] : undefined}
      />
    </NewTaskContext.Provider>
  );
}
