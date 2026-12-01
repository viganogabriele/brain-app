import { FileCode2 } from "lucide-react";
import { lazy, Suspense, useState, type ReactNode } from "react";

import { useSaveCockpitFile } from "../../lib/cockpit.tsx";
import { Button } from "../ui/button.tsx";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../ui/dialog.tsx";

const CodeEditor = lazy(() => import("../edit/code-editor.tsx"));

/** Edits a cockpit file's Markdown directly: the same file the app writes. */
export function SourceDialog({
  path,
  source,
  open,
  onOpenChange,
  help,
}: {
  path: string;
  source: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  help?: ReactNode;
}) {
  const [draft, setDraft] = useState(source);
  const save = useSaveCockpitFile();

  async function submit() {
    await save.mutateAsync({ path, content: draft });
    onOpenChange(false);
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) setDraft(source);
        onOpenChange(next);
      }}
    >
      <DialogContent data-wide>
        <DialogHeader>
          <DialogTitle>
            <span className="flex items-center gap-2">
              <FileCode2 className="size-5 text-primary" />
              <span className="font-mono text-base">{path}</span>
            </span>
          </DialogTitle>
          <DialogDescription>
            {help ?? "The file as it is in your vault. Saving commits it, like any other edit."}
          </DialogDescription>
        </DialogHeader>
        {open && (
          <Suspense fallback={<div className="h-80 rounded-2xl bg-raised" />}>
            <div data-source-editor>
              <CodeEditor content={source} onChange={setDraft} onSave={() => void submit()} />
            </div>
          </Suspense>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button disabled={draft === source || save.isPending} onClick={() => void submit()}>
            Save · ⌘S
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
