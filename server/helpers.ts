import { randomUUID } from "node:crypto";

export function nowIso() {
  return new Date().toISOString();
}

export function wait(ms: number) {
  return new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });
}

export function createId(prefix: string) {
  return `${prefix}-${randomUUID()}`;
}

export function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max);
}

export function firstMeaningfulLine(text: string) {
  return (
    text
      .split("\n")
      .map((line) => line.replace(/^[-*]\s*/, "").trim())
      .find(Boolean) ?? ""
  );
}

export function compactText(text: string, maxLength = 180) {
  const normalized = text.replace(/\s+/g, " ").trim();
  if (!normalized) {
    return "";
  }

  if (normalized.length <= maxLength) {
    return normalized;
  }

  const sliced = normalized.slice(0, maxLength);
  const lastSpace = sliced.lastIndexOf(" ");
  if (lastSpace >= Math.floor(maxLength * 0.65)) {
    return `${sliced.slice(0, lastSpace).trim()}...`;
  }

  return `${sliced.trim()}...`;
}

export function extractRecommendation(text: string) {
  const match = text.match(/recommendation\s*:\s*(.+)/i);
  if (match?.[1]) {
    return compactText(match[1], 260);
  }

  const paragraph = text
    .split(/\n\s*\n/)
    .map((part) => part.trim())
    .find(Boolean);

  return compactText(paragraph ?? firstMeaningfulLine(text), 260);
}

export function collectSseData(chunk: string) {
  return chunk
    .split("\n")
    .map((line) => line.trimEnd())
    .filter((line) => line.startsWith("data:"))
    .map((line) => line.slice(5).trimStart())
    .join("\n");
}

export function parseJson<T>(value: string): T {
  return JSON.parse(value) as T;
}

export function readJsonObject(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

export function readObjectArray(value: unknown) {
  return Array.isArray(value)
    ? value
        .map((item) => readJsonObject(item))
        .filter((item): item is Record<string, unknown> => Boolean(item))
    : [];
}

export function readStringArray(value: unknown) {
  return Array.isArray(value)
    ? value
        .filter((item): item is string => typeof item === "string")
        .map((item) => item.trim())
        .filter(Boolean)
    : [];
}
