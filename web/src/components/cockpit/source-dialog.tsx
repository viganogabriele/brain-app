import type { CockpitFile } from "@brain/shared";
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

/**
 * Edits a cockpit file's Markdown directly: the same file the app writes. The text opened is the base
 * of the save, so a change that lands meanwhile (another tab, an editor, an agent) is refused, not lost.
 */
export function SourceDialog({
  file,
  open,
  onOpenChange,
  help,
}: {
  file: CockpitFile;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  help?: ReactNode;
}) {
  const { path } = file;
  const [opened, setOpened] = useState(file);
  const [draft, setDraft] = useState(file.source);
  const save = useSaveCockpitFile();

  if (!open && opened !== file) {
    setOpened(file);
    setDraft(file.source);
  }

  async function submit() {
    try {
      await save.mutateAsync({
        path,
        content: draft,
        baseHash: opened.exists ? opened.hash : null,
      });
      onOpenChange(false);
    } catch {
      // The save hook already reported it; the draft stays open so nothing typed is lost.
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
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
              <CodeEditor
                content={opened.source}
                onChange={setDraft}
                onSave={() => void submit()}
              />
            </div>
          </Suspense>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            disabled={draft === opened.source || save.isPending}
            onClick={() => void submit()}
          >
            Save · ⌘S
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
