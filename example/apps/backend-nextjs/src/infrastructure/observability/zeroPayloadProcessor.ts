import crypto from "crypto";

/**
 * D3/D8 Zero-Payload Privacy Firewall & GenAiSpanProcessor.
 * Strips raw prompts, completions, and silo rows at the SDK/ingest boundary,
 * and stamps `rimora.backend_runtime = "ts-nextjs"`.
 */

const FORBIDDEN_PAYLOAD_KEYS = new Set([
  "gen_ai.prompt",
  "gen_ai.completion",
  "gen_ai.content",
  "silo.raw_row",
  "input",
  "output",
  "messages",
  "prompt",
  "completion",
  "raw_payload",
]);

export interface ParsedTraceparent {
  version: string;
  traceId: string;
  parentSpanId: string;
  traceFlags: string;
}

export function parseTraceparent(header: string | null | undefined): ParsedTraceparent | null {
  if (!header) return null;
  const parts = header.trim().split("-");
  if (parts.length !== 4) return null;
  const [version, traceId, parentSpanId, traceFlags] = parts;
  if (!/^[0-9a-f]{2}$/i.test(version) || !/^[0-9a-f]{32}$/i.test(traceId) || !/^[0-9a-f]{16}$/i.test(parentSpanId)) {
    return null;
  }
  return { version, traceId: traceId.toLowerCase(), parentSpanId: parentSpanId.toLowerCase(), traceFlags };
}

export function generateTraceparent(existingTraceId?: string): string {
  const traceId = existingTraceId && /^[0-9a-f]{32}$/i.test(existingTraceId)
    ? existingTraceId.toLowerCase()
    : crypto.randomBytes(16).toString("hex");
  const spanId = crypto.randomBytes(8).toString("hex");
  return `00-${traceId}-${spanId}-01`;
}

export function sanitizeSpanAttributes(
  raw: Record<string, unknown> | undefined | null
): Record<string, string | number | boolean> {
  const clean: Record<string, string | number | boolean> = {
    "rimora.backend_runtime": "ts-nextjs",
  };
  if (!raw) return clean;

  for (const [key, val] of Object.entries(raw)) {
    const lower = key.toLowerCase();
    if (FORBIDDEN_PAYLOAD_KEYS.has(lower) || lower.endsWith(".prompt") || lower.endsWith(".completion")) {
      continue;
    }
    if (typeof val === "string" || typeof val === "number" || typeof val === "boolean") {
      clean[key] = val;
    } else if (val !== null && val !== undefined) {
      clean[key] = JSON.stringify(val);
    }
  }
  return clean;
}

/**
 * D4 TokenCostProcessor: computes rimora.cost_usd from token usage & versioned pricing.
 */
const DEFAULT_PRICING: Record<string, { inputPer1k: number; outputPer1k: number }> = {
  "gpt-4o": { inputPer1k: 0.0025, outputPer1k: 0.01 },
  "gpt-4o-mini": { inputPer1k: 0.00015, outputPer1k: 0.0006 },
  "claude-3-5-sonnet": { inputPer1k: 0.003, outputPer1k: 0.015 },
  "default": { inputPer1k: 0.001, outputPer1k: 0.002 },
};

export function computeCostUsd(
  modelId: string | undefined,
  inputTokens: number,
  outputTokens: number
): number {
  const pricing = (modelId && DEFAULT_PRICING[modelId]) || DEFAULT_PRICING["default"];
  const cost = (inputTokens / 1000) * pricing.inputPer1k + (outputTokens / 1000) * pricing.outputPer1k;
  return Math.round(cost * 1_000_000) / 1_000_000;
}
