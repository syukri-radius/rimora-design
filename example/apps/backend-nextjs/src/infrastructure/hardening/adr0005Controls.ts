import { sqliteSpanStore } from "../observability/sqliteSpanStore";

export type BreakerState = "CLOSED" | "OPEN" | "HALF_OPEN";

export interface SiloBreakerStatus {
  tenant_id: string;
  silo_id: string;
  state: BreakerState;
  failure_count: number;
  half_open_successes: number;
  degraded_flag?: "DEGRADED_SOR_UNAVAILABLE";
}

const breakerMap = new Map<string, SiloBreakerStatus>();
const aclEpochMap = new Map<string, number>();

function key(tenantId: string, siloId: string) {
  return `${tenantId}::${siloId}`;
}

export function getSiloBreaker(tenantId = "default", siloId: string): SiloBreakerStatus {
  const k = key(tenantId, siloId);
  if (!breakerMap.has(k)) {
    breakerMap.set(k, {
      tenant_id: tenantId,
      silo_id: siloId,
      state: "CLOSED",
      failure_count: 0,
      half_open_successes: 0,
    });
  }
  return breakerMap.get(k)!;
}

export function recordSiloOutcome(tenantId = "default", siloId: string, ok: boolean): SiloBreakerStatus {
  const b = getSiloBreaker(tenantId, siloId);
  if (ok) {
    if (b.state === "HALF_OPEN") {
      b.half_open_successes += 1;
      if (b.half_open_successes >= 2) {
        b.state = "CLOSED";
        b.failure_count = 0;
        b.half_open_successes = 0;
        delete b.degraded_flag;
      }
    } else {
      b.failure_count = 0;
      b.state = "CLOSED";
      delete b.degraded_flag;
    }
  } else {
    b.failure_count += 1;
    if (b.state === "HALF_OPEN" || b.failure_count >= 5) {
      b.state = "OPEN";
      b.half_open_successes = 0;
      b.degraded_flag = "DEGRADED_SOR_UNAVAILABLE";
    }
  }

  try {
    sqliteSpanStore.ingestOtlpTraces({
      resourceSpans: [
        {
          scopeSpans: [
            {
              spans: [
                {
                  traceId: "00000000000000000000000000000001",
                  spanId: Math.random().toString(16).slice(2, 18).padEnd(16, "0"),
                  name: "l3.silo.breaker_transition",
                  attributes: [
                    { key: "tenant_id", value: { stringValue: tenantId } },
                    { key: "silo.id", value: { stringValue: siloId } },
                    { key: "silo.breaker_state", value: { stringValue: b.state } },
                    { key: "silo.timeout_hit", value: { boolValue: !ok } },
                  ],
                },
              ],
            },
          ],
        },
      ],
    });
  } catch {
    // Non-fatal: breaker state transition must not fail on telemetry write
  }

  return b;
}

export function transitionBreakerHalfOpen(tenantId = "default", siloId: string): SiloBreakerStatus {
  const b = getSiloBreaker(tenantId, siloId);
  if (b.state === "OPEN") {
    b.state = "HALF_OPEN";
    b.half_open_successes = 0;
  }
  return b;
}

export function bumpAclEpoch(tenantId = "default", siloId: string, principalGroup = "default"): number {
  const k = `${tenantId}::${siloId}::${principalGroup}`;
  const next = (aclEpochMap.get(k) ?? 1) + 1;
  aclEpochMap.set(k, next);
  return next;
}

export function getAclEpoch(tenantId = "default", siloId: string, principalGroup = "default"): number {
  return aclEpochMap.get(`${tenantId}::${siloId}::${principalGroup}`) ?? 1;
}

export function compactT1WorkingSet(opts: {
  turns: number;
  tokenUsageRatio: number;
  payloadBytes: number;
  protectedRecords: string[];
}) {
  const shouldCompact = opts.tokenUsageRatio >= 0.75 || opts.turns > 32;
  const offloaded = shouldCompact && opts.payloadBytes > 4096;
  return {
    compacted: shouldCompact,
    offloaded_to_vfs: offloaded,
    retained_invariants: opts.protectedRecords,
  };
}
