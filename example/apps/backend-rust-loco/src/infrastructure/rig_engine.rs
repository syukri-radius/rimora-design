use async_trait::async_trait;
use chrono::Utc;
use rig_core::completion::{AssistantContent, CompletionRequest};
use std::sync::Arc;

use crate::application::ports::{EmbeddingProvider, MultiAgentEngine, ThreadStreamBus};
use crate::domain::entities::{
    NodeKind, SdlcThread, SseEventType, SseThreadEvent, ThreadStatus, Workflow, WorkflowNode,
};
use crate::domain::ontology::{OntologySlicePolicy, ONTOLOGY_VERSION};
use crate::domain::repositories::{DomainError, VectorRagRepository};
use crate::infrastructure::model_factory::{build_openai_compat_client, resolve_model_config};

pub struct RigSdlcEngine {
    vector_repo: Arc<dyn VectorRagRepository>,
    embedder: Arc<dyn EmbeddingProvider>,
    stream_bus: Arc<dyn ThreadStreamBus>,
}

impl RigSdlcEngine {
    pub fn new(
        vector_repo: Arc<dyn VectorRagRepository>,
        embedder: Arc<dyn EmbeddingProvider>,
        stream_bus: Arc<dyn ThreadStreamBus>,
    ) -> Self {
        Self {
            vector_repo,
            embedder,
            stream_bus,
        }
    }

    fn emit(
        &self,
        thread_id: &str,
        node_id: &str,
        phase: &str,
        status: ThreadStatus,
        event_type: SseEventType,
        delta: impl Into<String>,
    ) {
        self.stream_bus.publish(SseThreadEvent {
            event_type,
            thread_id: thread_id.to_string(),
            node_id: node_id.to_string(),
            phase: phase.to_string(),
            status,
            delta: delta.into(),
            ontology_version: ONTOLOGY_VERSION.to_string(),
            timestamp: Utc::now().to_rfc3339(),
        });
    }

    async fn invoke_rig_agent(
        &self,
        thread_id: &str,
        node: &WorkflowNode,
        intent: &str,
    ) -> Result<String, DomainError> {
        OntologySlicePolicy::validate_slice(&node.data.phase, &node.data.ontology_slice)?;

        let q_vec = self.embedder.embed_text(intent).await?;
        let hits = self
            .vector_repo
            .search_scoped_slice(&q_vec, &node.data.phase, &node.data.ontology_slice, 2)
            .await?;

        self.emit(
            thread_id,
            &node.id,
            &node.data.phase,
            ThreadStatus::Running,
            SseEventType::RagSlice,
            format!(
                "sqlite-vec slice [{}] -> {} match(es)",
                node.data.ontology_slice.join(","),
                hits.len()
            ),
        );

        let rag_ctx = if hits.is_empty() {
            "no-prior-vec0-chunks".to_string()
        } else {
            hits.iter()
                .map(|h| format!("[{} d={:.3}] {}", h.ontology_noun, h.distance, h.content))
                .collect::<Vec<_>>()
                .join(" | ")
        };

        let slice = node.data.ontology_slice.join(", ");
        let model_cfg = resolve_model_config(&node.data.kind);
        let Some(client) = build_openai_compat_client(&model_cfg) else {
            let text = format!(
                "[Rust Loco + Rig + sqlite-vec | offline] Phase={} ({:?}) | Slice=[{}] | Vec0Context=({}) | Intent=\"{}\"",
                node.data.phase, node.data.kind, slice, rag_ctx, intent
            );
            for tok in text.split_whitespace().take(12) {
                self.emit(
                    thread_id,
                    &node.id,
                    &node.data.phase,
                    ThreadStatus::Running,
                    SseEventType::TokenDelta,
                    format!("{tok} "),
                );
            }
            return Ok(text);
        };

        let model = client.completion(&model_cfg.model);
        let request = CompletionRequest::new(intent)
            .preamble(format!(
                "You are RIMORA {} ({}, provider={}, model={}). Scoped Enterprise Ontology Slice: [{}]. Retrieved sqlite-vec context: {}. Produce a concise SDLC artifact.",
                node.data.phase, node.data.label, model_cfg.provider, model_cfg.model, slice, rag_ctx
            ));

        let response = model
            .call(request)
            .await
            .map_err(|e| DomainError::Infra(format!("Rig prompt error: {e}")))?;
        let out = response
            .choice
            .iter()
            .filter_map(|block| match block {
                AssistantContent::Text(text) => Some(text.text.as_str()),
                _ => None,
            })
            .collect::<Vec<_>>()
            .join("");

        let preview: String = out.chars().take(160).collect();
        self.emit(
            thread_id,
            &node.id,
            &node.data.phase,
            ThreadStatus::Running,
            SseEventType::TokenDelta,
            preview,
        );
        Ok(out)
    }

