import { NextResponse } from "next/server";
import { CORS_HEADERS } from "../../../../../infrastructure/http/ontologyMiddleware";
import {
  getSiloBreaker,
  recordSiloOutcome,
  transitionBreakerHalfOpen,
} from "../../../../../infrastructure/hardening/adr0005Controls";

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const tenantId = searchParams.get("tenant_id") ?? "default";
  const siloId = searchParams.get("silo_id") ?? "erp_silo";
  return NextResponse.json({ data: getSiloBreaker(tenantId, siloId) }, { status: 200, headers: CORS_HEADERS });
}

export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const tenantId = String(body.tenant_id ?? "default");
  const siloId = String(body.silo_id ?? "erp_silo");
  if (body.action === "half_open") {
    return NextResponse.json(
      { data: transitionBreakerHalfOpen(tenantId, siloId) },
      { status: 200, headers: CORS_HEADERS }
    );
  }
  const ok = Boolean(body.ok ?? true);
  return NextResponse.json(
    { data: recordSiloOutcome(tenantId, siloId, ok) },
    { status: 200, headers: CORS_HEADERS }
  );
}
