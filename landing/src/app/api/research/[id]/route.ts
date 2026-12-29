import { authenticateRequest, corsHeaders, getAdminDb, jsonWithCors } from "@/lib/firebaseAdmin";
import { ResearchError } from "@/lib/research/errors.ts";
import { errorResponse } from "@/lib/research/http.ts";
import { deleteSession, getSession, setSaved } from "@/lib/research/store.ts";
import { parseId } from "@/lib/research/validate.ts";

type Context = { params: Promise<{ id: string }> };

export async function OPTIONS() {
  return new Response(null, { status: 204, headers: corsHeaders });
}

export async function GET(req: Request, { params }: Context) {
  try {
    const { uid } = await authenticateRequest(req);
    return jsonWithCors(await getSession(getAdminDb(), uid, parseId((await params).id, "id")));
  } catch (error) {
    return errorResponse(error);
  }
}

export async function PATCH(req: Request, { params }: Context) {
  try {
    const { uid } = await authenticateRequest(req);
    const id = parseId((await params).id, "id");
    const body = await req.json().catch(() => null);
    if (typeof body?.saved !== "boolean") {
      throw new ResearchError("invalid_request", '"saved" must be true or false.', { retryable: false, status: 400 });
    }
    await setSaved(getAdminDb(), uid, id, body.saved);
    return jsonWithCors({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function DELETE(req: Request, { params }: Context) {
  try {
    const { uid } = await authenticateRequest(req);
    await deleteSession(getAdminDb(), uid, parseId((await params).id, "id"));
    return jsonWithCors({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
}
