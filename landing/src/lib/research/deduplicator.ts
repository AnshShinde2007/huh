import { words } from "./passages.ts";
import type { Candidate } from "./types.ts";

const TRACKING = /^(utm_\w+|fbclid|gclid|msclkid|mc_cid|mc_eid|ref|ref_src|igshid|cmpid)$/i;

/** The same page under slightly different addresses gives the same key. */
export function urlKey(address: string): string {
  try {
    const url = new URL(address);
    for (const key of [...url.searchParams.keys()]) if (TRACKING.test(key)) url.searchParams.delete(key);
    url.searchParams.sort();
    const host = url.hostname.replace(/^(www|m|amp)\./, "").replace(/^(\w+)\.m\./, "$1.");
    const path = url.pathname.replace(/\/(amp|index\.html?)?\/?$/, "");
    return `${host}${path}${url.search}`.toLowerCase();
  } catch {
    return address;
  }
}

/** Merges results that share an address, keeping the fullest version. */
export function dedupeByUrl(candidates: Candidate[]): Candidate[] {
  const byKey = new Map<string, Candidate>();
  for (const candidate of candidates) {
    if (!/^https?:\/\//i.test(candidate.url)) continue;
    const key = urlKey(candidate.url);
    const seen = byKey.get(key);
    if (!seen) {
      byKey.set(key, { ...candidate });
      continue;
    }
    if (candidate.content.length > seen.content.length) seen.content = candidate.content;
    if (candidate.snippet.length > seen.snippet.length) seen.snippet = candidate.snippet;
    seen.publishedDate ||= candidate.publishedDate;
    // Found by several searches: a sign of relevance
    seen.providerScore = Math.min(1, Math.max(seen.providerScore, candidate.providerScore) + 0.05);
    seen.isCurrentPage ||= candidate.isCurrentPage;
  }
  return [...byKey.values()];
}

function shingles(text: string): Set<string> {
  const list = words(text.slice(0, 6000));
  const set = new Set<string>();
  for (let i = 0; i + 4 <= list.length; i++) set.add(list.slice(i, i + 4).join(" "));
  return set;
}

/** Drops copies of the same article on other sites. Expects the best source first. */
export function dedupeByContent(candidates: Candidate[]): Candidate[] {
  const kept: { candidate: Candidate; shingles: Set<string> }[] = [];
  for (const candidate of candidates) {
    const own = shingles(candidate.content || candidate.snippet);
    const copy = own.size >= 20 && kept.some((k) => {
      const shared = [...own].filter((s) => k.shingles.has(s)).length;
      return shared / Math.min(own.size, k.shingles.size || 1) > 0.7;
    });
    if (!copy) kept.push({ candidate, shingles: own });
  }
  return kept.map((k) => k.candidate);
}
