import { ApprovalRecord, RagChunk, RagSearchHit, SdlcThread, SwimlanePhase, Workflow } from "./entities";

export interface IWorkflowRepository {
  save(workflow: Workflow): Promise<Workflow>;
  findById(id: string): Promise<Workflow | null>;
  listAll(): Promise<Workflow[]>;
}

export interface IThreadRepository {
  save(thread: SdlcThread): Promise<SdlcThread>;
  findById(id: string): Promise<SdlcThread | null>;
  recordApproval(record: ApprovalRecord): Promise<void>;
}

export interface IVectorRagRepository {
  upsertChunk(chunk: RagChunk, embedding: Float32Array): Promise<RagChunk>;
  searchScopedSlice(
    queryEmbedding: Float32Array,
    phase: SwimlanePhase,
    ontologySlice: string[],
    topK: number
  ): Promise<RagSearchHit[]>;
}
