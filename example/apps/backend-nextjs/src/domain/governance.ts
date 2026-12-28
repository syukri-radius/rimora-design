import crypto from "node:crypto";
import {
  GateRequestManifest,
  HoldRecord,
  ReleaseSealedEvent,
  SealStatus,
} from "./entities";
import { ONTOLOGY_VERSION, POLICY_VERSION } from "./ontology";

/**
 * DEC-02: Allowed transitions for the Seal Lifecycle State Machine.
 */
const SEAL_TRANSITIONS: Record<SealStatus, ReadonlySet<SealStatus>> = {
  SEALED: new Set(["STALE", "WAIVED"]),
  STALE: new Set(["RESEALED"]),
  WAIVED: new Set(["RESEALED", "STALE"]),
  RESEALED: new Set(["STALE", "WAIVED"]),
};

export function canTransitionSeal(from: SealStatus, to: SealStatus): boolean {
  return SEAL_TRANSITIONS[from]?.has(to) ?? false;
}

/**
 * DEC-01: Canonical SHA-256 request_hash binding approval decisions to exact gate payloads.
 */
export function buildGateRequestManifest(
  gateId: string,
  threadId: string,
  artifacts: Record<string, string>,
  ontologyVersion: string = ONTOLOGY_VERSION,
  policyVersion: string = POLICY_VERSION
): GateRequestManifest {
  const sortedKeys = Object.keys(artifacts).sort();
  const canonicalArtifacts = Object.fromEntries(sortedKeys.map((k) => [k, artifacts[k]]));
  const artifactSha256 = crypto
    .createHash("sha256")
    .update(JSON.stringify(canonicalArtifacts))
    .digest("hex");
  const requestHash = crypto
    .createHash("sha256")
    .update(`${gateId}|${threadId}|${ontologyVersion}|${policyVersion}|${artifactSha256}`)
    .digest("hex");

  return {
    gate_id: gateId,
    thread_id: threadId,
    ontology_version: ontologyVersion,
    policy_version: policyVersion,
    artifact_sha256: artifactSha256,
    request_hash: requestHash,
    created_at: new Date().toISOString(),
  };
}

/**
 * DEC-06: Construct a structured HoldRecord preserving origin and legal resume targets.
 */
export function createHoldRecord(
  originGate: string,
  originWorkflow: "DELIVERY" | "OPS",
  reasonCode: string,
  allowedResumeTargets: string[],
  retryBudget = 3,
  slaHours = 24
): HoldRecord {
  const openedAt = new Date();
  const slaDue = new Date(openedAt.getTime() + slaHours * 3600 * 1000);
  return {
    origin_gate: originGate,
    origin_workflow: originWorkflow,
    reason_code: reasonCode,
    invalidation_set: [],
    allowed_resume_targets: allowedResumeTargets,
    retry_budget: retryBudget,
    sla_due: slaDue.toISOString(),
    opened_at: openedAt.toISOString(),
  };
}

/**
 * DEC-07: Build an idempotent release_sealed event for the OpsStartGuard boundary.
 */
export function createReleaseSealedEvent(
  releaseId: string,
  sealHash: string,
  parentRunId: string,
  ontologyVersion: string = ONTOLOGY_VERSION
): ReleaseSealedEvent {
  return {
    event_type: "release_sealed",
    idempotency_key: `${releaseId}:${sealHash}`,
    release_id: releaseId,
    seal_hash: sealHash,
    parent_run_id: parentRunId,
    ontology_version: ontologyVersion,
    emitted_at: new Date().toISOString(),
  };
}
