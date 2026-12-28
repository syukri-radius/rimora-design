import { NextResponse } from "next/server";
import { sdlcUseCases } from "../../../../infrastructure/container";
import { CORS_HEADERS, withOntologySliceGuard } from "../../../../infrastructure/http/ontologyMiddleware";

export async function GET(req: Request) {
  return withOntologySliceGuard(req, async () => {
    const data = await sdlcUseCases.listWorkflows();
    return NextResponse.json({ data }, { headers: CORS_HEADERS });
  });
}

export async function POST(req: Request) {
  return withOntologySliceGuard(req, async (r) => {
    const body = await r.json();
    const data = await sdlcUseCases.createOrUpdateWorkflow(body);
    return NextResponse.json({ data }, { status: 201, headers: CORS_HEADERS });
  });
}
