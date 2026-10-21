import { Button } from "../ui/button.tsx";
import { useUndo } from "../../lib/ops.ts";

export function UndoButton({ commit, label }: { commit: string; label: string }) {
  const undo = useUndo();

  return (
    <Button
      variant="outline"
      type="button"
      aria-label={label}
      aria-busy={undo.isPending}
      disabled={undo.isPending}
      onClick={() => undo.mutate({ commit })}
    >
      {undo.isPending ? "Undoing…" : "Undo"}
    </Button>
  );
}
