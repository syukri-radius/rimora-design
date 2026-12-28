Below is the complete **`rimora-v1.5.mmd`** file. It is a strict superset of v1.4 — all v1.5 deltas are marked with green styling (`v15Node`), a dedicated SLA style, and `(v1.5)` label suffixes so the diff is visually auditable.

```mermaid
---
title: RIMORA-v1.5-HardenedGov-ConflictMatrix-AtomicBreakers-EphemeralSeal-PGVectorRLS
---
flowchart TD
    %% ==========================================
    %% STYLING (v1.4 base + v1.5 deltas)
    %% ==========================================
    classDef lgNode fill:#1e293b,stroke:#38bdf8,color:#f8fafc
    classDef daNode fill:#1e3a8a,stroke:#93c5fd,color:#eff6ff
    classDef lcNode fill:#312e81,stroke:#a5b4fc,color:#eef2ff
    classDef supNode fill:#4c1d95,stroke:#c084fc,color:#f5f3ff
    classDef docNode fill:#701a75,stroke:#f0abfc,color:#fdf4ff
    classDef subNode fill:#1e1b4b,stroke:#818cf8,color:#eef2ff
    classDef sandboxNode fill:#172554,stroke:#60a5fa,color:#eff6ff
    classDef qaNode fill:#134e4a,stroke:#2dd4bf,color:#f0fdfa
    classDef hitlGate fill:#7c2d12,stroke:#fb923c,color:#fff7ed
    classDef policyNode fill:#78350f,stroke:#facc15,color:#fefce8
    classDef holdNode fill:#7f1d1d,stroke:#f87171,color:#fef2f2
    classDef opsLoop fill:#064e3b,stroke:#34d399,color:#ecfdf5
    classDef infraNode fill:#0f172a,stroke:#94a3b8,color:#f1f5f9
    classDef terminal fill:#111827,stroke:#64748b,color:#e2e8f0
    classDef tddNode fill:#0f766e,stroke:#5eead4,color:#f0fdfa
    classDef ragNode fill:#3b0764,stroke:#e879f9,color:#fdf4ff
    classDef otelNode fill:#082f49,stroke:#22d3ee,color:#ecfeff
    classDef bizNode fill:#365314,stroke:#a3e635,color:#f7fee7
    classDef ledgerNode fill:#4a044e,stroke:#e879f9,color:#fdf4ff
    classDef gwNode fill:#1e3a8a,stroke:#38bdf8,color:#eff6ff
    classDef ontNode fill:#115e59,stroke:#2dd4bf,color:#f0fdfa
    classDef noteStyle fill:#0c4a6e,stroke:#38bdf8,color:#f0f9ff
    %% ---- v1.5 delta styles ----
    classDef v15Node fill:#052e16,stroke:#4ade80,color:#f0fdf4,stroke-width:3px
    classDef slaNode fill:#713f12,stroke:#facc15,color:#fefce8,stroke-width:3px,stroke-dasharray:6 4
    %% ==========================================
    %% LEGEND
    %% ==========================================
    subgraph Legend["v1.5 Change Legend"]
        L_NEW["NEW node introduced in v1.5"]:::v15Node
        L_UPG["v1.4 node UPGRADED (label marked v1.5)"]:::noteStyle
        L_SLA["SLA / Timer guard (non-blocking monitor)"]:::slaNode
    end
    %% ==========================================
    %% SWIMLANE 1: SPONSORSHIP & PORTFOLIO GOV
    %% ==========================================
    subgraph S1["1. Sponsorship & Portfolio Governance (Sponsor / PMO)"]
        PH01_Intake[["PH01-S1INT: Intake Subgraph<br/>delivery_intent.mode:<br/>NEW | ENHANCEMENT | BUG_FIX"]]:::lcNode
        PH02_Charter[["PH02-S2CHR: Charter Subgraph<br/>Scope + SLA + Test Budget"]]:::daNode
        Sup1["Supervisor: Governance Policy<br/>(context: S1)"]:::supNode
        Gate1_HITL{{"Gate 1: Feasibility & Investment<br/>interrupt() → ApprovalLedger"}}:::hitlGate
        Gate1_Norm["Normalize + Policy-as-Code<br/>Validate Gate1State"]:::policyNode
        Gate1_Eval{"Gate 1 Router"}:::lgNode
        DocSeal1["Gate 1 Seal<br/>Unlock PH03"]:::docNode
        ClosedCancelled(["Closed: Cancelled / Rejected"]):::terminal
        PH08_Closure[["PH08-S1HND: Closure Subgraph<br/>RTM + Archive"]]:::daNode
        ClosedDone(["Closed: Operational & Governed"]):::terminal
    end
    %% ==========================================
    %% SWIMLANE 2: PRODUCT, DESIGN & TDD CONTRACTS
    %% ==========================================
    subgraph S2["2. Product, Design & TDD Contract Authority (PH03)"]
        PH03_In(["PH03 Drafts + Intent"]):::docNode
        PH03_Lead["PH03-S2DSN: Design Lead<br/>SDD, ADR, WBS & RTM"]:::daNode
        TddSpec["TDD Contract Author<br/>Acceptance, Schemas,<br/>Repro Suite & SHA-256"]:::tddNode
        OntBind["Ontology Contract Binder<br/>Nouns, Links, Verbs,<br/>Invariants & SoR Refs"]:::ontNode
        ArchRev["Arch & FinOps Review"]:::daNode
        SecThreat["Security & Threat Review"]:::qaNode
        CompRev["Compliance & GRC Review"]:::qaNode
        ConflictMatrix["Hierarchical Conflict Matrix (v1.5)<br/>Precedence: GRC ≻ Security ≻ Ontology<br/>≻ Arch/FinOps ≻ Design Lead<br/>Auto-merge | else emit DesignConflictEvent"]:::v15Node
        PH03_Agg["PH03 Aggregator<br/>Bind RTM → Test IDs + Ont vN<br/>Emit Gate2State"]:::docNode
    end
    %% ==========================================
    %% SWIMLANE 3: RISK, COMPLIANCE & TDD QA
    %% ==========================================
    subgraph S3["3. Risk, Compliance, Assurance & TDD QA"]
        Sup2["Supervisor: Design/TDD Briefing<br/>(context: S2)"]:::supNode
        Gate2_HITL{{"Gate 2: Design & Test Contract<br/>interrupt() → ApprovalLedger"}}:::hitlGate
        Gate2_Norm["Normalize + Verify Contract<br/>Validate Gate2State + SHA + Ont"]:::policyNode
        Gate2_Eval{"Gate 2 Router"}:::lgNode
        DocSeal2["Gate 2 Seal<br/>Lock test_suite_sha256 & ont_v<br/>seal_status = SEALED"]:::docNode
        HoldRisk(["On Hold: Risk / TDD / Ont / Budget"]):::holdNode
        HoldRemediate["Remediation & Re-Seal<br/>ReSealScope: tests_only<br/>| ontology | design | full"]:::policyNode
        DefectClassify{"Defect Classifier<br/>code | ontology | design | contract"}:::policyNode
        DefectBreaker{"Defect Breaker<br/>code→PH04 | ont→Evo | design→PH03<br/>contract→Gate2 | 3+→Hold"}:::policyNode
        Sup3["Supervisor: QA/RTM Release Pack<br/>(context: S3)"]:::supNode
        Gate3_HITL{{"Gate 3: Release / Cutover<br/>interrupt() → ApprovalLedger"}}:::hitlGate
        Gate3_Norm["Normalize + Check Hash Match<br/>Ont Parity & Crit Defects == 0"]:::policyNode
        Gate3Policy["Gate 3 Release Policy — OPA (v1.5)<br/>default allow = false<br/>unsealed_hotfixes_count == 0<br/>AND crit_defects == 0<br/>AND sha parity AND ont parity"]:::v15Node
        Gate3_Eval{"Gate 3 Router"}:::lgNode
        DocSeal3["Gate 3 Seal<br/>Unlock Ops Workflow"]:::docNode
        subgraph PH05_Sub["PH05: Independent TDD Verification"]
            QaLead["PH05-S3QAL: QA Lead<br/>RTM & Flake Quarantine"]:::qaNode
            FuncQA["Functional QA<br/>API, Integration & E2E"]:::qaNode
            NonFuncQA["Non-Functional QA<br/>SLA, Load, DAST & Mutation"]:::qaNode
            QaPolicy["TDD & Ont QA Policy Gate<br/>RTM Mapped + Hash/Ont Match"]:::policyNode
            QaEval{"PH05-S3QAE: Triage<br/>Harness vs Ont vs Code vs Flake"}:::lgNode
            QaBreaker{"QA Loop Breaker<br/>1-2: QaLead | 3+: Hold"}:::policyNode
        end
    end
    %% ==========================================
    %% SWIMLANE 4: TDD CODING
    %% ==========================================
    subgraph S4["4. Delivery — TDD Wired Coding (PH04)"]
        subgraph PH04_Sub["PH04: Red-Green-Refactor Coding Loop"]
            PH04_In(["PH04 Entry<br/>Mount Tests & Ont Slice Read-Only"]):::docNode
            RedGate{"Red Baseline<br/>Verified?"}:::tddNode
            RepoExp["PH04-S4EXP: RepoExplorer<br/>Scoped Context + Failing Tests"]:::subNode
            Coder["PH04-S4BLD: Coder Agent<br/>Implement via Typed Actions"]:::sandboxNode
            TamperGuard{"Test & Ont Hash Unchanged<br/>& No Tamper?"}:::tddNode
            SecVerify["Verify + TDD Suite<br/>Unit | Lint | SAST | Red→Green"]:::subNode
            ReflectEval{"All Sealed Tests<br/>Green?"}:::lgNode
            CodeBreaker{"Coding Breaker<br/>1-2: Coder | 3: Sup | 4+: Hold"}:::policyNode
            MutationPolicy{"MutationPolicy<br/>Block Test/Ont Edits<br/>(distinct from Shell)"}:::policyNode
            CmdPolicy{"Shell Policy-as-Code<br/>Allowlist via PolicyEng"}:::policyNode
            SupShell["Supervisor: Build/Shell Policy<br/>(context: S4)"]:::supNode
            ShellGate{{"PH04-S4SHL: ShellGate<br/>interrupt() → ApprovalLedger"}}:::hitlGate
            ShellNorm["Normalize + Audit"]:::policyNode
            ShellEval{"ShellGate Router"}:::lgNode
            ExecSandbox["Sandboxed Runner<br/>Signed Build + Test Report"]:::sandboxNode
            DocSealShell["Build Artifact Seal<br/>Attach Evidence IDs"]:::docNode
            EscHold(["Escalate → HoldRisk"]):::holdNode
        end
    end
    %% ==========================================
    %% SWIMLANE 5: LIVE OPS (SEPARATE WORKFLOW)
    %% ==========================================
    subgraph S5["5. Live Ops & Change — SEPARATE LONG-RUNNING WORKFLOW (PH06/PH07)"]
        OpsIn(["Ops Workflow Start<br/>From DocSeal3"]):::docNode
        LiveOps["PH06-S4OPS: Live Ops & SLOs"]:::opsLoop
        Monitor["PH07-S4MON: Telemetry<br/>(aggregates + ont gap signals)"]:::opsLoop
        EventClass{"Event & Change Classifier"}:::policyNode
        TuningBreaker{"TuningBreaker<br/>1-2: apply | 3: Sup | 4+: Hold"}:::policyNode
        IncDetect["Incident Detected"]:::holdNode
        IncTriage["PH07-INC: Triage & Repro"]:::daNode
        RollbackEval{"Rollback or Hotfix?"}:::lgNode
        ExecRollback["Rollback to Sealed Release<br/>& Prior Ont Snapshot"]:::holdNode
        EmergGate{{"Emergency Hotfix Gate<br/>interrupt() → ApprovalLedger"}}:::hitlGate
        EmergNorm["Normalize + Fast-Track"]:::policyNode
        EmergEval{"Emergency Router"}:::lgNode
        EphemeralSeal["Ephemeral Hotfix Seal (v1.5)<br/>SHA_hotfix on isolated hotfix branch<br/>seal_status = WAIVED_EPHEMERAL"]:::v15Node
        HotfixSLA["Hotfix Reconciliation SLA (v1.5)<br/>Formal Gate 2 re-seal ≤ 24h<br/>Breach → freeze non-emergency Gate 3"]:::slaNode
        HotfixOut(["Route → PH04<br/>With Repro Test ID"]):::subNode
        PIR["PIR & Backfill Queue<br/>Mandatory Regression & Ont Delta"]:::tddNode
        SupChange["Supervisor: Ops/Change<br/>(context: S5)"]:::supNode
        ChangeGate{{"Change / Closure Gate<br/>interrupt() → ApprovalLedger"}}:::hitlGate
        ChangeNorm["Normalize + Audit"]:::policyNode
        ChangeEval{"Change Router"}:::lgNode
        CRBreaker{"CR Budget Guard<br/>max_cr_per_release<br/>max_cr_per_30d"}:::policyNode
        CR_LowOut(["Low-Risk CR → PH04"]):::subNode
        CR_HighOut(["High-Risk CR → PH02"]):::daNode
        CR_HoldOut(["CR Hold → HoldRisk"]):::holdNode
        DocSealOps["Ops/CR Seal<br/>Unlock PH08"]:::docNode
    end
    %% ==========================================
    %% SHARED BACKBONE — GOVERNANCE, ONTOLOGY & RAG
    %% ==========================================
    subgraph Platform["Shared Backbone — Governance, Ontology, RAG, Memory"]
        SupSvc["Consolidated Supervisor Service<br/>5 isolated invocation contexts:<br/>S1 | S2 | S3 | S4 | S5"]:::supNode
        PolicyEng["Policy-as-Code & RBAC (v1.5)<br/>Authorizer.can() + OPA bundles<br/>(incl. Gate 3 release policy)<br/>SQLite POC; PG+RLS prod"]:::policyNode
        McpGw["MCP Tool Gateway (v1.5)<br/>Dynamic JSON-RPC schema filter:<br/>strip verbs ∉ active ont slice<br/>before manifest reaches LLM"]:::infraNode
        ApprovalLedger["ApprovalLedger (W1)<br/>gate_id, thread_id, checkpoint_id,<br/>approver, role, decision,<br/>artifact_hashes, ont_version, sig"]:::ledgerNode
        BreakerGuard["Atomic Breaker Guard (v1.5)<br/>Non-rollbackable monotonic +1<br/>in external txn → on limit:<br/>force HOLD + CircuitBreakerOpen"]:::v15Node
        subgraph OntologyPlane["Enterprise Ontology Plane (Canonical Semantic & Action Layer)"]
            OntRegistry["Ontology Registry (vN)<br/>Nouns, Links, Verbs, Owners,<br/>SoR Bindings & SHA-256"]:::ontNode
            ActionValidator["Typed Action Validator<br/>Preconditions, RBAC, Field Guards<br/>& Refusal Reason Codes"]:::policyNode
            SliceCompiler["Ontology Slice Compiler (v1.5)<br/>Scoped Subgraph + Tools per Phase<br/>+ Verb manifest export to McpGw"]:::ontNode
            OntProof["DAG Acyclicity & Invariant<br/>Proof Engine (v1.5)<br/>Run before any vN promotion"]:::v15Node
            OntologyEvo["Self-Evolving Ontology Loop<br/>Observe Gaps → Propose Delta<br/>→ Parent-vs-Candidate Eval"]:::ontNode
            OntBreaker["Ontology Drift Breaker<br/>1-2: Candidate | 3+: HoldRisk"]:::policyNode
        end
        subgraph RagPlane["RAG Retrieval & Governance Plane"]
            CtxBroker["Context Broker<br/>RBAC Pre-Filter + Budget<br/>query classifier:<br/>lineage | semantic | ontology | both"]:::policyNode
            HybridRerank["Hybrid Retriever + Rerank<br/>BM25 + vector + RRF"]:::ragNode
            GraphQuery["GraphRAG Lineage (W5)<br/>Recursive CTEs over T3<br/>Req → Test → Commit → Ont → PIR"]:::tddNode
            SealIngest["Event Seal Ingest & Invalidator<br/>SHA-256 + Supersede/Tombstone<br/>shadow-db swap on bulk"]:::docNode
        end
        subgraph RagTiers["Tiered Memory & RAG Stores"]
            T0a["T0a: LangGraph Checkpointer<br/>thread_id, node outputs,<br/>interrupts (graph-owned)<br/>⚠ rewindable — NO governance state"]:::lgNode
            T0b["T0b: External Governance Store (v1.5)<br/>Append-only, non-rollbackable<br/>atomic counters, seal_hashes,<br/>ont_versions, budget_ledger<br/>(Redis / PG advisory locks)"]:::ledgerNode
            T1["T1: Per-Thread Working Set (v1.5)<br/>Sliding window + pinned refs<br/>evict on thread end"]:::ragNode
            T1Summarizer["Recursive Summarizer (v1.5)<br/>Compress overflow → summary +<br/>pinned evidence IDs (S5 long threads)"]:::v15Node
            T2["T2: Tenant-Scoped Index (v1.5)<br/>POC: SQLite FTS5 + sqlite-vec (WAL)<br/>PROD: PG + pgvector + RLS"]:::ragNode
            T3["T3: Lineage & Ontology Store (v1.5)<br/>rtm_nodes, test_links, commit_edges,<br/>ont_types/edges (POC SQLite / PROD PG)"]:::tddNode
            T4["T4: Cold Archive & Tombstones<br/>Superseded Seals, Ont vN-1 & CI"]:::infraNode
        end
    end
    %% ==========================================
    %% SHARED BACKBONE — OTEL-NATIVE BFF OBSERVABILITY
    %% ==========================================
    subgraph ObsBff["Observability Plane — OpenTelemetry-Native in Next.js BFF (D1–D8)"]
        ModelGw["Model Gateway / Token Interceptor (D4)<br/>• PII redaction (local SLM)<br/>• surrogate token vault<br/>• token accounting<br/>• cost attribution<br/>• routing + fallback + cache<br/>• prompt compression"]:::gwNode
        OtelSdk["OTel SDK in BFF (D1, D2)<br/>instrumentation.ts → single provider<br/>GenAI semconv + rimora.* + ont.* attrs"]:::otelNode
        GenAiProc["GenAiSpanProcessor (D3)<br/>dual-write OpenInference → GenAI"]:::otelNode
        CostProc["TokenCostProcessor (D4)<br/>rimora.cost_usd from pricing table"]:::otelNode
        SqliteSpanStore["SpanStore (D5) (v1.5)<br/>POC: SQLite WAL, busy_timeout=5000,<br/>split DB files (spans vs state)<br/>PROD: PostgreSQL, OTLP JSONB attrs"]:::otelNode
        BffOtlpRoute["BFF OTLP Ingest<br/>POST /api/otel/v1/traces"]:::otelNode
        TraceAdapter["AgentPrism TraceViewer (D6)<br/>openTelemetrySpanAdapter<br/>(OTLP JSON → span tree)"]:::otelNode
        CostDash["Cost & Ont Dashboards (D7)<br/>CostByPhase | ModelMix | SliceMiss<br/>CacheHitRate | BreakerFreq"]:::bizNode
        EvalFeed["EvalReview & Replay Feed<br/>reads aggregates → proposes<br/>policy / ont delta / breaker changes<br/>→ human-approved"]:::bizNode
    end
    %% ==========================================
    %% LIFECYCLE FLOWS
    %% ==========================================
    PH01_Intake --> PH02_Charter --> Sup1 --> Gate1_HITL
    Gate1_HITL ==> Gate1_Norm --> Gate1_Eval
    Gate1_Eval -->|"APPROVE"| DocSeal1
    Gate1_Eval -->|"REVISE"| PH02_Charter
    Gate1_Eval ==>|"HOLD"| HoldRisk
    Gate1_Eval ==>|"REJECT"| ClosedCancelled
    Gate1_Eval -.->|"approval record"| ApprovalLedger
    DocSeal1 --> PH03_In --> PH03_Lead
    PH03_Lead --> TddSpec
    PH03_Lead --> OntBind
    PH03_Lead --> ArchRev
    PH03_Lead --> SecThreat
    PH03_Lead --> CompRev
    %% v1.5: conflict-aware fan-in
    TddSpec --> ConflictMatrix
    OntBind --> ConflictMatrix
    ArchRev --> ConflictMatrix
    SecThreat --> ConflictMatrix
    CompRev --> ConflictMatrix
    ConflictMatrix -->|"auto-merge OK (precedence-resolved)"| PH03_Agg
    ConflictMatrix ==>|"DesignConflictEvent + diff"| PH03_Lead
    PH03_Agg --> Sup2
    Sup2 --> Gate2_HITL ==> Gate2_Norm --> Gate2_Eval
    Gate2_Eval -->|"APPROVE"| DocSeal2
    Gate2_Eval -->|"REVISE"| PH03_Lead
    Gate2_Eval ==>|"HOLD / REJECT"| HoldRisk
    Gate2_Eval -.->|"approval record"| ApprovalLedger
    %% PH04
    DocSeal2 --> PH04_In --> RedGate
    RedGate -->|"Red Confirmed / Waived"| RepoExp --> Coder --> TamperGuard
    RedGate -->|"Missing / False Green"| DefectClassify
    TamperGuard -->|"Pass"| SecVerify --> ReflectEval
    TamperGuard ==>|"Test/Ont Tamper Detected"| MutationPolicy
    MutationPolicy -->|"Denied / Protected Edit"| CodeBreaker
    ReflectEval -->|"Fail (Assertion/Diff)"| CodeBreaker
    CodeBreaker -->|"1-2"| Coder
    CodeBreaker ==>|"3: Sup"| SupShell
    CodeBreaker ==>|"4+ / Cap"| EscHold
    ReflectEval -->|"Green"| CmdPolicy
    CmdPolicy -->|"Needs Approval"| SupShell
    CmdPolicy -->|"Allowlisted"| ExecSandbox
    SupShell --> ShellGate ==> ShellNorm --> ShellEval
    ShellEval -->|"APPROVE"| ExecSandbox
    ShellEval -->|"REVISE"| Coder
    ShellEval ==>|"HOLD"| EscHold
    ShellEval -.->|"approval record"| ApprovalLedger
    ExecSandbox --> DocSealShell --> QaLead
    EscHold ==> HoldRisk
    %% PH05
    QaLead --> FuncQA
    QaLead --> NonFuncQA
    FuncQA --> QaPolicy
    NonFuncQA --> QaPolicy
    QaPolicy --> QaEval
    QaEval -->|"Harness / Flake Issue"| QaBreaker
    QaBreaker -->|"1-2"| QaLead
    QaBreaker ==>|"3+"| HoldRisk
    QaEval -->|"Ontology Defect"| DefectClassify
    QaEval -->|"Code / SLA / Design Defect"| DefectClassify
    DefectClassify -->|"code"| DefectBreaker
    DefectClassify -->|"ontology"| OntologyEvo
    DefectClassify -->|"design"| PH03_Lead
    DefectClassify -->|"contract"| Gate2_HITL
    DefectBreaker -->|"1-2 (Pin Failing Test)"| PH04_In
    DefectBreaker ==>|"3+"| HoldRisk
    QaEval -->|"PASS + RTM & Ont OK"| Sup3
    %% Gate 3 (v1.5: OPA release policy inserted)
    Sup3 --> Gate3_HITL ==> Gate3_Norm --> Gate3Policy --> Gate3_Eval
    Gate3Policy ==>|"unsealed hotfix present → BLOCK"| HoldRisk
    Gate3Policy -.->|"OPA bundle"| PolicyEng
    Gate3_Eval -->|"APPROVE"| DocSeal3
    Gate3_Eval -->|"REVISE / Defects"| DefectClassify
    Gate3_Eval ==>|"HOLD / REJECT"| HoldRisk
    Gate3_Eval -.->|"approval record"| ApprovalLedger
    %% Ops workflow
    DocSeal3 ==>|"start ops workflow"| OpsIn
    OpsIn --> LiveOps --> Monitor --> EventClass
    EventClass ==>|"Outage / Sec"| IncDetect
    EventClass ==>|"Emergency"| EmergGate
    EventClass -->|"Tuning"| TuningBreaker
    TuningBreaker -->|"1-2"| LiveOps
    TuningBreaker ==>|"3: Sup"| SupChange
    TuningBreaker ==>|"4+: Hold"| HoldRisk
    EventClass -->|"CR / Closure"| SupChange
    IncDetect --> IncTriage --> RollbackEval
    RollbackEval ==>|"Rollback"| ExecRollback
    RollbackEval ==>|"Hotfix"| EmergGate
    ExecRollback --> PIR
    EmergGate ==> EmergNorm --> EmergEval
    EmergEval -->|"APPROVE"| EphemeralSeal
    EmergEval ==>|"HOLD"| HoldRisk
    EmergEval -.->|"approval record"| ApprovalLedger
    %% v1.5: ephemeral seal + reconciliation SLA
    EphemeralSeal --> HotfixOut
    EphemeralSeal -->|"SHA_hotfix (ephemeral)"| T0b
    EphemeralSeal ==>|"waiver + SHA_hotfix"| SealIngest
    EphemeralSeal -.->|"starts clock"| HotfixSLA
    HotfixOut -->|"re-enter PH04"| PH04_In
    HotfixOut -.->|"Verify Telemetry"| PIR
    PIR -->|"backfill + formal re-seal req"| HotfixSLA
    HotfixSLA -->|"≤24h: schedule formal re-seal"| Gate2_HITL
    HotfixSLA ==>|"breach: freeze releases"| Gate3Policy
    PIR -->|"Backfill CR"| SupChange
    PIR -->|"Stabilized"| LiveOps
    SupChange --> ChangeGate ==> ChangeNorm --> ChangeEval
    ChangeEval -->|"Low-Risk CR"| CRBreaker
    CRBreaker -->|"OK"| CR_LowOut --> PH04_In
    CRBreaker ==>|"Cap"| CR_HoldOut
    ChangeEval -->|"High-Risk CR"| CR_HighOut --> PH02_Charter
    ChangeEval -->|"DEFER"| LiveOps
    ChangeEval -->|"HOLD"| CR_HoldOut --> HoldRisk
    ChangeEval -->|"APPROVE Closure"| DocSealOps --> PH08_Closure --> ClosedDone
    ChangeEval -.->|"approval record"| ApprovalLedger
    %% Hold recovery
    HoldRisk --> HoldRemediate
    HoldRemediate -->|"Re-Seal Tests (tests_only)"| Gate2_HITL
    HoldRemediate -->|"Re-Seal Ont (ontology)"| OntologyEvo
    HoldRemediate -->|"Re-Eval"| Gate3_HITL
    HoldRisk ==>|"Escalate"| Gate1_HITL
    HoldRisk ==>|"CANCEL"| ClosedCancelled
    %% Backbone & Ontology wiring
    Sup1 & Sup2 & Sup3 & SupShell & SupChange -.-> SupSvc
    Gate1_Norm & Gate2_Norm & Gate3_Norm & ShellNorm & EmergNorm & ChangeNorm & CmdPolicy & MutationPolicy & QaPolicy & EventClass -.-> PolicyEng
    Coder & ExecSandbox & FuncQA & NonFuncQA & Monitor -.-> McpGw
    %% v1.5: all breakers route through atomic non-rollbackable guard
    CodeBreaker & QaBreaker & DefectBreaker & CRBreaker & TuningBreaker & OntBreaker ==>|"atomic +1 (non-rollbackable)"| BreakerGuard
    BreakerGuard -->|"persist"| T0b
    BreakerGuard ==>|"limit reached → force"| HoldRisk
    DocSeal1 & DocSeal2 & DocSeal3 & DocSealShell & DocSealOps -->|"seal hash"| T0b
    OntBind -.->|"propose nouns/links/verbs"| OntRegistry
    Coder & ExecSandbox & FuncQA -.->|"typed action req"| ActionValidator
    ActionValidator -.-> PolicyEng
    ActionValidator -->|"allowed"| McpGw
    %% v1.5: slice-derived verb manifest filtering
    SliceCompiler -.->|"verb manifest ⊆ slice"| McpGw
    CtxBroker <-->|"scoped slice"| SliceCompiler
    SliceCompiler <--> OntRegistry
    Monitor -.->|"gap signals"| OntologyEvo
    PIR -.->|"ont delta"| OntologyEvo
    %% v1.5: proof engine before any candidate eval
    OntologyEvo -->|"candidate delta"| OntProof
    OntProof -->|"proof pass → candidate eval"| Gate2_HITL
    OntProof -->|"proof fail"| OntBreaker
    OntologyEvo --> OntBreaker
    OntBreaker -->|"1-2"| OntologyEvo
    OntBreaker ==>|"3+"| HoldRisk
    %% RAG read path
    PH01_Intake & PH02_Charter -.->|"Scope & SLA refs"| CtxBroker
    PH03_Lead & TddSpec & OntBind -.->|"ADRs, NFRs, Ont, PIRs"| CtxBroker
    RepoExp & Coder -.->|"Scoped module & test ID"| CtxBroker
    QaLead & FuncQA & NonFuncQA -.->|"RTM & flake lists"| CtxBroker
    Sup1 & Sup2 & Sup3 & SupShell & SupChange -.->|"Evidence briefings"| CtxBroker
    IncTriage -.->|"RCA & repro history"| CtxBroker
    CtxBroker -->|"lineage query (W5)"| GraphQuery
    CtxBroker -->|"semantic query (W5)"| HybridRerank
    CtxBroker <-->|"thread working set"| T1
    %% v1.5: sliding-window summarization for long threads
    T1 -->|"window overflow"| T1Summarizer
    T1Summarizer -->|"summary + pinned refs"| T1
    GraphQuery <-->|"recursive CTE"| T3
    HybridRerank <-->|"tenant index"| T2
    T4 -.->|"cold fallback"| HybridRerank
    %% RAG write path
    DocSeal1 & DocSeal2 & DocSeal3 & DocSealShell & DocSealOps ==>|"Seal + sha256"| SealIngest
    PH03_Agg -.->|"Draft tags"| SealIngest
    EmergNorm ==>|"Waiver record"| SealIngest
    PIR ==>|"Backfill test link"| SealIngest
    HoldRemediate ==>|"STALE hash check"| SealIngest
    SealIngest -->|"Upsert scoped notes"| T1
    SealIngest -->|"Index & supersede"| T2
    SealIngest -->|"Update lineage & ont edges"| T3
    SealIngest -->|"Demote / Tombstone"| T4
    OntRegistry -.->|"persist vN snapshot"| T3
    T4 -.->|"prior ont snapshot"| ExecRollback
    %% ==========================================
    %% OTEL-NATIVE OBSERVABILITY FLOW (D1–D8)
    %% ==========================================
    Coder & RepoExp & Sup1 & Sup2 & Sup3 & SupShell & SupChange & QaLead & FuncQA & NonFuncQA & IncTriage & PH03_Lead & TddSpec & OntBind & ArchRev & SecThreat & CompRev & PH01_Intake & PH02_Charter -.->|"LLM call"| ModelGw
    ModelGw -->|"gen_ai spans + token attrs"| OtelSdk
    CtxBroker & SealIngest & PolicyEng & McpGw & GraphQuery & HybridRerank & ActionValidator & SliceCompiler & OntologyEvo -.->|"manual + ont spans"| OtelSdk
    Gate1_Norm & Gate2_Norm & Gate3_Norm & ShellNorm & EmergNorm & ChangeNorm -.->|"gate spans"| OtelSdk
    OtelSdk --> GenAiProc --> CostProc --> SqliteSpanStore
    BffOtlpRoute -->|"persistOtlpBatch"| SqliteSpanStore
    SqliteSpanStore -->|"OTLP JSON"| TraceAdapter
    SqliteSpanStore -->|"SQL aggregate"| CostDash
    SqliteSpanStore -->|"SQL aggregate"| EvalFeed
    EvalFeed -.->|"proposed policy change"| PolicyEng
    EvalFeed -.->|"ont gap candidate"| OntologyEvo
    EvalFeed -.->|"threshold tuning"| CodeBreaker
    EvalFeed -.->|"threshold tuning"| QaBreaker
    EvalFeed -.->|"budget recalibration"| CRBreaker
    N1["D8: Prompt/response content NEVER leaves Model Gateway.<br/>Spans carry only: gen_ai.usage.*, gen_ai.request.model,<br/>rimora.cost_usd, rimora.prompt_hash, rimora.response_hash,<br/>ont.version, ont.slice_hash, tenant/workflow/agent/phase IDs.<br/>No PII. No IP."]:::noteStyle
    ModelGw -.- N1
    N2["v1.5 State Invariants (UnifiedGraphState):<br/>• Seals immutable once SEALED; WAIVED_EPHEMERAL auto-expires ≤24h<br/>• Breaker counters live ONLY in T0b via atomic txn — never inside T0a checkpoints<br/>• Checkpoint rewind (T0a) cannot reset governance state (T0b)"]:::noteStyle
    T0b -.- N2
```

