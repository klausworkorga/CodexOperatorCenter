import type {
  AppConfigSummary,
  CreateRunRequest,
  CreateRunResponse,
  RunRecord,
  RunSnapshot,
  TemplateDescriptor,
} from "@/types";

export const apiBase = import.meta.env.VITE_API_BASE ?? "http://127.0.0.1:8787";

async function parseJson<T>(response: Response): Promise<T> {
  if (!response.ok) {
    const payload = await response.text();
    throw new Error(payload || `Request failed with ${response.status}`);
  }

  return (await response.json()) as T;
}

export async function getConfig(): Promise<AppConfigSummary> {
  const response = await fetch(`${apiBase}/api/config`);
  return parseJson<AppConfigSummary>(response);
}

export async function listTemplates(): Promise<TemplateDescriptor[]> {
  const response = await fetch(`${apiBase}/api/templates`);
  const payload = await parseJson<{ items: TemplateDescriptor[] }>(response);
  return payload.items;
}

export async function listRuns(): Promise<RunRecord[]> {
  const response = await fetch(`${apiBase}/api/runs`);
  const payload = await parseJson<{ items: RunRecord[] }>(response);
  return payload.items;
}

export async function createRun(input: CreateRunRequest): Promise<CreateRunResponse> {
  const response = await fetch(`${apiBase}/api/runs`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
    },
    body: JSON.stringify(input),
  });
  return parseJson<CreateRunResponse>(response);
}

export async function getRun(runId: string): Promise<RunSnapshot> {
  const response = await fetch(`${apiBase}/api/runs/${runId}`);
  return parseJson<RunSnapshot>(response);
}

export async function requestEarlyStop(runId: string): Promise<RunSnapshot> {
  const response = await fetch(`${apiBase}/api/runs/${runId}/early-stop`, {
    method: "POST",
  });
  return parseJson<RunSnapshot>(response);
}

export function openRunStream(runId: string): EventSource {
  return new EventSource(`${apiBase}/api/runs/${runId}/events`);
}
