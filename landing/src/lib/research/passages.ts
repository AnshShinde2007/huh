// Picks the parts of each source that matter, so long pages fit the model's limits.

const STOP_WORDS = new Set(
  ("the and for are was were with that this from what when where which who why how does did has have had not but " +
    "can could should would will its into about than then them they their there these those your you our his her " +
    "between vs versus more most some any all also over under after before research explain background")
    .split(" ")
);

export function words(text: string): string[] {
  return text.normalize("NFKC").toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
}

export function keyTerms(...texts: string[]): Set<string> {
  return new Set(words(texts.join(" ")).filter((w) => (w.length > 2 || /\d|[^a-z]/.test(w)) && !STOP_WORDS.has(w)));
}

/** Share of the terms found in the text, 0 to 1. */
export function coverage(terms: Set<string>, text: string): number {
  if (terms.size === 0) return 0;
  const found = new Set(words(text));
  return [...terms].filter((t) => found.has(t)).length / terms.size;
}

const CHUNK_CHARS = 700;

export function cleanText(text: string): string {
  return text
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "") // images
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1") // links keep their text
    .replace(/https?:\/\/\S{60,}/g, "")
    .replace(/[ \t]+/g, " ")
    .trim();
}

export function chunk(text: string): string[] {
  const chunks: string[] = [];
  let current = "";
  const push = () => {
    // Menus and link lists are short fragments with little punctuation
    if (current.length >= 80 && (/[.!?。।]/.test(current) || /\d/.test(current))) chunks.push(current.trim());
    current = "";
  };
  for (const block of cleanText(text).split(/\n\s*\n/)) {
    for (const piece of block.match(new RegExp(`[\\s\\S]{1,${CHUNK_CHARS}}(?:\\s|$)|[\\s\\S]{1,${CHUNK_CHARS}}`, "g")) || []) {
      if (current && current.length + piece.length > CHUNK_CHARS) push();
      current += (current ? "\n" : "") + piece.trim();
    }
  }
  push();
  return chunks;
}

/** The most relevant chunks of a text within maxChars, in their original order. */
export function selectPassages(text: string, terms: Set<string>, maxChars: number): string {
  const scored = chunk(text.slice(0, 200_000)).map((content, index) => ({
    content,
    index,
    // Openings usually say what a page is about
    score: coverage(terms, content) + (index === 0 ? 0.15 : 0),
  }));
  scored.sort((a, b) => b.score - a.score || a.index - b.index);

  const chosen: typeof scored = [];
  let used = 0;
  for (const item of scored) {
    if (used + item.content.length > maxChars) {
      if (chosen.length === 0) chosen.push({ ...item, content: item.content.slice(0, maxChars) });
      if (used > maxChars * 0.7 || chosen.length === 0) break;
      continue;
    }
    chosen.push(item);
    used += item.content.length;
  }
  return chosen.sort((a, b) => a.index - b.index).map((c) => c.content).join("\n[…]\n");
}
