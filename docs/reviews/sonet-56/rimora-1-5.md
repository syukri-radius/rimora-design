# RIMORA-v1.5

It is split into four files that share event names, so each renders readably. I haven't render-tested them.

## 1. `rimora-v1.5-delivery.mmd`

```mermaid
---
title: RIMORA-v1.5 Delivery Graph
---
flowchart TD
    classDef gate fill:#7c2d12,stroke:#fb923c,color:#fff7ed
    classDef guard fill:#78350f,stroke:#facc15,color:#fefce8
    classDef hold fill:#7f1d1d,stroke:#f87171,color:#fef2f2
    classDef event fill:#064e3b,stroke:#34d399,color:#ecfdf5

    Start(["New / Enhancement / Bug intake"]) --> Intake["PH01 Intake"]
    CRHigh(["Event: cr.high"]) --> Charter
    Intake --> Charter["PH02 Charter: Scope, SLA, Test Budget"]
    Charter --> Sup1["Supervisor S1 Briefing"] --> G1{{"Gate 1: Investment"}}
    G1 -->|APPROVE| Seal1["Gate 1 Seal"]
    G1 -->|REVISE| Charter
    G1 -->|HOLD| Hold
    G1 -->|REJECT| Cancelled(["Closed: Cancelled"])

    subgraph PH03["PH03 Design and Contracts"]
        Design["Design Lead"]
        Tdd["TDD Contract Author"]
        Ont["Ontology Binder"]
        Arch["Arch and FinOps"]
        Sec["Security"]
        Comp["Compliance"]
        Agg["Aggregator: wait for all affected branches"]
        Design --> Tdd & Ont & Arch & Sec & Comp
        Tdd & Ont & Arch & Sec & Comp --> Agg
    end
    Seal1 --> Design
    Agg --> Sup2["Supervisor S2 Briefing"] --> G2{{"Gate 2: Design and Test Contract"}}
    G2 -->|APPROVE| Seal2["Gate 2 Seal: test and ontology hashes"]
    G2 -->|REVISE| Design
    G2 -->|HOLD| Hold
    G2 -->|REJECT| Cancelled

    subgraph Delta["Contract Delta: changes and code defects"]
        DAuthor["Write repro or acceptance test"]
        DRed{"Fails on current baseline in sandbox?"}
        DGate{{"Delta Gate: approve test"}}
        DSeal["Seal contract delta"]
        DTriage{{"Human Triage"}}
        DAuthor --> DRed
        DRed -->|Yes| DGate
        DRed -->|No| DTriage
        DGate -->|APPROVE| DSeal
        DGate -->|REVISE| DAuthor
        DTriage -->|REWRITE| DAuthor
    end
    ChangeIn(["Event: hotfix.requested or cr.low"]) --> DAuthor
    DGate -->|HOLD or REJECT| Hold
    DTriage -->|CLOSE| Cancelled

    subgraph PH04["PH04 Red-Green-Refactor"]
        In4["Mount tests and ontology read-only"]
        Red{"Red baseline or recorded waiver?"}
        Explore["RepoExplorer"]
        Coder["Coder Agent"]
        Cmd{"Pre-execution Policy"}
        Shell{{"Shell Approval Gate"}}
        Box["Sandbox: tests, lint, SAST, build"]
        Tamper{"Hashes unchanged?"}
        Result{"Build and all tests pass?"}
        CBreak{"Coding Breaker"}
        Esc{{"Coding Escalation Gate"}}
        Artifact["Seal artifact digest and evidence"]

        In4 --> Red
        Red -->|Yes| Explore --> Coder --> Cmd
        Cmd -->|Allowed| Box
        Cmd -->|Needs approval| Shell
        Cmd -->|Denied| CBreak
        Shell -->|APPROVE| Box
        Shell -->|REVISE| Coder
        Shell -->|REJECT| CBreak
        Box --> Tamper
        Tamper -->|Yes| Result
        Tamper -->|No: discard workspace| CBreak
        Result -->|No| CBreak
        Result -->|Yes| Artifact
        CBreak -->|1-2| Coder
        CBreak -->|3| Esc
        Esc -->|RETRY_WITH_GUIDANCE| Coder
    end
    Seal2 --> In4
    DSeal --> In4
    DTriage -->|WAIVE: emergency only| In4
    Shell -->|HOLD| Hold
    CBreak -->|4 or more| Hold
    Esc -->|HOLD| Hold
    Esc -->|ABORT| Cancelled

    subgraph PH05["PH05 Independent Verification"]
        QaLead["QA Lead: full or expedited profile"]
        Func["Functional QA"]
        NonFunc["Non-Functional QA"]
        QaPolicy["QA Policy: RTM and hash match"]
        QaEval{"QA Triage"}
        QaBreak{"Harness Breaker"}
        QaLead --> Func & NonFunc --> QaPolicy --> QaEval
        QaEval -->|Harness or flake| QaBreak
        QaBreak -->|1-2| QaLead
    end
    Artifact --> QaLead
    QaBreak -->|3 or more| Hold

    QaEval -->|PASS| Sup3["Supervisor S3 Release Pack"] --> G3{{"Gate 3: Release"}}
    QaEval -->|Defect| Classify["Classify defect"]
    Classify --> DBreak{"Defect Breaker: counts all types"}
    DBreak -->|3 or more| Hold
    DBreak -->|Under 3| Type{"Defect type"}
    Type -->|code| DAuthor
    Type -->|design| Design
    Type -->|contract| Tdd
    Type -->|ontology| Ont

    G3 -->|APPROVE| Seal3["Gate 3 Seal: SEALED or WAIVED with debt due date"]
    G3 -->|REVISE| Classify
    G3 -->|HOLD| Hold
    G3 -->|REJECT| Cancelled
    Seal3 --> Deploy["Deploy tested artifact digest"] --> Smoke{"Smoke test passes?"}
    Smoke -->|Yes| Deployed(["Event: release.deployed"])
    Smoke -->|No| Rollback["Auto rollback"] --> Hold

    Hold{{"Hold Gate: stores held_from and return_to"}}
    Hold -->|RESUME scope or budget| Charter
    Hold -->|RESUME design or contract| Design
    Hold -->|RESUME build, needs Gate 2 seal| In4
    Hold -->|RESUME QA, needs artifact| QaLead
    Hold -->|CANCEL| Cancelled

    Note["All gates: record in ApprovalLedger. Timeout goes to Hold.<br/>Resume only to held_from or an earlier phase.<br/>Expedited QA: repro, regression and security. Deferred checks become debt."]

    class G1,G2,G3,DGate,DTriage,Shell,Esc gate
    class Cmd,CBreak,QaBreak,DBreak,QaPolicy guard
    class Hold,Rollback hold
    class CRHigh,ChangeIn,Deployed event
```