---

### v1.4 → v1.5 Changelog (Traceability to Review Findings)

| # | Review Finding | v1.5 Diagram Change |
|---|---|---|
| 1 | **T0a/T0b state sync hazard** — breaker counters reset by checkpoint rewind | New **`BreakerGuard`** node: all six breakers route through an atomic, non-rollbackable increment; **T0b relabeled** as external append-only store (Redis/PG advisory locks); **T0a** annotated "⚠ rewindable — NO governance state"; invariant note **N2** added |
| 2 | **PH03 fan-in conflicts** (Sec vs Arch vs TDD vs Ont) | New **`ConflictMatrix`** node with explicit precedence (GRC ≻ Sec ≻ Ont ≻ Arch/FinOps ≻ Design); fan-in rewired through it; `DesignConflictEvent` loop-back edge to `PH03_Lead` |
| 3 | **Emergency hotfix lineage poisoning** | New **`EphemeralSeal`** (`WAIVED_EPHEMERAL`, `SHA_hotfix`, isolated branch) inserted between `EmergEval` and `HotfixOut`; new **`HotfixSLA`** timer (≤24h formal Gate 2 re-seal); new **`Gate3Policy`** OPA node blocking releases when `unsealed_hotfixes_count > 0`; breach edge freezes Gate 3 |
| 4 | **SQLite concurrency bottleneck** | `SpanStore`, `T2`, `T3`, `PolicyEng` relabeled with POC (WAL, `busy_timeout=5000`, split DB files) vs PROD (PG + pgvector + RLS, JSONB attrs) paths |
| 5 | **MCP tool surface leakage** | `McpGw` upgraded with dynamic JSON-RPC schema filtering; new dotted edge `SliceCompiler -."verb manifest ⊆ slice".-> McpGw` |
| 6 | **S5 long-thread context decay** | `T1` upgraded to sliding window; new **`T1Summarizer`** (recursive compression + pinned evidence IDs) with overflow loop edges |
| 7 | **Ontology DAG/circularity risk** | New **`OntProof`** (DAG acyclicity & invariant proof) inserted on the `OntologyEvo → Gate 2` promotion path; proof-fail routes to `OntBreaker` |
| 8 | **Unified state schema** | Encoded as note **N2** attached to T0b (immutable seals, externalized counters, ephemeral seal expiry) |

Render it with:

```bash
npx @mermaid-js/mermaid-cli -i rimora-v1.5.mmd -o rimora-v1.5.svg -t dark -b transparent
```

**Suggested next step for v1.6**: add explicit subgraph-level `StateGraph` channel annotations (which channels are `operator.add` reducers vs. last-write-wins) so the diagram doubles as the source of truth for your LangGraph `UnifiedGraphState` definition.