import type { ReactNode } from "react";
import { Fragment } from "react";

import { cn } from "@/lib/utils";
import { prepareMarkdownForDisplay } from "@/lib/display-markdown";

interface MarkdownRendererProps {
  content: string;
  emptyState?: string;
  className?: string;
}

type MarkdownBlock =
  | { type: "heading"; depth: number; text: string }
  | { type: "paragraph"; text: string }
  | { type: "unordered-list"; items: string[] }
  | { type: "ordered-list"; items: string[] }
  | { type: "blockquote"; lines: string[] }
  | { type: "code"; language: string; code: string }
  | { type: "rule" };

export function MarkdownRenderer({
  content,
  emptyState = "Waiting for output...",
  className,
}: MarkdownRendererProps) {
  const prepared = prepareMarkdownForDisplay(content);

  if (!prepared) {
    return <p className={cn("text-sm leading-6 text-[var(--muted)]", className)}>{emptyState}</p>;
  }

  const blocks = parseMarkdown(prepared);

  return (
    <div className={cn("space-y-4 text-sm leading-6 text-[var(--text)]", className)}>
      {blocks.map((block, index) => renderBlock(block, index))}
    </div>
  );
}

function parseMarkdown(input: string): MarkdownBlock[] {
  const lines = input.replace(/\r/g, "").split("\n");
  const blocks: MarkdownBlock[] = [];
  let index = 0;

  while (index < lines.length) {
    const line = lines[index] ?? "";
    const trimmed = line.trim();

    if (!trimmed) {
      index += 1;
      continue;
    }

    const codeFenceMatch = trimmed.match(/^```([\w-]+)?\s*$/);
    if (codeFenceMatch) {
      const language = codeFenceMatch[1] ?? "";
      index += 1;
      const codeLines: string[] = [];

      while (index < lines.length && !(lines[index] ?? "").trim().startsWith("```")) {
        codeLines.push(lines[index] ?? "");
        index += 1;
      }

      if (index < lines.length) {
        index += 1;
      }

      blocks.push({
        type: "code",
        language,
        code: codeLines.join("\n"),
      });
      continue;
    }

    const headingMatch = trimmed.match(/^(#{1,6})\s+(.*)$/);
    if (headingMatch) {
      blocks.push({
        type: "heading",
        depth: headingMatch[1].length,
        text: headingMatch[2].trim(),
      });
      index += 1;
      continue;
    }

    if (/^([-*_])(?:\s*\1){2,}$/.test(trimmed)) {
      blocks.push({ type: "rule" });
      index += 1;
      continue;
    }

    if (/^>\s?/.test(trimmed)) {
      const quoteLines: string[] = [];
      while (index < lines.length) {
        const quoteLine = (lines[index] ?? "").trim();
        if (!quoteLine || !/^>\s?/.test(quoteLine)) {
          break;
        }
        quoteLines.push(quoteLine.replace(/^>\s?/, ""));
        index += 1;
      }
      blocks.push({ type: "blockquote", lines: quoteLines });
      continue;
    }

    if (/^[-*+]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (index < lines.length) {
        const itemLine = (lines[index] ?? "").trim();
        if (!/^[-*+]\s+/.test(itemLine)) {
          break;
        }
        items.push(itemLine.replace(/^[-*+]\s+/, "").trim());
        index += 1;
      }
      blocks.push({ type: "unordered-list", items });
      continue;
    }

    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (index < lines.length) {
        const itemLine = (lines[index] ?? "").trim();
        if (!/^\d+\.\s+/.test(itemLine)) {
          break;
        }
        items.push(itemLine.replace(/^\d+\.\s+/, "").trim());
        index += 1;
      }
      blocks.push({ type: "ordered-list", items });
      continue;
    }

    const paragraphLines: string[] = [];
    while (index < lines.length) {
      const paragraphLine = lines[index] ?? "";
      const paragraphTrimmed = paragraphLine.trim();
      if (!paragraphTrimmed) {
        break;
      }
      if (
        /^(#{1,6})\s+/.test(paragraphTrimmed) ||
        /^```/.test(paragraphTrimmed) ||
        /^>\s?/.test(paragraphTrimmed) ||
        /^[-*+]\s+/.test(paragraphTrimmed) ||
        /^\d+\.\s+/.test(paragraphTrimmed) ||
        /^([-*_])(?:\s*\1){2,}$/.test(paragraphTrimmed)
      ) {
        break;
      }
      paragraphLines.push(paragraphTrimmed);
      index += 1;
    }

    blocks.push({
      type: "paragraph",
      text: paragraphLines.join(" "),
    });
  }

  return blocks;
}

function renderBlock(block: MarkdownBlock, index: number) {
  switch (block.type) {
    case "heading":
      if (block.depth === 1) {
        return (
          <h1 key={index} className="text-xl font-semibold text-white">
            {renderInline(block.text, `heading-${index}`)}
          </h1>
        );
      }
      if (block.depth === 2) {
        return (
          <h2 key={index} className="text-base font-semibold uppercase tracking-[0.16em] text-[var(--blue)]">
            {renderInline(block.text, `heading-${index}`)}
          </h2>
        );
      }
      return (
        <h3 key={index} className="text-sm font-semibold text-white">
          {renderInline(block.text, `heading-${index}`)}
        </h3>
      );
    case "paragraph":
      return (
        <p key={index} className="whitespace-pre-wrap">
          {renderInline(block.text, `paragraph-${index}`)}
        </p>
      );
    case "unordered-list":
      return (
        <ul key={index} className="space-y-2">
          {block.items.map((item, itemIndex) => (
            <li key={`${index}-${itemIndex}`} className="flex gap-2">
              <span className="mt-2 h-1.5 w-1.5 rounded-full bg-[rgba(255,255,255,0.28)]" />
              <span>{renderInline(item, `ul-${index}-${itemIndex}`)}</span>
            </li>
          ))}
        </ul>
      );
    case "ordered-list":
      return (
        <ol key={index} className="space-y-2">
          {block.items.map((item, itemIndex) => (
            <li key={`${index}-${itemIndex}`} className="flex gap-3">
              <span className="font-mono text-[var(--subtle)]">{itemIndex + 1}.</span>
              <span>{renderInline(item, `ol-${index}-${itemIndex}`)}</span>
            </li>
          ))}
        </ol>
      );
    case "blockquote":
      return (
        <blockquote
          key={index}
          className="rounded-[20px] border border-[rgba(255,255,255,0.06)] bg-[rgba(255,255,255,0.03)] px-4 py-3 text-[var(--muted)]"
        >
          {block.lines.map((line, lineIndex) => (
            <p key={`${index}-${lineIndex}`}>{renderInline(line, `quote-${index}-${lineIndex}`)}</p>
          ))}
        </blockquote>
      );
    case "code":
      return (
        <pre
          key={index}
          className="overflow-auto rounded-[20px] border border-[rgba(255,255,255,0.06)] bg-[rgba(7,10,15,0.72)] p-4 font-mono text-[12px] leading-6 text-[var(--muted)]"
        >
          {block.language ? (
            <div className="mb-3 font-mono text-[11px] uppercase tracking-[0.18em] text-[var(--subtle)]">
              {block.language}
            </div>
          ) : null}
          <code>{block.code}</code>
        </pre>
      );
    case "rule":
      return <hr key={index} className="border-[rgba(255,255,255,0.08)]" />;
    default:
      return null;
  }
}

function renderInline(text: string, keyPrefix: string): ReactNode[] {
  const parts: ReactNode[] = [];
  const pattern =
    /\[([^\]]+)\]\(([^)]+)\)|`([^`]+)`|\*\*([^*]+)\*\*|__([^_]+)__|\*([^*]+)\*|_([^_]+)_/g;
  let cursor = 0;
  let match: RegExpExecArray | null = null;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > cursor) {
      parts.push(text.slice(cursor, match.index));
    }

    if (match[1] && match[2]) {
      parts.push(
        <a
          href={match[2]}
          key={`${keyPrefix}-${match.index}`}
          rel="noreferrer"
          target="_blank"
          className="text-[var(--blue)] underline decoration-[rgba(136,197,255,0.4)] underline-offset-4"
        >
          {match[1]}
        </a>,
      );
    } else if (match[3]) {
      parts.push(
        <code
          key={`${keyPrefix}-${match.index}`}
          className="rounded-md border border-[rgba(255,255,255,0.08)] bg-[rgba(255,255,255,0.04)] px-1.5 py-0.5 font-mono text-[12px]"
        >
          {match[3]}
        </code>,
      );
    } else if (match[4] || match[5]) {
      parts.push(
        <strong key={`${keyPrefix}-${match.index}`} className="font-semibold text-white">
          {match[4] ?? match[5]}
        </strong>,
      );
    } else if (match[6] || match[7]) {
      parts.push(
        <em key={`${keyPrefix}-${match.index}`} className="italic text-[var(--text)]">
          {match[6] ?? match[7]}
        </em>,
      );
    }

    cursor = match.index + match[0].length;
  }

  if (cursor < text.length) {
    parts.push(text.slice(cursor));
  }

  return parts.map((part, index) => {
    if (typeof part === "string") {
      return <Fragment key={`${keyPrefix}-text-${index}`}>{part}</Fragment>;
    }
    return part;
  });
}
