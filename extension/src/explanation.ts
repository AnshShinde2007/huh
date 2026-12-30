/// <reference types="chrome" />
// Shared by the in-page card (content.tsx) and the result window (explain.tsx)

export interface ExplanationResponse {
  title: string;
  type: string;
  subtitle: string;
  description: string;
  isAplace: boolean;
  pronunciation?: string;
}

export const isPerson = (e: ExplanationResponse | null) => e?.type?.toLowerCase() === 'person';
export const isCompany = (e: ExplanationResponse | null) => e?.type?.toLowerCase() === 'company';

// Companies need room for a price and graph. Matches .huh-card and .huh-card-wide in content.css.
export const getCardWidth = (e: ExplanationResponse | null) => (isCompany(e) ? 360 : 290);

// Returns the selection as a single speakable word, or '' for phrases, code, URLs, etc.
export const toSpokenWord = (text: string) => {
  const word = text.replace(/^[\s"'“”‘’.,;:!?()[\]]+|[\s"'“”‘’.,;:!?()[\]]+$/g, '');
  return word.length <= 40 && /\p{L}/u.test(word) && /^[\p{L}\p{M}\p{N}'’.&-]+$/u.test(word) ? word : '';
};

export const speak = (word: string) => {
  window.speechSynthesis.cancel(); // restart instead of queueing on repeated clicks
  window.speechSynthesis.speak(new SpeechSynthesisUtterance(word));
};

// Ask the background worker for an explanation; rejects with a user-readable message
export async function requestExplanation(
  text: string,
  context: string
): Promise<{ data: ExplanationResponse; cached: boolean }> {
  if (typeof chrome === 'undefined' || !chrome.runtime?.sendMessage) {
    throw new Error('Extension context not available. Please ensure the extension is installed and refresh the page.');
  }
  const response = await chrome.runtime.sendMessage({ type: 'EXPLAIN_TEXT', payload: { text, context } });
  if (!response?.success) {
    throw new Error(response?.error || 'Failed to fetch description. Make sure API key is configured.');
  }
  return { data: response.data, cached: !!response.cached };
}