    async fn step_graph(
        &self,
        workflow: &Workflow,
        mut thread: SdlcThread,
        start_node_id: String,
    ) -> Result<SdlcThread, DomainError> {
        let mut cursor = Some(start_node_id);

        while let Some(node_id) = cursor {
            let Some(node) = workflow.nodes.iter().find(|n| n.id == node_id) else {
                break;
            };

            OntologySlicePolicy::validate_slice(&node.data.phase, &node.data.ontology_slice)?;
            thread.current_node_id = node.id.clone();

            self.emit(
                &thread.id,
                &node.id,
                &node.data.phase,
                ThreadStatus::Running,
                SseEventType::NodeStart,
                format!("Entering {}", node.data.label),
            );

            if node.data.kind == NodeKind::HitlGate {
                let msg = "Paused at Rust Durable HITL Gate — awaiting ApprovalLedger decision.";
                thread.status = ThreadStatus::WaitingApproval;
                thread.artifacts.insert(node.id.clone(), msg.into());
                thread.updated_at = Utc::now().to_rfc3339();
                self.emit(
                    &thread.id,
                    &node.id,
                    &node.data.phase,
                    ThreadStatus::WaitingApproval,
                    SseEventType::HitlInterrupt,
                    msg,
                );
                return Ok(thread);
            }

            let artifact = self.invoke_rig_agent(&thread.id, node, &thread.intent).await?;
            thread.artifacts.insert(node.id.clone(), artifact);

            self.emit(
                &thread.id,
                &node.id,
                &node.data.phase,
                ThreadStatus::Running,
                SseEventType::NodeComplete,
                format!("Completed {}", node.id),
            );

            cursor = workflow
                .edges
                .iter()
                .find(|e| e.source == node.id)
                .map(|e| e.target.clone());
        }

        thread.status = ThreadStatus::Completed;
        thread.updated_at = Utc::now().to_rfc3339();
        self.emit(
            &thread.id,
            &thread.current_node_id,
            "S3",
            ThreadStatus::Completed,
            SseEventType::ThreadComplete,
            "All SDLC phases sealed.",
        );
        Ok(thread)
    }
}

#[async_trait]
impl MultiAgentEngine for RigSdlcEngine {
    async fn run_until_gate_or_end(
        &self,
        workflow: &Workflow,
        thread: SdlcThread,
    ) -> Result<SdlcThread, DomainError> {
        let start = thread.current_node_id.clone();
        self.step_graph(workflow, thread, start).await
    }

    async fn resume_after_approval(
        &self,
        workflow: &Workflow,
        mut thread: SdlcThread,
    ) -> Result<SdlcThread, DomainError> {
        let next = workflow
            .edges
            .iter()
            .find(|e| e.source == thread.current_node_id)
            .map(|e| e.target.clone());

        let Some(next_node_id) = next else {
            thread.status = ThreadStatus::Completed;
            thread.updated_at = Utc::now().to_rfc3339();
            self.emit(
                &thread.id,
                &thread.current_node_id,
                "S3",
                ThreadStatus::Completed,
                SseEventType::ThreadComplete,
                "Workflow completed.",
            );
            return Ok(thread);
        };

        thread.status = ThreadStatus::Running;
        self.step_graph(workflow, thread, next_node_id).await
    }
}
