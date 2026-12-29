import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const canonicalSpecPath = path.resolve(__dirname, "../../shared/contracts/openapi.v1.json");
const canonicalSpec = JSON.parse(fs.readFileSync(canonicalSpecPath, "utf-8"));

const ALL_TARGETS = {
  nextjs: {
    name: "Backend A (Next.js + LangGraph + DeepAgents + sqlite-vec)",
    baseUrl: process.env.TS_BACKEND_URL ?? "http://localhost:3001",
  },
  rust: {
    name: "Backend B (Rust + Loco + Rig + sqlite-vec)",
    baseUrl: process.env.RUST_BACKEND_URL ?? "http://localhost:5150",
  },
};

const selectedKeys = (process.env.RIMORA_TARGETS ?? "nextjs,rust")
  .split(",")
  .map((s) => s.trim())
  .filter((k) => k in ALL_TARGETS);

const TARGETS = selectedKeys.map((k) => ({ key: k, ...ALL_TARGETS[k] }));

const VALID_WORKFLOW_PAYLOAD = {
  name: "Parity-Verified-SDLC-Graph",
  version: "1.4.0",
  nodes: [
    {
      id: "ph01_intake",
      position: { x: 0, y: 0 },
      data: { label: "PH01 Intake", phase: "S1", kind: "intake", ontologySlice: ["Intent", "SLA"] },
    },
    {
      id: "ph03_design",
      position: { x: 200, y: 0 },
      data: { label: "PH03 Design", phase: "S2", kind: "design_tdd", ontologySlice: ["RTM", "TestSuite"] },
    },
    {
      id: "gate2_hitl",
      position: { x: 400, y: 0 },
      data: { label: "Gate 2 HITL", phase: "S3", kind: "hitl_gate", ontologySlice: ["ApprovalLedger"] },
    },
    {
      id: "ph04_coder",
      position: { x: 600, y: 0 },
      data: { label: "PH04 Coder", phase: "S4", kind: "tdd_coder", ontologySlice: ["RTM", "TestSuite", "CodeArtifact"] },
    },
    {
      id: "ph05_qa",
      position: { x: 800, y: 0 },
      data: { label: "PH05 QA", phase: "S3", kind: "qa_verify", ontologySlice: ["TestSuite", "QAReport"] },
    },
  ],
  edges: [
    { id: "e1", source: "ph01_intake", target: "ph03_design" },
    { id: "e2", source: "ph03_design", target: "gate2_hitl" },
    { id: "e3", source: "gate2_hitl", target: "ph04_coder", label: "APPROVE" },
    { id: "e4", source: "ph04_coder", target: "ph05_qa" },
  ],
};

async function readFirstSseFrames(url, maxFrames = 3, timeoutMs = 4000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  const res = await fetch(url, {
    headers: { Accept: "text/event-stream" },
    signal: ctrl.signal,
  });

  assert.equal(res.status, 200, `Expected SSE 200 from ${url}`);
  const ct = res.headers.get("content-type") ?? "";
  assert.ok(ct.includes("text/event-stream"), `Expected text/event-stream header, got '${ct}'`);

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  const events = [];

  try {
    while (events.length < maxFrames) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const blocks = buffer.split("\n\n");
      buffer = blocks.pop() ?? "";
      for (const block of blocks) {
        const dataLine = block.split("\n").find((l) => l.startsWith("data:"));
        if (dataLine) {
          const jsonStr = dataLine.slice(5).trim();
          events.push(JSON.parse(jsonStr));
        }
      }
    }
  } catch (err) {
    if (err.name !== "AbortError") throw err;
  } finally {
    clearTimeout(timer);
    ctrl.abort();
  }
  return events;
}

