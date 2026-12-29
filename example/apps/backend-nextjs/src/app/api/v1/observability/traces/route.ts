import { NextResponse } from "next/server";
import { CORS_HEADERS } from "../../../../../infrastructure/http/ontologyMiddleware";
import { sqliteSpanStore } from "../../../../../infrastructure/observability/sqliteSpanStore";

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const threadId = searchParams.get("thread_id") ?? undefined;
  const traceId = searchParams.get("trace_id") ?? undefined;
  const limit = Number(searchParams.get("limit") ?? "100");
  const spans = sqliteSpanStore.queryTraces({ threadId, traceId, limit });
  return NextResponse.json({ data: spans }, { status: 200, headers: CORS_HEADERS });
}
