import { useId, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { Button } from "./button.tsx";

export function Disclosure({
  title,
  children,
  defaultOpen = false,
  className,
  open: controlledOpen,
  onOpenChange,
}: {
  title: ReactNode;
  children: ReactNode;
  defaultOpen?: boolean;
  className?: string;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const [localOpen, setOpen] = useState(defaultOpen);
  const open = controlledOpen ?? localOpen;
  const id = useId();

  return (
    <div data-disclosure data-open={open} className={className}>
      <Button
        type="button"
        variant="ghost"
        layout="row"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => {
          setOpen(!open);
          onOpenChange?.(!open);
        }}
      >
        <span className="flex min-w-0 items-center gap-2 text-left">{title}</span>
        <ChevronDown
          data-slot="disclosure-chevron"
          aria-hidden="true"
          className={open ? "size-4 shrink-0 rotate-180" : "size-4 shrink-0"}
        />
      </Button>
      <div id={id} hidden={!open} data-disclosure-content>
        {children}
      </div>
    </div>
  );
}
