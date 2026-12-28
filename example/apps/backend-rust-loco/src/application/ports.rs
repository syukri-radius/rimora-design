use async_trait::async_trait;
use tokio::sync::broadcast;
use crate::domain::entities::{SdlcThread, SseThreadEvent, Workflow};
use crate::domain::repositories::DomainError;

#[async_trait]
pub trait EmbeddingProvider: Send + Sync {
    fn dimension(&self) -> usize;
    async fn embed_text(&self, text: &str) -> Result<Vec<f32>, DomainError>;
}

pub trait ThreadStreamBus: Send + Sync {
    fn publish(&self, event: SseThreadEvent);
    fn history(&self, thread_id: &str) -> Vec<SseThreadEvent>;
    fn subscribe(&self) -> broadcast::Receiver<SseThreadEvent>;
}

#[async_trait]
pub trait MultiAgentEngine: Send + Sync {
    async fn run_until_gate_or_end(
        &self,
        workflow: &Workflow,
        thread: SdlcThread,
    ) -> Result<SdlcThread, DomainError>;

    async fn resume_after_approval(
        &self,
        workflow: &Workflow,
        thread: SdlcThread,
    ) -> Result<SdlcThread, DomainError>;
}
