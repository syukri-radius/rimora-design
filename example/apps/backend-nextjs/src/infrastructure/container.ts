import { SdlcOrchestrationUseCases } from "../application/useCases";
import { HybridEmbeddingProvider } from "./ai/embeddingProvider";
import { LangGraphDeepAgentEngine } from "./ai/langgraphDeepAgentEngine";
import { SqliteThreadRepository, SqliteVecRagRepository, SqliteWorkflowRepository } from "./db/sqliteRepo";
import { threadStreamBus } from "./events/streamBus";

const workflowRepo = new SqliteWorkflowRepository();
const threadRepo = new SqliteThreadRepository();
const vectorRepo = new SqliteVecRagRepository();
const embedder = new HybridEmbeddingProvider();
const engine = new LangGraphDeepAgentEngine(vectorRepo, embedder, threadStreamBus);

export const sdlcUseCases = new SdlcOrchestrationUseCases(
  workflowRepo,
  threadRepo,
  vectorRepo,
  embedder,
  engine
);

export { threadStreamBus };
