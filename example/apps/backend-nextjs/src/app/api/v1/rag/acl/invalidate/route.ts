import { NextResponse } from "next/server";
import { CORS_HEADERS } from "../../../../../../infrastructure/http/ontologyMiddleware";
import { bumpAclEpoch } from "../../../../../../infrastructure/hardening/adr0005Controls";

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const tenantId = String(body.tenant_id ?? "default");
  const siloId = String(body.silo_id ?? "erp_silo");
  const principalGroup = String(body.principal_group ?? "default");
  const aclEpoch = bumpAclEpoch(tenantId, siloId, principalGroup);
  return NextResponse.json(
    {
      data: {
        tenant_id: tenantId,
        silo_id: siloId,
        principal_group: principalGroup,
        acl_epoch: aclEpoch,
      },
    },
    { status: 200, headers: CORS_HEADERS }
  );
}
