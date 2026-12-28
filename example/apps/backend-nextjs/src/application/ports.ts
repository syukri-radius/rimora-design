import { SdlcThread, Workflow } from "../domain/entities";
import { SseThreadEvent } from "../domain/events";

export interface IEmbeddingProvider {
  readonly dimension: number;
  embedText(text: string): Promise<Float32Array>;
}

export interface IThreadStreamBus {
  publish(event: SseThreadEvent): void;
  getHistory(threadId: string): SseThreadEvent[];
  subscribe(threadId: string, listener: (event: SseThreadEvent) => void): () => void;
}

export interface IMultiAgentEngine {
  runUntilGateOrEnd(workflow: Workflow, thread: SdlcThread): Promise<SdlcThread>;
  resumeAfterApproval(workflow: Workflow, thread: SdlcThread): Promise<SdlcThread>;
}
