import { useUndo } from "../../lib/ops.ts";

export function UndoButton({ commit, label }: { commit: string; label: string }) {
  const undo = useUndo();

  return (
    <button
      type="button"
      className="min-h-11 min-w-11 rounded-md border px-3 text-sm hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
      aria-label={label}
      aria-busy={undo.isPending}
      disabled={undo.isPending}
      onClick={() => undo.mutate({ commit })}
    >
      {undo.isPending ? "Undoing…" : "Undo"}
    </button>
  );
}
