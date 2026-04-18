import { readFileSync } from "node:fs";
import { isAbsolute, resolve } from "node:path";

import type {
  AppConfigSummary,
  JudgeConfig,
  LaneDescriptor,
  LaneState,
  LaneTemplateConfig,
  ProviderConfig,
  TemplateConfig,
  TemplateDescriptor,
} from "./types.ts";

type RawConfig = {
  defaultTemplateId?: string;
  providers?: Record<string, Partial<ProviderConfig>>;
  judge?: Partial<JudgeConfig>;
  templates?: Array<{
    id?: string;
    label?: string;
    description?: string;
    judge?: Partial<JudgeConfig>;
    lanes?: Array<Partial<LaneTemplateConfig>>;
  }>;
};

const defaultProviders: Record<string, ProviderConfig> = {
  anthropic: {
    id: "anthropic",
    type: "anthropic",
    label: "Anthropic API",
    baseUrl: "https://api.anthropic.com/v1",
    apiKeyEnv: "ANTHROPIC_API_KEY",
    apiVersion: "2023-06-01",
  },
  openai: {
    id: "openai",
    type: "openai",
    label: "OpenAI Responses API",
    baseUrl: "https://api.openai.com/v1",
    apiKeyEnv: "OPENAI_API_KEY",
  },
  ollama: {
    id: "ollama",
    type: "ollama",
    label: "Ollama API",
    baseUrl: "https://ollama.com/api",
    apiKeyEnv: "OLLAMA_API_KEY",
  },
};

const defaultJudge: JudgeConfig = {
  providerId: "openai",
  model: "gpt-5.4",
  label: "Operator Judge",
  shortLabel: "Judge",
  sourceType: "mixed",
  description: "Synthesizes lane outputs into a final operator-facing recommendation.",
  systemPrompt:
    "You are the final operator judge. Compare the lane outputs and return concise markdown only. Use this shape exactly: \"Title: ...\", \"Selected Lane: <lane-id or none>\", \"Confidence: <0-100>\", \"Recommendation: ...\", then a heading \"Rationale\" followed by short bullet points.",
  temperature: 0.1,
};

export interface LoadedConfig {
  configPath: string;
  defaultTemplateId: string;
  providers: Record<string, ProviderConfig>;
  templates: Record<string, TemplateConfig>;
  templateDescriptors: TemplateDescriptor[];
  judge: JudgeConfig;
}

export function loadConfig(): LoadedConfig {
  const configPath = resolveConfigPath(process.env.BATTLEAGENTS_CONFIG);
  const raw = readRawConfig(configPath);
  const providers = resolveProviders(raw.providers);
  const judge = resolveJudge(raw.judge);
  const templates = resolveTemplates(raw.templates, providers, judge);
  const defaultTemplateId =
    raw.defaultTemplateId && templates[raw.defaultTemplateId]
      ? raw.defaultTemplateId
      : Object.keys(templates)[0];

  return {
    configPath,
    defaultTemplateId,
    providers,
    templates,
    templateDescriptors: Object.values(templates).map((template) =>
      toTemplateDescriptor(template, defaultTemplateId, providers),
    ),
    judge,
  };
}

export function resolveTemplate(config: LoadedConfig, templateId?: string): TemplateConfig {
  if (templateId && config.templates[templateId]) {
    return config.templates[templateId];
  }

  return config.templates[config.defaultTemplateId];
}

export function createLaneState(descriptor: LaneDescriptor): LaneState {
  return {
    ...descriptor,
    status: "idle",
    summary: "",
    transcript: "",
    toolCalls: [],
    activities: [],
  };
}

export function buildJudgeDescriptor(
  judge: JudgeConfig,
  provider: ProviderConfig,
): LaneDescriptor {
  return {
    id: "judge",
    label: judge.label,
    shortLabel: judge.shortLabel,
    role: "Final arbiter",
    sourceType: judge.sourceType,
    providerId: judge.providerId,
    providerLabel: provider.label,
    providerType: provider.type,
    model: judge.model,
    description: judge.description,
    kind: "judge",
  };
}

export function createConfigSummary(config: LoadedConfig): AppConfigSummary {
  return {
    defaultTemplateId: config.defaultTemplateId,
    templates: config.templateDescriptors,
    providers: Object.values(config.providers).map((provider) => ({
      id: provider.id,
      label: provider.label,
      type: provider.type,
      baseUrl: provider.baseUrl,
      configured: provider.apiKeyEnv ? Boolean(process.env[provider.apiKeyEnv]?.trim()) : true,
    })),
  };
}

function resolveConfigPath(rawPath?: string) {
  const candidate = rawPath?.trim() || "battleagents.config.json";
  return isAbsolute(candidate) ? candidate : resolve(process.cwd(), candidate);
}

