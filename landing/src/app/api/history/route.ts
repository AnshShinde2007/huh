import { FieldValue } from "firebase-admin/firestore";
import { authenticateRequest, corsHeaders, getAdminDb, jsonWithCors } from "@/lib/firebaseAdmin";

export async function OPTIONS() {
  return new Response(null, { status: 204, headers: corsHeaders });
}

export async function POST(req: Request) {
  try {
    const { uid } = await authenticateRequest(req);
    const body = await req.json().catch(() => ({}));
    const { selection, context, title, type, subtitle, description } = body || {};

    if (!selection || !title) {
      return jsonWithCors({ error: "Missing required history fields." }, { status: 400 });
    }

    const db = getAdminDb();
    await db.collection("users").doc(uid).collection("history").add({
      selection: String(selection),
      context: String(context || ""),
      title: String(title),
      type: String(type || "Unknown"),
      subtitle: String(subtitle || ""),
      description: String(description || ""),
      source: "byok",
      createdAt: FieldValue.serverTimestamp(),
    });

    return jsonWithCors({ ok: true });
  } catch (err: unknown) {
    const e = err as { status?: number; message?: string };
    return jsonWithCors(
      { error: e.message || "Failed to save history." },
      { status: e.status || 500 }
    );
  }
}
