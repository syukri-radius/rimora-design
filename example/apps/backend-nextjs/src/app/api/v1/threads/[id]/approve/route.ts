import { NextResponse } from "next/server";
import { sdlcUseCases } from "../../../../../../infrastructure/container";
import { CORS_HEADERS, withOntologySliceGuard } from "../../../../../../infrastructure/http/ontologyMiddleware";

export async function POST(req: Request, context: { params: Promise<{ id: string }> }) {
  return withOntologySliceGuard(req, async (r) => {
    const { id } = await context.params;
    const { decision, approver, comment } = await r.json();
    const data = await sdlcUseCases.decideHitlGate(id, decision, approver, comment);
    return NextResponse.json({ data }, { headers: CORS_HEADERS });
  });
}
