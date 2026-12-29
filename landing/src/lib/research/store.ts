import { FieldValue, type Firestore } from "firebase-admin/firestore";
import { ResearchError } from "./errors.ts";
import type { ResearchRequest, ResearchResult, Turn, Usage } from "./types.ts";

// users/{uid}/research/{sessionId}/turns/{turnId}, plus users/{uid}/researchUsage/{day}.
// Only the server reads or writes these: firestore.rules gives browsers no access.

// Longer than the function may run, so an older "running" turn was interrupted
const STALE_MS = 6 * 60_000;

const sessions = (db: Firestore, uid: string) => db.collection("users").doc(uid).collection("research");
const usageRef = (db: Firestore, uid: string) =>
  db.collection("users").doc(uid).collection("researchUsage").doc(new Date().toISOString().slice(0, 10));

const notFound = () => new ResearchError("not_found", "That research session no longer exists.", { retryable: false, status: 404 });

function toTurn(id: string, data: FirebaseFirestore.DocumentData): Turn {
  const interrupted = data.status === "running" && Date.now() - data.createdAt > STALE_MS;
  return {
    id,
    query: data.query,
    mode: data.mode,
    status: interrupted ? "error" : data.status,
    error: interrupted ? "This research was interrupted." : data.error || null,
    searchQueries: data.searchQueries || [],
    sources: data.sources || [],
    report: data.report || null,
    createdAt: data.createdAt,
  };
}

/**
 * Reserves a turn before any paid work starts. Rejects repeats of the same request
 * and anything over the daily limit. Returns a digest of the earlier turns.
 */
export async function beginTurn(
  db: Firestore, uid: string, request: ResearchRequest, dailyLimit: number
): Promise<{ sessionId: string; previous: string }> {
  const sessionId = request.sessionId || request.requestId;
  const session = sessions(db, uid).doc(sessionId);
  const turns = session.collection("turns");
  const turn = turns.doc(request.requestId);
  const usage = usageRef(db, uid);

  return db.runTransaction(async (tx) => {
    const [sessionSnap, turnSnap, usageSnap, earlier] = await Promise.all([
      tx.get(session), tx.get(turn), tx.get(usage), tx.get(turns.orderBy("createdAt")),
    ]);
    if (turnSnap.exists) {
      throw new ResearchError("duplicate", "This research was already submitted.", { retryable: false, status: 409 });
    }
    if (request.sessionId && !sessionSnap.exists) throw notFound();
    if ((usageSnap.data()?.runs || 0) >= dailyLimit) {
      throw new ResearchError("daily_limit", `You've reached today's limit of ${dailyLimit} research runs. It resets at midnight UTC.`, {
        retryable: false, status: 429,
      });
    }

    const past = earlier.docs.map((d) => toTurn(d.id, d.data()));
    const now = Date.now();
    // A retry replaces the attempt that failed
    for (const t of past) if (t.status === "error" || t.status === "cancelled") tx.delete(turns.doc(t.id));

    const { pageText, ...contextInfo } = request.context || { pageText: "" };
    tx.set(turn, {
      query: request.query,
      mode: request.mode,
      status: "running",
      context: request.context ? { ...contextInfo, usedPageText: Boolean(pageText) } : null,
      createdAt: now,
    });
    if (sessionSnap.exists) {
      tx.update(session, { status: "running", updatedAt: now });
    } else {
      tx.set(session, {
        userId: uid, researchId: sessionId, title: request.query.slice(0, 120), query: request.query, mode: request.mode,
        status: "running", saved: false, createdAt: now, updatedAt: now,
      });
    }
    tx.set(usage, { runs: FieldValue.increment(1) }, { merge: true });

    const previous = past
      .filter((t) => t.report)
      .slice(-2)
      .map((t) => `Q: ${t.query}\n${[...t.report!.summary, ...t.report!.keyFindings].map((c) => `- ${c.text}`).join("\n")}`.slice(0, 1200))
      .join("\n\n");
    return { sessionId, previous };
  });
}

export async function completeTurn(
  db: Firestore, uid: string, sessionId: string, request: ResearchRequest, result: ResearchResult
): Promise<Turn> {
  const session = sessions(db, uid).doc(sessionId);
  const turn = session.collection("turns").doc(request.requestId);
  const isFirst = !request.sessionId;
  const batch = db.batch();
  // update() fails if the user deleted the session meanwhile, so it isn't recreated
  batch.update(turn, { ...result, status: "completed", completedAt: Date.now() });
  batch.update(session, { status: "completed", updatedAt: Date.now(), ...(isFirst ? { title: result.report.title } : {}) });
  await batch.commit();
  return toTurn(turn.id, (await turn.get()).data()!);
}

export async function failTurn(
  db: Firestore, uid: string, sessionId: string, turnId: string, status: "error" | "cancelled", message: string
): Promise<void> {
  const session = sessions(db, uid).doc(sessionId);
  const batch = db.batch();
  batch.update(session.collection("turns").doc(turnId), { status, error: message });
  batch.update(session, { status, updatedAt: Date.now() });
  await batch.commit();
}

/** Kept apart from users/{uid}.credits: this records cost, it does not charge for it. */
export async function recordUsage(db: Firestore, uid: string, usage: Usage, refundRun: boolean): Promise<void> {
  await usageRef(db, uid).set(
    {
      searches: FieldValue.increment(usage.searches),
      inputTokens: FieldValue.increment(usage.inputTokens),
      outputTokens: FieldValue.increment(usage.outputTokens),
      ...(refundRun ? { runs: FieldValue.increment(-1) } : {}),
    },
    { merge: true }
  );
}

export async function listSessions(db: Firestore, uid: string) {
  const snap = await sessions(db, uid).orderBy("updatedAt", "desc").limit(50).get();
  return snap.docs.map((d) => {
    const { title, mode, status, saved, createdAt, updatedAt } = d.data();
    return { id: d.id, title, mode, status, saved: Boolean(saved), createdAt, updatedAt };
  });
}

export async function getSession(db: Firestore, uid: string, id: string) {
  const ref = sessions(db, uid).doc(id);
  const [snap, turns] = await Promise.all([ref.get(), ref.collection("turns").orderBy("createdAt").get()]);
  if (!snap.exists) throw notFound();
  const { title, saved } = snap.data()!;
  return { id, title, saved: Boolean(saved), turns: turns.docs.map((d) => toTurn(d.id, d.data())) };
}

export async function setSaved(db: Firestore, uid: string, id: string, saved: boolean): Promise<void> {
  const ref = sessions(db, uid).doc(id);
  if (!(await ref.get()).exists) throw notFound();
  await ref.update({ saved });
}

export async function deleteSession(db: Firestore, uid: string, id: string): Promise<void> {
  await db.recursiveDelete(sessions(db, uid).doc(id));
}
