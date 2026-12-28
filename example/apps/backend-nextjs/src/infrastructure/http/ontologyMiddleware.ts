import { NextResponse } from "next/server";
import { ONTOLOGY_VERSION, OntologySlicePolicy, OntologyViolationError } from "../../domain/ontology";

export const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, X-Rimora-Phase, X-Rimora-Ontology-Slice",
  "X-Rimora-Ontology-Version": ONTOLOGY_VERSION,
};

/**
 * Clean Architecture Presentation Middleware:
 * Validates X-Rimora-Phase & X-Rimora-Ontology-Slice headers (if supplied) AND payload ontology slices
 * before any Application UseCase or LangGraph/sqlite-vec query executes.
 */
export async function withOntologySliceGuard(
  req: Request,
  handler: (req: Request) => Promise<NextResponse>
): Promise<NextResponse> {
  try {
    const headerPhase = req.headers.get("x-rimora-phase");
    const headerSliceRaw = req.headers.get("x-rimora-ontology-slice");

    if (headerPhase && headerSliceRaw) {
      const slice = headerSliceRaw
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      OntologySlicePolicy.validateSlice(headerPhase, slice);
    }

    return await handler(req);
  } catch (err: any) {
    if (err instanceof OntologyViolationError) {
      return NextResponse.json(
        {
          error: err.message,
          code: err.code,
          ontology_version: ONTOLOGY_VERSION,
          details: err.details,
        },
        { status: 422, headers: CORS_HEADERS }
      );
    }
    return NextResponse.json(
      { error: err?.message ?? "Internal Server Error" },
      { status: 400, headers: CORS_HEADERS }
    );
  }
}
