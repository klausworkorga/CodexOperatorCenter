import { useEffect, useMemo, useRef, useState } from "react";

import { motion } from "framer-motion";
import {
  ArrowLeft,
  ArrowUpRight,
  Ban,
  ChevronDown,
  Copy,
  Download,
  FileText,
  PanelTopOpen,
  PauseCircle,
  Server,
} from "lucide-react";
import { toast } from "sonner";
import { useLocation, useNavigate, useParams } from "react-router-dom";

import { AgentAvatar } from "@/components/agent-avatar";
import { LiveFeedEntry, type LiveFeedEntryData } from "@/components/live-feed-entry";
import { MarkdownRenderer } from "@/components/markdown-renderer";
import { ModifyAgentsSheet } from "@/components/modify-agents-sheet";
import { ReceiptsSheet } from "@/components/receipts-sheet";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { getConfig, getRun, openRunStream, requestEarlyStop } from "@/lib/api";
import { cn } from "@/lib/utils";
import type {
  AppConfigSummary,
  LaneState,
  RunSnapshot,
  TemplateDescriptor,
  ToolCallRecord,
} from "@/types";

const sourceTypeBadgeTone = {
  cloud: "blue",
  local: "success",
  mixed: "warning",
} as const;

const conclusionStatusTone = {
  idle: "neutral",
  queued: "neutral",
  running: "blue",
  complete: "success",
  degraded: "warning",
  failed: "danger",
  cancelled: "danger",
} as const;

const sidebarHeaderTone = {
  amber: {
    bar: "bg-[var(--amber)]",
    glow: "shadow-[0_0_18px_rgba(255,207,102,0.32)]",
    text: "text-[var(--amber)]",
  },
  blue: {
    bar: "bg-[var(--blue)]",
    glow: "shadow-[0_0_18px_rgba(136,197,255,0.32)]",
    text: "text-[var(--blue)]",
  },
  green: {
    bar: "bg-[var(--green)]",
    glow: "shadow-[0_0_18px_rgba(124,242,154,0.28)]",
    text: "text-[var(--green)]",
  },
} as const;

function SidebarAccentTitle({
  title,
  tone,
}: {
  title: string;
  tone: keyof typeof sidebarHeaderTone;
}) {
  const accent = sidebarHeaderTone[tone];

  return (
    <div className="flex items-center gap-3">
      <span className={cn("h-9 w-1.5 rounded-full", accent.bar, accent.glow)} />
      <CardTitle
        className={cn(
          "text-base font-semibold uppercase tracking-[0.18em] sm:text-[17px]",
          accent.text,
        )}
      >
        {title}
      </CardTitle>
    </div>
  );
}

function toTimestamp(value?: string) {
  return value ? Date.parse(value) : Date.now();
}

function buildToolCallText(toolCall: ToolCallRecord) {
  return [toolCall.status === "completed" ? "Completed" : toolCall.status === "started" ? "Started" : "Info", toolCall.detail]
    .filter(Boolean)
    .join("\n");
}

function laneEntryMode(lane: LaneState, snapshot: RunSnapshot | null): LiveFeedEntryData["mode"] {
  if (lane.kind === "judge" && snapshot?.verdict) {
    return "decision";
  }

  if (lane.status === "failed" || lane.status === "cancelled") {
    return "flagged";
  }

  if (lane.status === "running") {
    return "streaming";
  }

  return "done";
}

