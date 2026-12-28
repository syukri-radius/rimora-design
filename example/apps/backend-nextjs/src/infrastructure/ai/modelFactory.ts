import { ChatOpenAI } from "@langchain/openai";
import { NodeKind } from "../../domain/entities";

export interface OpenCodeModelConfig {
  provider: "opencode-go" | "openai" | "offline";
  apiKey?: string;
  baseUrl?: string;
  model: string;
}

const DEFAULT_OPENCODE_BASE_URL = "https://opencode.ai/zen/go/v1";

/**
 * Resolve API credentials and per-node-kind model for OpenCode Go AI API
 * (OpenAI-compatible endpoint) with fallback to standard OpenAI env vars.
 */
export function resolveModelConfig(nodeKind: NodeKind): OpenCodeModelConfig {
  const opencodeKey = process.env.OPENCODE_API_KEY;
  const openaiKey = process.env.OPENAI_API_KEY;
  const apiKey = opencodeKey || openaiKey;

  if (!apiKey) {
    return { provider: "offline", model: "offline-deterministic" };
  }

  const isOpenCode = Boolean(opencodeKey);
  const baseUrl =
    process.env.OPENCODE_BASE_URL ||
    process.env.OPENAI_BASE_URL ||
    (isOpenCode ? DEFAULT_OPENCODE_BASE_URL : undefined);

  const fallbackModel =
    process.env.RIMORA_MODEL_DEFAULT ||
    process.env.OPENCODE_MODEL ||
    (isOpenCode ? "glm-5" : "gpt-4o-mini");

  const modelByKind: Record<NodeKind, string | undefined> = {
    intake: process.env.RIMORA_MODEL_INTAKE,
    design_tdd: process.env.RIMORA_MODEL_DESIGN,
    hitl_gate: process.env.RIMORA_MODEL_DEFAULT,
    tdd_coder: process.env.RIMORA_MODEL_CODER,
    qa_verify: process.env.RIMORA_MODEL_QA,
  };

  return {
    provider: isOpenCode ? "opencode-go" : "openai",
    apiKey,
    baseUrl,
    model: modelByKind[nodeKind] || fallbackModel,
  };
}

export function createChatModel(nodeKind: NodeKind, streaming = false): {
  config: OpenCodeModelConfig;
  llm: ChatOpenAI | null;
} {
  const config = resolveModelConfig(nodeKind);
  if (config.provider === "offline" || !config.apiKey) {
    return { config, llm: null };
  }

  const llm = new ChatOpenAI({
    model: config.model,
    temperature: 0,
    streaming,
    apiKey: config.apiKey,
    ...(config.baseUrl ? { configuration: { baseURL: config.baseUrl } } : {}),
  });

  return { config, llm };
}
