# Huh? — Project Overview & Progress

> **Huh?** is a contextual AI browser extension (Chrome & Firefox) paired with a web dashboard and API backend. Highlight or `Alt+Click` any text on any webpage to get a concise, context-aware explanation in a floating card—without leaving the tab.

---
![1798571811081](image/progress/1798571811081.png)
## 1. What This Project Is About

When reading articles, documentation, or web apps, encountering unfamiliar acronyms, people, companies, technical terms, or places usually forces you to open a new tab and search. **Huh?** solves this in-place:

- **Zero-tab-switching lookups:** Explains selected text using the surrounding paragraph/element context so ambiguous terms (e.g., "Apple", "Inference", "React") are interpreted accurately.
- **Two ways to power AI lookups:**
  1. **Cloud Credits (Managed):** Sign in on the `landing` web app, get a personal `huh_` link token (initialized with 250 credits), and use server-side Groq (`openai/gpt-oss-120b`) with automatic lookup history saved to Firestore.
  2. **BYOK (Bring Your Own Key):** Paste your own API key in the extension popup for **Claude** (Anthropic), **ChatGPT** (OpenAI), **Grok** (xAI / OpenRouter), **Groq**, **OpenRouter**, **Gemini**, or **DeepSeek**—requests go directly from the extension background worker to the chosen provider.
- **Cross-browser support:** Manifest V3 builds for both Chrome (`dist-chrome` / `dist`) and Firefox (`dist-firefox`).

---

## 2. What It Is Doing (Current State)

The repository (`e:\huh`) is structured into three parts:

1. **`extension/`** — Chrome & Firefox MV3 extension (React 19, TypeScript, Vite, `@crxjs/vite-plugin`)
2. **`landing/`** — Next.js 15 App Router web app (Firebase Auth, Firestore real-time dashboard, and Next.js API routes)
3. **`backend/`** — Standalone Express + Firebase Admin API server (`server.js`)

### ✅ Completed

#### Browser Extension (`extension/`)
- **Content script & Shadow DOM UI (`src/content.tsx`, `src/content.css`):**
  - Isolated Shadow DOM injection so host page styles never leak into the floating UI.
  - **Selection trigger:** `mouseup` listener shows a floating trigger button near the selection (can be toggled off).
  - **`Alt+Click` instant lookup:** Uses `caretPositionFromPoint` / `caretRangeFromPoint` to detect word boundaries and trigger an explanation immediately.
  - **Context extraction:** Walks up to the nearest semantic block ancestor (`P`, `LI`, `TD`, `BLOCKQUOTE`, `H1`–`H6`, `ARTICLE`, `SECTION`, etc.) and extracts up to a **500-character window** (250 chars before / 250 chars after, normalized whitespace).
  - **Floating explanation card:** Displays `title`, `type` badge, `subtitle`, and concise `description` (< 60 words), plus loading shimmer skeleton, error state with Retry, drag-to-reposition, keyboard/click dismiss, and an **"Instant Cache Hit"** indicator when served from cache.
  - **Place lookup (`LOOKUP_PLACE`):** The AI returns an `isAplace` boolean with each explanation, and the Google Maps button only shows when it is `true`. Clicking it queries OpenStreetMap Nominatim (`nominatim.openstreetmap.org`) for a structured address and opens a Google Maps search tab.
  - **Person card:** When `type` is `Person`, the card shows a photo on the left with the name, occupation and an underlined **wiki** link beside it, then a divider and the description. The text renders first, with a shimmer placeholder while the photo loads. With no confident match, the card shows no photo or link; if the article has no photo, the link still appears.
  - **Pronunciation:** When a single word is selected, the card shows its IPA pronunciation (`pronunciation`, returned by the AI, so it fits the context) and a speaker button that reads the word aloud with the browser's built-in speech. Phrases show neither. Lookups cached before this feature show only the speaker button until the cache is cleared. Cloud lookups need `landing/` redeployed to return it.
  - **Right-click "Explain with Huh?":** Shows the in-page card when the page allows it. For PDFs, text fields and iframes, it opens a small result window (`explain.html`) instead. PDFs give no surrounding text, so only the document title or file name is sent as context. Uses the `contextMenus` and `activeTab` permissions.
