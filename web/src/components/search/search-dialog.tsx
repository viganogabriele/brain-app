import { useSearchDialog } from "../../lib/search-dialog.tsx";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "../ui/dialog.tsx";
import { Input } from "../ui/input.tsx";

export function SearchDialog() {
  const { isOpen, close } = useSearchDialog();

  return (
    <Dialog
      open={isOpen}
      onOpenChange={(open) => {
        if (!open) {
          close();
        }
      }}
    >
      <DialogContent data-shell-search>
        <DialogTitle>Search</DialogTitle>
        <DialogDescription>The search palette is coming soon.</DialogDescription>
        <Input aria-label="Search your vault" placeholder="Search your vault…" />
      </DialogContent>
    </Dialog>
  );
}
