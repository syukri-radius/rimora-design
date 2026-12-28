export const OPENAPI_SPEC = {
  openapi: "3.0.3",
  info: {
    title: "RIMORA v1.5 SDLC Assistant API (Next.js + LangGraph + DeepAgents + sqlite-vec)",
    version: "1.5.0",
    description:
      "Clean Architecture JSON & SSE API Contract with OpenCode Go AI API model routing, sqlite-vec (vec0) KNN search, Ontology Slice Validation Middleware, and v1.5 governance (GateRequest, SealLifecycle, HoldRecord, release_sealed).",
  },
  components: {
    parameters: {
      RimoraPhaseHeader: {
        name: "X-Rimora-Phase",
        in: "header",
        required: false,
        schema: { type: "string", enum: ["S1", "S2", "S3", "S4", "S5"] },
      },
      RimoraSliceHeader: {
        name: "X-Rimora-Ontology-Slice",
        in: "header",
        required: false,
        description: "Comma-separated canonical nouns (e.g. RTM,TestSuite)",
        schema: { type: "string", example: "RTM,TestSuite" },
      },
    },
  },
  paths: {
    "/api/v1/workflows": {
      get: {
        summary: "List all saved @xyflow/react StateGraph workflows",
        responses: { "200": { description: "Workflow list JSON" } },
      },
      post: {
        summary: "Create or update an @xyflow/react StateGraph workflow (Ontology-validated)",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["name", "version", "nodes", "edges"],
                properties: {
                  id: { type: "string" },
                  name: { type: "string", example: "RIMORA-v1.4-SDLC-Flow" },
                  version: { type: "string", example: "1.4.0" },
                  nodes: { type: "array", items: { type: "object" } },
                  edges: { type: "array", items: { type: "object" } },
                },
              },
            },
          },
        },
        responses: {
          "201": { description: "Saved workflow JSON" },
          "422": { description: "Ontology Slice Violation" },
        },
      },
    },
    "/api/v1/threads": {
      post: {
        summary: "Start an SDLC multi-agent execution thread with sqlite-vec RAG",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["workflow_id", "intent"],
                properties: {
                  workflow_id: { type: "string" },
                  intent: { type: "string", example: "Add OAuth2 PKCE with TDD contract" },
                },
              },
            },
          },
        },
        responses: { "201": { description: "Thread execution state JSON" } },
      },
    },
    "/api/v1/threads/{id}/approve": {
      post: {
        summary: "Approve or reject a paused HITL gate and write SHA-256 seal to ApprovalLedger",
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["decision", "approver", "comment"],
                properties: {
                  decision: { type: "string", enum: ["APPROVE", "REJECT"] },
                  approver: { type: "string", example: "arch.lead@rimora.io" },
                  comment: { type: "string", example: "Test SHA-256 contract sealed" },
                },
              },
            },
          },
        },
        responses: { "200": { description: "Updated thread state JSON" } },
      },
    },
    "/api/v1/threads/{id}/stream": {
      get: {
        summary: "SSE real-time stream of StateGraph node transitions, sqlite-vec slice hits, and agent tokens",
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
        responses: {
          "200": { description: "text/event-stream SSE stream" },
          "404": { description: "Thread not found" },
        },
      },
    },
    "/api/v1/rag/chunks": {
      post: {
        summary: "Embed and upsert an ontology-scoped knowledge chunk into sqlite-vec (vec0)",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["phase", "ontology_noun", "content"],
                properties: {
                  phase: { type: "string", enum: ["S1", "S2", "S3", "S4", "S5"], example: "S2" },
                  ontology_noun: { type: "string", example: "RTM" },
                  content: { type: "string", example: "ADR-014: OAuth2 PKCE S256 mandatory." },
                },
              },
            },
          },
        },
        responses: {
          "201": { description: "Indexed chunk metadata" },
          "422": { description: "Ontology Slice Violation" },
        },
      },
    },
    "/api/v1/rag/search": {
      post: {
        summary: "KNN vector search over sqlite-vec vec0 constrained by Ontology Slice",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["query", "phase", "ontology_slice"],
                properties: {
                  query: { type: "string", example: "OAuth2 PKCE S256 SLA" },
                  phase: { type: "string", enum: ["S1", "S2", "S3", "S4", "S5"], example: "S2" },
                  ontology_slice: { type: "array", items: { type: "string" }, example: ["RTM", "TestSuite"] },
                  top_k: { type: "integer", example: 3 },
                },
              },
            },
          },
        },
        responses: {
          "200": { description: "Top-K KNN matches with L2 distance" },
          "422": { description: "Ontology Slice Violation" },
        },
      },
    },
  },
};
