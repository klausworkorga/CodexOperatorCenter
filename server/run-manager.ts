import { randomUUID } from "node:crypto";

import { runDemoLane, runLiveLane } from "./adapters.ts";
import {
  buildJudgeDescriptor,
  createConfigSummary,
  createLaneState,
  loadConfig,
  resolveTemplate,
} from "./config.ts";
import {
  clamp,
  compactText,
  createId,
  extractRecommendation,
  firstMeaningfulLine,
  nowIso,
} from "./helpers.ts";
import type {
  AppConfigSummary,
  CreateRunRequest,
  CreateRunResponse,
  LaneDescriptor,
  LaneExecutionResult,
  LaneTemplateConfig,
  RunRecord,
  RunSnapshot,
  TemplateConfig,
  TemplateDescriptor,
  ToolCallEvent,
  Verdict,
} from "./types.ts";

type Subscriber = (snapshot: RunSnapshot) => void;

interface RunHandle {
  aiControllers: Map<string, AbortController>;
  judgeController?: AbortController;
}

export class RunManager {
  private readonly config = loadConfig();
  private readonly snapshots = new Map<string, RunSnapshot>();
  private readonly subscribers = new Map<string, Set<Subscriber>>();
  private readonly handles = new Map<string, RunHandle>();

  getConfigSummary(): AppConfigSummary {
    return createConfigSummary(this.config);
  }

  listTemplates(): TemplateDescriptor[] {
    return this.config.templateDescriptors;
  }

  listRuns(): RunRecord[] {
    return [...this.snapshots.values()]
      .map((snapshot) => snapshot.run)
      .sort((left, right) => right.createdAt.localeCompare(left.createdAt));
  }

  getSnapshot(runId: string) {
    return this.snapshots.get(runId) ?? null;
  }

  subscribe(runId: string, listener: Subscriber) {
    const listeners = this.subscribers.get(runId) ?? new Set<Subscriber>();
    listeners.add(listener);
    this.subscribers.set(runId, listeners);

    return () => {
      const current = this.subscribers.get(runId);
      current?.delete(listener);
      if (current && current.size === 0) {
        this.subscribers.delete(runId);
      }
    };
  }

  async createRun(input: CreateRunRequest, origin: string): Promise<CreateRunResponse> {
    const template = resolveTemplate(this.config, input.templateId);
    const runId = randomUUID();
    const createdAt = nowIso();

    const run: RunRecord = {
      id: runId,
      prompt: input.prompt.trim(),
      templateId: template.id,
      templateLabel: template.label,
      agentProfile: input.agentProfile ?? "demo",
      status: "queued",
      phaseLabel: "Queued",
      earlyStopRequested: false,
      createdAt,
      updatedAt: createdAt,
    };

    const laneDescriptors = this.buildLaneDescriptors(template);
    const snapshot: RunSnapshot = {
      run,
      laneOrder: laneDescriptors.map((lane) => lane.id),
      lanes: Object.fromEntries(
        laneDescriptors.map((descriptor) => [descriptor.id, createLaneState(descriptor)]),
      ),
      logs: [`Run ${runId} created with template ${template.label}.`],
    };

    this.snapshots.set(runId, snapshot);
    this.handles.set(runId, {
      aiControllers: new Map(),
    });
    this.broadcast(runId);
    void this.executeRun(runId);

    const apiBase = new URL(origin);
    apiBase.port = process.env.BATTLEAGENTS_PORT ?? "8787";

    return {
      runId,
      runUrl: `/session/${runId}`,
      streamUrl: `${apiBase.toString().replace(/\/$/, "")}/api/runs/${runId}/events`,
    };
  }

  async requestEarlyStop(runId: string) {
    const snapshot = this.snapshots.get(runId);
    if (!snapshot) {
      return null;
    }

    snapshot.run.earlyStopRequested = true;
    snapshot.run.updatedAt = nowIso();
    snapshot.run.phaseLabel = "Early stop requested";
    this.appendLog(runId, "Early stop requested by the operator.");

    const handle = this.handles.get(runId);
    handle?.aiControllers.forEach((controller) => controller.abort());
    handle?.judgeController?.abort();
    this.broadcast(runId);
    return snapshot;
  }

