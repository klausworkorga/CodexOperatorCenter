import * as React from "react";

import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 rounded-xl border text-sm font-medium transition duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[rgba(124,242,154,0.35)] disabled:pointer-events-none disabled:opacity-50",
  {
    variants: {
      variant: {
        default:
          "border-[rgba(124,242,154,0.18)] bg-[rgba(124,242,154,0.13)] text-white hover:border-[rgba(124,242,154,0.3)] hover:bg-[rgba(124,242,154,0.18)]",
        outline:
          "border-[var(--border)] bg-[rgba(255,255,255,0.02)] text-[var(--text)] hover:border-[var(--border-strong)] hover:bg-[rgba(255,255,255,0.05)]",
        ghost:
          "border-transparent bg-transparent text-[var(--muted)] hover:bg-[rgba(255,255,255,0.04)] hover:text-[var(--text)]",
        destructive:
          "border-[rgba(255,138,128,0.2)] bg-[rgba(255,138,128,0.12)] text-white hover:border-[rgba(255,138,128,0.32)] hover:bg-[rgba(255,138,128,0.2)]",
        subtle:
          "border-[rgba(255,255,255,0.06)] bg-[rgba(255,255,255,0.04)] text-[var(--text)] hover:bg-[rgba(255,255,255,0.08)]",
      },
      size: {
        default: "h-10 px-4",
        sm: "h-8 px-3 text-xs",
        lg: "h-11 px-5",
        icon: "h-10 w-10 p-0",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, ...props }, ref) => (
    <button
      ref={ref}
      className={cn(buttonVariants({ variant, size }), className)}
      {...props}
    />
  ),
);

Button.displayName = "Button";
