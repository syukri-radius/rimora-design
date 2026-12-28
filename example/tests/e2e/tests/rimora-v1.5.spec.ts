import { expect, test } from "@playwright/test";

const TS_API = process.env.RIMORA_TS_API_URL || "http://localhost:3001";
const RUST_API = process.env.RIMORA_RUST_API_URL || "http://localhost:5150";

test.describe("RIMORA v1.5 — Swagger, Ontology Middleware & Studio E2E", () => {
  test("UAT-01: Next.js backend serves OpenAPI v1.5.0 and Swagger UI /docs", async ({ request, page }) => {
    const res = await request.get(`${TS_API}/openapi.json`);
    expect(res.ok()).toBeTruthy();
    const spec = await res.json();
    expect(spec.info.version).toBe("1.5.0");

    await page.goto(`${TS_API}/docs`);
    await expect(page.locator("body")).toContainText("RIMORA v1.5");
  });

  test("UAT-02: Rust backend serves OpenAPI v1.5.0 and Swagger UI /docs", async ({ request, page }) => {
    const res = await request.get(`${RUST_API}/openapi.json`);
    expect(res.ok()).toBeTruthy();
    const spec = await res.json();
    expect(spec.info.version).toBe("1.5.0");

    await page.goto(`${RUST_API}/docs`);
    await expect(page.locator("body")).toContainText("RIMORA v1.5");
  });

  test("UAT-03: Ontology Slice middleware blocks ApprovalLedger in S4 (HTTP 422)", async ({ request }) => {
    for (const baseUrl of [TS_API, RUST_API]) {
      const res = await request.post(`${baseUrl}/api/v1/rag/search`, {
        headers: {
          "X-Rimora-Phase": "S4",
          "X-Rimora-Ontology-Slice": "ApprovalLedger",
        },
        data: {
          query: "attempt unauthorized approval ledger lookup",
          phase: "S4",
          ontology_slice: ["ApprovalLedger"],
          top_k: 2,
        },
      });
      expect(res.status()).toBe(422);
      const body = await res.json();
      expect(body.code).toBe("ONTOLOGY_SLICE_FORBIDDEN");
    }
  });

  test("UAT-04: Frontend Visual Workflow Studio loads", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator("body")).toBeVisible();
    await page.screenshot({ path: "test-results/studio-home.png", fullPage: true });
  });
});
