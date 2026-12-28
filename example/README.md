# RIMORA v1.4 — Enterprise Multi-Agent AI SDLC Assistant (Full MVP Monorepo)

Enterprise Clean Architecture POC featuring **1 Next.js Visual Workflow Studio (`@xyflow/react`)** and **2 hot-swappable JSON Backends** powered by **SQLite + `sqlite-vec` (`vec0` virtual tables)**, **Enterprise Ontology Slice Validation Middleware**, and **Swagger UI (`/docs`)**:

- **Frontend (`apps/frontend-web` — Port `3000`)**: Next.js 16 + `@xyflow/react` v12 StateGraph Designer, HITL Approval Console, `sqlite-vec` Ontology Slice tester, and runtime Backend Switcher.
- **Backend Option A (`apps/backend-nextjs` — Port `3001`)**: Next.js App Router + **LangChain 1.x / LangGraph 1.x / DeepAgents** + `better-sqlite3` + `sqlite-vec` (`0.1.9`) + Edge & UseCase Ontology Slice Middleware + Swagger UI (`/docs`).
- **Backend Option B (`apps/backend-rust-loco` — Port `5150`)**: **Rust 2024 + Loco (`loco-rs`) + Rig (`rig-core`)** + `rusqlite` (`0.41`, patched SQLite `>=3.54.1`) + `sqlite-vec` (`0.1.9` via `sqlite3_auto_extension`) + Axum Ontology Slice Middleware + `utoipa` Swagger UI (`/docs`).

---

## 1. Clean Architecture & Component Diagram

```mermaid
flowchart TB
    subgraph FE["Frontend: Next.js 16 + @xyflow/react (:3000)"]
        Canvas["WorkflowCanvas (@xyflow/react)"]
        VecPanel["sqlite-vec Slice Search Tester"]
        HitlUI["HITL Gate Approval Console"]
        Switcher["SdlcApiClient (Headers: X-Rimora-Phase, X-Rimora-Ontology-Slice)"]
        Canvas & VecPanel & HitlUI --> Switcher
    end

    subgraph BEA["Backend Option A: Next.js + LangGraph + DeepAgents (:3001)"]
        A_MW["Ontology Slice Middleware (Edge + Route Guard -> HTTP 422)"]
        A_Ctrl["Presentation: JSON Routes + Swagger (/docs)"]
        A_UC["Application: SdlcOrchestrationUseCases + OntologySlicePolicy"]
        A_AI["Infra: LangGraph StateGraph + createDeepAgent()"]
        A_DB[("Shared SQLite + sqlite-vec (vec0): shared/data/rimora.sqlite")]
        A_MW --> A_Ctrl --> A_UC
        A_AI -.->|IMultiAgentEngine| A_UC
        A_DB -.->|IVectorRagRepository| A_UC
    end

    subgraph BEB["Backend Option B: Rust + Loco + Rig (:5150)"]
        B_MW["Axum Layer: ontology_slice_guard (-> HTTP 422)"]
        B_Ctrl["Presentation: Loco JSON Controllers + Utoipa Swagger (/docs)"]
        B_UC["Application: SdlcOrchestrationUseCases + OntologySlicePolicy"]
        B_AI["Infra: RigSdlcEngine (rig-core Agent + Scoped Vec0 Preamble)"]
        B_DB[("SQLite + sqlite-vec (vec0): rimora_rust.sqlite")]
        B_MW --> B_Ctrl --> B_UC
        B_AI -.->|MultiAgentEngine| B_UC
        B_DB -.->|VectorRagRepository| B_UC
    end

    Switcher ==>|"JSON REST (OpenAPI v3)"| A_MW
    Switcher ==>|"JSON REST (OpenAPI v3)"| B_MW
```

---

## 2. Ontology Slice Middleware & `sqlite-vec` Sequence Diagram

```mermaid
sequenceDiagram
    autonumber
    actor User as Architect / Approver
    participant UI as Next.js + @xyflow/react
    participant MW as Ontology Slice Middleware
    participant UC as Clean Arch UseCase
    participant Vec as SQLite + sqlite-vec (vec0)
    participant AI as LangGraph+DeepAgents / Rig

    User->>UI: Seed & Query RAG or Run StateGraph
    UI->>MW: POST /api/v1/rag/search (Headers: X-Rimora-Phase=S2, X-Rimora-Ontology-Slice=RTM,TestSuite)
    alt Slice Forbidden for Phase (e.g. ApprovalLedger in S4)
        MW-->>UI: 422 Unprocessable Entity { code: "ONTOLOGY_SLICE_FORBIDDEN" }
    else Slice Validated Against ont-v1.4.0
        MW->>UC: Forward validated request
        UC->>Vec: SELECT ... FROM vec_rag_chunks WHERE embedding MATCH ? AND phase = ? AND ontology_noun IN (...)
        Vec-->>UC: Top-K scoped chunks + L2 distance
        UC->>AI: Inject scoped vec0 slice into DeepAgent / Rig preamble
        AI-->>UI: 200 / 201 JSON Envelope
    end
```