  private async executeRun(runId: string) {
    const snapshot = this.snapshots.get(runId);
    if (!snapshot) {
      return;
    }

    const template = resolveTemplate(this.config, snapshot.run.templateId);
    this.updateRun(runId, {
      status: "running",
      phaseLabel: "Running lanes",
    });
    this.appendLog(runId, `Launching ${template.lanes.length} AI lanes.`);

    const aiTasks = template.lanes.map((lane) => this.executeAiLane(runId, template, lane));
    await Promise.allSettled(aiTasks);

    this.updateRun(runId, {
      status: "finalizing",
      phaseLabel: "Synthesizing verdict",
    });

    await this.executeJudgeLane(runId, template);

    const finalSnapshot = this.snapshots.get(runId);
    if (!finalSnapshot) {
      return;
    }

    const terminalStatus =
      finalSnapshot.run.earlyStopRequested && finalSnapshot.run.status !== "failed"
        ? "completed"
        : finalSnapshot.run.status === "failed"
          ? "failed"
          : "completed";

    this.updateRun(runId, {
      status: terminalStatus,
      phaseLabel: finalSnapshot.run.earlyStopRequested ? "Completed early" : "Completed",
    });
    this.appendLog(runId, "Run completed.");
  }

  private async executeAiLane(runId: string, template: TemplateConfig, lane: LaneTemplateConfig) {
    const provider = this.config.providers[lane.providerId];
    const descriptor = this.toAiLaneDescriptor(lane, provider);
    const controller = new AbortController();
    this.handles.get(runId)?.aiControllers.set(lane.id, controller);

    this.updateLane(runId, lane.id, {
      ...descriptor,
      status: "running",
      summary: "Streaming...",
      startedAt: nowIso(),
      transcript: "",
    });
    this.appendLog(runId, `${lane.label} started.`);

    const context = {
      prompt: this.snapshots.get(runId)?.run.prompt ?? "",
      role: lane.role,
      systemPrompt: lane.systemPrompt,
      signal: controller.signal,
      onDelta: async (delta: string) => {
        this.appendTranscript(runId, lane.id, delta);
      },
      onToolCall: async (event: ToolCallEvent) => {
        this.recordToolCall(runId, lane.id, event);
      },
    };

    const result =
      this.snapshots.get(runId)?.run.agentProfile === "live"
        ? await runLiveLane(lane, provider, context)
        : await runDemoLane(lane, context);

    this.finalizeLane(runId, lane.id, lane.label, result);
    this.handles.get(runId)?.aiControllers.delete(lane.id);
  }

  private async executeJudgeLane(runId: string, template: TemplateConfig) {
    const snapshot = this.snapshots.get(runId);
    if (!snapshot) {
      return;
    }

    const judge = template.judge ?? this.config.judge;
    const provider = this.config.providers[judge.providerId];
    const controller = new AbortController();
    const descriptor = buildJudgeDescriptor(judge, provider);
    this.handles.get(runId)!.judgeController = controller;

    this.updateLane(runId, "judge", {
      ...descriptor,
      status: "running",
      summary: "Synthesizing lane outputs...",
      startedAt: nowIso(),
      transcript: "",
    });
    this.appendLog(runId, `${judge.label} started.`);

    const laneConfig: LaneTemplateConfig = {
      id: "judge",
      label: judge.label,
      shortLabel: judge.shortLabel,
      role: "Final operator judge",
      sourceType: judge.sourceType,
      providerId: judge.providerId,
      model: judge.model,
      description: judge.description,
      systemPrompt: judge.systemPrompt,
      maxOutputTokens: judge.maxOutputTokens,
      temperature: judge.temperature,
      topP: judge.topP,
    };

    const context = {
      prompt: this.buildJudgePrompt(runId),
      role: "Final operator judge",
      systemPrompt: judge.systemPrompt,
      signal: controller.signal,
      onDelta: async (delta: string) => {
        this.appendTranscript(runId, "judge", delta);
      },
      onToolCall: async (event: ToolCallEvent) => {
        this.recordToolCall(runId, "judge", event);
      },
    };

    const result =
      snapshot.run.agentProfile === "live"
        ? await runLiveLane(laneConfig, provider, context)
        : await runDemoLane(laneConfig, context);

    this.finalizeLane(runId, "judge", judge.label, result);
    this.handles.get(runId)!.judgeController = undefined;

    const currentSnapshot = this.snapshots.get(runId);
    if (!currentSnapshot) {
      return;
    }

    const verdict = this.parseVerdict(currentSnapshot, currentSnapshot.lanes.judge.transcript);
    currentSnapshot.verdict = verdict;
    currentSnapshot.run.updatedAt = nowIso();
    this.appendLog(runId, `Verdict selected ${verdict.selectedLaneId ?? "no lane"}.`);
    this.broadcast(runId);
  }

