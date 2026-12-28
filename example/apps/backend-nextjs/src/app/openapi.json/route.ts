import { NextResponse } from "next/server";
import { OPENAPI_SPEC } from "../../infrastructure/openapi/spec";

export async function GET() {
  return NextResponse.json(OPENAPI_SPEC);
}
