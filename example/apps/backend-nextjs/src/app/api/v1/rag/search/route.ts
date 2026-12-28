import { NextResponse } from "next/server";
import { sdlcUseCases } from "../../../../../infrastructure/container";
import { CORS_HEADERS, withOntologySliceGuard } from "../../../../../infrastructure/http/ontologyMiddleware";

export async function POST(req: Request) {
  return withOntologySliceGuard(req, async (r) => {
    const { query, phase, ontology_slice, top_k } = await r.json();
    const data = await sdlcUseCases.searchOntologySlice(query, phase, ontology_slice, top_k ?? 3);
    return NextResponse.json({ data }, { headers: CORS_HEADERS });
  });
}
