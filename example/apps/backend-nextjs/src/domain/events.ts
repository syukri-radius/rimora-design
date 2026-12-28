import { ThreadStatus } from "./entities";

export type SseEventType =
  | "snapshot"
  | "node_start"
  | "rag_slice"
  | "token_delta"
  | "hitl_interrupt"
  | "node_complete"
  | "thread_complete";

export interface SseThreadEvent {
  event_type: SseEventType;
  thread_id: string;
  node_id: string;
  phase: string;
  status: ThreadStatus;
  delta: string;
  ontology_version: string;
  timestamp: string;
}
