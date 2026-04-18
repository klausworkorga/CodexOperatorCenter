import { motion } from "framer-motion";
import { BrainCircuit, Globe, ShieldCheck, TriangleAlert, Wrench } from "lucide-react";

import { AgentAvatar } from "@/components/agent-avatar";
import { MarkdownRenderer } from "@/components/markdown-renderer";
import { TypingText } from "@/components/typing-text";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import type { SourceType } from "@/types";

export interface LiveFeedEntryData {
  id: string;
  agentId: string;
  name: string;
  model: string;
  sourceType: SourceType;
  title: string;
  text: string;
  bullets: string[];
  startedAt: number;
  finishedAt: number | null;
  kind: "result" | "tool";
  mode: "streaming" | "done" | "flagged" | "decision" | "tool";
  toolKind?: string;
}

interface LiveFeedEntryProps {
  entry: LiveFeedEntryData;
  now: number;
  expanded?: boolean;
  onOpenDetail?: (entry: LiveFeedEntryData) => void;
}

const sourceTypeVariant = {
  cloud: "blue",
  local: "success",
  mixed: "warning",
} as const;

const modeVariant = {
  streaming: "blue",
  done: "neutral",
  flagged: "danger",
  decision: "success",
  tool: "warning",
} as const;

function getBubbleTone(entry: LiveFeedEntryData) {
  if (entry.mode === "flagged") {
    return "border-[rgba(255,138,128,0.18)] bg-[rgba(255,138,128,0.08)]";
  }

  if (entry.mode === "decision") {
    return "border-[rgba(124,242,154,0.18)] bg-[rgba(124,242,154,0.08)]";
  }

  if (entry.kind === "tool") {
    return "border-[rgba(255,207,102,0.18)] bg-[rgba(255,207,102,0.08)]";
  }

  return "border-[rgba(255,255,255,0.08)] bg-[rgba(255,255,255,0.03)]";
}

function EntryIcon({ entry }: { entry: LiveFeedEntryData }) {
  if (entry.kind === "tool") {
    return entry.toolKind === "web_search" ? (
      <Globe className="h-4 w-4 text-[var(--amber)]" />
    ) : (
      <Wrench className="h-4 w-4 text-[var(--amber)]" />
    );
  }

  if (entry.mode === "flagged") {
    return <TriangleAlert className="h-4 w-4 text-[var(--red)]" />;
  }

  if (entry.mode === "decision") {
    return <ShieldCheck className="h-4 w-4 text-[var(--green)]" />;
  }

  return <BrainCircuit className="h-4 w-4 text-[var(--blue)]" />;
}

function getEntryLabel(entry: LiveFeedEntryData) {
  if (entry.kind === "tool") {
    return "Tool Call";
  }

  if (entry.mode === "decision") {
    return "Decision";
  }

  return "Result";
}

export function LiveFeedEntry({
  entry,
  now,
  expanded = false,
  onOpenDetail,
}: LiveFeedEntryProps) {
  const complete = entry.finishedAt !== null ? now >= entry.finishedAt : entry.mode !== "streaming";
  const showPulse = !complete && now >= entry.startedAt;
  const clickable = Boolean(onOpenDetail);

  return (
    <motion.article
      layout="position"
      initial={{ opacity: 0, y: 18 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{
        opacity: { duration: 0.14, ease: "easeOut" },
        y: { duration: 0.14, ease: "easeOut" },
        layout: { duration: 0.14, ease: [0.2, 0.8, 0.2, 1] },
      }}
      className={cn(
        "rounded-[28px] border border-[rgba(255,255,255,0.08)] bg-[rgba(255,255,255,0.03)] p-5 transition",
        clickable
          ? "cursor-pointer hover:border-[rgba(136,197,255,0.24)] hover:bg-[rgba(255,255,255,0.045)]"
          : null,
      )}
      onClick={clickable ? () => onOpenDetail?.(entry) : undefined}
      onKeyDown={
        clickable
          ? (event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                onOpenDetail?.(entry);
              }
            }
          : undefined
      }
      role={clickable ? "button" : undefined}
      tabIndex={clickable ? 0 : undefined}
    >
      <div className="flex items-start gap-4">
        <AgentAvatar agentId={entry.agentId} size={48} />

        <div className="min-w-0 flex-1 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-base font-semibold text-[var(--text)]">{entry.name}</p>
                <Badge variant={sourceTypeVariant[entry.sourceType]}>{entry.sourceType}</Badge>
                <Badge variant={modeVariant[entry.mode]}>
                  {entry.mode === "streaming" ? "typing" : entry.mode}
                </Badge>
              </div>
              <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-[var(--subtle)]">
                {entry.model}
              </p>
            </div>

            <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-[var(--muted)]">
              {entry.title}
            </p>
          </div>

          <div className="flex">
            <div className={cn("w-full rounded-[24px] border px-4 py-4", getBubbleTone(entry))}>
              <div className="mb-3 flex items-center gap-2 text-[var(--text)]">
                <EntryIcon entry={entry} />
                <span className="font-mono text-[11px] uppercase tracking-[0.18em] text-[var(--muted)]">
                  {getEntryLabel(entry)}
                </span>
                {showPulse ? (
                  <span className="flex items-center gap-1">
                    <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[var(--amber)]" />
                    <span
                      className="h-1.5 w-1.5 animate-pulse rounded-full bg-[var(--amber)]"
                      style={{ animationDelay: "120ms" }}
                    />
                    <span
                      className="h-1.5 w-1.5 animate-pulse rounded-full bg-[var(--amber)]"
                      style={{ animationDelay: "240ms" }}
                    />
                  </span>
                ) : null}
              </div>

              {entry.kind === "tool" ? (
                <p className="whitespace-pre-wrap text-sm leading-6 text-[var(--text)]">{entry.text}</p>
              ) : complete ? (
                <MarkdownRenderer
                  content={entry.text}
                  emptyState="Waiting for result..."
                  className={entry.mode === "flagged" ? "text-[var(--red)]" : undefined}
                />
              ) : (
                <TypingText
                  text={entry.text}
                  startedAt={entry.startedAt}
                  now={now}
                  wordDelay={18}
                  done={complete}
                  className={entry.mode === "flagged" ? "text-[var(--red)]" : undefined}
                />
              )}
            </div>
          </div>

          {expanded && entry.bullets.length > 0 ? (
            <ul className="space-y-2 text-sm leading-6 text-[var(--muted)]">
              {entry.bullets.map((bullet) => (
                <li key={bullet} className="flex gap-2">
                  <span className="mt-2 h-1.5 w-1.5 rounded-full bg-[rgba(255,255,255,0.28)]" />
                  <span>{bullet}</span>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      </div>
    </motion.article>
  );
}
