import { initializeApp, getApps, cert, applicationDefault } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { NextResponse } from "next/server";

function getAdminApp() {
  if (getApps().length > 0) {
    return getApps()[0];
  }
  if (process.env.FIREBASE_SERVICE_ACCOUNT_JSON) {
    const serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON);
    return initializeApp({ credential: cert(serviceAccount) });
  }
  return initializeApp({ credential: applicationDefault() });
}

export function getAdminDb() {
  return getFirestore(getAdminApp());
}

export const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
};

export function jsonWithCors(body: unknown, init?: ResponseInit) {
  return NextResponse.json(body, {
    ...init,
    headers: { ...corsHeaders, ...(init?.headers || {}) },
  });
}

export async function authenticateRequest(req: Request): Promise<{ uid: string; token: string }> {
  const authHeader = req.headers.get("authorization") || "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  if (!token) {
    throw Object.assign(
      new Error("Missing Huh? token. Sign in on the landing page and paste your token in the extension."),
      { status: 401 }
    );
  }

  const db = getAdminDb();
  const tokenSnap = await db.collection("linkTokens").doc(token).get();
  if (!tokenSnap.exists) {
    throw Object.assign(
      new Error("Invalid or revoked token. Please copy a valid token from the landing page."),
      { status: 401 }
    );
  }

  const data = tokenSnap.data();
  if (!data?.uid) {
    throw Object.assign(new Error("Invalid token record."), { status: 401 });
  }

  return { uid: data.uid, token };
}
