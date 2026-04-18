export type ProviderType = "openai" | "anthropic" | "ollama";
export type SourceType = "cloud" | "local" | "mixed";
export type AgentProfile = "demo" | "live";

export type RunStatus =
  | "queued"
  | "running"
  | "finalizing"
  | "completed"
  | "failed"
  | "cancelled";

export type LaneStatus =
  | "idle"
  | "queued"
  | "running"
  | "complete"
  | "degraded"
  | "failed"
  | "cancelled";

export type ToolCallStatus = "started" | "completed" | "info";

export interface ProviderDescriptor {
  id: string;
  label: string;
  type: ProviderType;
  baseUrl: string;
  configured: boolean;
}

export interface TemplateLaneDescriptor {
  id: string;
  label: string;
  shortLabel: string;
  providerType: ProviderType;
  providerLabel: string;
  model: string;
  role: string;
  sourceType: SourceType;
  kind: "ai" | "judge";
}

export interface TemplateDescriptor {
  id: string;
  label: string;
  description: string;
  isDefault: boolean;
  lanes: TemplateLaneDescriptor[];
}

export interface AppConfigSummary {
  defaultTemplateId: string;
  templates: TemplateDescriptor[];
  providers: ProviderDescriptor[];
}

export interface ToolCallRecord {
  id: string;
  label: string;
  kind: string;
  status: ToolCallStatus;
  detail?: string;
  startedAt: string;
  completedAt?: string;
}

export interface LaneActivity {
  id: string;
  label: string;
  detail?: string;
  at: string;
}

export interface LaneState {
  id: string;
  label: string;
  shortLabel: string;
  role: string;
  sourceType: SourceType;
  providerId: string;
  providerLabel: string;
  providerType: ProviderType;
  model: string;
  description: string;
  kind: "ai" | "judge";
  status: LaneStatus;
  summary: string;
  transcript: string;
  startedAt?: string;
  completedAt?: string;
  degradedReason?: string;
  error?: string;
  toolCalls: ToolCallRecord[];
  activities: LaneActivity[];
}

export interface Verdict {
  title: string;
  summary: string;
  recommendation: string;
  confidence: number;
  selectedLaneId?: string;
  rationale: string[];
  markdown: string;
}

export interface RunRecord {
  id: string;
  prompt: string;
  templateId: string;
  templateLabel: string;
  agentProfile: AgentProfile;
  status: RunStatus;
  phaseLabel: string;
  earlyStopRequested: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface RunSnapshot {
  run: RunRecord;
  laneOrder: string[];
  lanes: Record<string, LaneState>;
  logs: string[];
  verdict?: Verdict;
}

export interface CreateRunRequest {
  prompt: string;
  templateId?: string;
  agentProfile?: AgentProfile;
}

export interface CreateRunResponse {
  runId: string;
  runUrl: string;
  streamUrl: string;
}
