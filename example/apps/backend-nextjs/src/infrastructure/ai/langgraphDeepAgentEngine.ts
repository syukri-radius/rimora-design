import { Annotation, END, START, StateGraph } from "@langchain/langgraph";
import { createDeepAgent } from "deepagents";
import { IEmbeddingProvider, IMultiAgentEngine, IThreadStreamBus } from "../../application/ports";
import { SdlcThread, ThreadStatus, Workflow, WorkflowNode } from "../../domain/entities";
import { ONTOLOGY_VERSION, OntologySlicePolicy } from "../../domain/ontology";
import { IVectorRagRepository } from "../../domain/repositories";
import { createChatModel } from "./modelFactory";

const GraphState = Annotation.Root({
  intent: Annotation<string>(),
  currentNodeId: Annotation<string>(),
  status: Annotation<"RUNNING" | "WAITING_APPROVAL" | "COMPLETED">(),
  artifacts: Annotation<Record<string, string>>({
    reducer: (left, right) => ({ ...left, ...right }),
    default: () => ({}),
  }),
});

export class LangGraphDeepAgentEngine implements IMultiAgentEngine {
  constructor(
    private readonly vectorRepo: IVectorRagRepository,
    private readonly embedder: IEmbeddingProvider,
    private readonly streamBus: IThreadStreamBus
  ) {}

  async runUntilGateOrEnd(workflow: Workflow, thread: SdlcThread): Promise<SdlcThread> {
    return this.executeFromNode(workflow, thread, thread.current_node_id);
  }

  async resumeAfterApproval(workflow: Workflow, thread: SdlcThread): Promise<SdlcThread> {
    const nextEdge = workflow.edges.find((e) => e.source === thread.current_node_id);
    if (!nextEdge) {
      this.emit(thread.id, thread.current_node_id, "S3", "COMPLETED", "thread_complete", "Workflow completed.");
      return { ...thread, status: "COMPLETED" };
    }
    thread.status = "RUNNING";
    return this.executeFromNode(workflow, thread, nextEdge.target);
  }

  private emit(
    threadId: string,
    nodeId: string,
    phase: string,
    status: ThreadStatus,
    eventType: "node_start" | "rag_slice" | "token_delta" | "hitl_interrupt" | "node_complete" | "thread_complete",
    delta: string
  ) {
    this.streamBus.publish({
      event_type: eventType,
      thread_id: threadId,
      node_id: nodeId,
      phase,
      status,
      delta,
      ontology_version: ONTOLOGY_VERSION,
      timestamp: new Date().toISOString(),
    });
  }

  private async executeFromNode(workflow: Workflow, thread: SdlcThread, startNodeId: string): Promise<SdlcThread> {
    const builder = new StateGraph(GraphState);
    const orderedNodes = this.collectReachableNodes(workflow, startNodeId);

    for (const node of orderedNodes) {
      OntologySlicePolicy.validateSlice(node.data.phase, node.data.ontologySlice);

      builder.addNode(node.id, async (state) => {
        this.emit(thread.id, node.id, node.data.phase, "RUNNING", "node_start", `Entering ${node.data.label}`);

        if (node.data.kind === "hitl_gate") {
          const msg = "Paused at HITL Gate — awaiting ApprovalLedger signature.";
          this.emit(thread.id, node.id, node.data.phase, "WAITING_APPROVAL", "hitl_interrupt", msg);
          return {
            currentNodeId: node.id,
            status: "WAITING_APPROVAL" as const,
            artifacts: { [node.id]: msg },
          };
        }

        const output = await this.invokeAgentForNode(thread.id, node, state.intent);
        this.emit(thread.id, node.id, node.data.phase, "RUNNING", "node_complete", `Completed ${node.id}`);
        return {
          currentNodeId: node.id,
          status: "RUNNING" as const,
          artifacts: { [node.id]: output },
        };
      });
    }

    builder.addEdge(START, startNodeId as any);

    for (const node of orderedNodes) {
      if (node.data.kind === "hitl_gate") {
        builder.addEdge(node.id as any, END);
        continue;
      }
      const outgoing = workflow.edges.find((e) => e.source === node.id);
      if (outgoing && orderedNodes.some((n) => n.id === outgoing.target)) {
        builder.addEdge(node.id as any, outgoing.target as any);
      } else {
        builder.addEdge(node.id as any, END);
      }
    }

    const compiled = builder.compile();
    const result = await compiled.invoke({
      intent: thread.intent,
      currentNodeId: startNodeId,
      status: "RUNNING",
      artifacts: thread.artifacts,
    });

    const finalStatus: ThreadStatus = result.status === "WAITING_APPROVAL" ? "WAITING_APPROVAL" : "COMPLETED";
    if (finalStatus === "COMPLETED") {
      this.emit(thread.id, result.currentNodeId, "S3", "COMPLETED", "thread_complete", "All SDLC phases sealed.");
    }

    return {
      ...thread,
      current_node_id: result.currentNodeId,
      status: finalStatus,
      artifacts: result.artifacts,
    };
  }

