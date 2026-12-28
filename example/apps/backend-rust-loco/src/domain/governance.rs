use chrono::{Duration, Utc};
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;

use crate::domain::entities::{
    GateRequestManifest, HoldRecord, ReleaseSealedEvent, SealStatus,
};
use crate::domain::ontology::{ONTOLOGY_VERSION, POLICY_VERSION};

/// DEC-02: Allowed transitions for the Seal Lifecycle State Machine.
pub fn can_transition_seal(from: &SealStatus, to: &SealStatus) -> bool {
    matches!(
        (from, to),
        (SealStatus::Sealed, SealStatus::Stale)
            | (SealStatus::Sealed, SealStatus::Waived)
            | (SealStatus::Stale, SealStatus::Resealed)
            | (SealStatus::Waived, SealStatus::Resealed)
            | (SealStatus::Waived, SealStatus::Stale)
            | (SealStatus::Resealed, SealStatus::Stale)
            | (SealStatus::Resealed, SealStatus::Waived)
    )
}

/// DEC-01: Canonical SHA-256 request_hash binding approval decisions to exact gate payloads.
pub fn build_gate_request_manifest(
    gate_id: &str,
    thread_id: &str,
    artifacts: &BTreeMap<String, String>,
    ontology_version: &str,
    policy_version: &str,
) -> GateRequestManifest {
    let serialized = serde_json::to_vec(artifacts).unwrap_or_default();
    let artifact_sha256 = hex::encode(Sha256::digest(&serialized));
    let payload = format!("{gate_id}|{thread_id}|{ontology_version}|{policy_version}|{artifact_sha256}");
    let request_hash = hex::encode(Sha256::digest(payload.as_bytes()));

    GateRequestManifest {
        gate_id: gate_id.to_string(),
        thread_id: thread_id.to_string(),
        ontology_version: if ontology_version.is_empty() {
            ONTOLOGY_VERSION.to_string()
        } else {
            ontology_version.to_string()
        },
        policy_version: if policy_version.is_empty() {
            POLICY_VERSION.to_string()
        } else {
            policy_version.to_string()
        },
        artifact_sha256,
        request_hash,
        created_at: Utc::now().to_rfc3339(),
    }
}

/// DEC-06: Construct a structured HoldRecord preserving origin and legal resume targets.
pub fn create_hold_record(
    origin_gate: &str,
    origin_workflow: &str,
    reason_code: &str,
    allowed_resume_targets: Vec<String>,
    retry_budget: u32,
    sla_hours: i64,
) -> HoldRecord {
    let opened = Utc::now();
    let sla_due = opened + Duration::hours(sla_hours);
    HoldRecord {
        origin_gate: origin_gate.to_string(),
        origin_workflow: origin_workflow.to_string(),
        reason_code: reason_code.to_string(),
        invalidation_set: Vec::new(),
        allowed_resume_targets,
        retry_budget,
        sla_due: sla_due.to_rfc3339(),
        opened_at: opened.to_rfc3339(),
    }
}

/// DEC-07: Build an idempotent release_sealed event for the OpsStartGuard boundary.
pub fn create_release_sealed_event(
    release_id: &str,
    seal_hash: &str,
    parent_run_id: &str,
    ontology_version: &str,
) -> ReleaseSealedEvent {
    ReleaseSealedEvent {
        event_type: "release_sealed".to_string(),
        idempotency_key: format!("{release_id}:{seal_hash}"),
        release_id: release_id.to_string(),
        seal_hash: seal_hash.to_string(),
        parent_run_id: parent_run_id.to_string(),
        ontology_version: ontology_version.to_string(),
        emitted_at: Utc::now().to_rfc3339(),
    }
}