- **Background service worker (`src/background.ts`):**
  - **Local cache:** Stores up to 100 entries in `chrome.storage.local` (`lookupCache`) using normalized selection + **Jaccard word similarity** ($\ge 0.3$ threshold) on surrounding context.
  - **Dual routing:** Routes `EXPLAIN_TEXT` to either `API_BASE_URL/api/explain` (when `huhToken` is connected and `useCloudCredits !== false`) or directly to the configured BYOK provider.
  - **BYOK multi-provider structured output:** Enforces JSON/tool schemas across Gemini, OpenAI, Anthropic (`tool_use`), Groq, OpenRouter, DeepSeek, and direct xAI (`xai-` key detection).
  - **BYOK history sync:** If a `huhToken` is also linked while using BYOK, saves the lookup to `/api/history`.
  - **Person lookup (`LOOKUP_PERSON`, `src/wiki.ts`):** Finds the person on English Wikipedia (no API key needed). To avoid showing a namesake, the article must match the name, share at least two distinctive words with the AI explanation, and be marked as a human on Wikidata. The photo is fetched in the background worker and passed to the card as a `data:` URL.
- **Extension popup (`src/popup.tsx`):**
  - **Dashboard & BYOK tabs:** Manage `huh_` token connection, view email & remaining credits, toggle Cloud Credits vs. BYOK, configure per-provider API keys (`apiKeysMap`), toggle floating trigger / `Alt+Click`, choose card placement (`selection`, `top-left`, `top-right`, `bottom-left`, `bottom-right`), and clear cache.
  - **Live settings sync:** `chrome.storage.onChanged` updates content scripts immediately without reloading pages.
  - **Visible connect status:** Connect and Clear Cache messages now show on the Dashboard tab. Before, they only appeared on the BYOK tab, so a failed Connect looked like a dead button.
- **Dual browser builds:** Separate Vite configs for Chrome (`vite.config.chrome.ts`) and Firefox (`vite.config.firefox.ts`, `vite.content.firefox.config.ts`, `scripts/copy-firefox-manifest.js`).

#### Landing Web App & API (`landing/`)
- **Firebase Auth (`src/app/page.tsx`, `src/lib/firebase.ts`):** Google, GitHub, and Email/Password sign-in & sign-up.
- **User & Token Provisioning:** Automatically creates a `users/{uid}` document in Firestore with **250 initial credits** and a random `huh_<48-hex>` `linkToken`, indexed in `linkTokens/{token}`.
- **Real-time Dashboard:** Displays credit balance, revealable/copyable link token, token regeneration (revoking the old token), and a live feed of the latest 50 lookup history items with a "Clear history" action.
- **Next.js API Routes (`src/app/api/`):**
  - `GET /api/me` — Validates `Bearer huh_...` token and returns `uid`, `email`, and `credits`.
  - `POST /api/explain` — Atomically deducts 1 credit in a Firestore transaction, calls Groq (`openai/gpt-oss-120b`), saves the result to `users/{uid}/history`, and refunds the credit if the Groq call fails.
  - `POST /api/history` — Saves BYOK lookup history for linked users.
- **Firestore security rules (`firestore.rules`, `firebase.json`):** Users can read only their own profile and history. New profiles must start with 250 credits, and only the server can change the balance after that. Link tokens can be created and deleted by their owner but never read from the browser. Pushing to GitHub does not publish the rules; use the Firebase Console or `npx firebase-tools deploy --only firestore:rules --project <project-id>`.
- **Hosting:** Deployed on Vercel at `https://huh-orcin.vercel.app`. Vercel needs `FIREBASE_SERVICE_ACCOUNT_JSON`, `GROQ_API_KEY` and the seven `NEXT_PUBLIC_FIREBASE_*` settings (the build fails without the public ones). Redeploy after changing any of them. As of 2026-12-30 the site is live, and the extension's Connect button works with it.

#### Standalone Express Backend (`backend/`)
- **`server.js`:** Mirrors the Cloud Credits API (`GET /health`, `GET /api/me`, `POST /api/explain`, `POST /api/history`) using Express, CORS, and `firebase-admin` on port `3001` (configurable via `PORT`).

### 🔄 In Progress / Planned