  private buildLaneDescriptors(template: TemplateConfig): LaneDescriptor[] {
    return [
      ...template.lanes.map((lane) =>
        this.toAiLaneDescriptor(lane, this.config.providers[lane.providerId]),
      ),
      buildJudgeDescriptor(template.judge ?? this.config.judge, this.config.providers[(template.judge ?? this.config.judge).providerId]),
    ];
  }

  private toAiLaneDescriptor(lane: LaneTemplateConfig, provider = this.config.providers[lane.providerId]): LaneDescriptor {
    return {
      id: lane.id,
      label: lane.label,
      shortLabel: lane.shortLabel,
      role: lane.role,
      sourceType: lane.sourceType,
      providerId: lane.providerId,
      providerLabel: provider.label,
      providerType: provider.type,
      model: lane.model,
      description: lane.description,
      kind: "ai",
    };
  }

  private buildJudgePrompt(runId: string) {
    const snapshot = this.snapshots.get(runId);
    if (!snapshot) {
      return "No run snapshot available.";
    }

    const sections = snapshot.laneOrder
      .filter((laneId) => laneId !== "judge")
      .map((laneId) => snapshot.lanes[laneId])
      .map((lane) =>
        [
          `Lane: ${lane.id}`,
          `Label: ${lane.label}`,
          `Status: ${lane.status}`,
          `Summary: ${lane.summary || "No summary"}`,
          `Transcript:`,
          lane.transcript || "No transcript.",
        ].join("\n"),
      );

    return [
      `Original user prompt:\n${snapshot.run.prompt}`,
      "",
      "Lane outputs:",
      sections.join("\n\n---\n\n"),
      "",
      "Return concise markdown in this exact shape:",
      "Title: ...",
      "Selected Lane: <lane-id or none>",
      "Confidence: <0-100>",
      "Recommendation: ...",
      "Rationale",
      "- ...",
      "- ...",
    ].join("\n");
  }

  private finalizeLane(
    runId: string,
    laneId: string,
    laneLabel: string,
    result: LaneExecutionResult,
  ) {
    const lane = this.snapshots.get(runId)?.lanes[laneId];
    if (!lane) {
      return;
    }

    lane.status = result.status;
    lane.summary = result.summary || compactText(firstMeaningfulLine(lane.transcript));
    lane.completedAt = nowIso();
    lane.degradedReason = result.degradedReason;
    lane.error = result.error;
    if (!lane.transcript && result.transcript) {
      lane.transcript = result.transcript;
    }
    this.snapshots.get(runId)!.run.updatedAt = nowIso();
    this.appendLog(
      runId,
      `${laneLabel} finished with status ${result.status}${result.degradedReason ? ` (${result.degradedReason})` : ""}.`,
    );
    this.broadcast(runId);
  }

  private appendTranscript(runId: string, laneId: string, delta: string) {
    const lane = this.snapshots.get(runId)?.lanes[laneId];
    if (!lane) {
      return;
    }

    lane.transcript += delta;
    lane.summary = compactText(firstMeaningfulLine(lane.transcript) || lane.summary);
    this.snapshots.get(runId)!.run.updatedAt = nowIso();
    this.broadcast(runId);
  }

