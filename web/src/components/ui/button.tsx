import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";
import { Slot } from "radix-ui";

const buttonVariants = cva(
  "inline-flex min-w-11 shrink-0 items-center justify-center gap-2 rounded-full text-sm font-semibold whitespace-nowrap transition-[background,color,box-shadow,transform] duration-200 ease-out active:scale-[0.98] outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-destructive/20 md:min-w-0 dark:aria-invalid:ring-destructive/40 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground hover:bg-primary/90",
        destructive:
          "bg-destructive/12 text-destructive hover:bg-destructive/20 focus-visible:ring-destructive/40",
        outline:
          "border border-transparent bg-raised text-subtle-foreground hover:bg-raised-strong hover:text-foreground",
        secondary: "bg-secondary text-secondary-foreground hover:bg-raised-strong",
        ghost: "hover:bg-accent hover:text-accent-foreground",
        soft: "bg-primary-soft text-primary hover:bg-primary/20",
        link: "text-primary underline-offset-4 hover:underline",
      },
      layout: {
        default: "",
        full: "w-full",
        row: "w-full justify-between",
      },
      size: {
        default: "h-11 px-5 md:h-10",
        xs: "h-11 gap-1 rounded-full px-3 md:h-8 text-xs has-[>svg]:px-1.5 [&_svg:not([class*='size-'])]:size-3",
        sm: "h-11 gap-1.5 rounded-full px-4 md:h-9 has-[>svg]:px-2.5",
        lg: "h-12 rounded-full px-6 has-[>svg]:px-4",
        icon: "size-11 rounded-full md:size-10",
        "icon-xs": "size-11 rounded-full md:size-8 [&_svg:not([class*='size-'])]:size-3",
        "icon-sm": "size-11 rounded-full md:size-9",
        "icon-lg": "size-12 rounded-full",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

function Button({
  className,
  variant = "default",
  size = "default",
  layout = "default",
  asChild = false,
  ...props
}: React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean;
  }) {
  const Comp = asChild ? Slot.Root : "button";

  return (
    <Comp
      data-slot="button"
      data-variant={variant}
      data-size={size}
      className={cn(buttonVariants({ variant, size, layout, className }))}
      {...props}
    />
  );
}

export { Button, buttonVariants };
