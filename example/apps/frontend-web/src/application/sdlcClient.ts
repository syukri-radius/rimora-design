import { BackendTarget, RagMatchDto, SseEventType, SseThreadEventDto, ThreadStateDto, WorkflowGraphDto } from "../domain/models";

const BACKEND_URLS: Record<BackendTarget, string> = {
  "nextjs-langgraph": process.env.NEXT_PUBLIC_TS_API_URL ?? "http://localhost:3001",
  "rust-loco-rig": process.env.NEXT_PUBLIC_RUST_API_URL ?? "http://localhost:5150",
};

export class SdlcApiClient {
  constructor(private readonly target: BackendTarget) {}

  get baseUrl(): string {
    return BACKEND_URLS[this.target];
  }

  get swaggerUrl(): string {
    return `${this.baseUrl}/docs`;
  }

  private headers(phase = "S1", slice: string[] = ["Intent", "SLA"]): HeadersInit {
    return {
      "Content-Type": "application/json",
      "X-Rimora-Phase": phase,
      "X-Rimora-Ontology-Slice": slice.join(","),
    };
  }

  async saveWorkflow(payload: Omit<WorkflowGraphDto, "id"> & { id?: string }): Promise<WorkflowGraphDto> {
    const res = await fetch(`${this.baseUrl}/api/v1/workflows`, {
      method: "POST",
      headers: this.headers("S1", ["Intent", "SLA"]),
      body: JSON.stringify(payload),
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error ?? `Save workflow failed: ${res.status}`);
    return json.data;
  }

  async startThread(workflowId: string, intent: string): Promise<ThreadStateDto> {
    const res = await fetch(`${this.baseUrl}/api/v1/threads`, {
      method: "POST",
      headers: this.headers("S1", ["Intent", "SLA"]),
      body: JSON.stringify({ workflow_id: workflowId, intent }),
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error ?? `Start thread failed: ${res.status}`);
    return json.data;
  }

  async approveGate(
    threadId: string,
    decision: "APPROVE" | "REJECT",
    approver: string,
    comment: string
  ): Promise<ThreadStateDto> {
    const res = await fetch(`${this.baseUrl}/api/v1/threads/${threadId}/approve`, {
      method: "POST",
      headers: this.headers("S3", ["ApprovalLedger"]),
      body: JSON.stringify({ decision, approver, comment }),
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error ?? `Gate decision failed: ${res.status}`);
    return json.data;
  }

  async indexKnowledgeChunk(phase: string, ontologyNoun: string, content: string): Promise<{ chunk_id: string }> {
    const res = await fetch(`${this.baseUrl}/api/v1/rag/chunks`, {
      method: "POST",
      headers: this.headers(phase, [ontologyNoun]),
      body: JSON.stringify({ phase, ontology_noun: ontologyNoun, content }),
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error ?? `Vector index failed: ${res.status}`);
    return json.data;
  }

  subscribeThreadStream(
    threadId: string,
    onEvent: (evt: SseThreadEventDto) => void,
    onError?: (err: Event) => void
  ): () => void {
    const es = new EventSource(`${this.baseUrl}/api/v1/threads/${threadId}/stream`);
    const eventNames: SseEventType[] = [
      "snapshot",
      "node_start",
      "rag_slice",
      "token_delta",
      "hitl_interrupt",
      "node_complete",
      "thread_complete",
    ];

    for (const name of eventNames) {
      es.addEventListener(name, (raw) => {
        try {
          const parsed = JSON.parse((raw as MessageEvent).data) as SseThreadEventDto;
          onEvent(parsed);
        } catch {
          // ignore malformed keepalive frame
        }
      });
    }

    if (onError) {
      es.onerror = onError;
    }

    return () => es.close();
  }

  async searchKnowledge(phase: string, allowedNouns: string[], query: string, topK = 3): Promise<RagMatchDto[]> {
    const res = await fetch(`${this.baseUrl}/api/v1/rag/search`, {
      method: "POST",
      headers: this.headers(phase, allowedNouns),
      body: JSON.stringify({ query, phase, ontology_slice: allowedNouns, top_k: topK }),
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error ?? `Vector search failed: ${res.status}`);
    return json.data;
  }
}
