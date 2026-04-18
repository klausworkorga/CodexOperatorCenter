import * as React from "react";

import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-medium uppercase tracking-[0.18em] transition-[background-color,border-color,color] duration-200 ease-out",
  {
    variants: {
      variant: {
        neutral:
          "border-[rgba(255,255,255,0.08)] bg-[rgba(255,255,255,0.04)] text-[var(--muted)]",
        success:
          "border-[rgba(124,242,154,0.18)] bg-[rgba(124,242,154,0.1)] text-[var(--green)]",
        warning:
          "border-[rgba(255,207,102,0.18)] bg-[rgba(255,207,102,0.1)] text-[var(--amber)]",
        danger:
          "border-[rgba(255,138,128,0.18)] bg-[rgba(255,138,128,0.1)] text-[var(--red)]",
        blue: "border-[rgba(136,197,255,0.18)] bg-[rgba(136,197,255,0.1)] text-[var(--blue)]",
      },
    },
    defaultVariants: {
      variant: "neutral",
    },
  },
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return <div className={cn(badgeVariants({ variant }), className)} {...props} />;
}