- **Build and test right-click lookups:** The code is written but has not been built or tried in a browser yet, including on PDFs.
- **Deploy the Groq model fix:** Cloud lookups on the live site fail with a 404 because Groq shut down `llama-3.3-70b-versatile` on 2026-08-16. The code now defaults to `openai/gpt-oss-120b`, but this is not deployed yet. Push the change, or set `GROQ_MODEL=openai/gpt-oss-120b` in Vercel and redeploy. Then confirm that a new lookup works and appears in the history.
- **Rotate the Firebase service account key:** The key with ID starting `facff797` was shared in a chat. Create a new one, update `FIREBASE_SERVICE_ACCOUNT_JSON` in Vercel, redeploy, then delete the old key.
- **Store distribution:** Chrome Web Store and Firefox Add-ons (AMO) submissions (currently built locally as unpacked/zipped artifacts).
- **Credit top-ups / billing:** Out-of-credits error prompts users to top up on the landing page, but no payment/top-up flow is wired yet.
- **Model picker in popup:** Models per BYOK provider are currently mapped to defaults in `PROVIDER_BRIDGE` (`popup.tsx`) with no UI selector to override them.
- **Keyboard shortcut:** No dedicated hotkey to trigger explanation on the current selection without clicking.
- **Friendlier stale-tab error:** Replace "Extension context invalidated" and its Retry button with a "Refresh page" button.
- **Privacy policy:** Before store submission, disclose that people's names (and sometimes occupations) are sent to Wikipedia.
- **Cleanup of legacy Vite template files in `landing/`:** `landing/` was migrated to Next.js App Router (`src/app/page.tsx`), but older Vite files (`src/App.tsx`, `src/main.tsx`, `vite.config.ts`, `index.html`) still exist alongside Next.js files.

### ⚠️ Known Quirks / Tech Debt

- `GROQ_MODEL`, if set in Vercel, overrides the default model in the code. Check it first if Groq returns `model_not_found`.
- Lookups answered from the local cache are not added to the saved history.
- `extension/src/config.ts` defaults `LANDING_URL` and `API_BASE_URL` to `https://huh-orcin.vercel.app`. For local development, set `VITE_LANDING_URL` and `VITE_API_BASE_URL` to `http://localhost:3000` in `extension/.env` and rebuild. `backend/server.js` defaults to port `3001`.
- After the extension is reloaded or updated, tabs that were already open show "Extension context invalidated" until they are refreshed.
- Wikipedia rate-limits bursts of requests. When that happens, the person card appears without a photo or wiki link.
- In `extension/src/popup.tsx`, `grok` maps to `openrouter` in `PROVIDER_BRIDGE`, while `background.ts` intercepts `xai-` keys to route directly to `https://api.x.ai/v1/chat/completions`.
- `extension/package.json` still has `"name": "frontend"` from before the folder was renamed to `extension/`.

---

## 3. How It Works

### End-to-End Architecture

```text
┌──────────────────────────┐        Bearer huh_<token>         ┌───────────────────────────────────┐
│   Browser Extension      │ ────────────────────────────────► │  API Server (Next.js or Express)  │
│  (extension/)            │   GET /api/me                     │  (landing/src/app/api or backend) │
│                          │   POST /api/explain               │                                   │
│  • content.tsx (Shadow   │   POST /api/history               │  • Verifies token in linkTokens/  │
│    DOM floating card)    │                                   │  • Atomic credit transaction      │
│  • background.ts (cache, │ ◄──────────────────────────────── │  • Calls Groq API                 │
│    routing, AI calls)    │   { title, type, subtitle,        │  • Writes users/{uid}/history     │
│  • popup.tsx (settings)  │     description, creditsRemaining}└─────────────────┬─────────────────┘
└────────────┬─────────────┘                                                     │
             │                                                                   ▼
             │ (BYOK mode: direct HTTPS calls)                     ┌───────────────────────────────┐
             ▼                                                     │     Firebase (Auth + DB)      │
┌──────────────────────────┐                                       │  • users/{uid}                │
│  Direct AI Providers     │                                       │  • users/{uid}/history/{id}   │
│  Gemini / Claude /       │                                       │  • linkTokens/{token}         │
│  OpenAI / Groq / xAI /   │                                       └───────────────▲───────────────┘
│  OpenRouter              │                                                       │
└──────────────────────────┘                                       ┌───────────────┴───────────────┐
                                                                   │   Landing Web App (landing/)  │
                                                                   │  • Sign in (Google/GitHub/    │
                                                                   │    Email)                     │
                                                                   │  • Copy/Regenerate huh_ token │
                                                                   │  • View credits & history     │
                                                                   └───────────────────────────────┘
```

