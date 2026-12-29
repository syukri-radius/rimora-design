import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { computeCostUsd, sanitizeSpanAttributes } from "./zeroPayloadProcessor";

const dbPath =
  process.env.RIMORA_DB_PATH ||
  path.resolve(process.cwd(), "../../shared/data/rimora.sqlite");

let _db: Database.Database | null = null;
function getDb(): Database.Database {
  if (_db) return _db;
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const conn = new Database(dbPath);
  conn.pragma("journal_mode = WAL");
  conn.pragma("busy_timeout = 5000");
  conn.exec(`
    CREATE TABLE IF NOT EXISTS otel_spans (
      span_id TEXT PRIMARY KEY,
      trace_id TEXT NOT NULL,
      parent_span_id TEXT,
      name TEXT NOT NULL,
      kind TEXT NOT NULL DEFAULT 'INTERNAL',
      start_time_ns INTEGER NOT NULL,
      end_time_ns INTEGER NOT NULL,
      status_code TEXT NOT NULL DEFAULT 'UNSET',
      attributes_json TEXT NOT NULL DEFAULT '{}',
      tenant_id TEXT NOT NULL DEFAULT 'default',
      thread_id TEXT,
      checkpoint_id TEXT,
      seal_id TEXT,
      ont_version TEXT,
      backend_runtime TEXT NOT NULL,
      cost_usd REAL NOT NULL DEFAULT 0.0,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_otel_trace ON otel_spans(trace_id);
    CREATE INDEX IF NOT EXISTS idx_otel_thread ON otel_spans(thread_id);
  `);
  _db = conn;
  return _db;
}

export interface OtlpKeyValue {
  key: string;
  value?: { stringValue?: string; intValue?: string | number; doubleValue?: number; boolValue?: boolean };
}

export interface OtlpSpan {
  traceId: string;
  spanId: string;
  parentSpanId?: string;
  name: string;
  kind?: string | number;
  startTimeUnixNano?: string | number;
  endTimeUnixNano?: string | number;
  status?: { code?: string | number };
  attributes?: OtlpKeyValue[];
}

export interface OtlpTraceRequest {
  resourceSpans?: Array<{
    resource?: { attributes?: OtlpKeyValue[] };
    scopeSpans?: Array<{
      spans?: OtlpSpan[];
    }>;
  }>;
}

