import type { SourceMaterial } from "./synthesizer.ts";
import type { Claim, Evidence, Report } from "./types.ts";

type Raw = Record<string, unknown>;

const asList = (value: unknown): Raw[] => (Array.isArray(value) ? value.filter((v) => v && typeof v === "object") : []);
const asTexts = (value: unknown): string[] =>
  (Array.isArray(value) ? value : []).map((v) => String(v).trim()).filter(Boolean);

const normalize = (value: string) =>
  value.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/**
 * Turns the model's output into a report whose citations all point at real sources.
 * Claims without a valid source are removed, and quotes are kept only if the source contains them.
 */
export function buildReport(output: unknown, material: SourceMaterial[], fallbackTitle: string): Report {
  const raw = (output && typeof output === "object" ? output : {}) as Raw;
  const passages = new Map(material.map((m) => [m.source.id, normalize(m.passages)]));
  let dropped = 0;

  const claim = (item: Raw): Claim | null => {
    const inline: number[] = [];
    // Some models also write markers such as [1] or 【1†source】 in the text
    const text = String(item.text || "")
      .replace(/\s*(?:\[(\d+(?:\s*,\s*\d+)*)\]|【(\d+)[^】]*】)/g, (_, a?: string, b?: string) => {
        inline.push(...(a || b || "").split(",").map(Number));
        return "";
      })
      .trim();
    if (!text) return null;
    const cited = [...(Array.isArray(item.citations) ? item.citations.map(Number) : []), ...inline];
    const citations = [...new Set(cited)].filter((id) => passages.has(id)).sort((a, b) => a - b);
    if (citations.length === 0) {
      dropped++;
      return null;
    }
    return { text, citations };
  };
  const claims = (value: unknown) => asList(value).map(claim).filter((c): c is Claim => c !== null);
  const evidence = (value: unknown) =>
    asList(value).flatMap((item): Evidence[] => {
      const base = claim(item);
      if (!base) return [];
      const quote = String(item.quote || "").trim().replace(/^["“”']+|["“”']+$/g, "");
      const needle = normalize(quote);
      const found = needle.length >= 12 && base.citations.some((id) => passages.get(id)!.includes(needle));
      return [{ ...base, quote: found ? quote : null }];
    });

  const report: Report = {
    title: String(raw.title || "").trim().slice(0, 200) || fallbackTitle.slice(0, 200),
    summary: claims(raw.summary),
    keyFindings: claims(raw.keyFindings),
    explanation: asList(raw.explanation)
      .map((s) => ({ heading: String(s.heading || "").trim(), paragraphs: claims(s.paragraphs) }))
      .filter((s) => s.paragraphs.length > 0),
    supportingEvidence: evidence(raw.supportingEvidence),
    contradictions: evidence(raw.contradictions),
    comparison: asList(raw.comparison)
      .map((row) => ({
        criterion: String(row.criterion || "").trim(),
        entries: asList(row.entries).flatMap((entry) => {
          const base = claim(entry);
          return base ? [{ option: String(entry.option || "").trim(), ...base }] : [];
        }),
      }))
      .filter((row) => row.criterion && row.entries.length > 0),
    limitations: asTexts(raw.limitations),
    openQuestions: asTexts(raw.openQuestions),
  };
  if (dropped > 0) {
    report.limitations.push(
      `${dropped} statement${dropped === 1 ? " was" : "s were"} left out because no source could be matched to ${dropped === 1 ? "it" : "them"}.`
    );
  }
  return report;
}
