/// <reference types="chrome" />
// src/background.ts
import { lookupCompany, lookupMarket } from './company';
import { API_BASE_URL } from './config';
import { lookupPerson } from './wiki';

interface CacheEntry {
  selection: string;
  context: string;
  response: {
    title: string;
    type: string;
    subtitle: string;
    description: string;
    isAplace: boolean;
    pronunciation?: string; // IPA without slashes; missing on older cache entries
    ticker?: string; // Yahoo Finance symbol, '' if it isn't traded; missing on older cache entries
  };
  timestamp: number;
}

// Models without strict schemas may omit the flag or return it as a string
function normalizeExplanation(raw: any): CacheEntry['response'] {
  const flag = raw.isAplace;
  return {
    title: raw.title,
    type: raw.type,
    subtitle: raw.subtitle,
    description: raw.description,
    isAplace: flag === undefined || flag === null
      ? raw.type === 'Place'
      : String(flag).toLowerCase() === 'true',
    pronunciation: String(raw.pronunciation ?? '').replace(/^[\s/[]+|[\s/\]]+$/g, ''),
    ticker: String(raw.ticker ?? '').trim(),
  };
}

// Simple Jaccard similarity to verify context similarity
function calculateContextSimilarity(ctx1: string, ctx2: string): number {
  const getWords = (str: string) => new Set((str || '').toLowerCase().match(/\w+/g) || []);
  const words1 = getWords(ctx1);
  const words2 = getWords(ctx2);
  
  if (words1.size === 0 || words2.size === 0) return 0;
  
  const intersection = new Set([...words1].filter(x => words2.has(x)));
  const union = new Set([...words1, ...words2]);
  
  return intersection.size / union.size;
}

// Find a matching entry in cache
async function getCachedExplanation(selection: string, context: string): Promise<CacheEntry['response'] | null> {
  const storage = await chrome.storage.local.get('lookupCache');
  const cache: CacheEntry[] = storage.lookupCache || [];
  
  const normalizedSelection = selection.trim().toLowerCase();
  
  // Find cache matches for the selection. Entries saved before isAplace or ticker
  // existed are skipped so they get looked up again with them.
  const matches = cache.filter(entry =>
    entry.selection.trim().toLowerCase() === normalizedSelection &&
    typeof entry.response.isAplace === 'boolean' &&
    typeof entry.response.ticker === 'string'
  );
  if (matches.length === 0) return null;
  
  // Look for the closest context match
  let bestMatch: CacheEntry | null = null;
  let highestSimilarity = -1;
  
  for (const match of matches) {
    const similarity = calculateContextSimilarity(match.context, context);
    if (similarity > highestSimilarity) {
      highestSimilarity = similarity;
      bestMatch = match;
    }
  }
  
  // If we have a match and it is sufficiently similar (threshold 0.3)
  if (bestMatch && highestSimilarity >= 0.3) {
    return bestMatch.response;
  }
  
  return null;
}

// Save explanation to cache (capped at 100 entries)
async function saveToCache(selection: string, context: string, response: CacheEntry['response']) {
  const storage = await chrome.storage.local.get('lookupCache');
  let cache: CacheEntry[] = storage.lookupCache || [];
  
  const newEntry: CacheEntry = {
    selection,
    context,
    response,
    timestamp: Date.now(),
  };
  
  // Remove duplicate selection/context combo if exists
  cache = cache.filter(
    entry => 
      !(entry.selection.toLowerCase() === selection.toLowerCase() && 
        calculateContextSimilarity(entry.context, context) > 0.8)
  );
  
  cache.unshift(newEntry);
  
  // Cap at 100 entries
  if (cache.length > 100) {
    cache = cache.slice(0, 100);
  }
  
  await chrome.storage.local.set({ lookupCache: cache });
}