---

## 3. SQLite + `sqlite-vec` (`vec0`) Entity-Relationship Diagram (ERD)

```mermaid
erDiagram
    WORKFLOWS ||--o{ SDLC_THREADS : "instantiates"
    SDLC_THREADS ||--o{ APPROVAL_LEDGER : "records_hitl_seals"
    RAG_CHUNKS ||--|| VEC_RAG_CHUNKS : "rowid = chunk_rowid (vec0)"

    WORKFLOWS {
        TEXT id PK
        TEXT name
        TEXT version
        TEXT nodes_json "@xyflow/react nodes + phase + ontologySlice"
        TEXT edges_json "@xyflow/react directed edges"
        TEXT created_at
    }

    SDLC_THREADS {
        TEXT id PK
        TEXT workflow_id FK
        TEXT current_node_id
        TEXT status "RUNNING | WAITING_APPROVAL | COMPLETED | REJECTED"
        TEXT intent
        TEXT artifacts_json "Phase outputs + gate_seal_sha256"
        TEXT ontology_version "ont-v1.4.0"
        TEXT updated_at
    }

    APPROVAL_LEDGER {
        TEXT id PK
        TEXT thread_id FK
        TEXT gate_node_id
        TEXT approver
        TEXT decision "APPROVE | REJECT"
        TEXT comment
        TEXT artifact_sha256
        TEXT created_at
    }

    RAG_CHUNKS {
        INTEGER rowid PK
        TEXT chunk_id UK
        TEXT phase "S1..S5"
        TEXT ontology_noun "Intent | SLA | RTM | TestSuite | ApprovalLedger | CodeArtifact | QAReport"
        TEXT content
        TEXT created_at
    }

    VEC_RAG_CHUNKS {
        INTEGER chunk_rowid PK "vec0 virtual table primary key"
        FLOAT_64 embedding "float[64] KNN MATCH vector column"
    }
```

---

## 4. Enterprise Ontology Phase-Slice Matrix (`ont-v1.4.0`)

| Swimlane Phase | Allowed Canonical Nouns | Blocked Example (Returns `HTTP 422`) |
| :--- | :--- | :--- |
| **S1** (Sponsorship) | `Intent`, `SLA` | `CodeArtifact`, `TestSuite` |
| **S2** (Design & TDD) | `Intent`, `SLA`, `RTM`, `TestSuite` | `ApprovalLedger`, `CodeArtifact` |
| **S3** (Risk, Gates & QA) | `RTM`, `TestSuite`, `ApprovalLedger`, `QAReport` | `CodeArtifact` |
| **S4** (TDD Wired Coding) | `RTM`, `TestSuite`, `CodeArtifact` | `ApprovalLedger` (prevents self-approval) |
| **S5** (Live Ops & CR) | `SLA`, `ApprovalLedger`, `CodeArtifact`, `QAReport` | `TestSuite` |

---

## 5. Quickstart & Verification (v1.5)

### 1. Run Shared SQLite Database Migration
```bash
cd example
./scripts/migrate.sh
# Creates/migrates shared/data/rimora.sqlite (override with RIMORA_DB_PATH)
```

### 2. Configure OpenCode Go AI API (Optional — per-node model routing)
Both backends share the same environment variables (`OPENCODE_API_KEY` falls back to `OPENAI_API_KEY`, else offline deterministic POC mode):

| Variable | Purpose | Default |
| :--- | :--- | :--- |
| `RIMORA_DB_PATH` | Shared SQLite DB path for both backends | `example/shared/data/rimora.sqlite` |
| `OPENCODE_API_KEY` | OpenCode Go AI API key | *(fallback: `OPENAI_API_KEY`)* |
| `OPENCODE_BASE_URL` | OpenCode Go endpoint URL | `https://opencode.ai/zen/go/v1` |
| `RIMORA_MODEL_DEFAULT` / `OPENCODE_MODEL` | Default model | `glm-5` (OpenCode Go) / `gpt-4o-mini` (OpenAI) |
| `RIMORA_MODEL_INTAKE` | Model for `intake` nodes | default |
| `RIMORA_MODEL_DESIGN` | Model for `design_tdd` nodes | default |
| `RIMORA_MODEL_CODER` | Model for `tdd_coder` nodes | default |
| `RIMORA_MODEL_QA` | Model for `qa_verify` nodes | default |