  private recordToolCall(runId: string, laneId: string, event: ToolCallEvent) {
    const lane = this.snapshots.get(runId)?.lanes[laneId];
    if (!lane) {
      return;
    }

    const at = nowIso();
    const pending = [...lane.toolCalls]
      .reverse()
      .find((toolCall) => toolCall.label === event.label && toolCall.kind === event.kind && !toolCall.completedAt);

    if (event.status === "started") {
      if (!pending) {
        lane.toolCalls.push({
          id: createId("tool"),
          label: event.label,
          kind: event.kind,
          status: "started",
          detail: event.detail,
          startedAt: at,
        });
      }
    } else if (event.status === "completed") {
      if (pending) {
        pending.status = "completed";
        pending.completedAt = at;
        pending.detail = event.detail ?? pending.detail;
      } else {
        lane.toolCalls.push({
          id: createId("tool"),
          label: event.label,
          kind: event.kind,
          status: "completed",
          detail: event.detail,
          startedAt: at,
          completedAt: at,
        });
      }
    } else {
      const duplicate = lane.toolCalls.find(
        (toolCall) =>
          toolCall.status === "info" &&
          toolCall.label === event.label &&
          toolCall.detail === event.detail,
      );
      if (!duplicate) {
        lane.toolCalls.push({
          id: createId("tool"),
          label: event.label,
          kind: event.kind,
          status: "info",
          detail: event.detail,
          startedAt: at,
          completedAt: at,
        });
      }
    }

    lane.activities.push({
      id: createId("activity"),
      label: event.label,
      detail: event.detail,
      at,
    });
    this.snapshots.get(runId)!.run.updatedAt = at;
    this.broadcast(runId);
  }

  private parseVerdict(snapshot: RunSnapshot, judgeTranscript: string): Verdict {
    const fallback = this.createFallbackVerdict(snapshot, judgeTranscript);
    const selectedMatch = judgeTranscript.match(/selected lane\s*:\s*([a-z0-9-_]+)/i);
    const confidenceMatch = judgeTranscript.match(/confidence\s*:\s*(\d{1,3})/i);
    const recommendationMatch = judgeTranscript.match(/recommendation\s*:\s*(.+)/i);
    const titleMatch = judgeTranscript.match(/title\s*:\s*(.+)/i);
    const rationaleMatch = judgeTranscript.match(/rationale\s*([\s\S]+)/i);

    const selectedLaneId = selectedMatch?.[1]?.trim();
    const rationale = rationaleMatch
      ? rationaleMatch[1]
          .split("\n")
          .map((line) => line.replace(/^[-*]\s*/, "").trim())
          .filter(Boolean)
          .slice(0, 6)
      : [];

    return {
      title: compactText(titleMatch?.[1] ?? fallback.title, 120),
      summary: compactText(firstMeaningfulLine(judgeTranscript) || fallback.summary, 200),
      recommendation: compactText(recommendationMatch?.[1] ?? fallback.recommendation, 320),
      confidence: clamp(Number(confidenceMatch?.[1] ?? fallback.confidence), 0, 100),
      selectedLaneId:
        selectedLaneId && snapshot.lanes[selectedLaneId] ? selectedLaneId : fallback.selectedLaneId,
      rationale: rationale.length > 0 ? rationale : fallback.rationale,
      markdown: this.toVerdictMarkdown({
        ...fallback,
        title: compactText(titleMatch?.[1] ?? fallback.title, 120),
        recommendation: compactText(recommendationMatch?.[1] ?? fallback.recommendation, 320),
        confidence: clamp(Number(confidenceMatch?.[1] ?? fallback.confidence), 0, 100),
        selectedLaneId:
          selectedLaneId && snapshot.lanes[selectedLaneId] ? selectedLaneId : fallback.selectedLaneId,
        rationale: rationale.length > 0 ? rationale : fallback.rationale,
      }),
    };
  }