## 2. `rimora-v1.5-ops.mmd`

```mermaid
---
title: RIMORA-v1.5 Live Ops Graph
---
flowchart TD
    classDef gate fill:#7c2d12,stroke:#fb923c,color:#fff7ed
    classDef event fill:#064e3b,stroke:#34d399,color:#ecfdf5

    Deployed(["Event: release.deployed"]) --> Upsert["Create or update ops run by release lineage<br/>idempotency key: release_id"]
    Upsert --> Verify{"Telemetry healthy?"}
    Verify -->|Yes, normal release| Live["PH06 Live Ops and SLOs"]
    Verify -->|Yes, hotfix| PIR["PIR: regression, ontology delta, waiver debt"]
    Verify -->|No| Roll["Rollback release and ontology snapshot"]
    Live --> Monitor["PH07 Telemetry"] --> Class{"Event Classifier"}
    Class -->|Normal| Live
    Class -->|Outage or security| Triage["Incident Triage and Repro"]
    Class -->|Emergency change| EGate
    Class -->|Tuning| TBreak{"Tuning Breaker"}
    Class -->|CR or closure| CGate

    TBreak -->|1-2| Apply["Apply bounded tuning"] --> Live
    TBreak -->|3| TGate{{"Tuning Gate"}}
    TBreak -->|4 or more| OHold
    TGate -->|APPLY| Apply
    TGate -->|REJECT| Live
    TGate -->|RAISE_CR| CGate

    Triage --> Choice{"Rollback or hotfix?"}
    Choice -->|Rollback| Roll
    Choice -->|Hotfix| EGate{{"Emergency Hotfix Gate"}}
    EGate -->|APPROVE| Hotfix(["Event: hotfix.requested"])
    EGate -->|HOLD, REJECT or timeout| Page["Page on-call"] --> Roll
    Roll --> Recovered{"Service recovered?"}
    Recovered -->|Yes| PIR
    Recovered -->|No| OHold

    PIR -->|Stabilized| Live
    PIR -->|Backfill or debt CR| CGate
    PIR -->|Ontology delta| Gap(["Event: ont.gap"])
    Monitor -.->|Gap signal| Gap
    CRIn(["Event: cr.requested"]) --> CGate

    CGate{{"Change and Closure Gate"}}
    CGate -->|LOW_RISK or HIGH_RISK| Budget{"CR Budget Guard"}
    CGate -->|DEFER or REJECT| Live
    CGate -->|HOLD or timeout| OHold
    CGate -->|CLOSE, no open debt| SealOps["Ops Seal"] --> PH08["PH08 Closure: RTM and Archive"] --> Done(["Closed"])
    Budget -->|OK, low risk| Low(["Event: cr.low"])
    Budget -->|OK, high risk| High(["Event: cr.high"])
    Budget -->|Cap reached| OHold

    OHold{{"Ops Hold Gate: incidents keep paging"}}
    OHold -->|RESUME| Live
    OHold -->|REVIEW_CHANGE| CGate
    OHold -->|ROLLBACK| Roll

    class EGate,TGate,CGate,OHold gate
    class Deployed,Hotfix,Gap,CRIn,Low,High event
```

