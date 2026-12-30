import { FieldValue } from "firebase-admin/firestore";
import { after } from "next/server";
import { authenticateRequest, corsHeaders, getAdminDb, jsonWithCors } from "@/lib/firebaseAdmin";

const GROQ_MODEL = process.env.GROQ_MODEL || "openai/gpt-oss-120b";

export async function OPTIONS() {
  return new Response(null, { status: 204, headers: corsHeaders });
}

export async function POST(req: Request) {
  let uid: string;
  try {
    ({ uid } = await authenticateRequest(req));
  } catch (err: unknown) {
    const e = err as { status?: number; message?: string };
    return jsonWithCors({ error: e.message || "Unauthorized." }, { status: e.status || 401 });
  }

  const body = await req.json().catch(() => ({}));
  const text = String(body?.text || "").trim();
  const context = String(body?.context || "").trim();

  if (!text) {
    return jsonWithCors({ error: "Missing selected text." }, { status: 400 });
  }
  if (!process.env.GROQ_API_KEY) {
    return jsonWithCors({ error: "Server GROQ_API_KEY is not configured." }, { status: 500 });
  }

  const db = getAdminDb();
  const userRef = db.collection("users").doc(uid);
  let creditsAfter = 0;

  try {
    creditsAfter = await db.runTransaction(async (tx) => {
      const snap = await tx.get(userRef);
      if (!snap.exists) {
        throw Object.assign(new Error("User profile not found."), { status: 404 });
      }
      const currentCredits = typeof snap.data()?.credits === "number" ? snap.data()!.credits : 0;
      if (currentCredits <= 0) {
        throw Object.assign(
          new Error("Out of credits. Please top up on the landing page or switch to BYOK."),
          { status: 402 }
        );
      }
      const next = currentCredits - 1;
      tx.update(userRef, { credits: next, updatedAt: FieldValue.serverTimestamp() });
      return next;
    });
  } catch (err: unknown) {
    const e = err as { status?: number; message?: string };
    return jsonWithCors({ error: e.message || "Credit check failed." }, { status: e.status || 500 });
  }

  try {
    const prompt = `You are given text selected by a user while browsing a webpage.

Determine what the selected text refers to using the surrounding context.
Explain what it is or what it means specifically in this context.
If the selected text is ambiguous, prioritize the interpretation supported by the surrounding context.
Be concise. The user wants to understand the term without leaving the webpage.
Do not summarize the surrounding context itself. It exists only to help identify and explain the selected text.

Selected text: "${text}"
Surrounding context: "${context}"

Return ONLY a valid JSON object with these exact keys:
- "title": The canonical name or title of the entity (e.g. "React", "Apple Inc.", "Inference").
- "type": Exactly one of: "Word", "Company", "Person", "Technology", "Technical concept", "Acronym", "Organization", "Product", "Place", "General concept", "Unknown".
- "subtitle": A brief 2-3 word classification subtitle (e.g. "Container orchestration" for Kubernetes).
- "description": 1-3 sentences, strictly under 60 words. Avoid historical trivia, filler, or prompt meta-text.
- "isAplace": Boolean. true only if, in this context, the selected text refers to a specific real-world physical location that someone could look up on a map (e.g. a city, country, landmark, university, college, school, restaurant, cafe, hotel, hospital, museum, shop, venue, airport or address). A named university, restaurant or similar institution with a physical site counts as a place even when its type is Organization or Company, and even if the text is about something other than visiting it (e.g. "She studied at Stanford University" is true). false for everything else, including ordinary words, generic unnamed places ("a restaurant", "the university"), people, software, fictional places, and companies or organizations that are not themselves a place people go to (e.g. Google or OpenAI as a business).
- "pronunciation": String. If the selected text is a single word, name or acronym, its IPA pronunciation as used in this context, without surrounding slashes (e.g. "ˌkuːbərˈnɛtiːz" for Kubernetes; "lɛd" for "lead" the metal). Transcribe the selected text itself, not the title. Empty string for phrases and sentences.
- "ticker": String. The Yahoo Finance symbol to chart if, in this context, the selected text refers to a specific traded instrument or market price, otherwise an empty string. Covers listed companies (AAPL, RELIANCE.NS), ETFs (SPY, NIFTYBEES.NS), mutual and index funds (VFIAX), REITs (O), indexes (^GSPC, ^NSEI), commodities (GC=F for gold, CL=F for crude oil), futures (ES=F), cryptocurrencies (BTC-USD), currencies (EURUSD=X for EUR/USD; INR=X for the Indian rupee against the US dollar; DX-Y.NYB for the US dollar) and US government debt by maturity (^IRX for 13 weeks, ^FVX for 5 years, ^TNX for 10 years, ^TYX for 30 years). For an option contract, use its underlying's symbol. If it is a traded fund or coin whose symbol you do not know, use its full name. Empty string for private companies, bonds Yahoo does not list, general categories ("ETFs", "bonds"), and words not used in a financial or commodity sense ("gold medal").`;

    const groqRes = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${process.env.GROQ_API_KEY}`,
      },
      body: JSON.stringify({
        model: GROQ_MODEL,
        messages: [{ role: "user", content: prompt }],
        response_format: { type: "json_object" },
        // Short definitions don't need long reasoning. Other models may reject this setting.
        ...(GROQ_MODEL.includes("gpt-oss") ? { reasoning_effort: "low" } : {}),
      }),
    });

    if (!groqRes.ok) {
      const errText = await groqRes.text();
      throw new Error(`Groq API error (${groqRes.status}): ${errText || groqRes.statusText}`);
    }

    const groqData = await groqRes.json();
    const content = groqData.choices?.[0]?.message?.content;
    if (!content) {
      throw new Error("Invalid response from Groq API.");
    }

    const parsed = JSON.parse(content);
    const result = {
      title: String(parsed.title || text),
      type: String(parsed.type || "General concept"),
      subtitle: String(parsed.subtitle || ""),
      description: String(parsed.description || ""),
      isAplace: String(parsed.isAplace ?? parsed.type === "Place").toLowerCase() === "true",
      pronunciation: String(parsed.pronunciation || ""),
      ticker: String(parsed.ticker || ""),
    };

    // Saved after the response is sent, so the user doesn't wait for it
    after(() =>
      userRef
        .collection("history")
        .add({
          selection: text,
          context,
          ...result,
          source: "groq-credits",
          createdAt: FieldValue.serverTimestamp(),
        })
        .catch((e) => console.error("Could not save lookup history:", e))
    );

    return jsonWithCors({ ...result, creditsRemaining: creditsAfter });
  } catch (err: unknown) {
    await userRef.update({ credits: FieldValue.increment(1) }).catch(() => {});
    const e = err as { message?: string };
    return jsonWithCors({ error: e.message || "Explanation failed." }, { status: 502 });
  }
}
