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

export interface ProviderConfig {
  id: string;
  type: ProviderType;
  label: string;
  baseUrl: string;
  apiKeyEnv?: string;
  apiVersion?: string;
}

export interface WebSearchConfig {
  enabled: boolean;
  allowedDomains?: string[];
  liveAccess?: boolean;
}

export interface LaneTemplateConfig {
  id: string;
  label: string;
  shortLabel: string;
  role: string;
  sourceType: SourceType;
  providerId: string;
  model: string;
  description: string;
  systemPrompt: string;
  maxOutputTokens?: number;
  temperature?: number;
  topP?: number;
  webSearch?: WebSearchConfig;
}

export interface JudgeConfig {
  providerId: string;
  model: string;
  label: string;
  shortLabel: string;
  sourceType: SourceType;
  description: string;
  systemPrompt: string;
  maxOutputTokens?: number;
  temperature?: number;
  topP?: number;
}

export interface TemplateConfig {
  id: string;
  label: string;
  description: string;
  lanes: LaneTemplateConfig[];
  judge: JudgeConfig;
}

export interface LaneDescriptor {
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

export interface LaneState extends LaneDescriptor {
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

export interface TemplateDescriptor {
  id: string;
  label: string;
  description: string;
  isDefault: boolean;
  lanes: Array<{
    id: string;
    label: string;
    shortLabel: string;
    providerType: ProviderType;
    providerLabel: string;
    model: string;
    role: string;
    sourceType: SourceType;
    kind: "ai" | "judge";
  }>;
}

export interface ProviderDescriptor {
  id: string;
  label: string;
  type: ProviderType;
  baseUrl: string;
  configured: boolean;
}

export interface AppConfigSummary {
  defaultTemplateId: string;
  templates: TemplateDescriptor[];
  providers: ProviderDescriptor[];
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

export interface ToolCallEvent {
  label: string;
  kind: string;
  status: ToolCallStatus;
  detail?: string;
}

export interface LaneExecutionContext {
  prompt: string;
  systemPrompt: string;
  role: string;
  signal: AbortSignal;
  onDelta: (delta: string) => Promise<void> | void;
  onToolCall: (event: ToolCallEvent) => Promise<void> | void;
}

export interface LaneExecutionResult {
  transcript: string;
  summary: string;
  status: Exclude<LaneStatus, "idle" | "queued" | "running">;
  degradedReason?: string;
  error?: string;
}
