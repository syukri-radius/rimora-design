use async_trait::async_trait;
use crate::domain::entities::{ApprovalRecord, RagChunk, RagSearchHit, SdlcThread, Workflow};

#[derive(Debug, thiserror::Error)]
pub enum DomainError {
    #[error("Entity not found: {0}")]
    NotFound(String),
    #[error("Invalid workflow state transition: {0}")]
    InvalidState(String),
    #[error("Ontology Slice Violation: {0}")]
    OntologyViolation(String),
    #[error("Infrastructure failure: {0}")]
    Infra(String),
}

#[async_trait]
pub trait WorkflowRepository: Send + Sync {
    async fn save(&self, workflow: &Workflow) -> Result<Workflow, DomainError>;
    async fn find_by_id(&self, id: &str) -> Result<Option<Workflow>, DomainError>;
    async fn list_all(&self) -> Result<Vec<Workflow>, DomainError>;
}

#[async_trait]
pub trait ThreadRepository: Send + Sync {
    async fn save(&self, thread: &SdlcThread) -> Result<SdlcThread, DomainError>;
    async fn find_by_id(&self, id: &str) -> Result<Option<SdlcThread>, DomainError>;
    async fn record_approval(&self, record: &ApprovalRecord) -> Result<(), DomainError>;
}

#[async_trait]
pub trait VectorRagRepository: Send + Sync {
    async fn upsert_chunk(&self, chunk: &RagChunk, embedding: &[f32]) -> Result<RagChunk, DomainError>;
    async fn search_scoped_slice(
        &self,
        query_embedding: &[f32],
        phase: &str,
        ontology_slice: &[String],
        top_k: usize,
    ) -> Result<Vec<RagSearchHit>, DomainError>;
}
