import type { ComponentProps, ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";
import { IconBadge } from "./icon-badge.tsx";
import { SectionLabel } from "./section-label.tsx";

const statTileVariants = cva("flex min-w-0 flex-col gap-6 rounded-3xl border p-6 shadow-card", {
  variants: {
    tone: {
      default: "bg-card text-card-foreground",
      raised: "bg-highlight text-foreground",
      lime: "border-transparent bg-primary text-primary-foreground",
      hero: "hero-gradient text-foreground",
    },
  },
  defaultVariants: { tone: "default" },
});

/** Light numeric tile; label accepts emphasis (for example regular <strong>users</strong>). */
export function StatTile({
  eyebrow,
  value,
  label,
  icon,
  tone = "default",
  children,
  className,
  ...props
}: Omit<ComponentProps<"div">, "title"> &
  VariantProps<typeof statTileVariants> & {
    eyebrow: ReactNode;
    value: ReactNode;
    label: ReactNode;
    icon?: LucideIcon;
  }) {
  return (
    <div
      data-slot="stat-tile"
      data-tone={tone}
      className={cn(statTileVariants({ tone }), className)}
      {...props}
    >
      <div className="flex items-center justify-between gap-3">
        <SectionLabel
          className={
            tone === "lime"
              ? "text-primary-foreground"
              : tone === "hero" || tone === "raised"
                ? "text-foreground"
                : undefined
          }
        >
          {eyebrow}
        </SectionLabel>
        {icon && (
          <IconBadge
            icon={icon}
            tone={tone === "hero" ? "white" : "lime"}
            className={
              tone === "lime" ? "border-primary-foreground/20 text-primary-foreground" : undefined
            }
          />
        )}
      </div>
      <div className="space-y-3">
        <div className="text-stat">{value}</div>
        <p
          className={cn(
            "text-sm [&_strong]:font-semibold",
            tone === "lime"
              ? "text-primary-foreground"
              : tone === "hero" || tone === "raised"
                ? "text-foreground"
                : "text-subtle-foreground [&_strong]:text-foreground",
          )}
        >
          {label}
        </p>
      </div>
      {children}
    </div>
  );
}
