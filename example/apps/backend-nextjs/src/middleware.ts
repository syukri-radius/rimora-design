import { NextRequest, NextResponse } from "next/server";

const ALLOWED_PHASES: Record<string, string[]> = {
  S1: ["Intent", "SLA"],
  S2: ["Intent", "SLA", "RTM", "TestSuite"],
  S3: ["RTM", "TestSuite", "ApprovalLedger", "QAReport"],
  S4: ["RTM", "TestSuite", "CodeArtifact"],
  S5: ["SLA", "ApprovalLedger", "CodeArtifact", "QAReport"],
};

export function middleware(req: NextRequest) {
  if (req.method === "OPTIONS") {
    return new NextResponse(null, {
      status: 204,
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type, X-Rimora-Phase, X-Rimora-Ontology-Slice",
      },
    });
  }

  const phase = req.headers.get("x-rimora-phase");
  const sliceHeader = req.headers.get("x-rimora-ontology-slice");

  if (phase && sliceHeader) {
    const allowed = ALLOWED_PHASES[phase];
    const requested = sliceHeader.split(",").map((s) => s.trim()).filter(Boolean);
    if (!allowed || requested.some((noun) => !allowed.includes(noun))) {
      return NextResponse.json(
        {
          error: `Edge Ontology Slice Middleware rejected slice [${requested.join(", ")}] for phase ${phase}`,
          code: "ONTOLOGY_SLICE_FORBIDDEN",
          ontology_version: "ont-v1.4.0",
        },
        {
          status: 422,
          headers: { "Access-Control-Allow-Origin": "*" },
        }
      );
    }
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/api/v1/:path*"],
};
