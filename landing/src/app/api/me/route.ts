import { authenticateRequest, corsHeaders, getAdminDb, jsonWithCors } from "@/lib/firebaseAdmin";

export async function OPTIONS() {
  return new Response(null, { status: 204, headers: corsHeaders });
}

export async function GET(req: Request) {
  try {
    const { uid } = await authenticateRequest(req);
    const db = getAdminDb();
    const userSnap = await db.collection("users").doc(uid).get();
    if (!userSnap.exists) {
      return jsonWithCors({ error: "User profile not found." }, { status: 404 });
    }
    const data = userSnap.data() || {};
    return jsonWithCors({
      uid,
      email: data.email || null,
      credits: typeof data.credits === "number" ? data.credits : 0,
    });
  } catch (err: unknown) {
    const e = err as { status?: number; message?: string };
    return jsonWithCors(
      { error: e.message || "Failed to load account info." },
      { status: e.status || 500 }
    );
  }
}
