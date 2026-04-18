const ANSI_PATTERN = /\u001b\[[0-9;]*m/g;
const DECISION_LABEL_PATTERN = /(\*\*)?(Recommendation|Risks?|Verify first)(\*\*)?:\s*/gi;
const BULLET_PATTERN = /^([-*+]|\d+\.)\s+/;

export function prepareMarkdownForDisplay(input: string): string {
  const normalized = input.replace(ANSI_PATTERN, "").replace(/\r/g, "").trim();

  if (!normalized) {
    return "";
  }

  return transformOutsideCodeFences(normalized, (segment) => {
    const expanded = expandCompactDecisionSections(segment);
    const deduped = collapseDuplicateSections(expanded);
    return deduped.replace(/\n{3,}/g, "\n\n").trim();
  });
}

function transformOutsideCodeFences(
  input: string,
  transformer: (segment: string) => string,
): string {
  const lines = input.split("\n");
  const output: string[] = [];
  const buffer: string[] = [];
  let insideFence = false;

  function flushBuffer() {
    if (buffer.length === 0) {
      return;
    }

    const transformed = transformer(buffer.join("\n")).trim();
    if (transformed) {
      output.push(transformed);
    }
    buffer.length = 0;
  }

  for (const line of lines) {
    if (line.trim().startsWith("```")) {
      flushBuffer();
      output.push(line);
      insideFence = !insideFence;
      continue;
    }

    if (insideFence) {
      output.push(line);
      continue;
    }

    buffer.push(line);
  }

  flushBuffer();
  return output.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

function expandCompactDecisionSections(input: string): string {
  const matches = [...input.matchAll(DECISION_LABEL_PATTERN)];
  if (matches.length === 0) {
    return input.trim();
  }

  const expanded: string[] = [];
  let cursor = 0;

  for (let index = 0; index < matches.length; index += 1) {
    const match = matches[index];
    const labelIndex = match.index ?? 0;
    const label = canonicalizeDecisionLabel(match[2] ?? "");

    if (!label) {
      continue;
    }

    if (labelIndex > cursor) {
      const prefix = input.slice(cursor, labelIndex).trim();
      if (prefix) {
        expanded.push(prefix);
      }
    }

    const contentStart = labelIndex + match[0].length;
    const contentEnd = matches[index + 1]?.index ?? input.length;
    const content = input.slice(contentStart, contentEnd).trim();

    if (content) {
      expanded.push(`## ${label}\n${content}`);
    } else {
      expanded.push(`## ${label}`);
    }

    cursor = contentEnd;
  }

  if (cursor < input.length) {
    const suffix = input.slice(cursor).trim();
    if (suffix) {
      expanded.push(suffix);
    }
  }

  return expanded.join("\n\n").trim();
}

function collapseDuplicateSections(input: string): string {
  const sections = splitSections(input);
  const seen = new Set<string>();
  const deduped: string[] = [];

  for (const section of sections) {
    const key = normalizeSectionKey(section);
    if (!key || seen.has(key)) {
      continue;
    }

    seen.add(key);
    deduped.push(section.trim());
  }

  return deduped.join("\n\n").trim();
}

function splitSections(input: string): string[] {
  const lines = input.split("\n");
  const sections: string[] = [];
  let current: string[] = [];
  let insideFence = false;

  function pushCurrent() {
    const value = current.join("\n").trim();
    if (value) {
      sections.push(value);
    }
    current = [];
  }

  for (const rawLine of lines) {
    const line = rawLine.trimEnd();
    const trimmed = line.trim();

    if (trimmed.startsWith("```")) {
      current.push(line);
      insideFence = !insideFence;
      continue;
    }

    if (insideFence) {
      current.push(line);
      continue;
    }

    if (!trimmed) {
      pushCurrent();
      continue;
    }

    if (shouldStartNewSection(current, trimmed)) {
      pushCurrent();
    }

    current.push(line);
  }

  pushCurrent();
  return sections;
}

function shouldStartNewSection(current: string[], nextLine: string): boolean {
  if (current.length === 0) {
    return false;
  }

  if (/^#{1,6}\s/.test(nextLine)) {
    return true;
  }

  const previousLine = current.at(-1)?.trim() ?? "";
  return !BULLET_PATTERN.test(nextLine) && BULLET_PATTERN.test(previousLine);
}

function normalizeSectionKey(input: string): string {
  return input
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/\*\*/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function canonicalizeDecisionLabel(input: string): string | null {
  if (/^recommendation$/i.test(input)) {
    return "Recommendation";
  }

  if (/^risks?$/i.test(input)) {
    return "Risks";
  }

  if (/^verify first$/i.test(input)) {
    return "Verify First";
  }

  return null;
}