for (const target of TARGETS) {
  test(`[${target.name}] 1. OpenAPI v3 JSON Spec Parity against shared/contracts/openapi.v1.json`, async () => {
    const res = await fetch(`${target.baseUrl}/openapi.json`);
    assert.equal(res.status, 200);
    const liveSpec = await res.json();
    assert.ok(/^3\.[01]\./.test(liveSpec.openapi), "Must serve OpenAPI 3.0.x or 3.1.x");

    for (const [requiredPath, methodsObj] of Object.entries(canonicalSpec.paths)) {
      assert.ok(
        liveSpec.paths[requiredPath],
        `${target.name} is missing canonical path '${requiredPath}' in /openapi.json`
      );
      for (const httpMethod of Object.keys(methodsObj)) {
        assert.ok(
          liveSpec.paths[requiredPath][httpMethod],
          `${target.name} is missing HTTP ${httpMethod.toUpperCase()} on '${requiredPath}'`
        );
      }
    }

    const docsRes = await fetch(`${target.baseUrl}/docs`);
    assert.equal(docsRes.status, 200, "Swagger UI /docs endpoint must return HTTP 200");
  });

  test(`[${target.name}] 2. Ontology Slice Middleware Rejects Forbidden Noun (HTTP 422)`, async () => {
    // Attempt to sneak 'ApprovalLedger' into Swimlane S4 via headers
    const headerRes = await fetch(`${target.baseUrl}/api/v1/workflows`, {
      method: "GET",
      headers: {
        "X-Rimora-Phase": "S4",
        "X-Rimora-Ontology-Slice": "CodeArtifact,ApprovalLedger",
      },
    });
    assert.equal(headerRes.status, 422);
    const errJson = await headerRes.json();
    assert.equal(errJson.code, "ONTOLOGY_SLICE_FORBIDDEN");
    assert.match(errJson.ontology_version, /^ont-v1\.[45]\.0$/);

    // Attempt to save workflow where S4 tdd_coder node touches ApprovalLedger
    const badWorkflow = structuredClone(VALID_WORKFLOW_PAYLOAD);
    badWorkflow.nodes[3].data.ontologySlice = ["CodeArtifact", "ApprovalLedger"];
    const bodyRes = await fetch(`${target.baseUrl}/api/v1/workflows`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(badWorkflow),
    });
    assert.equal(bodyRes.status, 422);
    const bodyErr = await bodyRes.json();
    assert.equal(bodyErr.code, "ONTOLOGY_SLICE_FORBIDDEN");
  });

  test(`[${target.name}] 3. sqlite-vec (vec0) Scoped Indexing & KNN Search Parity`, async () => {
    const idxRes = await fetch(`${target.baseUrl}/api/v1/rag/chunks`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Rimora-Phase": "S2",
        "X-Rimora-Ontology-Slice": "RTM",
      },
      body: JSON.stringify({
        phase: "S2",
        ontology_noun: "RTM",
        content: "PARITY-ADR-777: Mutual TLS + OAuth2 PKCE S256 required on BFF token exchange.",
      }),
    });
    assert.equal(idxRes.status, 201);
    const idxBody = await idxRes.json();
    assert.ok(idxBody.data.chunk_id);

    const searchRes = await fetch(`${target.baseUrl}/api/v1/rag/search`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Rimora-Phase": "S2",
        "X-Rimora-Ontology-Slice": "RTM,TestSuite",
      },
      body: JSON.stringify({
        query: "Mutual TLS OAuth2 PKCE S256",
        phase: "S2",
        ontology_slice: ["RTM", "TestSuite"],
        top_k: 3,
      }),
    });
    assert.equal(searchRes.status, 200);
    const searchBody = await searchRes.json();
    assert.ok(Array.isArray(searchBody.data) && searchBody.data.length >= 1);
    assert.equal(typeof searchBody.data[0].distance, "number");
    assert.equal(searchBody.data[0].phase, "S2");
  });

  test(`[${target.name}] 4. End-to-End StateGraph -> HITL Pause -> SSE Stream -> SHA-256 Approval Resume`, async () => {
    // Step A: Save valid StateGraph
    const wfRes = await fetch(`${target.baseUrl}/api/v1/workflows`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(VALID_WORKFLOW_PAYLOAD),
    });
    assert.equal(wfRes.status, 201);
    const { data: wf } = await wfRes.json();
    assert.ok(wf.id);

    // Step B: Start Thread -> must pause deterministically at gate2_hitl
    const thRes = await fetch(`${target.baseUrl}/api/v1/threads`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        workflow_id: wf.id,
        intent: "Implement Mutual TLS + PKCE S256 token endpoint",
      }),
    });
    assert.equal(thRes.status, 201, `Expected 201, got ${thRes.status}: ${await thRes.clone().text()}`);
    const { data: pausedThread } = await thRes.json();
    assert.equal(pausedThread.status, "WAITING_APPROVAL");
    assert.equal(pausedThread.current_node_id, "gate2_hitl");
    assert.match(pausedThread.ontology_version, /^ont-v1\.[45]\.0$/);

    // Step C: Connect to SSE Stream -> must receive snapshot + replayed node/token events
    const sseFrames = await readFirstSseFrames(`${target.baseUrl}/api/v1/threads/${pausedThread.id}/stream`, 3);
    assert.ok(sseFrames.length >= 2, "Expected snapshot + execution history frames over SSE");
    assert.equal(sseFrames[0].event_type, "snapshot");
    assert.equal(sseFrames[0].thread_id, pausedThread.id);

    // Step D: Approve HITL Gate -> must seal SHA-256 hash and complete PH04 & PH05
    const appRes = await fetch(`${target.baseUrl}/api/v1/threads/${pausedThread.id}/approve`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Rimora-Phase": "S3",
        "X-Rimora-Ontology-Slice": "ApprovalLedger",
      },
      body: JSON.stringify({
        decision: "APPROVE",
        approver: "parity.bot@rimora.io",
        comment: "Automated OpenAPI & SHA-256 parity seal",
      }),
    });
    assert.equal(appRes.status, 200);
    const { data: completedThread } = await appRes.json();
    assert.equal(completedThread.status, "COMPLETED");
    assert.equal(completedThread.current_node_id, "ph05_qa");
    assert.match(completedThread.artifacts.gate_seal_sha256, /^[a-f0-9]{64}$/);
    assert.ok(completedThread.artifacts.ph04_coder);
    assert.ok(completedThread.artifacts.ph05_qa);
  });

  test(`[${target.name}] 4. D1-D8 Zero-Payload OTLP Ingest & Cost Attribution Parity`, async () => {
    const traceId = "4bf92f3577b34da6a3ce929d0e0e4736";
    const spanId = `00f067aa0ba902${target.name.includes("TS") ? "01" : "02"}`;
    const otlpRes = await fetch(`${target.baseUrl}/api/otel/v1/traces`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        resourceSpans: [
          {
            scopeSpans: [
              {
                spans: [
                  {
                    traceId,
                    spanId,
                    name: "ph04.coder.llm_call",
                    startTimeUnixNano: 1735430000000000000,
                    endTimeUnixNano: 1735430000250000000,
                    attributes: [
                      { key: "gen_ai.request.model", value: { stringValue: "gpt-4o-mini" } },
                      { key: "gen_ai.usage.input_tokens", value: { intValue: 1000 } },
                      { key: "gen_ai.usage.output_tokens", value: { intValue: 500 } },
                      { key: "gen_ai.prompt", value: { stringValue: "SECRET_RAW_PROMPT_MUST_BE_STRIPPED" } },
                      { key: "silo.raw_row", value: { stringValue: "SECRET_SILO_ROW_MUST_BE_STRIPPED" } },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      }),
    });
    assert.equal(otlpRes.status, 200);
    const otlpBody = await otlpRes.json();
    assert.equal(otlpBody.status, "ok");
    assert.equal(otlpBody.accepted, 1);

    const queryRes = await fetch(`${target.baseUrl}/api/v1/observability/traces?trace_id=${traceId}`);
    assert.equal(queryRes.status, 200);
    const { data: spans } = await queryRes.json();
    const span = spans.find((s) => s.span_id === spanId);
    assert.ok(span, "Ingested span must be queryable");
    assert.ok(span.cost_usd > 0, "D4 TokenCostProcessor must compute cost_usd > 0");
    assert.ok(!span.attributes_json.includes("SECRET_RAW_PROMPT_MUST_BE_STRIPPED"), "D8 must strip gen_ai.prompt");
    assert.ok(!span.attributes_json.includes("SECRET_SILO_ROW_MUST_BE_STRIPPED"), "D8 must strip silo.raw_row");
  });

  test(`[${target.name}] 5. ADR-0005 UAT-01..03: Per-Silo Breaker & ACL Epoch Parity`, async () => {
    // UAT-01: 5 failures trip breaker to OPEN + DEGRADED_SOR_UNAVAILABLE
    let last;
    for (let i = 0; i < 5; i++) {
      const r = await fetch(`${target.baseUrl}/api/v1/silos/breaker`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tenant_id: "t1", silo_id: "erp_silo", ok: false }),
      });
      assert.equal(r.status, 200);
      last = (await r.json()).data;
    }
    assert.equal(last.state, "OPEN");
    assert.equal(last.degraded_flag, "DEGRADED_SOR_UNAVAILABLE");

    // UAT-02: HALF_OPEN -> 2 canary successes -> CLOSED
    await fetch(`${target.baseUrl}/api/v1/silos/breaker`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tenant_id: "t1", silo_id: "erp_silo", action: "half_open" }),
    });
    for (let i = 0; i < 2; i++) {
      const r = await fetch(`${target.baseUrl}/api/v1/silos/breaker`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tenant_id: "t1", silo_id: "erp_silo", ok: true }),
      });
      last = (await r.json()).data;
    }
    assert.equal(last.state, "CLOSED");

    // UAT-03: ACL Epoch bump
    const aclRes = await fetch(`${target.baseUrl}/api/v1/rag/acl/invalidate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tenant_id: "t1", silo_id: "erp_silo", principal_group: "finance" }),
    });
    assert.equal(aclRes.status, 200);
    const { data: aclData } = await aclRes.json();
    assert.ok(aclData.acl_epoch >= 2, "ACL epoch must increment on revocation");
  });
}
