import { cn } from "@/lib/utils";

interface SliderProps {
  value: number;
  min?: number;
  max?: number;
  onValueChange?: (value: number) => void;
  className?: string;
}

export function Slider({
  value,
  min = 0,
  max = 100,
  onValueChange,
  className,
}: SliderProps) {
  return (
    <input
      type="range"
      min={min}
      max={max}
      value={value}
      onChange={(event) => onValueChange?.(Number(event.target.value))}
      className={cn(
        "h-2 w-full cursor-pointer appearance-none rounded-full bg-[rgba(255,255,255,0.08)] accent-[var(--green)]",
        className,
      )}
    />
  );
}
