use chrono::Utc;
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, HashSet};
use std::sync::Arc;
use uuid::Uuid;

use crate::application::ports::{EmbeddingProvider, MultiAgentEngine};
use crate::domain::entities::{
    ApprovalRecord, GateDecision, RagChunk, RagSearchHit, SdlcThread, ThreadStatus, Workflow,
    WorkflowEdge, WorkflowNode,
};
use crate::domain::ontology::{OntologySlicePolicy, ONTOLOGY_VERSION};
use crate::domain::repositories::{
    DomainError, ThreadRepository, VectorRagRepository, WorkflowRepository,
};

pub struct SdlcOrchestrationUseCases {
    workflow_repo: Arc<dyn WorkflowRepository>,
    thread_repo: Arc<dyn ThreadRepository>,
    vector_repo: Arc<dyn VectorRagRepository>,
    embedder: Arc<dyn EmbeddingProvider>,
    engine: Arc<dyn MultiAgentEngine>,
}

impl SdlcOrchestrationUseCases {
    pub fn new(
        workflow_repo: Arc<dyn WorkflowRepository>,
        thread_repo: Arc<dyn ThreadRepository>,
        vector_repo: Arc<dyn VectorRagRepository>,
        embedder: Arc<dyn EmbeddingProvider>,
        engine: Arc<dyn MultiAgentEngine>,
    ) -> Self {
        Self {
            workflow_repo,
            thread_repo,
            vector_repo,
            embedder,
            engine,
        }
    }

    pub async fn save_workflow(
        &self,
        id: Option<String>,
        name: String,
        version: String,
        nodes: Vec<WorkflowNode>,
        edges: Vec<WorkflowEdge>,
    ) -> Result<Workflow, DomainError> {
        OntologySlicePolicy::validate_workflow_nodes(&nodes)?;
        let wf = Workflow {
            id: id.unwrap_or_else(|| Uuid::new_v4().to_string()),
            name,
            version,
            nodes,
            edges,
            created_at: Utc::now().to_rfc3339(),
        };
        self.workflow_repo.save(&wf).await
    }

    pub async fn list_workflows(&self) -> Result<Vec<Workflow>, DomainError> {
        self.workflow_repo.list_all().await
    }

    pub async fn get_thread(&self, thread_id: &str) -> Result<Option<SdlcThread>, DomainError> {
        self.thread_repo.find_by_id(thread_id).await
    }

    pub async fn index_ontology_chunk(
        &self,
        phase: String,
        ontology_noun: String,
        content: String,
    ) -> Result<RagChunk, DomainError> {
        OntologySlicePolicy::validate_slice(&phase, std::slice::from_ref(&ontology_noun))?;
        let vec = self.embedder.embed_text(&content).await?;
        let chunk = RagChunk {
            chunk_id: Uuid::new_v4().to_string(),
            phase,
            ontology_noun,
            content,
            created_at: Utc::now().to_rfc3339(),
        };
        self.vector_repo.upsert_chunk(&chunk, &vec).await
    }

    pub async fn search_ontology_slice(
        &self,
        query: &str,
        phase: &str,
        ontology_slice: &[String],
        top_k: usize,
    ) -> Result<Vec<RagSearchHit>, DomainError> {
        OntologySlicePolicy::validate_slice(phase, ontology_slice)?;
        let q_vec = self.embedder.embed_text(query).await?;
        self.vector_repo
            .search_scoped_slice(&q_vec, phase, ontology_slice, top_k)
            .await
    }

    pub async fn start_thread(&self, workflow_id: &str, intent: String) -> Result<SdlcThread, DomainError> {
        let wf = self
            .workflow_repo
            .find_by_id(workflow_id)
            .await?
            .ok_or_else(|| DomainError::NotFound(format!("Workflow {workflow_id}")))?;

        OntologySlicePolicy::validate_workflow_nodes(&wf.nodes)?;

        let targets: HashSet<&str> = wf.edges.iter().map(|e| e.target.as_str()).collect();
        let entry = wf
            .nodes
            .iter()
            .find(|n| !targets.contains(n.id.as_str()))
            .or_else(|| wf.nodes.first())
            .ok_or_else(|| DomainError::InvalidState("Workflow contains zero nodes".into()))?;

        let initial = SdlcThread {
            id: Uuid::new_v4().to_string(),
            workflow_id: wf.id.clone(),
            current_node_id: entry.id.clone(),
            status: ThreadStatus::Running,
            intent,
            artifacts: BTreeMap::new(),
            ontology_version: ONTOLOGY_VERSION.into(),
            updated_at: Utc::now().to_rfc3339(),
        };

        self.thread_repo.save(&initial).await?;
        let progressed = self.engine.run_until_gate_or_end(&wf, initial).await?;
        self.thread_repo.save(&progressed).await
    }

    pub async fn decide_hitl_gate(
        &self,
        thread_id: &str,
        decision: GateDecision,
        approver: String,
        comment: String,
    ) -> Result<SdlcThread, DomainError> {
        let mut thread = self
            .thread_repo
            .find_by_id(thread_id)
            .await?
            .ok_or_else(|| DomainError::NotFound(format!("Thread {thread_id}")))?;

        if thread.status != ThreadStatus::WaitingApproval {
            return Err(DomainError::InvalidState("Thread is not paused at a HITL gate".into()));
        }

        let wf = self
            .workflow_repo
            .find_by_id(&thread.workflow_id)
            .await?
            .ok_or_else(|| DomainError::NotFound(format!("Workflow {}", thread.workflow_id)))?;

        let serialized = serde_json::to_vec(&thread.artifacts).unwrap_or_default();
        let seal_hash = hex::encode(Sha256::digest(&serialized));

        let record = ApprovalRecord {
            id: Uuid::new_v4().to_string(),
            thread_id: thread.id.clone(),
            gate_node_id: thread.current_node_id.clone(),
            approver,
            decision: decision.clone(),
            comment,
            artifact_sha256: seal_hash.clone(),
            created_at: Utc::now().to_rfc3339(),
        };
        self.thread_repo.record_approval(&record).await?;

        if decision == GateDecision::Reject {
            thread.status = ThreadStatus::Rejected;
            thread.updated_at = Utc::now().to_rfc3339();
            return self.thread_repo.save(&thread).await;
        }

        thread.artifacts.insert("gate_seal_sha256".into(), seal_hash);
        let resumed = self.engine.resume_after_approval(&wf, thread).await?;
        self.thread_repo.save(&resumed).await
    }
}
