import type { ReactNode } from "react";
import { Tooltip, TooltipContent, TooltipTrigger, TooltipProvider } from "./tooltip.tsx";

export function Hint({ text, children }: { text: string; children: ReactNode }) {
  return (
    <TooltipProvider delayDuration={250}>
      <Tooltip>
        <TooltipTrigger asChild>
          <span className="inline-flex min-w-0 rounded-full">{children}</span>
        </TooltipTrigger>
        <TooltipContent>{text}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
