import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import { initializeApp, cert, applicationDefault } from 'firebase-admin/app';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';

function initFirebase() {
  if (process.env.FIREBASE_SERVICE_ACCOUNT_JSON) {
    const serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON);
    return initializeApp({ credential: cert(serviceAccount) });
  }
  return initializeApp({ credential: applicationDefault() });
}

initFirebase();
const db = getFirestore();

const app = express();
app.use(cors());
app.use(express.json({ limit: '1mb' }));

const GROQ_MODEL = process.env.GROQ_MODEL || 'openai/gpt-oss-120b';

async function authenticateToken(req, res, next) {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token) {
    return res.status(401).json({ error: 'Missing Huh? token. Sign in on the landing page and paste your token in the extension.' });
  }

  try {
    const tokenSnap = await db.collection('linkTokens').doc(token).get();
    if (!tokenSnap.exists) {
      return res.status(401).json({ error: 'Invalid or revoked token. Please copy a valid token from the landing page.' });
    }
    const { uid } = tokenSnap.data();
    req.uid = uid;
    req.huhToken = token;
    next();
  } catch (err) {
    console.error('Auth lookup error:', err);
    res.status(500).json({ error: 'Failed to verify token.' });
  }
}

app.get('/health', (_req, res) => {
  res.json({ ok: true });
});

app.get('/api/me', authenticateToken, async (req, res) => {
  try {
    const userSnap = await db.collection('users').doc(req.uid).get();
    if (!userSnap.exists) {
      return res.status(404).json({ error: 'User profile not found.' });
    }
    const data = userSnap.data();
    res.json({
      uid: req.uid,
      email: data.email || null,
      credits: typeof data.credits === 'number' ? data.credits : 0,
    });
  } catch (err) {
    console.error('/api/me error:', err);
    res.status(500).json({ error: 'Failed to load account info.' });
  }
});

app.post('/api/explain', authenticateToken, async (req, res) => {
  const text = String(req.body?.text || '').trim();
  const context = String(req.body?.context || '').trim();

  if (!text) {
    return res.status(400).json({ error: 'Missing selected text.' });
  }
  if (!process.env.GROQ_API_KEY) {
    return res.status(500).json({ error: 'Server GROQ_API_KEY is not configured.' });
  }

  const userRef = db.collection('users').doc(req.uid);
  let creditsAfter = 0;

  // 1. Atomically check & deduct 1 credit
  try {
    creditsAfter = await db.runTransaction(async (tx) => {
      const snap = await tx.get(userRef);
      if (!snap.exists) {
        throw Object.assign(new Error('User profile not found.'), { status: 404 });
      }
      const currentCredits = typeof snap.data().credits === 'number' ? snap.data().credits : 0;
      if (currentCredits <= 0) {
        throw Object.assign(new Error('Out of credits. Please top up on the landing page or switch to BYOK.'), { status: 402 });
      }
      const next = currentCredits - 1;
      tx.update(userRef, { credits: next, updatedAt: FieldValue.serverTimestamp() });
      return next;
    });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message || 'Credit check failed.' });
  }

  // 2. Call Groq API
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

    const groqRes = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${process.env.GROQ_API_KEY}`,
      },
      body: JSON.stringify({
        model: GROQ_MODEL,
        messages: [{ role: 'user', content: prompt }],
        response_format: { type: 'json_object' },
      }),
    });

    if (!groqRes.ok) {
      const errText = await groqRes.text();
      throw new Error(`Groq API error (${groqRes.status}): ${errText || groqRes.statusText}`);
    }

    const groqData = await groqRes.json();
    const content = groqData.choices?.[0]?.message?.content;
    if (!content) {
      throw new Error('Invalid response from Groq API.');
    }

    const parsed = JSON.parse(content);
    const result = {
      title: String(parsed.title || text),
      type: String(parsed.type || 'General concept'),
      subtitle: String(parsed.subtitle || ''),
      description: String(parsed.description || ''),
      isAplace: String(parsed.isAplace ?? parsed.type === 'Place').toLowerCase() === 'true',
      pronunciation: String(parsed.pronunciation || ''),
      ticker: String(parsed.ticker || ''),
    };

    // 3. Save to user's Firestore history
    await userRef.collection('history').add({
      selection: text,
      context,
      ...result,
      source: 'groq-credits',
      createdAt: FieldValue.serverTimestamp(),
    });

    res.json({ ...result, creditsRemaining: creditsAfter });
  } catch (err) {
    // Refund the credit if Groq call failed
    try {
      await userRef.update({ credits: FieldValue.increment(1) });
    } catch (refundErr) {
      console.error('Credit refund failed:', refundErr);
    }
    console.error('/api/explain error:', err);
    res.status(502).json({ error: err.message || 'Explanation failed.' });
  }
});

// Save history for BYOK lookups when user also has a link token connected
app.post('/api/history', authenticateToken, async (req, res) => {
  try {
    const { selection, context, title, type, subtitle, description } = req.body || {};
    if (!selection || !title) {
      return res.status(400).json({ error: 'Missing required history fields.' });
    }
    await db.collection('users').doc(req.uid).collection('history').add({
      selection: String(selection),
      context: String(context || ''),
      title: String(title),
      type: String(type || 'Unknown'),
      subtitle: String(subtitle || ''),
      description: String(description || ''),
      source: 'byok',
      createdAt: FieldValue.serverTimestamp(),
    });
    res.json({ ok: true });
  } catch (err) {
    console.error('/api/history error:', err);
    res.status(500).json({ error: 'Failed to save history.' });
  }
});

const port = Number(process.env.PORT || 3001);
app.listen(port, () => {
  console.log(`huh? backend listening on http://localhost:${port}`);
});
