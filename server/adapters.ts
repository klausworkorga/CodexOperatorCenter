import type {
  LaneExecutionContext,
  LaneExecutionResult,
  LaneTemplateConfig,
  ProviderConfig,
  ToolCallEvent,
} from "./types.ts";
import {
  collectSseData,
  compactText,
  firstMeaningfulLine,
  parseJson,
  readJsonObject,
  readObjectArray,
  readStringArray,
} from "./helpers.ts";

type StreamEvent =
  | { kind: "delta"; delta: string }
  | { kind: "final_text"; text: string }
  | { kind: "tool"; tool: ToolCallEvent };

interface ProviderFailure {
  summary: string;
  detail: string;
}

const ANTHROPIC_MODEL_MAX_OUTPUT_TOKENS = 128_000;

export async function runLiveLane(
  lane: LaneTemplateConfig,
  provider: ProviderConfig,
  context: LaneExecutionContext,
): Promise<LaneExecutionResult> {
  const apiKey = provider.apiKeyEnv ? process.env[provider.apiKeyEnv]?.trim() : undefined;
  if (provider.apiKeyEnv && !apiKey) {
    return emitFallback(
      lane,
      {
        summary: `Missing ${provider.apiKeyEnv}`,
        detail: `Set ${provider.apiKeyEnv} to call ${provider.label}.`,
      },
      context,
    );
  }

  switch (provider.type) {
    case "openai":
      return runOpenAiLane(lane, provider, context, apiKey);
    case "anthropic":
      return runAnthropicLane(lane, provider, context, apiKey);
    case "ollama":
      return runOllamaLane(lane, provider, context, apiKey);
  }
}

export async function runDemoLane(
  lane: LaneTemplateConfig,
  context: LaneExecutionContext,
): Promise<LaneExecutionResult> {
  const chunks = buildDemoOutput(lane, context.prompt).split(/(\s+)/).filter(Boolean);
  let transcript = "";

  for (const chunk of chunks) {
    if (context.signal.aborted) {
      return {
        transcript,
        summary: compactText(firstMeaningfulLine(transcript) || `${lane.shortLabel} cancelled.`),
        status: "cancelled",
      };
    }

    if (chunk.trim().startsWith("tool:")) {
      const label = chunk.trim().slice(5).replace(/_/g, " ");
      await context.onToolCall({
        label,
        kind: label.includes("web search") ? "web_search" : "tool",
        status: "info",
        detail: "Demo tool activity",
      });
    } else {
      transcript += chunk;
      await context.onDelta(chunk);
    }

    await new Promise((resolve) => setTimeout(resolve, 18));
  }

  return {
    transcript,
    summary: compactText(firstMeaningfulLine(transcript) || `${lane.shortLabel} completed.`),
    status: "complete",
  };
}

function buildReasoningPrompt(prompt: string, role: string) {
  return [
    role ? `Assigned role: ${role}.` : "",
    "Answer the user's actual request directly.",
    "Do not add capability disclaimers or meta commentary.",
    "Use concise markdown with these headings exactly: Recommendation, Risks, Verify First.",
    "",
    "User prompt:",
    prompt,
  ]
    .filter(Boolean)
    .join("\n");
}

function buildSystemPrompt(lane: LaneTemplateConfig) {
  const lines = [lane.systemPrompt.trim()];
  if (lane.webSearch?.enabled) {
    lines.push(
      "Web search is enabled for this lane. Use it when recency, external facts, or source-sensitive claims matter.",
    );
    if (lane.webSearch.allowedDomains?.length) {
      lines.push(`Stay within these domains when searching: ${lane.webSearch.allowedDomains.join(", ")}.`);
    }
  }

  return lines.filter(Boolean).join("\n\n");
}

