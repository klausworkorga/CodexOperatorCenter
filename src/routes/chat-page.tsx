import { useEffect, useMemo, useState } from "react";

import { motion } from "framer-motion";
import { ArrowRight, Play, Server, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Link, useNavigate } from "react-router-dom";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { createRun, getConfig, listRuns } from "@/lib/api";
import type { AgentProfile, AppConfigSummary, RunRecord, TemplateDescriptor } from "@/types";

const defaultPrompt =
  "Add a backend to this app, keep the operator-center UI, and expose live model reasoning with tool calls.";

const agentProfileOptions = [
  { label: "Demo mode", value: "demo" },
  { label: "Live providers", value: "live" },
];

const providerVariant = {
  openai: "blue",
  anthropic: "warning",
  ollama: "success",
} as const;

export function ChatPage() {
  const navigate = useNavigate();
  const [config, setConfig] = useState<AppConfigSummary | null>(null);
  const [runs, setRuns] = useState<RunRecord[]>([]);
  const [prompt, setPrompt] = useState(defaultPrompt);
  const [templateId, setTemplateId] = useState<string>("");
  const [agentProfile, setAgentProfile] = useState<AgentProfile>("demo");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        const [nextConfig, nextRuns] = await Promise.all([getConfig(), listRuns()]);
        if (cancelled) {
          return;
        }

        setConfig(nextConfig);
        setRuns(nextRuns);
        setTemplateId((current) => current || nextConfig.defaultTemplateId);
      } catch (loadError) {
        if (cancelled) {
          return;
        }

        setError(loadError instanceof Error ? loadError.message : String(loadError));
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  const selectedTemplate = useMemo<TemplateDescriptor | null>(
    () => config?.templates.find((template) => template.id === templateId) ?? config?.templates[0] ?? null,
    [config, templateId],
  );

  const templateOptions = config?.templates.map((template) => ({
    label: template.label,
    value: template.id,
  })) ?? [{ label: "Loading templates", value: "" }];

  const createSession = async () => {
    if (!prompt.trim()) {
      toast.error("Prompt required", {
        description: "Enter the task you want the panel to evaluate.",
      });
      return;
    }

    setSubmitting(true);
    try {
      const response = await createRun({
        prompt: prompt.trim(),
        templateId: templateId || config?.defaultTemplateId,
        agentProfile,
      });
      navigate(`/session/${response.runId}`);
    } catch (submitError) {
      toast.error("Run creation failed", {
        description: submitError instanceof Error ? submitError.message : String(submitError),
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-[1480px] flex-col gap-8 px-4 py-6 sm:px-6 xl:px-8">
      <header className="flex flex-col justify-between gap-5 rounded-[30px] border border-[var(--border)] bg-[rgba(10,14,19,0.76)] px-6 py-5 backdrop-blur-xl lg:flex-row lg:items-center">
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="success">Backend enabled</Badge>
            <Badge variant="blue">Config-driven templates</Badge>
            <Badge variant={agentProfile === "live" ? "warning" : "neutral"}>
              {agentProfile}
            </Badge>
          </div>
          <div>
            <h1 className="text-3xl font-semibold tracking-tight text-[var(--text)] sm:text-4xl">
              Codex Operator Center
            </h1>
            <p className="mt-2 max-w-3xl text-sm leading-6 text-[var(--muted)] sm:text-base">
              The inbox starts a real backend run. Templates come from `battleagents.config.json`,
              the server streams live lane output, and the operator center keeps the reasoning thread
              visible.
            </p>
          </div>
        </div>

        <div className="grid gap-3 sm:min-w-[320px]">
          <Select
            value={templateId}
            onChange={(event) => setTemplateId(event.target.value)}
            options={templateOptions}
            disabled={!config}
          />
          <Select
            value={agentProfile}
            onChange={(event) => setAgentProfile(event.target.value === "live" ? "live" : "demo")}
            options={agentProfileOptions}
          />
          <Button onClick={createSession} disabled={submitting || !config}>
            <Play className="h-4 w-4" />
            {submitting ? "Starting run..." : "Start Operator Run"}
          </Button>
        </div>
      </header>

      {error ? (
        <Card className="rounded-[28px] border-[rgba(255,138,128,0.2)] bg-[rgba(255,138,128,0.08)]">
          <CardContent className="pt-6">
            <p className="text-base font-semibold text-white">Backend unavailable</p>
            <p className="mt-2 text-sm leading-6 text-[var(--muted)]">{error}</p>
          </CardContent>
        </Card>
      ) : null}

      <section className="grid gap-6 xl:grid-cols-[1.15fr_0.85fr]">
        <motion.div layout className="space-y-6">
          <Card className="overflow-hidden rounded-[32px]">
            <CardHeader className="border-b border-[rgba(255,255,255,0.06)] bg-[rgba(255,255,255,0.03)]">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <span className="h-3 w-3 rounded-full bg-[rgba(255,255,255,0.12)]" />
                  <span className="h-3 w-3 rounded-full bg-[rgba(255,255,255,0.12)]" />
                  <span className="h-3 w-3 rounded-full bg-[rgba(255,255,255,0.12)]" />
                </div>
                <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-[var(--muted)]">
                  Inbox
                </p>
              </div>
              <CardTitle className="text-2xl">Task entry</CardTitle>
              <CardDescription>
                Write the task once, choose the template, then open the live war room.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-6 pt-6">
              <div className="rounded-[26px] border border-[var(--border)] bg-[rgba(255,255,255,0.02)] p-4">
                <div className="mb-3 flex items-center justify-between gap-3">
                  <Badge variant="warning">Prompt</Badge>
                  <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-[var(--subtle)]">
                    Sent to backend
                  </p>
                </div>
                <Textarea
                  value={prompt}
                  onChange={(event) => setPrompt(event.target.value)}
                  className="min-h-[180px] resize-none border-0 bg-transparent px-0 py-0 focus:border-0"
                />
              </div>

              {selectedTemplate ? (
                <div className="rounded-[26px] border border-[rgba(136,197,255,0.16)] bg-[rgba(136,197,255,0.06)] p-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="blue">{selectedTemplate.label}</Badge>
                    <Badge variant="neutral">{selectedTemplate.lanes.length} lanes</Badge>
                  </div>
                  <p className="mt-3 text-sm leading-6 text-[var(--muted)]">
                    {selectedTemplate.description}
                  </p>
                </div>
              ) : null}

              {runs.length > 0 ? (
                <div className="space-y-3">
                  <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-[var(--subtle)]">
                    Recent runs
                  </p>
                  {runs.slice(0, 3).map((run) => (
                    <Link
                      key={run.id}
                      to={`/session/${run.id}`}
                      className="flex items-center justify-between gap-3 rounded-[22px] border border-[var(--border)] bg-[rgba(255,255,255,0.03)] px-4 py-4 transition hover:border-[var(--border-strong)]"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[var(--text)]">{run.templateLabel}</p>
                        <p className="truncate text-sm leading-6 text-[var(--muted)]">{run.prompt}</p>
                      </div>
                      <div className="flex items-center gap-3">
                        <Badge variant="neutral">{run.status}</Badge>
                        <ArrowRight className="h-4 w-4 text-[var(--muted)]" />
                      </div>
                    </Link>
                  ))}
                </div>
              ) : null}
            </CardContent>
          </Card>
        </motion.div>

        <div className="grid gap-6">
          <Card className="rounded-[32px]">
            <CardHeader>
              <Badge variant="blue">Template catalog</Badge>
              <CardTitle className="text-2xl">Backend-configured lineups</CardTitle>
              <CardDescription>
                Every template shown here is resolved from the server config file rather than hardcoded in React.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {config?.templates.map((template) => (
                <button
                  key={template.id}
                  type="button"
                  onClick={() => setTemplateId(template.id)}
                  className={`w-full rounded-[24px] border p-4 text-left transition ${
                    template.id === selectedTemplate?.id
                      ? "border-[rgba(124,242,154,0.24)] bg-[rgba(124,242,154,0.08)]"
                      : "border-[var(--border)] bg-[rgba(255,255,255,0.03)] hover:border-[var(--border-strong)]"
                  }`}
                >
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <p className="text-base font-semibold text-[var(--text)]">{template.label}</p>
                      <p className="mt-2 text-sm leading-6 text-[var(--muted)]">{template.description}</p>
                    </div>
                    {template.isDefault ? <Badge variant="success">Default</Badge> : null}
                  </div>
                  <div className="mt-4 flex flex-wrap gap-2">
                    {template.lanes.map((lane) => (
                      <Badge key={lane.id} variant={providerVariant[lane.providerType]}>
                        {lane.shortLabel}
                      </Badge>
                    ))}
                  </div>
                </button>
              ))}
            </CardContent>
          </Card>

          <Card className="rounded-[32px]">
            <CardHeader>
              <Badge variant="success">Provider status</Badge>
              <CardTitle>Backend connectors</CardTitle>
              <CardDescription>
                Live mode requires the provider tokens referenced by the backend config.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {config?.providers.map((provider) => (
                <div
                  key={provider.id}
                  className="rounded-[22px] border border-[var(--border)] bg-[rgba(255,255,255,0.03)] p-4"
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

              <div className="rounded-[24px] border border-[rgba(255,255,255,0.08)] bg-[rgba(255,255,255,0.03)] p-4">
                <div className="flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-[var(--amber)]" />
                  <p className="text-sm font-semibold text-[var(--text)]">Live reasoning thread stays intact</p>
                </div>
                <p className="mt-2 text-sm leading-6 text-[var(--muted)]">
                  The session page still centers the live reasoning thread, but now it is fed by SSE snapshots
                  from the backend and includes tool-call activity when providers emit it.
                </p>
              </div>
            </CardContent>
          </Card>
        </div>
      </section>
    </main>
  );
}
