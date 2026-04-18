import * as React from "react";

import { cn } from "@/lib/utils";

export const Input = React.forwardRef<
  HTMLInputElement,
  React.InputHTMLAttributes<HTMLInputElement>
>(({ className, ...props }, ref) => (
  <input
    ref={ref}
    className={cn(
      "h-11 w-full rounded-xl border border-[var(--border)] bg-[rgba(255,255,255,0.03)] px-4 text-sm text-[var(--text)] outline-none transition placeholder:text-[var(--subtle)] focus:border-[rgba(124,242,154,0.35)]",
      className,
    )}
    {...props}
  />
));

Input.displayName = "Input";
