import { NextResponse } from "next/server";
import { CORS_HEADERS } from "../../../../../infrastructure/http/ontologyMiddleware";
import { OtlpTraceRequest, sqliteSpanStore } from "../../../../../infrastructure/observability/sqliteSpanStore";

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as OtlpTraceRequest;
    const result = sqliteSpanStore.ingestOtlpTraces(body);
    return NextResponse.json(
      {
        status: "ok",
        backend_runtime: "ts-nextjs",
        ...result,
      },
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err) {
    return NextResponse.json(
      { error: "INVALID_OTLP_PAYLOAD", message: err instanceof Error ? err.message : "Bad Request" },
      { status: 400, headers: CORS_HEADERS }
    );
  }
}
