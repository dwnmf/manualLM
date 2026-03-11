import type { ProjectConfig } from "../../config/project.js";

const DEFAULT_RESPONSES_URL = "https://chatgpt.com/backend-api/codex/responses";
const DEFAULT_MODELS_URL = "https://chatgpt.com/backend-api/models";

export interface OpenAIEndpointConfig {
  baseUrl?: string;
  apiKey?: string;
  responsesUrl: string;
  modelsUrl: string;
  isCustomEndpoint: boolean;
}

export function resolveOpenAIEndpointConfig(
  projectConfig: ProjectConfig | null,
): OpenAIEndpointConfig {
  const baseUrl = normalizeBaseUrl(
    process.env.HELIOS_OPENAI_BASE_URL ?? projectConfig?.openai?.baseUrl,
  );
  const apiKey = normalizeValue(
    process.env.HELIOS_OPENAI_API_KEY ?? resolveApiKeyFromEnv(projectConfig),
  );

  if (!baseUrl) {
    return {
      apiKey,
      responsesUrl: DEFAULT_RESPONSES_URL,
      modelsUrl: DEFAULT_MODELS_URL,
      isCustomEndpoint: false,
    };
  }

  return {
    baseUrl,
    apiKey,
    responsesUrl: `${baseUrl}/responses`,
    modelsUrl: `${baseUrl}/models`,
    isCustomEndpoint: true,
  };
}

function resolveApiKeyFromEnv(projectConfig: ProjectConfig | null): string | undefined {
  const envName = normalizeValue(projectConfig?.openai?.apiKeyEnv);
  if (!envName) return undefined;
  return process.env[envName];
}

function normalizeBaseUrl(value: string | undefined): string | undefined {
  const trimmed = normalizeValue(value);
  if (!trimmed) return undefined;
  return trimmed.replace(/\/+$/, "");
}

function normalizeValue(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}