async function runOpenAiLane(
  lane: LaneTemplateConfig,
  provider: ProviderConfig,
  context: LaneExecutionContext,
  apiKey?: string,
): Promise<LaneExecutionResult> {
  try {
    const buildPayload = (omitSamplingControls = false) => ({
      model: lane.model,
      input: [
        {
          role: "developer",
          content: [{ type: "input_text", text: buildSystemPrompt(lane) }],
        },
        {
          role: "user",
          content: [{ type: "input_text", text: buildReasoningPrompt(context.prompt, context.role) }],
        },
      ],
      ...(typeof lane.maxOutputTokens === "number" ? { max_output_tokens: lane.maxOutputTokens } : {}),
      ...(!omitSamplingControls && typeof lane.temperature === "number"
        ? { temperature: lane.temperature }
        : {}),
      ...(!omitSamplingControls && typeof lane.topP === "number" ? { top_p: lane.topP } : {}),
      ...(lane.webSearch?.enabled
        ? {
            tools: [
              {
                type: "web_search",
                ...(lane.webSearch.allowedDomains?.length
                  ? {
                      filters: {
                        allowed_domains: lane.webSearch.allowedDomains,
                      },
                    }
                  : {}),
                ...(typeof lane.webSearch.liveAccess === "boolean"
                  ? { external_web_access: lane.webSearch.liveAccess }
                  : {}),
              },
            ],
            tool_choice: "auto",
            include: ["web_search_call.action.sources"],
          }
        : {}),
      stream: true,
    });

    const makeRequest = (payload: ReturnType<typeof buildPayload>) =>
      fetch(joinUrl(provider.baseUrl, "responses"), {
        method: "POST",
        signal: context.signal,
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify(payload),
      });

    let response = await makeRequest(buildPayload());
    if (!response.ok) {
      const retryBody = await response.text().catch(() => "");
      if (shouldRetryOpenAiWithoutSamplingControls(retryBody)) {
        response = await makeRequest(buildPayload(true));
      } else {
        return emitFallback(
          lane,
          classifyFailure(provider, compactText(retryBody || response.statusText, 260)),
          context,
        );
      }
    }

    if (!response.ok || !response.body) {
      return emitFallback(lane, await describeFailure(response, provider), context);
    }

    return streamSseResponse(response, parseOpenAiEvent, lane, context);
  } catch (error) {
    return emitFallback(lane, describeRequestError(error, provider), context);
  }
}

async function runAnthropicLane(
  lane: LaneTemplateConfig,
  provider: ProviderConfig,
  context: LaneExecutionContext,
  apiKey?: string,
): Promise<LaneExecutionResult> {
  try {
    const response = await fetch(joinUrl(provider.baseUrl, "messages"), {
      method: "POST",
      signal: context.signal,
      headers: {
        "content-type": "application/json",
        "x-api-key": apiKey ?? "",
        "anthropic-version": provider.apiVersion ?? "2023-06-01",
      },
      body: JSON.stringify({
        model: lane.model,
        system: buildSystemPrompt(lane),
        max_tokens: lane.maxOutputTokens ?? ANTHROPIC_MODEL_MAX_OUTPUT_TOKENS,
        ...(typeof lane.temperature === "number" ? { temperature: lane.temperature } : {}),
        ...(typeof lane.topP === "number" ? { top_p: lane.topP } : {}),
        stream: true,
        messages: [
          {
            role: "user",
            content: buildReasoningPrompt(context.prompt, context.role),
          },
        ],
      }),
    });

    if (!response.ok || !response.body) {
      return emitFallback(lane, await describeFailure(response, provider), context);
    }

    return streamSseResponse(response, parseAnthropicEvent, lane, context);
  } catch (error) {
    return emitFallback(lane, describeRequestError(error, provider), context);
  }
}

async function runOllamaLane(
  lane: LaneTemplateConfig,
  provider: ProviderConfig,
  context: LaneExecutionContext,
  apiKey?: string,
): Promise<LaneExecutionResult> {
  try {
    const response = await fetch(joinUrl(provider.baseUrl, "chat"), {
      method: "POST",
      signal: context.signal,
      headers: {
        "content-type": "application/json",
        ...(apiKey ? { authorization: `Bearer ${apiKey}` } : {}),
      },
      body: JSON.stringify({
        model: lane.model,
        messages: [
          { role: "system", content: buildSystemPrompt(lane) },
          { role: "user", content: buildReasoningPrompt(context.prompt, context.role) },
        ],
        stream: true,
        ...(typeof lane.temperature === "number" || typeof lane.topP === "number"
          ? {
              options: {
                ...(typeof lane.temperature === "number" ? { temperature: lane.temperature } : {}),
                ...(typeof lane.topP === "number" ? { top_p: lane.topP } : {}),
              },
            }
          : {}),
      }),
    });

    if (!response.ok || !response.body) {
      return emitFallback(lane, await describeFailure(response, provider), context);
    }

    return streamNdjsonResponse(response, lane, context);
  } catch (error) {
    return emitFallback(lane, describeRequestError(error, provider), context);
  }
}