function buildFeedEntries(snapshot: RunSnapshot | null): LiveFeedEntryData[] {
  if (!snapshot) {
    return [];
  }

  const entries: LiveFeedEntryData[] = [];

  snapshot.laneOrder.forEach((laneId) => {
    const lane = snapshot.lanes[laneId];
    const startedAt = toTimestamp(lane.startedAt ?? snapshot.run.createdAt);
    const finishedAt = lane.completedAt ? toTimestamp(lane.completedAt) : null;

    lane.toolCalls.forEach((toolCall) => {
      entries.push({
        id: `${lane.id}-${toolCall.id}`,
        agentId: lane.id,
        name: lane.label,
        model: lane.model,
        sourceType: lane.sourceType,
        title: toolCall.label,
        text: buildToolCallText(toolCall),
        bullets: toolCall.detail ? [toolCall.detail] : [],
        startedAt: toTimestamp(toolCall.startedAt),
        finishedAt: toolCall.completedAt ? toTimestamp(toolCall.completedAt) : null,
        kind: "tool",
        mode: toolCall.completedAt ? "tool" : "streaming",
        toolKind: toolCall.kind,
      });
    });

    if (lane.startedAt || lane.transcript || lane.summary) {
      const detailBullets = [
        lane.summary ? `Summary: ${lane.summary}` : "",
        lane.degradedReason ? `Degraded: ${lane.degradedReason}` : "",
        lane.error ? `Error: ${lane.error}` : "",
      ].filter(Boolean);

      entries.push({
        id: `${lane.id}-result`,
        agentId: lane.id,
        name: lane.label,
        model: lane.model,
        sourceType: lane.sourceType,
        title: lane.kind === "judge" ? "Final synthesis" : lane.role,
        text:
          lane.transcript ||
          lane.summary ||
          (lane.status === "queued" ? "Queued for execution." : "Waiting for transcript."),
        bullets: detailBullets,
        startedAt,
        finishedAt,
        kind: "result",
        mode: laneEntryMode(lane, snapshot),
      });
    }
  });

  return entries.sort((left, right) => left.startedAt - right.startedAt);
}