  private createFallbackVerdict(snapshot: RunSnapshot, judgeTranscript: string): Verdict {
    const aiLanes = snapshot.laneOrder
      .filter((laneId) => snapshot.lanes[laneId]?.kind === "ai")
      .map((laneId) => snapshot.lanes[laneId]);

    const ranked = [...aiLanes].sort((left, right) => {
      const leftScore = laneRank(left.status, left.transcript.length);
      const rightScore = laneRank(right.status, right.transcript.length);
      return rightScore - leftScore;
    });

    const selected = ranked[0];
    const completeCount = aiLanes.filter((lane) => lane.status === "complete").length;
    const degradedCount = aiLanes.filter((lane) => lane.status === "degraded").length;
    const failedCount = aiLanes.filter((lane) => lane.status === "failed" || lane.status === "cancelled").length;
    const confidence = selected
      ? clamp(
          Math.round(42 + completeCount * 14 - degradedCount * 7 - failedCount * 10),
          18,
          92,
        )
      : 18;

    const rationale = selected
      ? [
          `${selected.label} was the strongest terminal lane available.`,
          `${completeCount} lane${completeCount === 1 ? "" : "s"} completed cleanly.`,
          degradedCount > 0
            ? `${degradedCount} lane${degradedCount === 1 ? "" : "s"} degraded and were discounted.`
            : "No provider degraded during the final selection.",
        ]
      : ["No AI lane returned a usable result before finalization."];

    const recommendation = selected
      ? extractRecommendation(selected.transcript || selected.summary)
      : "No lane completed successfully. Fix provider connectivity or rerun in Demo mode.";

    const verdict: Verdict = {
      title: selected ? `Verdict from ${selected.shortLabel}` : "No complete recommendation",
      summary: compactText(firstMeaningfulLine(judgeTranscript) || recommendation, 200),
      recommendation,
      confidence,
      selectedLaneId: selected?.id,
      rationale,
      markdown: "",
    };
    verdict.markdown = this.toVerdictMarkdown(verdict);
    return verdict;
  }

  private toVerdictMarkdown(verdict: Verdict) {
    return [
      `# ${verdict.title}`,
      "",
      `- Confidence: ${verdict.confidence}%`,
      `- Selected lane: ${verdict.selectedLaneId ?? "none"}`,
      "",
      "## Recommendation",
      verdict.recommendation,
      "",
      "## Rationale",
      ...verdict.rationale.map((item) => `- ${item}`),
    ].join("\n");
  }

  private updateRun(runId: string, updates: Partial<RunRecord>) {
    const snapshot = this.snapshots.get(runId);
    if (!snapshot) {
      return;
    }

    snapshot.run = {
      ...snapshot.run,
      ...updates,
      updatedAt: nowIso(),
    };
    this.broadcast(runId);
  }

  private updateLane(runId: string, laneId: string, updates: Partial<RunSnapshot["lanes"][string]>) {
    const lane = this.snapshots.get(runId)?.lanes[laneId];
    if (!lane) {
      return;
    }

    this.snapshots.get(runId)!.lanes[laneId] = {
      ...lane,
      ...updates,
      toolCalls: updates.toolCalls ?? lane.toolCalls,
      activities: updates.activities ?? lane.activities,
    };
    this.snapshots.get(runId)!.run.updatedAt = nowIso();
    this.broadcast(runId);
  }

  private appendLog(runId: string, message: string) {
    const snapshot = this.snapshots.get(runId);
    if (!snapshot) {
      return;
    }

    snapshot.logs.unshift(`${new Date().toLocaleTimeString("en-US", { hour12: false })} ${message}`);
    snapshot.run.updatedAt = nowIso();
  }

  private broadcast(runId: string) {
    const snapshot = this.snapshots.get(runId);
    if (!snapshot) {
      return;
    }

    const listeners = this.subscribers.get(runId);
    if (!listeners) {
      return;
    }

    for (const listener of listeners) {
      listener(snapshot);
    }
  }
}

function laneRank(status: string, transcriptLength: number) {
  const statusScore =
    status === "complete"
      ? 4
      : status === "degraded"
        ? 3
        : status === "failed"
          ? 2
          : status === "cancelled"
            ? 1
            : 0;
  return statusScore * 10_000 + transcriptLength;
}
