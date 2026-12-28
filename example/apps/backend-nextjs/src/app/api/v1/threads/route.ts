import { NextResponse } from "next/server";
import { sdlcUseCases } from "../../../../infrastructure/container";
import { CORS_HEADERS, withOntologySliceGuard } from "../../../../infrastructure/http/ontologyMiddleware";

export async function POST(req: Request) {
  return withOntologySliceGuard(req, async (r) => {
    const { workflow_id, intent } = await r.json();
    const data = await sdlcUseCases.startThread(workflow_id, intent);
    return NextResponse.json({ data }, { status: 201, headers: CORS_HEADERS });
  });
}