async function streamSseResponse(
  response: Response,
  parseEvent: (data: string) => StreamEvent[],
  lane: LaneTemplateConfig,
  context: LaneExecutionContext,
): Promise<LaneExecutionResult> {
  const reader = response.body!.getReader();
  const decoder = new TextDecoder();
  let buffered = "";
  let transcript = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }

    buffered += decoder.decode(value, { stream: true });
    const chunks = buffered.split("\n\n");
    buffered = chunks.pop() ?? "";

    for (const chunk of chunks) {
      const data = collectSseData(chunk);
      if (!data || data === "[DONE]") {
        continue;
      }

      for (const event of parseEvent(data)) {
        if (event.kind === "delta") {
          transcript += event.delta;
          await context.onDelta(event.delta);
        } else if (event.kind === "final_text") {
          if (!transcript.trim()) {
            transcript = event.text;
            await context.onDelta(event.text);
          }
        } else {
          await context.onToolCall(event.tool);
        }
      }
    }
  }

  if (buffered.trim()) {
    const data = collectSseData(buffered);
    if (data && data !== "[DONE]") {
      for (const event of parseEvent(data)) {
        if (event.kind === "delta") {
          transcript += event.delta;
          await context.onDelta(event.delta);
        } else if (event.kind === "final_text") {
          if (!transcript.trim()) {
            transcript = event.text;
            await context.onDelta(event.text);
          }
        } else {
          await context.onToolCall(event.tool);
        }
      }
    }
  }

  return {
    transcript,
    summary: compactText(firstMeaningfulLine(transcript) || `${lane.shortLabel} completed.`),
    status: "complete",
  };
}

async function streamNdjsonResponse(
  response: Response,
  lane: LaneTemplateConfig,
  context: LaneExecutionContext,
): Promise<LaneExecutionResult> {
  const reader = response.body!.getReader();
  const decoder = new TextDecoder();
  let buffered = "";
  let transcript = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }

    buffered += decoder.decode(value, { stream: true });
    const lines = buffered.split("\n");
    buffered = lines.pop() ?? "";

    for (const line of lines) {
      if (!line.trim()) {
        continue;
      }

      const payload = parseJson<Record<string, unknown>>(line);
      const message = readJsonObject(payload.message);
      const fragment = typeof message?.content === "string" ? message.content : "";
      const toolCalls = readObjectArray(message?.tool_calls);

      if (fragment) {
        transcript += fragment;
        await context.onDelta(fragment);
      }

      for (const toolCall of toolCalls) {
        const name =
          (typeof toolCall.function === "object" &&
          toolCall.function &&
          typeof (toolCall.function as Record<string, unknown>).name === "string"
            ? ((toolCall.function as Record<string, unknown>).name as string)
            : typeof toolCall.name === "string"
              ? toolCall.name
              : "ollama tool").trim();

        await context.onToolCall({
          label: name,
          kind: "tool",
          status: "info",
          detail: "Ollama tool call",
        });
      }
    }
  }

  if (buffered.trim()) {
    const payload = parseJson<Record<string, unknown>>(buffered);
    const message = readJsonObject(payload.message);
    const fragment = typeof message?.content === "string" ? message.content : "";
    if (fragment) {
      transcript += fragment;
      await context.onDelta(fragment);
    }
  }

  return {
    transcript,
    summary: compactText(firstMeaningfulLine(transcript) || `${lane.shortLabel} completed.`),
    status: "complete",
  };
}

