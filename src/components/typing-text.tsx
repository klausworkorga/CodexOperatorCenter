import { cn } from "@/lib/utils";
import { useTypingText } from "@/hooks/use-typing-text";

interface TypingTextProps {
  text: string;
  startedAt: number | null;
  now: number;
  wordDelay: number;
  done: boolean;
  className?: string;
}

export function TypingText({
  text,
  startedAt,
  now,
  wordDelay,
  done,
  className,
}: TypingTextProps) {
  const typed = useTypingText(text, startedAt, now, wordDelay, done);

  return (
    <div className={cn("whitespace-pre-wrap text-sm leading-6 text-[var(--text)]", className)}>
      {typed.text}
      {!typed.complete ? (
        <span className="ml-0.5 inline-block h-4 w-2 animate-pulse bg-[var(--green)] align-middle" />
      ) : null}
    </div>
  );
}
