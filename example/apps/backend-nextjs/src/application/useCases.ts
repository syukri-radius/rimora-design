import { v4 as uuidv4 } from "uuid";
import { GateDecision, RagChunk, RagSearchHit, SdlcThread, SwimlanePhase, Workflow } from "../domain/entities";
import { buildGateRequestManifest, createHoldRecord, createReleaseSealedEvent } from "../domain/governance";
import { ONTOLOGY_VERSION, POLICY_VERSION, OntologySlicePolicy } from "../domain/ontology";
import { IThreadRepository, IVectorRagRepository, IWorkflowRepository } from "../domain/repositories";
import { IEmbeddingProvider, IMultiAgentEngine } from "./ports";

export class SdlcOrchestrationUseCases {
  constructor(
    private readonly workflowRepo: IWorkflowRepository,
    private readonly threadRepo: IThreadRepository,
    private readonly vectorRepo: IVectorRagRepository,
    private readonly embedder: IEmbeddingProvider,
    private readonly engine: IMultiAgentEngine
  ) {}

  async createOrUpdateWorkflow(input: Omit<Workflow, "id" | "created_at"> & { id?: string }): Promise<Workflow> {
    OntologySlicePolicy.validateWorkflowNodes(input.nodes);
    const workflow: Workflow = {
      id: input.id ?? uuidv4(),
      name: input.name,
      version: input.version,
      nodes: input.nodes,
      edges: input.edges,
      created_at: new Date().toISOString(),
    };
    return this.workflowRepo.save(workflow);
  }

  async listWorkflows(): Promise<Workflow[]> {
    return this.workflowRepo.listAll();
  }

  async getThread(threadId: string): Promise<SdlcThread | null> {
    return this.threadRepo.findById(threadId);
  }

  async indexOntologyChunk(phase: SwimlanePhase, ontologyNoun: string, content: string): Promise<RagChunk> {
    OntologySlicePolicy.validateSlice(phase, [ontologyNoun]);
    const vec = await this.embedder.embedText(content);
    const chunk: RagChunk = {
      chunk_id: uuidv4(),
      phase,
      ontology_noun: ontologyNoun,
      content,
      created_at: new Date().toISOString(),
    };
    return this.vectorRepo.upsertChunk(chunk, vec);
  }

  async searchOntologySlice(
    query: string,
    phase: SwimlanePhase,
    ontologySlice: string[],
    topK = 4
  ): Promise<RagSearchHit[]> {
    OntologySlicePolicy.validateSlice(phase, ontologySlice);
    const qVec = await this.embedder.embedText(query);
    return this.vectorRepo.searchScopedSlice(qVec, phase, ontologySlice, topK);
  }

  async startThread(workflowId: string, intent: string): Promise<SdlcThread> {
    const workflow = await this.workflowRepo.findById(workflowId);
    if (!workflow) throw new Error(`Workflow ${workflowId} not found`);
    OntologySlicePolicy.validateWorkflowNodes(workflow.nodes);

    const entryNode = this.findEntryNode(workflow);
    const initialThread: SdlcThread = {
      id: uuidv4(),
      workflow_id: workflow.id,
      current_node_id: entryNode.id,
      status: "RUNNING",
      intent,
      artifacts: {},
      ontology_version: ONTOLOGY_VERSION,
      updated_at: new Date().toISOString(),
    };

    await this.threadRepo.save(initialThread);
    const progressed = await this.engine.runUntilGateOrEnd(workflow, initialThread);
    return this.threadRepo.save(progressed);
  }

  async decideHitlGate(
    threadId: string,
    decision: GateDecision,
    approver: string,
    comment: string,
    role = "APPROVER"
  ): Promise<SdlcThread> {
    const thread = await this.threadRepo.findById(threadId);
    if (!thread) throw new Error(`Thread ${threadId} not found`);
    if (thread.status !== "WAITING_APPROVAL") {
      throw new Error(`Thread ${threadId} is not awaiting HITL approval`);
    }

    const workflow = await this.workflowRepo.findById(thread.workflow_id);
    if (!workflow) throw new Error(`Workflow ${thread.workflow_id} not found`);

    const manifest = buildGateRequestManifest(
      thread.current_node_id,
      thread.id,
      thread.artifacts,
      thread.ontology_version,
      POLICY_VERSION
    );

    await this.threadRepo.recordApproval({
      id: uuidv4(),
      thread_id: thread.id,
      gate_node_id: thread.current_node_id,
      approver,
      role,
      decision,
      comment,
      request_hash: manifest.request_hash,
      artifact_sha256: manifest.artifact_sha256,
      ont_version: thread.ontology_version,
      policy_version: POLICY_VERSION,
      supersedes: null,
      revoked_at: null,
      reentry: decision === "HOLD" ? thread.current_node_id : null,
      created_at: new Date().toISOString(),
    });

    if (decision === "HOLD") {
      const hold = createHoldRecord(
        thread.current_node_id,
        "DELIVERY",
        comment || "HITL_HOLD",
        [thread.current_node_id]
      );
      thread.status = "HOLD_DELIVERY";
      thread.artifacts["hold_record_json"] = JSON.stringify(hold);
      thread.artifacts["gate_request_hash"] = manifest.request_hash;
      thread.updated_at = new Date().toISOString();
      return this.threadRepo.save(thread);
    }

    if (decision === "REJECT") {
      thread.status = "REJECTED";
      thread.artifacts["gate_request_hash"] = manifest.request_hash;
      thread.updated_at = new Date().toISOString();
      return this.threadRepo.save(thread);
    }

    thread.artifacts["gate_seal_sha256"] = manifest.artifact_sha256;
    thread.artifacts["gate_request_hash"] = manifest.request_hash;
    thread.artifacts["seal_status"] = "SEALED";
    thread.artifacts["policy_version"] = POLICY_VERSION;

    const resumed = await this.engine.resumeAfterApproval(workflow, thread);
    if (resumed.status === "COMPLETED") {
      const releaseEvent = createReleaseSealedEvent(
        resumed.id,
        manifest.artifact_sha256,
        resumed.id,
        resumed.ontology_version
      );
      resumed.artifacts["release_sealed_event_json"] = JSON.stringify(releaseEvent);
    }
    return this.threadRepo.save(resumed);
  }

  private findEntryNode(workflow: Workflow) {
    const targets = new Set(workflow.edges.map((e) => e.target));
    return workflow.nodes.find((n) => !targets.has(n.id)) ?? workflow.nodes[0];
  }
}
