import { AgentAvatar } from "@/components/agent-avatar";
import { MarkdownRenderer } from "@/components/markdown-renderer";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Separator } from "@/components/ui/separator";
import type { RunSnapshot } from "@/types";

interface ReceiptsSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  snapshot: RunSnapshot | null;
}

const laneVariant = {
  complete: "success",
  degraded: "warning",
  failed: "danger",
  cancelled: "danger",
  running: "blue",
  queued: "neutral",
  idle: "neutral",
} as const;

export function ReceiptsSheet({ open, onOpenChange, snapshot }: ReceiptsSheetProps) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="scrollbar-thin overflow-y-auto">
        <SheetHeader>
          <Badge variant="warning">Trace archive</Badge>
          <SheetTitle>Run Receipts</SheetTitle>
          <SheetDescription>
            Full lane transcripts, tool activity, and server logs for the current run.
          </SheetDescription>
        </SheetHeader>

        {snapshot ? (
          <>
            <Card className="rounded-[24px] bg-[rgba(255,255,255,0.03)]">
              <CardContent className="space-y-3 pt-6">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="blue">{snapshot.run.templateLabel}</Badge>
                  <Badge variant={snapshot.run.agentProfile === "live" ? "success" : "warning"}>
                    {snapshot.run.agentProfile}
                  </Badge>
                  <Badge variant="neutral">{snapshot.run.status}</Badge>
                </div>
                <p className="text-sm leading-6 text-[var(--muted)]">{snapshot.run.prompt}</p>
              </CardContent>
            </Card>

            <Separator />

            <div className="space-y-4">
              {snapshot.laneOrder.map((laneId) => {
                const lane = snapshot.lanes[laneId];
                return (
                  <Card key={lane.id} className="rounded-[24px] bg-[rgba(255,255,255,0.03)]">
                    <CardContent className="space-y-4 pt-6">
                      <div className="flex items-start gap-3">
                        <AgentAvatar agentId={lane.id} size={50} />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="text-base font-semibold text-[var(--text)]">{lane.label}</p>
                            <Badge variant={laneVariant[lane.status]}>{lane.status}</Badge>
                            <Badge variant={lane.sourceType === "local" ? "success" : lane.sourceType === "mixed" ? "warning" : "blue"}>
                              {lane.sourceType}
                            </Badge>
                          </div>
                          <p className="mt-1 font-mono text-[12px] uppercase tracking-[0.16em] text-[var(--subtle)]">
                            {lane.model}
                          </p>
                          <p className="mt-2 text-sm leading-6 text-[var(--muted)]">{lane.summary || lane.role}</p>
                        </div>
                      </div>

                      {lane.toolCalls.length > 0 ? (
                        <div className="rounded-[20px] border border-[rgba(255,255,255,0.06)] bg-[rgba(255,255,255,0.02)] p-4">
                          <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-[var(--amber)]">
                            Tool calls
                          </p>
                          <div className="mt-3 space-y-2">
                            {lane.toolCalls.map((toolCall) => (
                              <div
                                key={toolCall.id}
                                className="rounded-[16px] border border-[rgba(255,255,255,0.06)] bg-[rgba(255,255,255,0.03)] px-3 py-3 text-sm leading-6 text-[var(--muted)]"
                              >
                                <p className="font-medium text-[var(--text)]">
                                  {toolCall.label} · {toolCall.status}
                                </p>
                                {toolCall.detail ? <p>{toolCall.detail}</p> : null}
                              </div>
                            ))}
                          </div>
                        </div>
                      ) : null}

                      <div className="max-h-[320px] overflow-auto rounded-[20px] border border-[rgba(255,255,255,0.06)] bg-[rgba(7,10,15,0.72)] p-4">
                        <MarkdownRenderer
                          content={lane.transcript}
                          emptyState="No transcript captured."
                          className="text-[var(--muted)]"
                        />
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>

            <Separator />

            <div className="space-y-3">
              <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-[var(--blue)]">
                Server log
              </p>
              {snapshot.logs.map((line) => (
                <div
                  key={line}
                  className="rounded-[18px] border border-[rgba(255,255,255,0.06)] bg-[rgba(255,255,255,0.03)] px-4 py-3 font-mono text-[12px] leading-6 text-[var(--muted)]"
                >
                  {line}
                </div>
              ))}
            </div>
          </>
        ) : (
          <div className="rounded-[24px] border border-[var(--border)] bg-[rgba(255,255,255,0.03)] p-4">
            <p className="text-sm leading-6 text-[var(--muted)]">No run snapshot loaded yet.</p>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
