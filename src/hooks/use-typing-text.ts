import { useMemo } from "react";

export function useTypingText(
  text: string,
  startedAt: number | null,
  now: number,
  wordDelay: number,
  done: boolean,
) {
  return useMemo(() => {
    if (!startedAt) {
      return {
        text: "",
        complete: false,
      };
    }

    if (done) {
      return {
        text,
        complete: true,
      };
    }

    const charDelay = Math.max(14, Math.round(wordDelay / 5.2));
    const visibleCount = Math.max(
      0,
      Math.min(text.length, Math.floor((now - startedAt) / charDelay)),
    );

    return {
      text: text.slice(0, visibleCount),
      complete: visibleCount >= text.length,
    };
  }, [done, now, startedAt, text, wordDelay]);
}