function extractAttrs(kvList?: OtlpKeyValue[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (!kvList) return out;
  for (const kv of kvList) {
    if (!kv.value) continue;
    if (kv.value.stringValue !== undefined) out[kv.key] = kv.value.stringValue;
    else if (kv.value.intValue !== undefined) out[kv.key] = Number(kv.value.intValue);
    else if (kv.value.doubleValue !== undefined) out[kv.key] = kv.value.doubleValue;
    else if (kv.value.boolValue !== undefined) out[kv.key] = kv.value.boolValue;
  }
  return out;
}

export class SqliteSpanStore {
  ingestOtlpTraces(payload: OtlpTraceRequest): { accepted: number; rejected: number } {
    const db = getDb();
    const insert = db.prepare(`
      INSERT OR REPLACE INTO otel_spans (
        span_id, trace_id, parent_span_id, name, kind,
        start_time_ns, end_time_ns, status_code, attributes_json,
        tenant_id, thread_id, checkpoint_id, seal_id, ont_version,
        backend_runtime, cost_usd, created_at
      ) VALUES (
        @span_id, @trace_id, @parent_span_id, @name, @kind,
        @start_time_ns, @end_time_ns, @status_code, @attributes_json,
        @tenant_id, @thread_id, @checkpoint_id, @seal_id, @ont_version,
        @backend_runtime, @cost_usd, @created_at
      )
    `);

    let accepted = 0;
    let rejected = 0;
    const now = new Date().toISOString();

    const tx = db.transaction(() => {
      for (const rs of payload.resourceSpans ?? []) {
        const resAttrs = extractAttrs(rs.resource?.attributes);
        for (const ss of rs.scopeSpans ?? []) {
          for (const span of ss.spans ?? []) {
            if (!span.traceId || !span.spanId || !span.name) {
              rejected++;
              continue;
            }
            const rawAttrs = { ...resAttrs, ...extractAttrs(span.attributes) };
            const cleanAttrs = sanitizeSpanAttributes(rawAttrs);
            const inputTokens = Number(cleanAttrs["gen_ai.usage.input_tokens"] ?? 0);
            const outputTokens = Number(cleanAttrs["gen_ai.usage.output_tokens"] ?? 0);
            const modelId = typeof cleanAttrs["gen_ai.request.model"] === "string"
              ? cleanAttrs["gen_ai.request.model"]
              : undefined;
            const costUsd = computeCostUsd(modelId, inputTokens, outputTokens);
            cleanAttrs["rimora.cost_usd"] = costUsd;

            insert.run({
              span_id: span.spanId,
              trace_id: span.traceId,
              parent_span_id: span.parentSpanId ?? null,
              name: span.name,
              kind: String(span.kind ?? "INTERNAL"),
              start_time_ns: Number(span.startTimeUnixNano ?? Date.now() * 1_000_000),
              end_time_ns: Number(span.endTimeUnixNano ?? Date.now() * 1_000_000),
              status_code: String(span.status?.code ?? "UNSET"),
              attributes_json: JSON.stringify(cleanAttrs),
              tenant_id: String(cleanAttrs["tenant_id"] ?? "default"),
              thread_id: cleanAttrs["thread_id"] ? String(cleanAttrs["thread_id"]) : null,
              checkpoint_id: cleanAttrs["checkpoint_id"] ? String(cleanAttrs["checkpoint_id"]) : null,
              seal_id: cleanAttrs["seal_id"] ? String(cleanAttrs["seal_id"]) : null,
              ont_version: cleanAttrs["ont.version"] ? String(cleanAttrs["ont.version"]) : null,
              backend_runtime: String(cleanAttrs["rimora.backend_runtime"] ?? "ts-nextjs"),
              cost_usd: costUsd,
              created_at: now,
            });
            accepted++;
          }
        }
      }
    });

    tx();
    return { accepted, rejected };
  }

  queryTraces(opts: { threadId?: string; traceId?: string; limit?: number }) {
    const db = getDb();
    const limit = Math.min(opts.limit ?? 100, 500);
    if (opts.traceId) {
      return db
        .prepare("SELECT * FROM otel_spans WHERE trace_id = ? ORDER BY start_time_ns ASC LIMIT ?")
        .all(opts.traceId, limit);
    }
    if (opts.threadId) {
      return db
        .prepare("SELECT * FROM otel_spans WHERE thread_id = ? ORDER BY start_time_ns ASC LIMIT ?")
        .all(opts.threadId, limit);
    }
    return db
      .prepare("SELECT * FROM otel_spans ORDER BY start_time_ns DESC LIMIT ?")
      .all(limit);
  }

  queryMetrics() {
    const db = getDb();
    const byRuntime = db
      .prepare(`
        SELECT backend_runtime, COUNT(*) as span_count, ROUND(SUM(cost_usd), 6) as total_cost_usd,
               ROUND(AVG((end_time_ns - start_time_ns) / 1000000.0), 2) as avg_latency_ms
        FROM otel_spans
        GROUP BY backend_runtime
      `)
      .all();

    const byPhase = db
      .prepare(`
        SELECT name, COUNT(*) as span_count, ROUND(SUM(cost_usd), 6) as total_cost_usd,
               ROUND(AVG((end_time_ns - start_time_ns) / 1000000.0), 2) as avg_latency_ms
        FROM otel_spans
        GROUP BY name
        ORDER BY span_count DESC
        LIMIT 20
      `)
      .all();

    return { by_runtime: byRuntime, by_phase: byPhase };
  }
}

export const sqliteSpanStore = new SqliteSpanStore();
