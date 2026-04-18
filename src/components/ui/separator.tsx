import { cn } from "@/lib/utils";

export function Separator({
  className,
  vertical = false,
}: {
  className?: string;
  vertical?: boolean;
}) {
  return (
    <div
      className={cn(
        vertical
          ? "h-full w-px bg-[rgba(255,255,255,0.08)]"
          : "h-px w-full bg-[rgba(255,255,255,0.08)]",
        className,
      )}
    />
  );
}