### Step-by-Step Lookup Flow

1. **Trigger:** On any webpage, the user either highlights text and clicks the floating `?` button, or holds `Alt` and clicks a word.
2. **Context Extraction (`content.tsx`):** Finds the nearest semantic block element containing the selection and slices a $\le 500$-character excerpt centered on the selected text.
3. **Cache Check (`background.ts`):** Checks `chrome.storage.local.lookupCache` for a matching selection whose stored context has Jaccard similarity $\ge 0.3$. On a hit, returns immediately with `cached: true`.
4. **AI Resolution (`background.ts`):**
   - **Cloud Credits mode** (`huhToken` present and `useCloudCredits !== false`): Sends `{ text, context }` with `Authorization: Bearer <huhToken>` to `/api/explain`. The server verifies the token in Firestore `linkTokens`, atomically decrements `users/{uid}.credits`, queries Groq (`openai/gpt-oss-120b`), logs the result to `users/{uid}/history`, and refunds the credit if Groq fails.
   - **BYOK mode:** Reads the user's key for the selected provider from `apiKeysMap` (or `apiKey`) and calls the provider's API directly with structured JSON / tool-use output. If a `huhToken` is also connected, it asynchronously logs the result to `/api/history`.
5. **Render & Cache:** `background.ts` saves the response to `lookupCache` (max 100 entries) and returns `{ title, type, subtitle, description }` to `content.tsx`, which renders the floating Shadow DOM card.
6. **Person Details:** If `type` is `Person`, `content.tsx` sends `LOOKUP_PERSON` to `background.ts`, which returns the Wikipedia link and photo to add to the card. These are not stored in `lookupCache`.

---

## 4. Build & Run Reference

### Extension (`extension/`)
```bash
cd extension
npm run dev            # Vite dev server (Chrome config)
npm run build:chrome   # Typecheck + Chrome build -> dist/ (or dist-chrome/)
npm run build:firefox  # Typecheck + Firefox build -> dist-firefox/ & web-ext run
```

### Landing App & Next.js API (`landing/`)
```bash
cd landing
npm run dev            # Next.js dev server on http://localhost:3000
npm run build          # Production Next.js build
```

### Standalone Express Backend (`backend/`)
```bash
cd backend
npm run dev            # node --watch server.js (default port 3001)
npm start              # node server.js
```

---

## 5. Key File Map

| Path | Role |
|---|---|
| `extension/src/content.tsx` | Selection & `Alt+Click` detection, 500-char context extraction, Shadow DOM floating UI |
| `extension/src/ExplanationView.tsx` / `explanation.ts` | Card contents and lookup helpers shared by the in-page card and the result window |
| `extension/explain.html` / `src/explain.tsx` | Result window for right-click lookups in PDFs |
| `extension/src/background.ts` | Service worker: Jaccard cache, Cloud vs. BYOK routing, AI provider adapters, Nominatim place lookup, person lookup messages |
| `extension/src/wiki.ts` | Wikipedia/Wikidata matching and photo fetch for people |
| `extension/src/popup.tsx` | Extension popup: Cloud token linking, BYOK key management, interaction & placement settings |
| `extension/src/config.ts` | `LANDING_URL` and `API_BASE_URL` environment configuration |
| `extension/manifest.chrome.json` / `manifest.firefox.json` | MV3 manifests for Chrome and Firefox |
| `landing/src/app/page.tsx` | Next.js dashboard: Firebase Auth, `huh_` token generation, credits, live history |
| `landing/src/app/api/me/route.ts` | Token verification & user profile/credits endpoint |
| `landing/src/app/api/explain/route.ts` | Credit-gated Groq explanation endpoint + Firestore history logging |
| `landing/src/app/api/history/route.ts` | BYOK lookup history persistence endpoint |
| `backend/server.js` | Standalone Express server mirroring `/api/me`, `/api/explain`, and `/api/history` |
| `firestore.rules` / `firebase.json` | Firestore security rules and the Firebase config that points to them |

---

*Last updated: 2026-12-30*
