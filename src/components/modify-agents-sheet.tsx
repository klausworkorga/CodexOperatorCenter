import { AgentAvatar } from "@/components/agent-avatar";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import type { TemplateDescriptor } from "@/types";

interface ModifyAgentsSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  template: TemplateDescriptor | null;
  selectedLaneId?: string | null;
}

const providerVariant = {
  openai: "blue",
  anthropic: "warning",
  ollama: "success",
} as const;

export function ModifyAgentsSheet({
  open,
  onOpenChange,
  template,
  selectedLaneId,
}: ModifyAgentsSheetProps) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="scrollbar-thin overflow-y-auto">
        <SheetHeader>
          <Badge variant="blue">Configured in file</Badge>
          <SheetTitle>{template ? `${template.label} Template` : "Template Layout"}</SheetTitle>
          <SheetDescription>
            Template lineups come from `battleagents.config.json`. This sheet mirrors the backend config
            that created the run.
          </SheetDescription>
        </SheetHeader>

        {template ? (
          <>
            <div className="rounded-[24px] border border-[var(--border)] bg-[rgba(255,255,255,0.03)] p-4">
              <p className="text-base font-semibold text-[var(--text)]">{template.label}</p>
              <p className="mt-2 text-sm leading-6 text-[var(--muted)]">{template.description}</p>
            </div>

            <div className="space-y-3">
              {template.lanes.map((lane) => (
                <Card
                  key={lane.id}
                  className={`rounded-[24px] ${
                    lane.id === selectedLaneId
                      ? "border-[rgba(124,242,154,0.22)] bg-[rgba(124,242,154,0.08)]"
                      : "bg-[rgba(255,255,255,0.03)]"
                  }`}
                >
                  <CardContent className="pt-6">
                    <div className="flex items-start gap-3">
                      <AgentAvatar agentId={lane.id} size={54} />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="text-base font-semibold text-[var(--text)]">{lane.label}</p>
                          <Badge variant={providerVariant[lane.providerType]}>{lane.providerType}</Badge>
                          <Badge variant={lane.kind === "judge" ? "warning" : "neutral"}>{lane.kind}</Badge>
                        </div>
                        <p className="mt-1 font-mono text-[12px] uppercase tracking-[0.16em] text-[var(--subtle)]">
                          {lane.model}
                        </p>
                        <p className="mt-2 text-sm leading-6 text-[var(--muted)]">{lane.role}</p>
                        <p className="mt-2 text-xs uppercase tracking-[0.18em] text-[var(--subtle)]">
                          {lane.providerLabel} · {lane.sourceType}
                        </p>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          </>
        ) : (
          <div className="rounded-[24px] border border-[var(--border)] bg-[rgba(255,255,255,0.03)] p-4">
            <p className="text-sm leading-6 text-[var(--muted)]">
              Template metadata is not available for this run yet.
            </p>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
