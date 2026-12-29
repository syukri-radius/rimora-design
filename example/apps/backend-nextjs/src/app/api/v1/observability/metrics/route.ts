import { NextResponse } from "next/server";
import { CORS_HEADERS } from "../../../../../infrastructure/http/ontologyMiddleware";
import { sqliteSpanStore } from "../../../../../infrastructure/observability/sqliteSpanStore";

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

export async function GET() {
  const metrics = sqliteSpanStore.queryMetrics();
  return NextResponse.json({ data: metrics }, { status: 200, headers: CORS_HEADERS });
}
