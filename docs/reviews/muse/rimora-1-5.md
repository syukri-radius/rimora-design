# RIMORA-v1.5 : Artifact-Centric Deterministic Fix

v1.4 had the right controls. v1.5 does not add agents, it makes correctness **deterministic**.

> LLM workers draft / code / triage. **StateGraph owns all transitions.**
> Approvals bind to `request_hash`. Any hash change auto-invalidates.
> Ops never resumes old threads. It creates **new runs via durable events**.
> No `WAIVED` seals. Emergency = `PROVISIONAL + waiver obligations`.
> All code exec via **single mediated sandbox path**.
> Ontology mutates only via **isolated candidate + replay**.

Save this as `rimora-v1.5.mmd`:

```mermaid
---
title: RIMORA-v1.5-Artifact-Centric-Deterministic-StateGraph
---
flowchart TD
    classDef lgNode fill:#1e293b,stroke:#38bdf8,color:#f8fafc
    classDef daNode fill:#1e3a8a,stroke:#93c5fd,color:#eff6ff
    classDef lcNode fill:#312e81,stroke:#a5b4fc,color:#eef2ff
    classDef docNode fill:#701a75,stroke:#f0abfc,color:#fdf4ff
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
    classDef agentNode fill:#0f172a,stroke:#38bdf8,color:#e0f2fe,stroke-dasharray:5 5
    classDef detNode fill:#1e293b,stroke:#e2e8f0,color:#f8fafc,stroke-width:2px

    subgraph S1["1. Sponsorship & Portfolio Gov - Deterministic"]
        PH01_Intake[["PH01 Intake<br/>NEW / ENHANCEMENT / BUG_FIX"]]:::lcNode
        PH02_Charter[["PH02 Charter<br/>Scope + SLA + Test Budget"]]:::daNode
        Manifest_G1["Build Gate1 Manifest - DET<br/>request_hash = SHA256<br/>charter + policy_ver + env_digest"]]:::detNode
        Gate1_HITL{{"Gate1: Feasibility<br/>approve request_hash only"}}:::hitlGate
        Gate1_Validate["Gate1 Validate - DET<br/>hash equality + expiry + SoD<br/>+ InvalidationEngine"]]:::policyNode
        Gate1_Router{"Gate1 Router - DET"}:::detNode
        DocSeal1["Gate1 Seal<br/>Unlock PH03"]:::docNode
        ClosedCancelled(["Closed: Cancelled / Rejected"]):::terminal
        PH08_Closure[["PH08 Closure<br/>RTM + Archive<br/>Backfill == 0 required"]]:::daNode
        ClosedDone(["Closed: Operational & Governed"]):::terminal
    end

    subgraph S2["2. Product Design & TDD Contracts - Agent Draft, DET Join"]
        PH03_In(["PH03 Drafts + Intent"]):::docNode
        DesignDrafter["DesignDrafter - LLM Advisory<br/>SDD ADR WBS RTM draft"]:::agentNode
        TddAuthor["TDD Contract Author - LLM<br/>Acceptance + Schemas + Repro<br/>+ SHA-256"]:::tddNode
        OntProposer["Ontology Proposer - LLM<br/>candidate slice only<br/>never mutate prod vN"]:::ontNode
        ArchAdv["Arch FinOps Advisory - LLM"]:::daNode
        SecAdv["Security Threat Advisory - LLM"]:::qaNode
        CompAdv["Compliance GRC Advisory - LLM"]:::qaNode
        PH03_Join["PH03 DET Join<br/>exactly-once fork-join<br/>required vs optional + timeout"]:::detNode
        Manifest_G2["Build Gate2 Manifest - DET<br/>design_hash + test_sha + ont_v + slice_hash"]:::detNode
    end

    subgraph S3["3. Risk Compliance Assurance & Independent QA"]
        Gate2_HITL{{"Gate2: Design + Test Contract<br/>approve request_hash"}}:::hitlGate
        Gate2_Validate["Gate2 Validate - DET<br/>SHA + Ont parity + policy_ver"]:::policyNode
        Gate2_Router{"Gate2 Router - DET"}:::detNode
        DocSeal2["Gate2 Seal<br/>Lock test_sha + ont_v"]:::docNode
        HoldRecord(["HoldRecord - DET<br/>origin + reason_code<br/>failed_hash + allowed_resume<br/>retry_budget"]):::holdNode
        RemediationRouter{"RemediationRouter - DET<br/>route by impact, not choice"}:::detNode
        DefectClassifier{"DefectClassifier - DET<br/>code / ontology / design / contract"}:::detNode
        DefectRouter{"DefectRouter - DET<br/>breaker scoped run+hash"}:::detNode
        Manifest_G3["Build Gate3 Manifest - DET<br/>commit + build_digest<br/>+ qa_report_hash + env_digest"]:::detNode
        Gate3_HITL{{"Gate3: Release<br/>approve request_hash"}}:::hitlGate
        Gate3_Validate["Gate3 Validate - DET<br/>hash match + 0 crit + quarantine limits<br/>+ provenance + env + expiry"]:::policyNode
        Gate3_Router{"Gate3 Router - DET"}:::detNode
        DocSeal3["Gate3 Seal<br/>Unlock ReleaseExecutor"]:::docNode
        ReleaseExecutor["ReleaseExecutor - DET<br/>window + migration + backup<br/>+ signed artifact verify + canary"]:::detNode
        PostDeployVerify["PostDeployVerify - DET<br/>smoke + SLO + sec + ont compat<br/>+ attestation"]:::detNode
        ReleaseActivated(["ReleaseActivated Event<br/>durable + idempotency key"]):::docNode
        QA_EvidenceSeal["QA Evidence Seal - DET<br/>commit + build + env + reports<br/>+ quarantine + mutation DAST load"]:::docNode
        subgraph PH05_Sub["PH05 Independent Verification - Fresh Checkout Separate Identity"]
            QaVerifier["QA Verifier - LLM<br/>RTM + Flake Quarantine"]:::agentNode
            FuncQA["Functional QA<br/>API Integration E2E"]:::qaNode
            NonFuncQA["Non-Functional QA<br/>SLA Load DAST Mutation"]:::qaNode
            QaPolicyCheck["QA Policy Check - DET<br/>RTM mapped + hash ont match"]:::policyNode
            QaTriage{"QaTriage - DET + LLM assist<br/>harness vs ont vs code vs flake"}:::detNode
            QaBreaker{"QA Breaker - DET<br/>1-2 QaVerifier / 3+ Hold<br/>no reset on revisit"}:::detNode
        end
    end

    subgraph S4["4. Delivery TDD Coding - Single Mediation, All Exec in Sandbox"]
        subgraph PH04_Sub["PH04 Red-Green-Refactor - DET Control"]
            PH04_Entry(["PH04 Entry<br/>NEW runId only, mount tests RO<br/>mount ont slice RO"]):::docNode
            RedCheck{"RedCheck - DET<br/>Red Confirmed?"}:::tddNode
            RepoExp["RepoExplorer - LLM Read-Only<br/>scoped context + failing IDs"]:::agentNode
            Coder["Coder - LLM<br/>typed actions only"]:::agentNode
            TamperCheck{"TamperCheck - DET<br/>test ont hash unchanged?"}:::tddNode
            TamperIncident(["Integrity Incident<br/>not retry, to Hold"]):::holdNode
            SecVerifySandbox["Verify in Sandbox - DET<br/>Unit Lint SAST Red to Green"]:::sandboxNode
            ReflectEval{"ReflectEval - DET<br/>All sealed tests Green?"}:::detNode
            CodeBreaker{"Code Breaker - DET<br/>1-2 Coder / 3+ Hold<br/>scoped run+hash"}:::detNode
            BuildSeal["Build Artifact Seal - DET<br/>signed build + evidence IDs"]:::docNode
            EscHold(["Escalate to Hold"]):::holdNode
        end
        subgraph MED["Single Mediated Execution - DET"]
            ActionValidator["Typed Action Validator - DET<br/>schema + preconditions + guards"]:::detNode
            PolicyCheck{"PolicyCheck - DET<br/>RBAC ABAC phase policy"}:::detNode
            ShellGate_HITL{{"ShellGate<br/>approve cmd+argv+dir+image+net"}}:::hitlGate
            ShellValidate["Shell Validate - DET"]:::policyNode
            ShellRouter{"Shell Router - DET"}:::detNode
            McpGwExec["MCP Tool Gateway<br/>allowlist per phase"]:::infraNode
            SandboxExec["Sandboxed Runner - DET<br/>pinned image, no egress<br/>limits + short creds"]:::sandboxNode
            SignedResult["Signed Result - DET<br/>normalized + attested"]:::detNode
        end
    end

    subgraph S5["5. Live Ops & Change - SEPARATE Workflow via Durable Events"]
        OpsIn(["Ops Start<br/>from ReleaseActivated only"]):::docNode
        LiveOps["Live Ops SLOs"]:::opsLoop
        Monitor["Telemetry Monitor<br/>aggregates + ont gap signals"]:::opsLoop
        EventClassifier{"Event Classifier - DET"}:::detNode
        TuningBreaker{"Tuning Breaker - DET<br/>1-2 apply / 3+ Hold"}:::detNode
        IncDetected(["Incident Detected"]):::holdNode
        IncTriageAssist["Triage Assist - LLM Advisory<br/>RCA + repro only"]:::agentNode
        RollbackDecider{"Rollback or Hotfix? - DET"}:::detNode
        ExecRollback["Rollback to Sealed Release<br/>+ prior ont snapshot + data check"]:::holdNode
        RollbackVerified["RollbackVerified - DET<br/>smoke + SLO before PIR"]:::detNode
        EmergGate{{"Emergency Gate<br/>approve minimal contract"}}:::hitlGate
        EmergValidate["Emergency Validate - DET<br/>repro + blast radius + rollback plan"]:::policyNode
        EmergRouter{"Emergency Router - DET"}:::detNode
        ProvisionalRelease["PROVISIONAL Release - DET<br/>assurance=PROVISIONAL<br/>seal stays SEALED or absent"]:::docNode
        WaiverOblig["Waiver Obligations Ledger<br/>scope + deferrals + expiry<br/>blocks closure until empty"]:::ledgerNode
        HotfixRunFactory["Hotfix Run Factory - DET<br/>NEW run + parent_release<br/>+ repro ID + waiver_ref"]:::detNode
        PIR["PIR + Backfill Queue - DET<br/>mandatory regression + ont delta"]:::tddNode
        ChangeGate{{"Change Closure Gate<br/>approve request_hash"}}:::hitlGate
        ChangeValidate["Change Validate - DET"]:::policyNode
        ChangeRouter{"Change Router - DET"}:::detNode
        CRBudgetGuard{"CR Budget Guard - DET<br/>max per release + per 30d"}:::detNode
        NewRunFactory_CR["CR Run Factory - DET<br/>NEW run + change_id<br/>parent_release link"]:::detNode
        HighRiskRecharter[["High-Risk Recharter<br/>NEW run to PH02"]]:::daNode
        DocSealOps["Ops CR Seal<br/>Unlock PH08 if Backfill==0"]:::docNode
    end

    subgraph Platform["Shared Backbone - DET Control Plane + Ontology + RAG"]
        Orchestrator["Orchestrator - DET StateGraph<br/>owns ALL transitions<br/>LLM advisory only"]:::detNode
        BriefingSvc["Briefing Svc - LLM<br/>evidence summaries for HITL"]:::agentNode
        PolicyEng["Policy-as-Code + RBAC<br/>Authorizer.can"]:::policyNode
        ApprovalValidator["ApprovalValidator - DET<br/>request_hash binding + expiry"]:::detNode
        ApprovalLedger["ApprovalLedger<br/>gate run checkpoint approver role<br/>decision hashes ont sig"]:::ledgerNode
        ArtifactManifestSvc["Artifact Manifest Svc - DET<br/>canonical manifest + hashes"]:::detNode
        InvalidationEngine["InvalidationEngine - DET<br/>hash ont policy env change<br/>auto-invalidate downstream seals"]:::detNode
        BreakerBudgetSvc["BreakerBudget Svc - DET<br/>scoped run+category+input_hash<br/>never reset on revisit"]:::detNode
        IdempotencyOutbox["Idempotency Outbox - DET<br/>outbox + keys for side effects"]:::detNode
        subgraph OntologyPlane["Ontology Plane - Immutable Versions, Candidate Isolation"]
            OntRegistry["Ontology Registry vN - DET<br/>nouns links verbs owners SoR SHA"]:::ontNode
            CandidateNS["Candidate Namespace - DET<br/>isolated, never prod mutate"]:::ontNode
            CompatAnalyzer["Compat + Migration Analyzer - DET"]:::detNode
            CandidateEval["Parent vs Candidate Replay - DET<br/>fixed eval set"]:::detNode
            OntDriftBreaker{"Ont Drift Breaker - DET<br/>1-2 candidate / 3+ Hold"}:::detNode
            SliceCompiler["Slice Compiler - DET<br/>scoped subgraph + tools per phase"]:::detNode
        end
        subgraph RagPlane["RAG Governance Plane"]
            CtxBroker["Context Broker - DET<br/>RBAC pre-filter + budget<br/>lineage vs semantic vs both"]:::policyNode
            HybridRerank["Hybrid Retriever + Rerank<br/>BM25 + vec + RRF"]:::ragNode
            GraphQuery["GraphRAG Lineage<br/>Req Test Commit Ont PIR"]:::tddNode
            SealIngest["Seal Ingest + Invalidator - DET<br/>SHA + supersede tombstone"]:::docNode
        end
        subgraph RagTiers["Tiered Memory - Tenant Isolated + Trust Separated"]
            T0a["T0a Checkpointer<br/>thread node interrupts"]:::lgNode
            T0b["T0b Gov State<br/>breakers seals ont budget"]:::ledgerNode
            T1["T1 Thread Working Set<br/>tenant+ACL keyed, evict on end"]:::ragNode
            T2["T2 Tenant Index Sealed<br/>chunks FTS vec, ACL filtered"]:::ragNode
            T3["T3 Lineage + Ont Store<br/>rtm test commit ont edges"]:::tddNode
            T4["T4 Cold Archive + Tombstones<br/>explicit labeled use only"]:::infraNode
        end
    end

    subgraph ObsBff["Observability - Collector Durable, BFF for View"]
        ModelGw["Model Gateway Token Interceptor<br/>PII redact + vault + accounting<br/>routing fallback cache compress"]:::gwNode
        OtelSdk["OTel SDK<br/>GenAI semconv + rimora ont attrs"]:::otelNode
        OtelCollector["OTel Collector - DET Durable<br/>backpressure auth tenant batch"]:::otelNode
        SpanStore["Span Store<br/>OTLP JSON, no content<br/>POC SQLite, prod durable"]:::otelNode
        BffOtlpIngest["BFF OTLP Ingest<br/>POST api otel traces"]:::otelNode
        TraceViewer["TraceViewer AgentPrism<br/>OTLP JSON to tree"]:::otelNode
        CostDash["Cost + Ont Dashboards<br/>ByPhase ModelMix Miss Hit Breaker"]:::bizNode
        EvalFeed["EvalReview Replay Feed<br/>aggregates only"]:::bizNode
        ProposedChangeQueue(["ProposedChange Queue<br/>proposal-only, human approve"]):::bizNode
    end

    PH01_Intake --> PH02_Charter --> Manifest_G1 --> Gate1_HITL
    Gate1_HITL ==> Gate1_Validate --> Gate1_Router
    Gate1_Router -->|"APPROVE"| DocSeal1
    Gate1_Router -->|"REVISE"| PH02_Charter
    Gate1_Router ==>|"HOLD"| HoldRecord
    Gate1_Router ==>|"REJECT"| ClosedCancelled
    DocSeal1 --> PH03_In --> DesignDrafter
    DesignDrafter --> TddAuthor
    DesignDrafter --> OntProposer
    DesignDrafter --> ArchAdv
    DesignDrafter --> SecAdv
    DesignDrafter --> CompAdv
    TddAuthor --> PH03_Join
    OntProposer --> PH03_Join
    ArchAdv --> PH03_Join
    SecAdv --> PH03_Join
    CompAdv --> PH03_Join
    PH03_Join --> Manifest_G2 --> Gate2_HITL
    Gate2_HITL ==> Gate2_Validate --> Gate2_Router
    Gate2_Router -->|"APPROVE"| DocSeal2
    Gate2_Router -->|"REVISE"| DesignDrafter
    Gate2_Router ==>|"HOLD / REJECT"| HoldRecord
    DocSeal2 --> PH04_Entry --> RedCheck
    RedCheck -->|"Red Confirmed / Waived"| RepoExp
    RedCheck -->|"Missing / False Green"| DefectClassifier
    RepoExp --> Coder --> ActionValidator --> PolicyCheck
    PolicyCheck -->|"Allowlisted"| McpGwExec
    PolicyCheck -->|"Needs Approval"| ShellGate_HITL
    ShellGate_HITL ==> ShellValidate --> ShellRouter
    ShellRouter -->|"APPROVE"| McpGwExec
    ShellRouter -->|"REVISE"| Coder
    ShellRouter ==>|"HOLD"| EscHold
    McpGwExec --> SandboxExec --> SignedResult --> TamperCheck
    TamperCheck -->|"Pass"| SecVerifySandbox --> ReflectEval
    TamperCheck ==>|"Tamper"| TamperIncident ==> HoldRecord
    ReflectEval -->|"Fail"| CodeBreaker
    ReflectEval -->|"Green"| BuildSeal
    CodeBreaker -->|"1-2"| Coder
    CodeBreaker ==>|"3+ / Cap"| EscHold
    EscHold ==> HoldRecord
    BuildSeal --> QaVerifier
    QaVerifier --> FuncQA
    QaVerifier --> NonFuncQA
    FuncQA --> QaPolicyCheck
    NonFuncQA --> QaPolicyCheck
    QaPolicyCheck --> QaTriage
    QaTriage -->|"Harness / Flake"| QaBreaker
    QaBreaker -->|"1-2"| QaVerifier
    QaBreaker ==>|"3+"| HoldRecord
    QaTriage -->|"Code / Ont / Design / Contract"| DefectClassifier
    QaTriage -->|"PASS"| QA_EvidenceSeal --> Manifest_G3 --> Gate3_HITL
    DefectClassifier -->|"code"| DefectRouter
    DefectClassifier -->|"ontology"| CandidateNS
    DefectClassifier -->|"design"| DesignDrafter
    DefectClassifier -->|"contract"| Gate2_HITL
    DefectRouter -->|"1-2 pin test"| PH04_Entry
    DefectRouter ==>|"3+"| HoldRecord
    Gate3_HITL ==> Gate3_Validate --> Gate3_Router
    Gate3_Router -->|"APPROVE"| DocSeal3
    Gate3_Router -->|"REVISE"| DefectClassifier
    Gate3_Router ==>|"HOLD / REJECT"| HoldRecord
    DocSeal3 --> ReleaseExecutor --> PostDeployVerify --> ReleaseActivated
    ReleaseActivated ==>|"durable idempotent start, not resume"| OpsIn
    OpsIn --> LiveOps --> Monitor --> EventClassifier
    EventClassifier ==>|"Outage / Sec"| IncDetected
    EventClassifier ==>|"Emergency"| EmergGate
    EventClassifier -->|"Tuning"| TuningBreaker
    EventClassifier -->|"CR / Closure"| ChangeGate
    TuningBreaker -->|"1-2"| LiveOps
    TuningBreaker ==>|"3+"| HoldRecord
    IncDetected --> IncTriageAssist --> RollbackDecider
    RollbackDecider ==>|"Rollback"| ExecRollback --> RollbackVerified --> PIR
    RollbackDecider ==>|"Hotfix"| EmergGate
    EmergGate ==> EmergValidate --> EmergRouter
    EmergRouter -->|"APPROVE PROVISIONAL"| ProvisionalRelease
    EmergRouter ==>|"HOLD"| HoldRecord
    ProvisionalRelease --> WaiverOblig --> HotfixRunFactory
    HotfixRunFactory -->|"NEW run to PH04, never resume"| PH04_Entry
    PIR -->|"Backfill CR"| ChangeGate
    PIR -->|"Stabilized, obligations remain"| LiveOps
    ChangeGate ==> ChangeValidate --> ChangeRouter
    ChangeRouter -->|"Low-Risk"| CRBudgetGuard
    CRBudgetGuard -->|"OK"| NewRunFactory_CR -->|"NEW run to PH04"| PH04_Entry
    CRBudgetGuard ==>|"Cap"| HoldRecord
    ChangeRouter -->|"High-Risk NEW run"| HighRiskRecharter --> PH02_Charter
    ChangeRouter -->|"DEFER"| LiveOps
    ChangeRouter ==>|"HOLD"| HoldRecord
    ChangeRouter -->|"APPROVE Closure if Backfill==0"| DocSealOps --> PH08_Closure --> ClosedDone
    HoldRecord --> RemediationRouter
    RemediationRouter -->|"tests_only"| Gate2_HITL
    RemediationRouter -->|"ontology"| CandidateNS
    RemediationRouter -->|"code attempt"| PH04_Entry
    RemediationRouter -->|"design"| DesignDrafter
    RemediationRouter -->|"release re-verify"| Gate3_HITL
    RemediationRouter ==>|"escalate"| Gate1_HITL
    RemediationRouter ==>|"cancel"| ClosedCancelled

    Gate1_Validate --> ApprovalValidator
    Gate2_Validate --> ApprovalValidator
    Gate3_Validate --> ApprovalValidator
    ShellValidate --> ApprovalValidator
    EmergValidate --> ApprovalValidator
    ChangeValidate --> ApprovalValidator
    ApprovalValidator --> ApprovalLedger
    DocSeal1 --> ArtifactManifestSvc
    DocSeal2 --> ArtifactManifestSvc
    DocSeal3 --> ArtifactManifestSvc
    BuildSeal --> ArtifactManifestSvc
    QA_EvidenceSeal --> ArtifactManifestSvc
    ArtifactManifestSvc --> InvalidationEngine
    InvalidationEngine -.->|"auto-invalidate seals + approvals"| Gate1_Validate
    InvalidationEngine -.->|"auto-invalidate seals + approvals"| Gate2_Validate
    InvalidationEngine -.->|"auto-invalidate seals + approvals"| Gate3_Validate
    CodeBreaker --> BreakerBudgetSvc
    QaBreaker --> BreakerBudgetSvc
    DefectRouter --> BreakerBudgetSvc
    CRBudgetGuard --> BreakerBudgetSvc
    TuningBreaker --> BreakerBudgetSvc
    OntDriftBreaker --> BreakerBudgetSvc
    ReleaseActivated --> IdempotencyOutbox
    NewRunFactory_CR --> IdempotencyOutbox
    HotfixRunFactory --> IdempotencyOutbox
    BriefingSvc -.-> Gate1_HITL
    BriefingSvc -.-> Gate2_HITL
    BriefingSvc -.-> Gate3_HITL
    BriefingSvc -.-> EmergGate
    BriefingSvc -.-> ChangeGate
    OntProposer -.->|"propose only"| CandidateNS --> CompatAnalyzer --> CandidateEval
    CandidateEval -->|"risk-classed approval"| Gate2_HITL
    CandidateEval --> OntDriftBreaker
    OntDriftBreaker -->|"1-2"| CandidateNS
    OntDriftBreaker ==>|"3+"| HoldRecord
    Monitor -.->|"gap signals"| CandidateNS
    PIR -.->|"ont delta"| CandidateNS
    SliceCompiler <--> OntRegistry
    CtxBroker <--> SliceCompiler
    OntRegistry -.-> T3
    Coder -.-> CtxBroker
    RepoExp -.-> CtxBroker
    QaVerifier -.-> CtxBroker
    IncTriageAssist -.-> CtxBroker
    BriefingSvc -.-> CtxBroker
    CtxBroker --> GraphQuery
    CtxBroker --> HybridRerank
    GraphQuery <--> T3
    HybridRerank <--> T2
    CtxBroker <--> T1
    T4 -.->|"explicit labeled only"| HybridRerank
    DocSeal1 ==> SealIngest
    DocSeal2 ==> SealIngest
    DocSeal3 ==> SealIngest
    BuildSeal ==> SealIngest
    QA_EvidenceSeal ==> SealIngest
    DocSealOps ==> SealIngest
    PIR ==> SealIngest
    SealIngest --> T1
    SealIngest --> T2
    SealIngest --> T3
    SealIngest --> T4
    Coder -.->|"LLM call"| ModelGw
    RepoExp -.->|"LLM call"| ModelGw
    DesignDrafter -.->|"LLM call"| ModelGw
    QaVerifier -.->|"LLM call"| ModelGw
    IncTriageAssist -.->|"LLM call"| ModelGw
    BriefingSvc -.->|"LLM call"| ModelGw
    ModelGw --> OtelSdk --> OtelCollector --> SpanStore
    BffOtlpIngest --> SpanStore
    SpanStore --> TraceViewer
    SpanStore --> CostDash
    SpanStore --> EvalFeed --> ProposedChangeQueue
    ProposedChangeQueue -.->|"proposal-only, human approve"| PolicyEng
    ProposedChangeQueue -.->|"proposal-only"| CandidateNS
    ProposedChangeQueue -.->|"proposal-only"| BreakerBudgetSvc
    N1["No prompt response content in spans logs analytics.<br/>Only: usage, model, cost_usd, prompt_hash, response_hash,<br/>ont_v, slice_hash, tenant workflow agent phase IDs."]:::noteStyle
    ModelGw -.- N1
```

**What changed from v1.4:**

1. `Manifest + request_hash + ApprovalValidator + InvalidationEngine` before every gate.
2. `Orchestrator DET` owns transitions; LLM nodes are explicitly `Advisory`.
3. `HoldRecord + RemediationRouter` with `allowed_resume` instead of generic hold loop.
4. `ReleaseExecutor -> PostDeployVerify -> ReleaseActivated (idempotent)` inserted; Gate3 checks provenance/env/expiry.
5. Ops decoupled: `Run Factory -> NEW runId` instead of `-> PH04_In` resume. No WAIVED; `PROVISIONAL + WaiverObligations` blocks closure.
6. Single `ActionValidator -> PolicyCheck -> MCP -> Sandbox -> SignedResult`; all exec in sandbox, shell approval binds full command spec.
7. `QA_EvidenceSeal + Manifest_G3` with fresh env/separate identity.
8. Ontology: `CandidateNS -> CompatAnalyzer -> Parent-vs-Candidate Replay`, never mutate `vN`.
9. RAG: tenant+ACL keyed `T1`, sealed vs draft separation, `T4` explicit-only.
10. OTel: durable `Collector` + `ProposedChange Queue (proposal-only)`; BFF is view-only.