// AI API calls handler
async function callAIProvider(
  text: string,
  context: string
): Promise<CacheEntry['response']> {
  const settings = await chrome.storage.local.get(['provider', 'apiKey', 'model', 'apiKeysMap']);
  const provider = settings.provider || 'anthropic';
  let model = settings.model;
  // OpenRouter retired this model; it may still be saved from an earlier version
  if (model === 'google/gemini-2.5-flash') model = 'google/gemini-3.5-flash-lite';
  // Google retired this one too
  if (model === 'gemini-2.0-flash') model = 'gemini-3.8-flash';
  const apiKeysMap = settings.apiKeysMap || {};

  // Resolve provider-specific API key from apiKeysMap or fallback to global apiKey
  let apiKey = '';
  if (provider === 'groq') {
    apiKey = apiKeysMap['groq'] || settings.apiKey || '';
  } else if (provider === 'openrouter') {
    if (model === 'grok-4.5' || model === 'x-ai/grok-2' || model?.includes('grok')) {
      apiKey = apiKeysMap['grok'] || apiKeysMap['openrouter'] || settings.apiKey || '';
    } else {
      apiKey = apiKeysMap['openrouter'] || apiKeysMap['grok'] || settings.apiKey || '';
    }
  } else if (provider === 'anthropic') {
    apiKey = apiKeysMap['claude'] || settings.apiKey || '';
  } else if (provider === 'openai') {
    apiKey = apiKeysMap['chatgpt'] || settings.apiKey || '';
  } else if (provider === 'gemini') {
    apiKey = apiKeysMap['gemini'] || settings.apiKey || '';
  } else if (provider === 'deepseek') {
    apiKey = apiKeysMap['deepseek'] || settings.apiKey || '';
  } else {
    apiKey = settings.apiKey || '';
  }

  apiKey = (apiKey || '').trim();

  if (!apiKey) {
    throw new Error(`API Key for ${provider} is missing. Please open the Huh? extension popup to configure your API key.`);
  }

  const prompt = `You are given text selected by a user while browsing a webpage.

Determine what the selected text refers to using the surrounding context.

Explain what it is or what it means specifically in this context.

If the selected text is ambiguous, prioritize the interpretation supported by the surrounding context.

Be concise. The user wants to understand the term without leaving the webpage.

Do not summarize the surrounding context itself. It exists only to help identify and explain the selected text.

Selected text: "${text}"
Surrounding context: "${context}"

Respond in a structured format with the following fields:
- Title: The canonical name or title of the entity (e.g. "React", "Apple Inc.", "Inference").
- Subtitle: A brief 2-3 word classification subtitle (e.g. "Container orchestration" for Kubernetes).
- Description: 1-3 sentences, strictly under 60 words. Avoid historical trivia, filler, or prompt meta-text. Use the surrounding context to give a context-specific explanation.
- Type: Classify the entity into exactly one of these categories: Word, Company, Person, Technology, Technical concept, Acronym, Organization, Product, Place, General concept, Unknown.
- isAplace: Boolean. true only if, in this context, the selected text refers to a specific real-world physical location that someone could look up on a map (e.g. a city, country, landmark, university, college, school, restaurant, cafe, hotel, hospital, museum, shop, venue, airport or address). A named university, restaurant or similar institution with a physical site counts as a place even when its type is Organization or Company, and even if the text is about something other than visiting it (e.g. "She studied at Stanford University" is true). false for everything else, including ordinary words, generic unnamed places ("a restaurant", "the university"), people, software, fictional places, and companies or organizations that are not themselves a place people go to (e.g. Google or OpenAI as a business).
- Pronunciation: String. If the selected text is a single word, name or acronym, its IPA pronunciation as used in this context, without surrounding slashes (e.g. "ˌkuːbərˈnɛtiːz" for Kubernetes; "lɛd" for "lead" the metal). Transcribe the selected text itself, not the title. Empty string for phrases and sentences.
- Ticker: String. The Yahoo Finance symbol to chart if, in this context, the selected text refers to a specific traded instrument or market price, otherwise an empty string. Covers listed companies (AAPL, RELIANCE.NS), ETFs (SPY, NIFTYBEES.NS), mutual and index funds (VFIAX), REITs (O), indexes (^GSPC, ^NSEI), commodities (GC=F for gold, CL=F for crude oil), futures (ES=F), cryptocurrencies (BTC-USD), currencies (EURUSD=X for EUR/USD; INR=X for the Indian rupee against the US dollar; DX-Y.NYB for the US dollar) and US government debt by maturity (^IRX for 13 weeks, ^FVX for 5 years, ^TNX for 10 years, ^TYX for 30 years). For an option contract, use its underlying's symbol. If it is a traded fund or coin whose symbol you do not know, use its full name. Empty string for private companies, bonds Yahoo does not list, general categories ("ETFs", "bonds"), and words not used in a financial or commodity sense ("gold medal").`;

  if (provider === 'gemini') {
    const selectedModel = model || 'gemini-3.8-flash';
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${selectedModel}:generateContent?key=${apiKey}`;
    
    const body = {
      contents: [
        {
          parts: [{ text: prompt }]
        }
      ],
      generationConfig: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: 'OBJECT',
          properties: {
            title: { type: 'STRING', description: 'The canonical name/title of the entity (e.g., Kubernetes)' },
            type: { type: 'STRING', description: 'Entity classification category' },
            subtitle: { type: 'STRING', description: 'A 2-3 word subtitle' },
            description: { type: 'STRING', description: '1-3 sentence explanation' },
            isAplace: { type: 'BOOLEAN', description: 'Whether the selection is a specific physical location that can be found on a map' },
            pronunciation: { type: 'STRING', description: 'IPA of the selected word without slashes, or an empty string' },
            ticker: { type: 'STRING', description: 'Yahoo Finance symbol, or an empty string' }
          },
          required: ['title', 'type', 'subtitle', 'description', 'isAplace', 'pronunciation', 'ticker']
        }
      }
    };

    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(body)
    });

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Gemini API Error (${res.status}): ${errText || res.statusText}`);
    }

    const data = await res.json();
    const responseText = data.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!responseText) {
      throw new Error('Invalid response structure received from Gemini API.');
    }

    return JSON.parse(responseText);

  } else if (provider === 'openai') {
    const selectedModel = model || 'gpt-4o-mini';
    const url = 'https://api.openai.com/v1/chat/completions';
    
    const body = {
      model: selectedModel,
      messages: [
        { role: 'user', content: prompt }
      ],
      response_format: {
        type: 'json_schema',
        json_schema: {
          name: 'huh_explanation',
          schema: {
            type: 'object',
            properties: {
              title: { type: 'string' },
              type: { type: 'string' },
              subtitle: { type: 'string' },
              description: { type: 'string' },
              isAplace: { type: 'boolean' },
              pronunciation: { type: 'string' },
              ticker: { type: 'string' }
            },
            required: ['title', 'type', 'subtitle', 'description', 'isAplace', 'pronunciation', 'ticker'],
            additionalProperties: false
          },
          strict: true
        }
      }
    };

    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`
      },
      body: JSON.stringify(body)
    });

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`OpenAI API Error (${res.status}): ${errText || res.statusText}`);
    }

    const data = await res.json();
    const content = data.choices?.[0]?.message?.content;
    if (!content) {
      throw new Error('Invalid response structure received from OpenAI API.');
    }

    return JSON.parse(content);

  } else if (provider === 'anthropic') {
    const selectedModel = model || 'claude-3-5-haiku-latest';
    const url = 'https://api.anthropic.com/v1/messages';
    
    const body = {
      model: selectedModel,
      max_tokens: 1024,
      messages: [
        { role: 'user', content: prompt }
      ],
      tools: [
        {
          name: 'explain_entity',
          description: 'Provide a structured explanation for the highlighted text.',
          input_schema: {
            type: 'object',
            properties: {
              title: { type: 'string', description: 'Canonical title of the entity' },
              type: { type: 'string', description: 'Classification category' },
              subtitle: { type: 'string', description: '2-3 word subtitle summary' },
              description: { type: 'string', description: 'Concise explanation under 60 words' },
              isAplace: { type: 'boolean', description: 'Whether the selection is a specific physical location that can be found on a map' },
              pronunciation: { type: 'string', description: 'IPA of the selected word without slashes, or an empty string' },
              ticker: { type: 'string', description: 'Yahoo Finance symbol, or an empty string' }
            },
            required: ['title', 'type', 'subtitle', 'description', 'isAplace', 'pronunciation', 'ticker']
          }
        }
      ],
      tool_choice: {
        type: 'tool',
        name: 'explain_entity'
      }
    };

    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true'
      },
      body: JSON.stringify(body)
    });

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Anthropic API Error (${res.status}): ${errText || res.statusText}`);
    }

    const data = await res.json();
    const toolUseBlock = data.content?.find((c: any) => c.type === 'tool_use');
    if (!toolUseBlock || !toolUseBlock.input) {
      throw new Error('Anthropic API did not call the explain_entity tool.');
    }

    return toolUseBlock.input;

  } else if (provider === 'deepseek') {
    const res = await fetch('https://api.deepseek.com/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model: model || 'deepseek-flash',
        messages: [
          { role: 'user', content: prompt + '\nRespond ONLY with a valid JSON object with these keys, for example: {"title": "Kubernetes", "type": "Technology", "subtitle": "Container orchestration", "description": "...", "isAplace": false, "pronunciation": "ˌkuːbərˈnɛtiːz", "ticker": ""}' }
        ],
        response_format: { type: 'json_object' },
        // Thinking is on by default and slows down short lookups
        thinking: { type: 'disabled' }
      })
    });

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`DeepSeek API Error (${res.status}): ${errText || res.statusText}`);
    }

    const data = await res.json();
    // DeepSeek returns only spaces when the model's output wasn't JSON
    const content = data.choices?.[0]?.message?.content?.trim();
    if (!content) {
      throw new Error('DeepSeek returned an empty response. Please try again.');
    }

    return JSON.parse(content);

  } else if (provider === 'groq' || apiKey.startsWith('gsk_')) {
    const selectedModel = model || 'openai/gpt-oss-120b';
    const url = 'https://api.groq.com/openai/v1/chat/completions';
    
    const body = {
      model: selectedModel,
      messages: [
        { role: 'user', content: prompt + '\nRespond ONLY with a valid JSON object matching schema with keys: title, type, subtitle, description, isAplace (boolean), pronunciation, ticker.' }
      ],
      response_format: { type: 'json_object' }
    };

    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`
      },
      body: JSON.stringify(body)
    });

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Groq API Error (${res.status}): ${errText || res.statusText}`);
    }

    const data = await res.json();
    const content = data.choices?.[0]?.message?.content;
    if (!content) {
      throw new Error('Invalid response structure received from Groq API.');
    }

    return JSON.parse(content);

  } else if (provider === 'openrouter' || apiKey.startsWith('xai-')) {
    // If the key starts with xai-, route directly to xAI API endpoint
    if (apiKey.startsWith('xai-')) {
      const selectedModel = model || 'grok-4.5';
      const url = 'https://api.x.ai/v1/chat/completions';
      
      const body = {
        model: selectedModel,
        messages: [
          { role: 'user', content: prompt + '\nRespond ONLY with a valid JSON object matching schema with keys: title, type, subtitle, description, isAplace (boolean), pronunciation, ticker.' }
        ],
        response_format: { type: 'json_object' }
      };

      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${apiKey}`
        },
        body: JSON.stringify(body)
      });

      if (!res.ok) {
        const errText = await res.text();
        throw new Error(`xAI Grok API Error (${res.status}): ${errText || res.statusText}`);
      }

      const data = await res.json();
      const content = data.choices?.[0]?.message?.content;
      if (!content) {
        throw new Error('Invalid response structure received from xAI Grok API.');
      }

      return JSON.parse(content);
    }

    const selectedModel = model || 'google/gemini-3.5-flash-lite';
    const url = 'https://openrouter.ai/api/v1/chat/completions';
    
    const body = {
      model: selectedModel,
      messages: [
        { role: 'user', content: prompt + '\nRespond ONLY with a valid JSON object matching schema with keys: title, type, subtitle, description, isAplace (boolean), pronunciation, ticker.' }
      ],
      response_format: { type: 'json_object' }
    };

    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`,
        'HTTP-Referer': 'https://github.com/huh-extension',
        'X-Title': 'Huh? Extension'
      },
      body: JSON.stringify(body)
    });

    if (!res.ok) {
      const errText = await res.text();
      if (res.status === 401) {
        throw new Error(
          `OpenRouter Authentication Failed (401). Please make sure your OpenRouter API key (sk-or-v1-...) is entered in the extension popup and click Save.`
        );
      }
      throw new Error(`OpenRouter API Error (${res.status}): ${errText || res.statusText}`);
    }

    const data = await res.json();
    const content = data.choices?.[0]?.message?.content;
    if (!content) {
      throw new Error('Invalid response structure received from OpenRouter API.');
    }

    return JSON.parse(content);
  }
  
  throw new Error(`Unknown provider: ${provider}`);
}