### 3. Start Services (Unified Script or Individually)
```bash
cd example
OPENCODE_API_KEY="your-key" \
RIMORA_MODEL_DEFAULT="glm-5" \
RIMORA_MODEL_CODER="minimax-m2.5" \
RIMORA_MODEL_QA="deepseek-r1" \
./scripts/start.sh all   # or: ts | rust | frontend
```
- **Frontend Studio (`@xyflow/react`)**: `http://localhost:3000`
- **Backend A (Next.js + LangGraph + DeepAgents)**: `http://localhost:3001` | Swagger UI: `http://localhost:3001/docs` | OpenAPI JSON: `http://localhost:3001/openapi.json`
- **Backend B (Rust + Loco + Rig)**: `http://localhost:5150` | Swagger UI: `http://localhost:5150/docs` | OpenAPI JSON: `http://localhost:5150/openapi.json`

### 4. Run Tests
```bash
cd example
./scripts/test.sh all     # ontology registry check + TS & Rust tests
./scripts/test.sh parity  # full dual-backend contract parity suite
```


---

## 6. Real-Time Server-Sent Events (SSE) Node & Token Streaming (`v2`)

Both Backend Option A (`Next.js ReadableStream` + `InMemoryThreadStreamBus`) and Backend Option B (`Rust Axum Sse` + `tokio::sync::broadcast`) expose an identical real-time telemetry endpoint:

- **`GET /api/v1/threads/{id}/stream`** (`Content-Type: text/event-stream`)
- Emits typed frames: `snapshot` -> `node_start` -> `rag_slice` -> `token_delta` -> `hitl_interrupt` -> `node_complete` -> `thread_complete`.
- Automatically highlights the active `@xyflow/react` node and streams live tokens into `LiveStreamConsole.tsx`.

```mermaid
sequenceDiagram
    autonumber
    participant UI as Next.js Studio (EventSource)
    participant SSE as GET /api/v1/threads/{id}/stream
    participant Bus as StreamBus (EventEmitter / tokio::broadcast)
    participant Engine as LangGraph+DeepAgents / RigSdlcEngine

    UI->>SSE: Subscribe EventSource
    SSE-->>UI: event: snapshot (current checkpoint sync)
    SSE-->>UI: Replay buffered history frames
    Engine->>Bus: publish(node_start, rag_slice, token_delta...)
    Bus-->>SSE: Broadcast SseThreadEvent
    SSE-->>UI: Live SSE frame -> highlight @xyflow/react node & stream tokens
```

---

## 7. Automated Contract Parity Test Suite (`tests/contract-parity`)

A zero-dependency Node 22+ `node:test` verification suite validates **both** live backends against `shared/contracts/openapi.v1.json` for 100% behavioral parity:

1. **OpenAPI v3 Schema & Swagger `/docs` Parity**: Asserts every canonical path & HTTP verb in `shared/contracts/openapi.v1.json` exists in both `http://localhost:3001/openapi.json` and `http://localhost:5150/openapi.json`.
2. **Ontology Slice Middleware Parity (`HTTP 422`)**: Asserts unauthorized phase/noun combinations (e.g., `ApprovalLedger` in `S4`) return `422` with `code: "ONTOLOGY_SLICE_FORBIDDEN"` and `ontology_version: "ont-v1.4.0"`.
3. **`sqlite-vec` (`vec0`) KNN Parity**: Seeds an `S2 / RTM` chunk and verifies L2 distance vector retrieval on both engines.
4. **End-to-End StateGraph + SSE + HITL SHA-256 Seal Parity**: Runs a 5-node workflow to `WAITING_APPROVAL`, consumes live `text/event-stream` SSE frames, submits `APPROVE`, verifies the 64-hex `gate_seal_sha256`, and asserts `COMPLETED` at `ph05_qa`.

```bash
# With both Backend A (:3001) and Backend B (:5150) running:
cd tests/contract-parity
chmod +x run-parity.sh
./run-parity.sh

# Or test a single backend independently:
npm run test:ts-only
npm run test:rust-only
```
