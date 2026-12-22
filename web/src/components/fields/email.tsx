import { Copy } from "lucide-react";
import { toast } from "sonner";
import { z } from "zod";
import { Button } from "../ui/button.tsx";

export const emailAddress = z.email();

export function Email({ address, compact = false }: { address: string; compact?: boolean }) {
  async function copy() {
    try {
      await navigator.clipboard.writeText(address);
      toast.success("Email copied");
    } catch {
      toast.error("Could not copy the address. Select it to copy manually.");
    }
  }

  return (
    <span className="inline-flex max-w-full items-center gap-1">
      <a
        href={`mailto:${encodeURIComponent(address).replace("%40", "@")}`}
        className={
          compact
            ? "max-w-32 truncate text-primary hover:underline"
            : "break-all text-primary hover:underline"
        }
        data-tip={address}
      >
        {address}
      </a>
      {compact && (
        <Button
          variant="ghost"
          size="icon"
          aria-label={`Copy ${address}`}
          onClick={() => void copy()}
        >
          <Copy aria-hidden="true" />
        </Button>
      )}
    </span>
  );
}