export function SessionPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const params = useParams();
  const sessionId = params.sessionId ?? "";
  const query = new URLSearchParams(location.search);
  const initialSelectedLaneId = query.get("agent");

  const [config, setConfig] = useState<AppConfigSummary | null>(null);
  const [snapshot, setSnapshot] = useState<RunSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [receiptsOpen, setReceiptsOpen] = useState(false);
  const [confirmEarlyStopOpen, setConfirmEarlyStopOpen] = useState(false);
  const [decisionModalOpen, setDecisionModalOpen] = useState(false);
  const [moreDetailsOpen, setMoreDetailsOpen] = useState(true);
  const [traceModalOpen, setTraceModalOpen] = useState(false);
  const [selectedLaneId, setSelectedLaneId] = useState<string | null>(initialSelectedLaneId);
  const [now, setNow] = useState(Date.now());

  const streamRef = useRef<EventSource | null>(null);

  useEffect(() => {
    const interval = window.setInterval(() => setNow(Date.now()), 140);
    return () => window.clearInterval(interval);
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      setLoading(true);
      setError(null);

      try {
        const [nextConfig, nextSnapshot] = await Promise.all([getConfig(), getRun(sessionId)]);
        if (cancelled) {
          return;
        }

        setConfig(nextConfig);
        setSnapshot(nextSnapshot);
      } catch (loadError) {
        if (cancelled) {
          return;
        }

        setError(loadError instanceof Error ? loadError.message : String(loadError));
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [sessionId]);

  useEffect(() => {
    streamRef.current?.close();

    if (!sessionId) {
      return;
    }

    const stream = openRunStream(sessionId);
    streamRef.current = stream;
    stream.addEventListener("snapshot", (event) => {
      const message = event as MessageEvent<string>;
      try {
        const nextSnapshot = JSON.parse(message.data) as RunSnapshot;
        setSnapshot(nextSnapshot);
      } catch {
        // ignore malformed event payloads
      }
    });
    stream.onerror = () => {
      // let EventSource retry automatically
    };

    return () => {
      stream.close();
      if (streamRef.current === stream) {
        streamRef.current = null;
      }
    };
  }, [sessionId]);

  const feedEntries = useMemo(() => buildFeedEntries(snapshot), [snapshot]);
  const recentFeedEntries = feedEntries.slice(-4);
  const hiddenFeedCount = Math.max(0, feedEntries.length - recentFeedEntries.length);
  const selectedLane = selectedLaneId ? snapshot?.lanes[selectedLaneId] ?? null : null;
  const agentsRouteOpen = location.pathname.endsWith("/agents");
  const template = useMemo<TemplateDescriptor | null>(
    () =>
      config?.templates.find((item) => item.id === snapshot?.run.templateId) ??
      config?.templates[0] ??
      null,
    [config, snapshot?.run.templateId],
  );

  const modelConclusions = useMemo(
    () =>
      snapshot?.laneOrder.map((laneId) => snapshot.lanes[laneId]).map((lane) => ({
        lane,
        highlighted:
          snapshot.verdict?.selectedLaneId === lane.id || (lane.kind === "judge" && Boolean(snapshot.verdict)),
      })) ?? [],
    [snapshot],
  );

  const running =
    snapshot?.run.status === "queued" ||
    snapshot?.run.status === "running" ||
    snapshot?.run.status === "finalizing";
  const decisionReady = Boolean(snapshot?.verdict);
  const selectedLaneName = selectedLane?.label ?? "Lane";

  const exportDecisionRecordFile = () => {
    if (!snapshot?.verdict) {
      return;
    }

    const blob = new Blob([snapshot.verdict.markdown], {
      type: "text/markdown;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `operator-decision-${sessionId}.md`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);

    toast.success("Decision exported", {
      description: "The current verdict was downloaded as markdown.",
    });
  };

  const copyDecisionSummary = async () => {
    if (!snapshot?.verdict) {
      return;
    }

    try {
      await navigator.clipboard.writeText(snapshot.verdict.recommendation);
      toast.success("Decision copied", {
        description: "The final recommendation is ready to paste.",
      });
    } catch {
      toast.error("Clipboard unavailable", {
        description: "Use the markdown export instead.",
      });
    }
  };

  const handleEarlyStop = async () => {
    if (!snapshot) {
      return;
    }

    try {
      const nextSnapshot = await requestEarlyStop(snapshot.run.id);
      setSnapshot(nextSnapshot);
      setConfirmEarlyStopOpen(false);
    } catch (requestError) {
      toast.error("Early stop failed", {
        description: requestError instanceof Error ? requestError.message : String(requestError),
      });
    }
  };

  if (loading && !snapshot) {
    return (
      <main className="mx-auto flex min-h-screen w-full max-w-[1480px] items-center justify-center px-4 py-6">
        <div className="rounded-[28px] border border-[var(--border)] bg-[rgba(10,14,19,0.76)] px-6 py-5 text-sm text-[var(--muted)]">
          Loading operator center...
        </div>
      </main>
    );
  }

  if (error || !snapshot) {
    return (
      <main className="mx-auto flex min-h-screen w-full max-w-[1480px] items-center justify-center px-4 py-6">
        <div className="rounded-[28px] border border-[rgba(255,138,128,0.18)] bg-[rgba(255,138,128,0.08)] px-6 py-5">
          <p className="text-base font-semibold text-white">Run unavailable</p>
          <p className="mt-2 text-sm leading-6 text-[var(--muted)]">{error ?? "Snapshot not found."}</p>
          <Button variant="outline" className="mt-4" onClick={() => navigate("/")}>
            <ArrowLeft className="h-4 w-4" />
            Return to inbox
          </Button>
        </div>
      </main>
    );
  }

  return (
    <>
      <main className="mx-auto flex min-h-screen w-full max-w-[1600px] flex-col gap-6 px-4 py-6 sm:px-6 xl:px-8">
        <header className="rounded-[30px] border border-[var(--border)] bg-[rgba(10,14,19,0.76)] px-6 py-5 backdrop-blur-xl">
          <div className="flex flex-col gap-5 xl:flex-row xl:items-start xl:justify-between">
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-3">
                <Button variant="outline" onClick={() => navigate("/")}>
                  <ArrowLeft className="h-4 w-4" />
                  Return to Codex
                </Button>
                <Badge variant={running ? "blue" : snapshot.run.status === "failed" ? "danger" : "success"}>
                  {snapshot.run.status}
                </Badge>
                <Badge variant="warning">{snapshot.run.templateLabel}</Badge>
                <Badge variant={snapshot.run.agentProfile === "live" ? "success" : "neutral"}>
                  {snapshot.run.agentProfile}
                </Badge>
              </div>
              <div>
                <h1 className="text-3xl font-semibold tracking-tight text-[var(--text)] sm:text-4xl">
                  Codex Operator Center
                </h1>
                <p className="mt-2 max-w-4xl text-sm leading-6 text-[var(--muted)] sm:text-base">
                  Live lane output, tool activity, and the final judge verdict are now streamed from the backend.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <Button variant="outline" onClick={() => setReceiptsOpen(true)}>
                <FileText className="h-4 w-4" />
                Show Receipts
              </Button>
              <Button variant="outline" onClick={() => setDecisionModalOpen(true)} disabled={!decisionReady}>
                <PanelTopOpen className="h-4 w-4" />
                Open Decision
              </Button>
              <Button variant="outline" onClick={exportDecisionRecordFile} disabled={!decisionReady}>
                <Download className="h-4 w-4" />
                Export Markdown
              </Button>
            </div>
          </div>
        </header>

        <Card className="rounded-[30px]">
          <CardHeader className="gap-4 pb-4">
            <CardTitle className="text-2xl">Original Prompt</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="rounded-[24px] border border-[rgba(255,255,255,0.08)] bg-[rgba(255,255,255,0.03)] px-5 py-5 sm:px-6 sm:py-6">
              <p className="max-w-6xl font-mono text-[18px] leading-8 text-[var(--text)] sm:text-[21px] sm:leading-9">
                {snapshot.run.prompt}
              </p>
            </div>
          </CardContent>
        </Card>

        <section className="grid gap-6 xl:grid-cols-[1.55fr_0.95fr]">
          <div className="space-y-6">
            <Card className="rounded-[32px]">
              <CardHeader className="gap-4 pb-4">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <SidebarAccentTitle title="Run Thread" tone="amber" />
                  <div className="flex flex-wrap items-center gap-3">
                    <Button variant="outline" onClick={() => setTraceModalOpen(true)}>
                      <ArrowUpRight className="h-4 w-4" />
                      Open Full Trace
                    </Button>
                    <Button variant="outline" onClick={() => setDecisionModalOpen(true)} disabled={!decisionReady}>
                      <PanelTopOpen className="h-4 w-4" />
                      Open Result
                    </Button>
                    <Button
                      variant={running ? "destructive" : "outline"}
                      className={running ? "animate-pulse" : undefined}
                      disabled={!running}
                      onClick={() => setConfirmEarlyStopOpen(true)}
                    >
                      <PauseCircle className="h-4 w-4" />
                      Early Stop
                    </Button>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="space-y-5">
                <div className="space-y-4">
                  {recentFeedEntries.length > 0 ? (
                    recentFeedEntries.map((entry) => (
                      <LiveFeedEntry
                        key={entry.id}
                        entry={entry}
                        now={now}
                        onOpenDetail={(nextEntry) => setSelectedLaneId(nextEntry.agentId)}
                      />
                    ))
                  ) : (
                    <div className="rounded-[28px] border border-[rgba(255,255,255,0.06)] bg-[rgba(255,255,255,0.03)] p-5">
                      <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-[var(--muted)]">
                        Waiting for the first lane
                      </p>
                      <p className="mt-3 text-sm leading-6 text-[var(--muted)]">
                        The feed stays quiet until a lane starts streaming output or emits a tool call.
                      </p>
                    </div>
                  )}
                </div>

                {hiddenFeedCount > 0 ? (
                  <div className="rounded-[24px] border border-[rgba(255,255,255,0.06)] bg-[rgba(255,255,255,0.02)] px-4 py-3">
                    <p className="text-sm leading-6 text-[var(--muted)]">
                      {hiddenFeedCount} older {hiddenFeedCount === 1 ? "entry is" : "entries are"} hidden from the live window.
                    </p>
                  </div>
                ) : null}
              </CardContent>
            </Card>
          </div>

          <div className="space-y-6">
            <Card className="rounded-[32px]">
              <CardHeader className="pb-4">
                <div className="flex items-center justify-between gap-3">
                  <SidebarAccentTitle title="Model Conclusions" tone="blue" />
                  <Badge variant="neutral">{modelConclusions.length} voices</Badge>
                </div>
              </CardHeader>
              <CardContent>
                <motion.div layout className="space-y-3">
                  {modelConclusions.map(({ lane, highlighted }) => (
                    <motion.div
                      layout
                      key={lane.id}
                      transition={{
                        layout: { duration: 0.22, ease: [0.22, 1, 0.36, 1] },
                        opacity: { duration: 0.16, ease: "easeOut" },
                      }}
                      className={cn(
                        "rounded-[24px] border px-4 py-4 transition-[background-color,border-color,box-shadow] duration-200 ease-out",
                        lane.status === "failed" || lane.status === "cancelled"
                          ? "border-[rgba(255,138,128,0.18)] bg-[rgba(255,138,128,0.08)]"
                          : highlighted
                            ? "border-[rgba(124,242,154,0.18)] bg-[rgba(124,242,154,0.08)]"
                            : "border-[rgba(255,255,255,0.08)] bg-[rgba(255,255,255,0.03)]",
                      )}
                    >
                      <div className="flex items-start gap-3">
                        <AgentAvatar agentId={lane.id} size={42} />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="text-sm font-semibold text-[var(--text)]">{lane.label}</p>
                            <Badge variant={sourceTypeBadgeTone[lane.sourceType]}>{lane.sourceType}</Badge>
                            <Badge variant={conclusionStatusTone[lane.status]}>{lane.status}</Badge>
                          </div>
                          <p className="mt-1 font-mono text-[10px] uppercase tracking-[0.18em] text-[var(--subtle)]">
                            {lane.model}
                          </p>
                          <p className="mt-3 font-mono text-[10px] uppercase tracking-[0.18em] text-[var(--muted)]">
                            {lane.role}
                          </p>
                          <p className="mt-2 text-sm leading-6 text-[var(--muted)]">
                            {lane.summary || (lane.status === "queued" ? "Queued for execution." : "Waiting for output.")}
                          </p>
                        </div>
                      </div>
                    </motion.div>
                  ))}
                </motion.div>
              </CardContent>
            </Card>

            <Card className="rounded-[32px]">
              <CardHeader className="pb-4">
                <button
                  type="button"
                  onClick={() => setMoreDetailsOpen((open) => !open)}
                  aria-expanded={moreDetailsOpen}
                  className="flex w-full items-center justify-between gap-4 rounded-[22px] text-left transition hover:bg-[rgba(255,255,255,0.025)]"
                >
                  <SidebarAccentTitle title="More Details" tone="green" />
                  <div className="flex items-center gap-2 text-[var(--muted)]">
                    <span className="font-mono text-[11px] uppercase tracking-[0.18em]">
                      {moreDetailsOpen ? "Hide" : "Show"}
                    </span>
                    <ChevronDown
                      className={cn(
                        "h-4 w-4 transition-transform duration-200",
                        moreDetailsOpen ? "rotate-180" : "rotate-0",
                      )}
                    />
                  </div>
                </button>
              </CardHeader>
              {moreDetailsOpen ? (
                <CardContent className="space-y-4">
                  <section className="rounded-[24px] border border-[rgba(255,255,255,0.08)] bg-[rgba(255,255,255,0.03)] p-4">
                    <div className="mb-4 flex items-center justify-between gap-3">
                      <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-[var(--blue)]">
                        Run status
                      </p>
                      <Badge variant={decisionReady ? "success" : "blue"}>
                        {decisionReady && snapshot.verdict ? `${snapshot.verdict.confidence}% confidence` : snapshot.run.phaseLabel}
                      </Badge>
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div className="rounded-[20px] border border-[var(--border)] bg-[rgba(255,255,255,0.03)] p-4">
                        <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-[var(--subtle)]">
                          Template
                        </p>
                        <p className="mt-2 text-lg font-semibold text-white">{snapshot.run.templateLabel}</p>
                      </div>
                      <div className="rounded-[20px] border border-[var(--border)] bg-[rgba(255,255,255,0.03)] p-4">
                        <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-[var(--subtle)]">
                          Active lanes
                        </p>
                        <p className="mt-2 text-lg font-semibold text-white">
                          {snapshot.laneOrder.filter((laneId) => snapshot.lanes[laneId]?.kind === "ai").length}
                        </p>
                      </div>
                    </div>
                    <p className="mt-4 text-sm leading-6 text-[var(--muted)]">
                      {template?.description ?? "Template metadata is not available for this run."}
                    </p>
                  </section>

                  <section className="rounded-[24px] border border-[rgba(255,255,255,0.08)] bg-[rgba(255,255,255,0.03)] p-4">
                    <div className="mb-4 flex items-center justify-between gap-3">
                      <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-[var(--amber)]">
                        Server log
                      </p>
                      <Badge variant="warning">{snapshot.logs.length} lines</Badge>
                    </div>
                    <div className="space-y-2">
                      {snapshot.logs.slice(0, 6).map((line) => (
                        <div
                          key={line}
                          className="rounded-[18px] border border-[rgba(255,255,255,0.06)] bg-[rgba(7,10,15,0.72)] px-4 py-3 font-mono text-[12px] leading-6 text-[var(--muted)]"
                        >
                          {line}
                        </div>
                      ))}
                    </div>
                  </section>

                  <section className="rounded-[24px] border border-[rgba(255,255,255,0.08)] bg-[rgba(255,255,255,0.03)] p-4">
                    <div className="mb-4 flex items-center justify-between gap-3">
                      <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-[var(--green)]">
                        Providers
                      </p>
                      <Badge variant="success">{config?.providers.length ?? 0} backends</Badge>
                    </div>
                    <div className="space-y-3">
                      {config?.providers.map((provider) => (
                        <div
                          key={provider.id}
                          className="rounded-[20px] border border-[var(--border)] bg-[rgba(255,255,255,0.03)] p-4"
                        >
                          <div className="flex items-center justify-between gap-3">
                            <div className="flex items-center gap-3">
                              <div className="rounded-[16px] border border-[rgba(255,255,255,0.08)] bg-[rgba(255,255,255,0.04)] p-3">
                                <Server className="h-4 w-4 text-[var(--muted)]" />
                              </div>
                              <div>
                                <p className="text-sm font-semibold text-[var(--text)]">{provider.label}</p>
                                <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-[var(--subtle)]">
                                  {provider.baseUrl}
                                </p>
                              </div>
                            </div>
                            <Badge variant={provider.configured ? "success" : "warning"}>
                              {provider.configured ? "configured" : "missing token"}
                            </Badge>
                          </div>
                        </div>
                      ))}
                    </div>
                  </section>
                </CardContent>
              ) : null}
            </Card>
          </div>
        </section>
      </main>

      <ReceiptsSheet open={receiptsOpen} onOpenChange={setReceiptsOpen} snapshot={snapshot} />

      <ModifyAgentsSheet
        open={agentsRouteOpen}
        onOpenChange={(open) => {
          if (!open) {
            navigate(`/session/${sessionId}`);
          }
        }}
        template={template}
        selectedLaneId={selectedLaneId ?? snapshot.verdict?.selectedLaneId ?? null}
      />

      <Dialog open={confirmEarlyStopOpen} onOpenChange={setConfirmEarlyStopOpen}>
        <DialogContent>
          <DialogHeader>
            <Badge variant="danger">Human in the loop</Badge>
            <DialogTitle>Stop the run now?</DialogTitle>
            <DialogDescription>
              The backend will abort the remaining lane requests and synthesize a verdict from whatever is already available.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setConfirmEarlyStopOpen(false)}>
              Keep running
            </Button>
            <Button variant="destructive" onClick={handleEarlyStop}>
              <Ban className="h-4 w-4" />
              Complete early
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={decisionModalOpen} onOpenChange={setDecisionModalOpen}>
        <DialogContent className="w-[min(94vw,860px)]">
          <DialogHeader>
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="success">{snapshot.verdict ? "Judge verdict" : "Awaiting verdict"}</Badge>
              {snapshot.verdict ? <Badge variant="blue">{snapshot.verdict.confidence}% confidence</Badge> : null}
              {snapshot.verdict?.selectedLaneId ? (
                <Badge variant="warning">Selected lane: {snapshot.verdict.selectedLaneId}</Badge>
              ) : null}
            </div>
            <DialogTitle className="pr-10 text-2xl">
              {snapshot.verdict?.title ?? "The judge has not finished yet"}
            </DialogTitle>
            <DialogDescription>
              {snapshot.verdict?.recommendation ?? "The backend is still synthesizing the final recommendation."}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-5">
            {snapshot.verdict ? (
              <>
                <section className="rounded-[24px] border border-[rgba(255,255,255,0.08)] bg-[rgba(255,255,255,0.03)] p-4">
                  <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-[var(--amber)]">
                    Rationale
                  </p>
                  <div className="mt-4 space-y-3">
                    {snapshot.verdict.rationale.map((point) => (
                      <div
                        key={point}
                        className="rounded-[18px] border border-[var(--border)] bg-[rgba(255,255,255,0.03)] px-4 py-3 text-sm leading-6 text-[var(--muted)]"
                      >
                        {point}
                      </div>
                    ))}
                  </div>
                </section>

                <section className="rounded-[24px] border border-[rgba(124,242,154,0.18)] bg-[rgba(124,242,154,0.08)] p-4">
                  <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-[var(--green)]">
                    Recommendation
                  </p>
                  <MarkdownRenderer
                    content={snapshot.verdict.recommendation}
                    className="mt-3"
                    emptyState="No recommendation available."
                  />
                </section>
              </>
            ) : (
              <section className="rounded-[24px] border border-[rgba(255,255,255,0.08)] bg-[rgba(255,255,255,0.03)] p-4">
                <p className="text-sm leading-6 text-[var(--muted)]">
                  The verdict modal will populate once the judge lane finishes.
                </p>
              </section>
            )}
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setReceiptsOpen(true)}>
              <FileText className="h-4 w-4" />
              Show Receipts
            </Button>
            <Button variant="outline" onClick={copyDecisionSummary} disabled={!snapshot.verdict}>
              <Copy className="h-4 w-4" />
              Copy Summary
            </Button>
            <Button onClick={exportDecisionRecordFile} disabled={!snapshot.verdict}>
              <Download className="h-4 w-4" />
              Export Markdown
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={traceModalOpen} onOpenChange={setTraceModalOpen}>
        <DialogContent className="w-[min(96vw,1180px)]">
          <DialogHeader>
            <Badge variant="blue">Full trace</Badge>
            <DialogTitle>Complete run thread</DialogTitle>
            <DialogDescription>
              Every streamed lane result and tool call captured so far for this run.
            </DialogDescription>
          </DialogHeader>

          <div className="max-h-[70vh] overflow-auto pr-2">
            <div className="space-y-4">
              {feedEntries.map((entry) => (
                <LiveFeedEntry
                  key={entry.id}
                  entry={entry}
                  now={now}
                  expanded
                  onOpenDetail={(nextEntry) => setSelectedLaneId(nextEntry.agentId)}
                />
              ))}
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setReceiptsOpen(true)}>
              <FileText className="h-4 w-4" />
              Receipts
            </Button>
            <Button onClick={() => setTraceModalOpen(false)}>Close</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(selectedLane)}
        onOpenChange={(open) => {
          if (!open) {
            setSelectedLaneId(null);
          }
        }}
      >
        <DialogContent className="w-[min(94vw,920px)]">
          <DialogHeader>
            <div className="flex items-center gap-3">
              <AgentAvatar agentId={selectedLane?.id ?? "lane"} size={42} />
              <div>
                <DialogTitle>{selectedLaneName}</DialogTitle>
                <DialogDescription>
                  {selectedLane?.model} · {selectedLane?.providerLabel}
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>

          {selectedLane ? (
            <div className="space-y-4">
              {selectedLane.toolCalls.length > 0 ? (
                <section className="rounded-[24px] border border-[rgba(255,207,102,0.18)] bg-[rgba(255,207,102,0.08)] p-4">
                  <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-[var(--amber)]">
                    Tool activity
                  </p>
                  <div className="mt-3 space-y-2">
                    {selectedLane.toolCalls.map((toolCall) => (
                      <div
                        key={toolCall.id}
                        className="rounded-[18px] border border-[rgba(255,255,255,0.06)] bg-[rgba(255,255,255,0.03)] px-4 py-3 text-sm leading-6 text-[var(--muted)]"
                      >
                        <p className="font-medium text-[var(--text)]">
                          {toolCall.label} · {toolCall.status}
                        </p>
                        {toolCall.detail ? <p>{toolCall.detail}</p> : null}
                      </div>
                    ))}
                  </div>
                </section>
              ) : null}

              <section className="rounded-[24px] border border-[rgba(255,255,255,0.08)] bg-[rgba(7,10,15,0.72)] p-4">
                <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-[var(--blue)]">
                  Result
                </p>
                <div className="mt-3 max-h-[46vh] overflow-auto pr-1">
                  <MarkdownRenderer
                    content={selectedLane.transcript || selectedLane.summary || ""}
                    emptyState="No result available."
                  />
                </div>
              </section>
            </div>
          ) : null}

          <DialogFooter>
            <Button variant="outline" onClick={() => navigate(`/session/${sessionId}/agents`)}>
              Template Layout
            </Button>
            <Button onClick={() => setSelectedLaneId(null)}>Close</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
