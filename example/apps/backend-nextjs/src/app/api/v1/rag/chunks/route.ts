import { NextResponse } from "next/server";
import { sdlcUseCases } from "../../../../../infrastructure/container";
import { CORS_HEADERS, withOntologySliceGuard } from "../../../../../infrastructure/http/ontologyMiddleware";

export async function POST(req: Request) {
  return withOntologySliceGuard(req, async (r) => {
    const { phase, ontology_noun, content } = await r.json();
    const data = await sdlcUseCases.indexOntologyChunk(phase, ontology_noun, content);
    return NextResponse.json({ data }, { status: 201, headers: CORS_HEADERS });
  });
}
