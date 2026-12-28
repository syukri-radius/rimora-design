use crate::domain::entities::{NodeKind, WorkflowNode};
use crate::domain::repositories::DomainError;

pub const ONTOLOGY_VERSION: &str = "ont-v1.5.0";
pub const POLICY_VERSION: &str = "pol-v1.5.0";
pub const QUARANTINE_CAP_RATIO: f64 = 0.02;

const CANONICAL_NOUNS: &[&str] = &[
    "Intent",
    "SLA",
    "RTM",
    "TestSuite",
    "ApprovalLedger",
    "CodeArtifact",
    "QAReport",
];

pub struct OntologySlicePolicy;

impl OntologySlicePolicy {
    pub fn allowed_for_phase(phase: &str) -> Option<&'static [&'static str]> {
        match phase {
            "S1" => Some(&["Intent", "SLA"]),
            "S2" => Some(&["Intent", "SLA", "RTM", "TestSuite"]),
            "S3" => Some(&["RTM", "TestSuite", "ApprovalLedger", "QAReport"]),
            "S4" => Some(&["RTM", "TestSuite", "CodeArtifact"]),
            "S5" => Some(&["SLA", "ApprovalLedger", "CodeArtifact", "QAReport"]),
            _ => None,
        }
    }

    pub fn validate_slice(phase: &str, slice: &[String]) -> Result<(), DomainError> {
        let Some(allowed) = Self::allowed_for_phase(phase) else {
            return Err(DomainError::OntologyViolation(format!(
                "Unknown RIMORA swimlane phase '{phase}'"
            )));
        };

        if slice.is_empty() {
            return Err(DomainError::OntologyViolation(format!(
                "Ontology slice for phase '{phase}' cannot be empty"
            )));
        }

        for noun in slice {
            if !CANONICAL_NOUNS.contains(&noun.as_str()) {
                return Err(DomainError::OntologyViolation(format!(
                    "Unknown ontology noun '{noun}' (not in {ONTOLOGY_VERSION})"
                )));
            }
            if !allowed.contains(&noun.as_str()) {
                return Err(DomainError::OntologyViolation(format!(
                    "Noun '{noun}' is forbidden in phase '{phase}'. Allowed: {allowed:?}"
                )));
            }
        }
        Ok(())
    }

    pub fn validate_workflow_nodes(nodes: &[WorkflowNode]) -> Result<(), DomainError> {
        if nodes.is_empty() {
            return Err(DomainError::OntologyViolation(
                "Workflow must contain at least one StateGraph node".into(),
            ));
        }
        for node in nodes {
            Self::validate_slice(&node.data.phase, &node.data.ontology_slice)?;
            if node.data.kind == NodeKind::TddCoder
                && node.data.ontology_slice.iter().any(|n| n == "ApprovalLedger")
            {
                return Err(DomainError::OntologyViolation(format!(
                    "Node '{}' (tdd_coder) is forbidden from accessing ApprovalLedger",
                    node.id
                )));
            }
        }
        Ok(())
    }
}