function parseOpenAiEvent(data: string): StreamEvent[] {
  const payload = parseJson<Record<string, unknown>>(data);
  const type = typeof payload.type === "string" ? payload.type : "";
  const events: StreamEvent[] = [];

  if (type === "response.output_text.delta" && typeof payload.delta === "string") {
    return [{ kind: "delta", delta: payload.delta }];
  }

  if (type === "response.output_text.done" && typeof payload.text === "string") {
    return [{ kind: "final_text", text: payload.text }];
  }

  if (type === "response.output_item.added" || type === "response.output_item.done") {
    const item = readJsonObject(payload.item);
    if (item) {
      const itemType = typeof item.type === "string" ? item.type : "";
      if (itemType === "message") {
        const text = extractOpenAiMessageText(item);
        if (text) {
          events.push({ kind: "final_text", text });
        }
      }
      if (itemType === "web_search_call" || itemType === "function_call" || itemType.endsWith("_call")) {
        const started = type === "response.output_item.added";
        const label = summarizeOpenAiToolLabel(itemType, item);
        events.push({
          kind: "tool",
          tool: {
            label,
            kind: itemType === "web_search_call" ? "web_search" : "tool",
            status: started ? "started" : "completed",
            detail: summarizeOpenAiToolDetail(item),
          },
        });
      }
    }
  }

  if (type === "response.completed") {
    const responseObject = readJsonObject(payload.response);
    const text = extractOpenAiResponseText(responseObject ?? undefined);
    if (text) {
      events.push({ kind: "final_text", text });
    }
  }

  const match = type.match(/^response\.([a-z_]+_call)\.(.+)$/);
  if (match) {
    const [, callType, phase] = match;
    events.push({
      kind: "tool",
      tool: {
        label: callType === "web_search_call" ? "Web search" : callType.replace(/_/g, " "),
        kind: callType === "web_search_call" ? "web_search" : "tool",
        status:
          phase === "completed"
            ? "completed"
            : phase === "in_progress" || phase === "searching"
              ? "started"
              : "info",
        detail: summarizeOpenAiPhaseDetail(payload),
      },
    });
  }

  return dedupeEvents(events);
}

function parseAnthropicEvent(data: string): StreamEvent[] {
  const payload = parseJson<Record<string, unknown>>(data);
  const type = typeof payload.type === "string" ? payload.type : "";

  if (type === "content_block_delta") {
    const delta = readJsonObject(payload.delta);
    if (delta?.type === "text_delta" && typeof delta.text === "string") {
      return [{ kind: "delta", delta: delta.text }];
    }
  }

  if (type === "content_block_start") {
    const block = readJsonObject(payload.content_block);
    if (block?.type === "tool_use" && typeof block.name === "string") {
      return [
        {
          kind: "tool",
          tool: {
            label: block.name,
            kind: "tool",
            status: "started",
            detail: "Anthropic tool use",
          },
        },
      ];
    }
  }

  return [];
}

function summarizeOpenAiToolLabel(itemType: string, item: Record<string, unknown>) {
  if (itemType === "web_search_call") {
    return "Web search";
  }

  if (itemType === "function_call" && typeof item.name === "string") {
    return item.name;
  }

  if (typeof item.tool_name === "string") {
    return item.tool_name;
  }

  if (typeof item.name === "string") {
    return item.name;
  }

  return itemType.replace(/_/g, " ");
}

function extractOpenAiResponseText(response: Record<string, unknown> | undefined) {
  if (!response) {
    return "";
  }

  const output = readObjectArray(response.output);
  for (const item of output) {
    const text = extractOpenAiMessageText(item);
    if (text) {
      return text;
    }
  }

  return "";
}

function extractOpenAiMessageText(item: Record<string, unknown>) {
  const content = readObjectArray(item.content);
  const parts: string[] = [];

  for (const block of content) {
    if (block.type === "output_text" && typeof block.text === "string") {
      parts.push(block.text);
    }
  }

  return parts.join("\n").trim();
}

function summarizeOpenAiToolDetail(item: Record<string, unknown>) {
  const action = readJsonObject(item.action);
  const queries = readStringArray(action?.queries);
  if (queries.length > 0) {
    return `Queries: ${queries.slice(0, 2).join(" | ")}`;
  }

  return undefined;
}

function summarizeOpenAiPhaseDetail(payload: Record<string, unknown>) {
  const action = readJsonObject(payload.action) ?? readJsonObject(readJsonObject(payload.item)?.action);
  const queries = readStringArray(action?.queries);
  if (queries.length > 0) {
    return `Queries: ${queries.slice(0, 2).join(" | ")}`;
  }

  const url = typeof action?.url === "string" ? action.url : undefined;
  if (url) {
    return url;
  }

  return undefined;
}