  private async invokeAgentForNode(threadId: string, node: WorkflowNode, intent: string): Promise<string> {
    const qVec = await this.embedder.embedText(intent);
    const hits = await this.vectorRepo.searchScopedSlice(qVec, node.data.phase, node.data.ontologySlice, 2);
    const ragContext =
      hits.length > 0
        ? hits.map((h) => `[${h.ontology_noun} d=${h.distance.toFixed(3)}] ${h.content}`).join(" | ")
        : "no-prior-vec0-chunks";

    this.emit(
      threadId,
      node.id,
      node.data.phase,
      "RUNNING",
      "rag_slice",
      `sqlite-vec slice [${node.data.ontologySlice.join(",")}] -> ${hits.length} match(es)`
    );

    const { config, llm } = createChatModel(node.data.kind, node.data.kind !== "tdd_coder");
    if (!llm) {
      const text = `[LangGraph + DeepAgents + sqlite-vec | offline] Phase=${node.data.phase} (${node.data.kind}) | Slice=[${node.data.ontologySlice.join(",")}] | Vec0Context=(${ragContext}) | Intent="${intent}"`;
      for (const token of text.split(" ").slice(0, 12)) {
        this.emit(threadId, node.id, node.data.phase, "RUNNING", "token_delta", token + " ");
      }
      return text;
    }

    if (node.data.kind === "tdd_coder") {
      const coderHarness = createDeepAgent({
        model: llm,
        systemPrompt: `You are RIMORA PH04 TDD Coder Agent (provider=${config.provider}, model=${config.model}). Allowed Ontology Slice: [${node.data.ontologySlice.join(", ")}]. Retrieved sqlite-vec context: ${ragContext}. Produce concise TDD code plan.`,
      });
      const res = await coderHarness.invoke({
        messages: [{ role: "user", content: intent }],
      });
      const lastMsg = res.messages[res.messages.length - 1];
      const out = typeof lastMsg.content === "string" ? lastMsg.content : JSON.stringify(lastMsg.content);
      this.emit(threadId, node.id, node.data.phase, "RUNNING", "token_delta", out.slice(0, 160));
      return out;
    }

    let assembled = "";
    const stream = await llm.stream(
      `[RIMORA ${node.data.phase} - ${node.data.label} | ${config.provider}:${config.model}] OntologySlice=[${node.data.ontologySlice.join(",")}]. sqlite-vec context: ${ragContext}. Task: ${intent}`
    );
    for await (const chunk of stream) {
      const piece = typeof chunk.content === "string" ? chunk.content : "";
      if (piece) {
        assembled += piece;
        this.emit(threadId, node.id, node.data.phase, "RUNNING", "token_delta", piece);
      }
    }
    return assembled;
  }

  private collectReachableNodes(workflow: Workflow, startId: string): WorkflowNode[] {
    const visited = new Set<string>();
    const list: WorkflowNode[] = [];
    let cursor: string | undefined = startId;
    while (cursor && !visited.has(cursor)) {
      visited.add(cursor);
      const found = workflow.nodes.find((n) => n.id === cursor);
      if (!found) break;
      list.push(found);
      if (found.data.kind === "hitl_gate") break;
      cursor = workflow.edges.find((e) => e.source === cursor)?.target;
    }
    return list;
  }
}
