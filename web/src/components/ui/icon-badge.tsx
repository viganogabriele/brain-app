import type { ComponentProps } from "react";
import type { LucideIcon } from "lucide-react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const iconBadgeVariants = cva(
  "inline-flex shrink-0 items-center justify-center rounded-full border border-border-strong [&_svg]:size-4 [&_svg]:stroke-[1.5]",
  {
    variants: {
      tone: {
        lime: "text-primary",
        muted: "text-subtle-foreground",
        white: "text-foreground",
      },
      size: { sm: "size-8", default: "size-10", lg: "size-12 [&_svg]:size-5" },
    },
    defaultVariants: { tone: "lime", size: "default" },
  },
);

/** Decorative Lucide icon in a hairline circle; name the surrounding action or content. */
export function IconBadge({
  icon: Icon,
  tone,
  size,
  className,
  ...props
}: ComponentProps<"span"> & VariantProps<typeof iconBadgeVariants> & { icon: LucideIcon }) {
  return (
    <span
      data-slot="icon-badge"
      className={cn(iconBadgeVariants({ tone, size }), className)}
      {...props}
    >
      <Icon aria-hidden="true" />
    </span>
  );
}
