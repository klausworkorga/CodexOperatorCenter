import * as React from "react";

import { ChevronDown } from "lucide-react";

import { cn } from "@/lib/utils";

type Option = {
  label: string;
  value: string;
};

interface SelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  options: Option[];
}

export const Select = React.forwardRef<HTMLSelectElement, SelectProps>(
  ({ className, options, ...props }, ref) => (
    <div className="relative">
      <select
        ref={ref}
        className={cn(
          "h-11 w-full appearance-none rounded-xl border border-[var(--border)] bg-[rgba(255,255,255,0.03)] px-4 pr-10 text-sm text-[var(--text)] outline-none transition focus:border-[rgba(124,242,154,0.35)]",
          className,
        )}
        {...props}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--subtle)]" />
    </div>
  ),
);

Select.displayName = "Select";