async function callCloudExplain(
  token: string,
  text: string,
  context: string
): Promise<CacheEntry['response']> {
  const res = await fetch(`${API_BASE_URL}/api/explain`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}`,
    },
    body: JSON.stringify({ text, context }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Cloud API error (${res.status}).`);
  }
  if (typeof data.creditsRemaining === 'number') {
    await chrome.storage.local.set({ creditsRemaining: data.creditsRemaining });
  }
  return data;
}

async function saveHistoryToCloud(
  token: string,
  selection: string,
  context: string,
  result: CacheEntry['response']
) {
  await fetch(`${API_BASE_URL}/api/history`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}`,
    },
    body: JSON.stringify({ selection, context, ...result }),
  });
}

const MENU_ID = 'explain-selection';

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({ id: MENU_ID, title: 'Explain with Huh?', contexts: ['selection'] });
  });
});

// PDFs don't expose the text around the selection, so the document name is the only hint
function getDocumentHint(title: string | undefined, pageUrl: string | undefined): string {
  let name = title || '';
  if (!name) {
    try {
      const file = decodeURIComponent((pageUrl || '').split(/[?#]/)[0].split('/').pop() || '');
      if (/\.pdf$/i.test(file)) name = file.replace(/\.pdf$/i, '');
    } catch {
      // Malformed URL encoding: go without a hint
    }
  }
  return name ? `From a document titled: ${name}` : '';
}

// Close to the in-page card; explain.tsx then fits the window to its content
const RESULT_WINDOW = { width: 306, height: 240 };
const RESULT_MAX_HEIGHT = 340; // roughly the tallest result, to keep it inside the browser window

// Just below the cursor when it's known, otherwise over the middle of the browser window
async function getResultPosition(cursor: { x: number; y: number } | null) {
  const { left, top, width, height } = await chrome.windows.getLastFocused();
  if (left === undefined || top === undefined || !width || !height) return {};
  const x = cursor ? cursor.x : left + (width - RESULT_WINDOW.width) / 2;
  const y = cursor ? cursor.y + 12 : top + (height - RESULT_MAX_HEIGHT) / 2;
  return {
    left: Math.round(Math.max(left, Math.min(x, left + width - RESULT_WINDOW.width))),
    top: Math.round(Math.max(top, Math.min(y, top + height - RESULT_MAX_HEIGHT))),
  };
}

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  const text = (info.selectionText || '').trim();
  if (info.menuItemId !== MENU_ID || !text) return;

  let cursor: { x: number; y: number } | null = null;

  // Prefer the in-page card. The content script only runs in the top frame.
  if (tab?.id !== undefined && tab.id >= 0 && !info.frameId) {
    const reply = await chrome.tabs
      .sendMessage(tab.id, { type: 'EXPLAIN_SELECTION' }, { frameId: 0 })
      .catch(() => null);
    if (reply?.handled) return;
    cursor = reply?.cursor ?? null;
  }

  // Pass the text through session storage to keep it out of the URL and browser history
  const id = crypto.randomUUID();
  const context = getDocumentHint(tab?.title, info.pageUrl);
  await chrome.storage.session.set({ [`lookup:${id}`]: { text, context } });
  const options: chrome.windows.CreateData = {
    url: chrome.runtime.getURL(`explain.html?id=${id}`),
    type: 'popup',
    ...RESULT_WINDOW,
  };
  const position = await getResultPosition(cursor).catch(() => ({}));
  // Chrome rejects positions that are mostly off-screen, so let it choose one instead
  await chrome.windows.create({ ...options, ...position }).catch(() => chrome.windows.create(options));
});

// Listen to message from content script
chrome.runtime.onMessage.addListener((request, _sender, sendResponse) => {
  if (request.type === 'LOOKUP_PLACE') {
    (async () => {
      try {
        const query = String(request.payload?.query || '').trim();
        const fallbackQuery = String(request.payload?.fallbackQuery || query).trim();
        if (!query) throw new Error('No place query provided.');

        let mapsQuery = fallbackQuery;
        try {
          const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&limit=1&q=${encodeURIComponent(query)}`;
          const response = await fetch(url, {
            headers: {
              'Accept': 'application/json',
              'User-Agent': 'HuhExtension/2.0 (https://huh-35f08.web.app)'
            }
          });
          if (response.ok) {
            const data = await response.json();
            const item = Array.isArray(data) ? data[0] : null;
            if (item) {
              const addr = item.address || {};
              const city = addr.city || addr.town || addr.village || addr.municipality;
              const cleanParts = [item.name, addr.road, city, addr.state, addr.country].filter(Boolean);
              mapsQuery = cleanParts.length >= 2 ? cleanParts.join(', ') : (item.display_name || fallbackQuery);
            }
          }
        } catch {
          // Fall back to the text query if Nominatim is unreachable
        }

        const googleMapsUri = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(mapsQuery)}`;
        await chrome.tabs.create({ url: googleMapsUri });
        sendResponse({ success: true, googleMapsUri });
      } catch (error: any) {
        sendResponse({ success: false, error: error.message || 'Place lookup failed.' });
      }
    })();
    return true;
  }

  if (request.type === 'LOOKUP_PERSON') {
    lookupPerson(request.payload)
      .then((data) => sendResponse({ success: true, data }))
      .catch((error) => sendResponse({ success: false, error: error.message }));
    return true;
  }

  if (request.type === 'LOOKUP_COMPANY' || request.type === 'LOOKUP_MARKET') {
    const lookup = request.type === 'LOOKUP_MARKET' ? lookupMarket : lookupCompany;
    lookup(request.payload)
      .then((data) => sendResponse({ success: true, data }))
      .catch((error) => sendResponse({ success: false, error: error.message }));
    return true;
  }

  if (request.type === 'EXPLAIN_TEXT') {
    const { text, context } = request.payload;
    
    (async () => {
      try {
        // 1. Try Cache First
        const cached = await getCachedExplanation(text, context);
        if (cached) {
          sendResponse({ success: true, data: cached, cached: true });
          return;
        }
        
        // 2. Call Cloud Credits API or BYOK API
        const { huhToken, useCloudCredits } = await chrome.storage.local.get(['huhToken', 'useCloudCredits']);
        const shouldUseCloud = Boolean(huhToken) && useCloudCredits !== false;

        const data = normalizeExplanation(
          shouldUseCloud
            ? await callCloudExplain(huhToken, text, context)
            : await callAIProvider(text, context)
        );

        if (!shouldUseCloud && huhToken) {
          saveHistoryToCloud(huhToken, text, context, data).catch(() => {});
        }
        
        // 3. Cache API result
        await saveToCache(text, context, data);
        
        sendResponse({ success: true, data, cached: false });
      } catch (error: any) {
        console.error('Background worker error:', error);
        sendResponse({ success: false, error: error.message || 'An unknown error occurred.' });
      }
    })();
    
    return true; // Keep message channel open for async response
  }
});

// Listen to message from external web page (landing page)
chrome.runtime.onMessageExternal.addListener((request, _sender, sendResponse) => {
  if (request.type === 'AUTH_SUCCESS') {
    const { token } = request.payload;
    // We can store the token or just store the fact we are authenticated
    // For now, let's just forward it to popup via storage or sign in
    // Since we are moving Auth out of the popup, we can just save it to storage
    chrome.storage.local.set({ authToken: token }, () => {
      sendResponse({ success: true });
    });
    return true;
  }
});
