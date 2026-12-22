import type { ComponentProps } from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const avatarVariants = cva(
  "inline-flex shrink-0 items-center justify-center rounded-full font-medium ring-2 ring-card select-none",
  {
    variants: {
      tone: {
        lime: "bg-primary/12 text-primary",
        teal: "bg-collection-teal/12 text-collection-teal",
        blue: "bg-collection-blue/12 text-collection-blue",
        violet: "bg-collection-violet/12 text-collection-violet",
        pink: "bg-collection-pink/12 text-collection-pink",
        amber: "bg-collection-amber/12 text-collection-amber",
        neutral: "bg-raised-strong text-foreground",
      },
      size: { sm: "size-7 text-[10px]", default: "size-10 text-xs", lg: "size-12 text-sm" },
    },
    defaultVariants: { tone: "lime", size: "default" },
  },
);

/** Initials avatar, or a picture when `src` is given. Supply a real name; optional initials override the derived pair. */
export function Avatar({
  name,
  initials,
  src,
  tone,
  size,
  className,
  ...props
}: ComponentProps<"span"> &
  VariantProps<typeof avatarVariants> & { name: string; initials?: string; src?: string | null }) {
  const words = name.match(/[\p{L}\p{N}][^\s]*/gu) ?? [];
  const letters = initials ?? [words[0]?.[0], words.length > 1 ? words.at(-1)?.[0] : ""].join("");

  return (
    <span
      role="img"
      aria-label={name}
      data-slot="avatar"
      className={cn(avatarVariants({ tone, size }), className)}
      {...props}
    >
      {src ? (
        <img src={src} alt="" className="size-full rounded-full object-cover" />
      ) : (
        letters.toLocaleUpperCase()
      )}
    </span>
  );
}

/** Overlapping avatar row. Give each child Avatar its own accessible name. */
export function AvatarStack({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="avatar-stack"
      className={cn("flex items-center -space-x-2", className)}
      {...props}
    />
  );
}