function readRawConfig(configPath: string): RawConfig {
  const content = readFileSync(configPath, "utf8");
  return JSON.parse(content) as RawConfig;
}

function resolveProviders(rawProviders?: RawConfig["providers"]) {
  const providers: Record<string, ProviderConfig> = {};
  const merged = { ...defaultProviders, ...(rawProviders ?? {}) };

  for (const [id, rawProvider] of Object.entries(merged)) {
    const base = defaultProviders[id];
    const type = rawProvider.type ?? base?.type;
    const label = rawProvider.label ?? base?.label;
    const baseUrl = rawProvider.baseUrl ?? base?.baseUrl;

    if (!type || !label || !baseUrl) {
      throw new Error(`Provider ${id} is missing type, label, or baseUrl.`);
    }

    providers[id] = {
      id,
      type,
      label,
      baseUrl,
      apiKeyEnv: rawProvider.apiKeyEnv ?? base?.apiKeyEnv,
      apiVersion: rawProvider.apiVersion ?? base?.apiVersion,
    };
  }

  return providers;
}

function resolveJudge(rawJudge?: Partial<JudgeConfig>): JudgeConfig {
  return {
    ...defaultJudge,
    ...rawJudge,
  };
}

function resolveTemplates(
  rawTemplates: RawConfig["templates"],
  providers: Record<string, ProviderConfig>,
  globalJudge: JudgeConfig,
) {
  const templates = rawTemplates ?? [];
  if (templates.length === 0) {
    throw new Error("battleagents.config.json must define at least one template.");
  }

  return Object.fromEntries(
    templates.map((rawTemplate) => {
      if (!rawTemplate.id || !rawTemplate.label || !rawTemplate.description || !rawTemplate.lanes?.length) {
        throw new Error("Each template requires id, label, description, and at least one lane.");
      }

      const lanes = rawTemplate.lanes.map((rawLane) => resolveLane(rawLane, providers));
      const judge = {
        ...globalJudge,
        ...rawTemplate.judge,
      };
      const judgeProvider = providers[judge.providerId];
      if (!judgeProvider) {
        throw new Error(`Judge references unknown provider ${judge.providerId}.`);
      }

      return [
        rawTemplate.id,
        {
          id: rawTemplate.id,
          label: rawTemplate.label,
          description: rawTemplate.description,
          lanes,
          judge,
        } satisfies TemplateConfig,
      ];
    }),
  ) as Record<string, TemplateConfig>;
}

function resolveLane(
  rawLane: Partial<LaneTemplateConfig>,
  providers: Record<string, ProviderConfig>,
): LaneTemplateConfig {
  if (
    !rawLane.id ||
    !rawLane.label ||
    !rawLane.shortLabel ||
    !rawLane.role ||
    !rawLane.sourceType ||
    !rawLane.providerId ||
    !rawLane.model ||
    !rawLane.description ||
    !rawLane.systemPrompt
  ) {
    throw new Error("Each lane requires id, label, shortLabel, role, sourceType, providerId, model, description, and systemPrompt.");
  }

  if (!providers[rawLane.providerId]) {
    throw new Error(`Lane ${rawLane.id} references unknown provider ${rawLane.providerId}.`);
  }

  return {
    id: rawLane.id,
    label: rawLane.label,
    shortLabel: rawLane.shortLabel,
    role: rawLane.role,
    sourceType: rawLane.sourceType,
    providerId: rawLane.providerId,
    model: rawLane.model,
    description: rawLane.description,
    systemPrompt: rawLane.systemPrompt,
    maxOutputTokens: rawLane.maxOutputTokens,
    temperature: rawLane.temperature,
    topP: rawLane.topP,
    webSearch: rawLane.webSearch,
  };
}

function toTemplateDescriptor(
  template: TemplateConfig,
  defaultTemplateId: string,
  providers: Record<string, ProviderConfig>,
): TemplateDescriptor {
  return {
    id: template.id,
    label: template.label,
    description: template.description,
    isDefault: template.id === defaultTemplateId,
    lanes: [
      ...template.lanes.map((lane) => ({
        id: lane.id,
        label: lane.label,
        shortLabel: lane.shortLabel,
        providerType: providers[lane.providerId]?.type ?? "openai",
        providerLabel: providers[lane.providerId]?.label ?? lane.providerId,
        model: lane.model,
        role: lane.role,
        sourceType: lane.sourceType,
        kind: "ai" as const,
      })),
      {
        id: "judge",
        label: template.judge.label,
        shortLabel: template.judge.shortLabel,
        providerType: providers[template.judge.providerId]?.type ?? "openai",
        providerLabel: providers[template.judge.providerId]?.label ?? template.judge.providerId,
        model: template.judge.model,
        role: "Final arbiter",
        sourceType: template.judge.sourceType,
        kind: "judge" as const,
      },
    ],
  };
}