function dedupeEvents(events: StreamEvent[]) {
  const seen = new Set<string>();
  return events.filter((event) => {
    const key =
      event.kind === "delta"
        ? `delta:${event.delta}`
        : event.kind === "final_text"
          ? `final_text:${event.text}`
          : `tool:${event.tool.label}:${event.tool.status}:${event.tool.detail ?? ""}`;
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
}

async function describeFailure(response: Response, provider: ProviderConfig): Promise<ProviderFailure> {
  const text = await response.text().catch(() => "");
  const statusLine =
    [response.status, response.statusText].filter(Boolean).join(" ").trim() || "HTTP request failed";
  const detail = compactText(text || statusLine, 260);
  return classifyFailure(provider, detail);
}

function describeRequestError(error: unknown, provider: ProviderConfig): ProviderFailure {
  if (error instanceof Error && error.name === "AbortError") {
    return {
      summary: `${provider.label} cancelled`,
      detail: "The request was cancelled.",
    };
  }

  return classifyFailure(
    provider,
    error instanceof Error ? error.message : String(error),
  );
}

function classifyFailure(provider: ProviderConfig, detail: string): ProviderFailure {
  const normalized = detail.toLowerCase();
  if (/(rate limit|too many requests|429)/.test(normalized)) {
    return {
      summary: `${provider.label} rate limited`,
      detail,
    };
  }

  if (/(unauthorized|authentication|invalid api key|forbidden)/.test(normalized)) {
    return {
      summary: `${provider.label} authentication failed`,
      detail,
    };
  }

  if (/(failed to fetch|fetch failed|timeout|timed out|econnrefused|enotfound|network)/.test(normalized)) {
    return {
      summary: `${provider.label} unreachable`,
      detail,
    };
  }

  return {
    summary: `${provider.label} request failed`,
    detail,
  };
}

function shouldRetryOpenAiWithoutSamplingControls(body: string) {
  const normalized = body.toLowerCase();
  return (
    normalized.includes("unsupported parameter") &&
    (normalized.includes("temperature") || normalized.includes("top_p"))
  );
}

async function emitFallback(
  lane: LaneTemplateConfig,
  failure: ProviderFailure,
  context: LaneExecutionContext,
): Promise<LaneExecutionResult> {
  const fallbackText = `${lane.shortLabel} was not available.\n\nRecommendation\nUse another configured lane or switch this run to Demo mode.\n\nRisks\n- ${failure.detail}\n\nVerify First\n- Confirm provider credentials and endpoint reachability.`;
  await context.onDelta(fallbackText);
  return {
    transcript: fallbackText,
    summary: failure.summary,
    status: failure.summary.endsWith("cancelled") ? "cancelled" : "degraded",
    degradedReason: failure.summary,
    error: failure.detail,
  };
}

function buildDemoOutput(lane: LaneTemplateConfig, prompt: string) {
  const compactPrompt = compactText(prompt, 110);

  if (lane.webSearch?.enabled) {
    return [
      "tool:web_search",
      `Investigation\n- Checked the prompt against current external sources for \"${compactPrompt}\".`,
      "- Looked for newer conflicting guidance before locking the recommendation.",
      "",
      `Recommendation\nGround the answer for "${compactPrompt}" in current external sources before acting.`,
      "",
      "Risks",
      "- Recent claims may still conflict across sources.",
      "- A second lane should challenge the timeline before shipping.",
      "",
      "Verify First",
      "- Confirm the newest source dates.",
      "- Capture the source URLs in the final decision.",
    ].join("\n");
  }

  return [
    `Investigation\n- Checked the request scope for "${compactPrompt}".`,
    "- Challenged the most likely hidden assumption before recommending a path.",
    "",
    `Recommendation\n${lane.shortLabel} would tackle "${compactPrompt}" with a concrete implementation recommendation.`,
    "",
    "Risks",
    `- ${lane.shortLabel} may miss a hidden edge case without another lane challenging it.`,
    "- Provider availability or missing credentials can degrade the run.",
    "",
    "Verify First",
    "- Check the affected integration seam before editing.",
    "- Run the narrowest test that could invalidate the recommendation.",
  ].join("\n");
}

function joinUrl(baseUrl: string, path: string) {
  return `${baseUrl.replace(/\/+$/, "")}/${path.replace(/^\/+/, "")}`;
}