## 3. `rimora-v1.5-platform.mmd`

```mermaid
---
title: RIMORA-v1.5 Shared Platform and Ontology Evolution
---
flowchart TD
    classDef gate fill:#7c2d12,stroke:#fb923c,color:#fff7ed

    subgraph Actions["Tool and Action Control"]
        Agents["Phase Agents"]
        Validator["Typed Action Validator"]
        Policy["Policy-as-Code and RBAC"]
        MCP["MCP Tool Gateway"]
        Agents -->|State-changing action| Validator
        Validator <--> Policy
        Validator -->|Allowed| MCP
        Agents -->|Read-only, allowlisted| MCP
    end

    subgraph RAG["Context and Memory"]
        Broker["Context Broker: RBAC pre-filter and budget"]
        Slice["Ontology Slice Compiler"]
        Graph["GraphRAG Lineage"]
        Hybrid["Hybrid Retriever and Rerank"]
        Ingest["Seal Ingest and Invalidator"]
        T1["T1 Thread Working Set"]
        T2["T2 Tenant Index"]
        T3["T3 Lineage and Ontology"]
        T4["T4 Archive and Tombstones"]
        Broker --> Graph <--> T3
        Broker --> Hybrid <--> T2
        Broker <--> T1
        Broker <--> Slice
        T4 -.-> Hybrid
        Ingest --> T1 & T2 & T3 & T4
    end
    Agents --> Broker
    Seals["Seal and waiver events"] --> Ingest

    subgraph State["Governance State"]
        T0a["T0a LangGraph Checkpointer"]
        T0b["T0b Breakers, Hashes, Versions, Budget"]
        Ledger["ApprovalLedger"]
    end

    subgraph Evo["Ontology Evolution Workflow"]
        Gap(["Event: ont.gap"]) --> OBreak{"Drift Breaker"}
        OBreak -->|1-2| Propose["Propose Delta"] --> Eval{"Parent vs candidate passes?"}
        Eval -->|No| OBreak
        Eval -->|Yes| OGate{{"Ontology Gate"}}
        OBreak -->|3 or more| OHold{{"Ontology Hold Gate"}}
        OGate -->|REVISE| OBreak
        OGate -->|APPROVE| Publish["Seal and publish vN+1"]
        OGate -->|REJECT| Drop(["Discard candidate"])
        OGate -->|HOLD or timeout| OHold
        OHold -->|RETRY| Propose
        OHold -->|CANCEL| Drop
    end
    Publish --> Registry["Ontology Registry"]
    Registry <--> Slice
    Publish --> Ingest
    Publish -->|Code impact| CR(["Event: cr.requested"])
    OGate -.-> Ledger

    Retention["Retention, encryption and access rules apply to<br/>checkpoints, RAG stores and caches"]
    Retention -.-> T0a & T1 & T2 & T4

    class OGate,OHold gate
```

## 4. `rimora-v1.5-observability.mmd`

```mermaid
---
title: RIMORA-v1.5 Observability and Policy Feedback
---
flowchart TD
    classDef gate fill:#7c2d12,stroke:#fb923c,color:#fff7ed

    Agents["Agent LLM calls"] --> ModelGw["Model Gateway: PII redaction, routing, tokens, cost"]
    ModelGw --> Sdk["OTel SDK in BFF"]
    Services["Policy, RAG, tool and gate spans"] --> Sdk
    Sdk --> GenAi["GenAiSpanProcessor"] --> Cost["TokenCostProcessor"]
    Cost --> Filter["Attribute allowlist: no prompt or response content"]
    Ingest["BFF OTLP Ingest"] --> Filter
    Filter --> Store["SqliteSpanStore: append-only"]
    Store --> Viewer["AgentPrism TraceViewer"]
    Store --> Dash["Cost and Ontology Dashboards"]
    Store --> Feed["EvalReview and Replay Feed"]
    Feed -->|Ontology gap| Gap(["Event: ont.gap"])
    Feed -->|Threshold, budget or policy proposal| Replay["Offline replay evaluation"]
    Replay --> PGate{{"Policy Change Gate"}}
    PGate -->|APPROVE| Version["Publish versioned policy"]
    PGate -->|REJECT| Drop(["Discard"])
    Version --> Engine["Policy Engine: breakers and budgets"]
    PGate -.-> Ledger["ApprovalLedger"]

    class PGate gate
```

## Choices to confirm
- **Code defects** now go through the contract delta step, because a QA defect missed by the sealed tests needs a new failing test.
- **Emergency fixes** still pass Gate 3, using a smaller QA profile with recorded debt.
- **Ontology defects found during delivery** are fixed through Gate 2. Gaps found in telemetry use the separate evolution workflow.
- **Cross-graph events** should carry `release_id`, `parent_thread_id` and an idempotency key.