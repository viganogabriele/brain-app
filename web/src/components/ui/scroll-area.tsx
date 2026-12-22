import * as React from "react";
import { cn } from "@/lib/utils";
import { ScrollArea as ScrollAreaPrimitive } from "radix-ui";

function ScrollArea({
  className,
  children,
  variant = "fill",
  horizontal = false,
  ...props
}: React.ComponentProps<typeof ScrollAreaPrimitive.Root> & {
  variant?: "fill" | "list" | "dialog" | "notes";
  horizontal?: boolean;
}) {
  return (
    <ScrollAreaPrimitive.Root
      data-slot="scroll-area"
      className={cn(
        "relative min-w-0 min-h-0",
        variant === "fill" && "h-full",
        variant === "dialog" && "-m-1",
        className,
      )}
      {...props}
    >
      <ScrollAreaPrimitive.Viewport
        data-slot="scroll-area-viewport"
        // Inside a dialog the content is reachable control by control; the viewport must not take the
        // first focus (it would ring the whole dialog).
        tabIndex={variant === "dialog" ? -1 : 0}
        className={cn(
          "w-full rounded-[inherit] transition-[color,box-shadow] duration-200 outline-none focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-1",
          variant === "fill" && "h-full",
          variant === "list" && "max-h-64",
          variant === "notes" && "max-h-[calc(100dvh-240px)]",
          variant === "dialog" &&
            // Room for a focus ring, which the scrolling edge would cut.
            "p-1 max-h-[calc(100dvh-var(--keyboard-inset,0px)-96px)] sm:max-h-[calc(100dvh-128px)]",
        )}
      >
        {children}
      </ScrollAreaPrimitive.Viewport>
      {/* In a dialog the bar sits in the padding, never over the controls. */}
      <ScrollBar className={variant === "dialog" ? "translate-x-4" : undefined} />
      {horizontal && <ScrollBar orientation="horizontal" />}
      <ScrollAreaPrimitive.Corner />
    </ScrollAreaPrimitive.Root>
  );
}

function ScrollBar({
  className,
  orientation = "vertical",
  ...props
}: React.ComponentProps<typeof ScrollAreaPrimitive.ScrollAreaScrollbar>) {
  return (
    <ScrollAreaPrimitive.ScrollAreaScrollbar
      data-slot="scroll-area-scrollbar"
      orientation={orientation}
      className={cn(
        "flex touch-none p-px transition-colors select-none",
        orientation === "vertical" && "h-full w-2.5 border-l border-l-transparent",
        orientation === "horizontal" && "h-2.5 flex-col border-t border-t-transparent",
        className,
      )}
      {...props}
    >
      <ScrollAreaPrimitive.ScrollAreaThumb
        data-slot="scroll-area-thumb"
        className="relative flex-1 rounded-full bg-subtle-foreground/25 hover:bg-subtle-foreground/50"
      />
    </ScrollAreaPrimitive.ScrollAreaScrollbar>
  );
}

export { ScrollArea, ScrollBar };
