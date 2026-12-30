import { lookup as dnsLookup } from "node:dns";
import http from "node:http";
import https from "node:https";
import { BlockList, isIP, type LookupFunction } from "node:net";
import { brotliDecompressSync, gunzipSync, inflateSync } from "node:zlib";
import { Readability } from "@mozilla/readability";
import { JSDOM, VirtualConsole } from "jsdom";
import { parseDate } from "./search-utils.ts";

export interface ExtractedPage {
  text: string;
  publisher: string;
  publishedDate: string | null;
  /** The article could not be picked out, so the text may be incomplete or include clutter. */
  partial?: boolean;
}

export type FetchPage = (url: string, signal: AbortSignal) => Promise<ExtractedPage | null>;

const MAX_BYTES = 2_000_000;
const MAX_REDIRECTS = 3;
const TIMEOUT_MS = 8000;
const MIN_TEXT = 200;
// Parsing blocks the server, so very large pages skip it
const MAX_PARSE_CHARS = 1_000_000;
const MAX_PARSE_ELEMENTS = 20_000;

// URLs come from search results, so they must never reach the server's own network
const blocked = new BlockList();
for (const [net, bits] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16],
  ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["224.0.0.0", 3],
] as const) blocked.addSubnet(net, bits, "ipv4");

export function isPublicAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) return !blocked.check(address, "ipv4");
  // Global unicast only, without 6to4, Teredo and documentation ranges that can wrap private IPv4
  if (family === 6) return /^[23]/i.test(address) && !/^(2002|2001:0?:|2001:db8)/i.test(address);
  return false;
}

// Checked at connection time, so a name can't pass the check and then resolve elsewhere
const publicLookup: LookupFunction = (hostname, options, callback) => {
  dnsLookup(hostname, { ...options, all: true }, (error, addresses) => {
    if (error) return callback(error, "", 0);
    if (!addresses.length || addresses.some((a) => !isPublicAddress(a.address))) {
      return callback(new Error("Blocked address"), "", 0);
    }
    if (options.all) return callback(null, addresses);
    callback(null, addresses[0].address, addresses[0].family);
  });
};

function request(url: URL, signal: AbortSignal): Promise<{ status: number; headers: http.IncomingHttpHeaders; body: Buffer }> {
  return new Promise((resolve, reject) => {
    const req = (url.protocol === "https:" ? https : http).get(
      url,
      {
        lookup: publicLookup,
        signal,
        headers: {
          "User-Agent": "Mozilla/5.0 (compatible; HuhResearch/1.0)",
          Accept: "text/html,application/xhtml+xml,text/plain;q=0.9",
          "Accept-Encoding": "gzip, deflate, br",
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        let size = 0;
        res.on("data", (chunk: Buffer) => {
          size += chunk.length;
          if (size > MAX_BYTES) return req.destroy(new Error("Page too large"));
          chunks.push(chunk);
        });
        res.on("end", () => resolve({ status: res.statusCode || 0, headers: res.headers, body: Buffer.concat(chunks) }));
        res.on("error", reject);
      }
    );
    req.on("error", reject);
  });
}

function decode(body: Buffer, encoding: string | undefined, contentType: string): string {
  const limit = { maxOutputLength: MAX_BYTES * 5 };
  const raw =
    encoding === "gzip" ? gunzipSync(body, limit)
    : encoding === "br" ? brotliDecompressSync(body, limit)
    : encoding === "deflate" ? inflateSync(body, limit)
    : body;
  const charset = contentType.match(/charset=["']?([\w-]+)/i)?.[1]
    || raw.subarray(0, 2048).toString("latin1").match(/<meta[^>]+charset=["']?([\w-]+)/i)?.[1]
    || "utf-8";
  try {
    return new TextDecoder(charset).decode(raw);
  } catch {
    return new TextDecoder().decode(raw);
  }
}

/** Reads a public web page. Returns null if it can't be read, so callers can say so. */
export const fetchPage: FetchPage = async (address, signal) => {
  const limited = AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)]);
  try {
    let url = new URL(address);
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const host = url.hostname.replace(/^\[|\]$/g, "");
      if (!["http:", "https:"].includes(url.protocol) || (url.port && !["80", "443"].includes(url.port))) return null;
      // Literal addresses skip the lookup above
      if (isIP(host) && !isPublicAddress(host)) return null;

      const res = await request(url, limited);
      if (res.status >= 300 && res.status < 400 && res.headers.location) {
        url = new URL(res.headers.location, url);
        continue;
      }
      const type = String(res.headers["content-type"] || "");
      if (res.status !== 200 || !/text\/html|application\/xhtml|text\/plain/i.test(type)) return null;
      const text = decode(res.body, res.headers["content-encoding"], type);
      const page = /text\/plain/i.test(type) ? { text, publisher: "", publishedDate: null } : parseHtml(text, url.href);
      return page.text.length >= MIN_TEXT ? page : null;
    }
  } catch {
    signal.throwIfAborted();
  }
  return null;
};

const ENTITIES: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "–", mdash: "—",
  lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”", hellip: "…", copy: "©", deg: "°", euro: "€", pound: "£",
};

function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, name: string) => {
    if (name[0] !== "#") return ENTITIES[name.toLowerCase()] ?? whole;
    const code = /^#x/i.test(name) ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
  });
}

function meta(html: string, name: string): string {
  const tag = html.match(new RegExp(`<meta[^>]+(?:property|name|itemprop)=["']${name}["'][^>]*>`, "i"))?.[0];
  return decodeEntities(tag?.match(/content=["']([^"']*)["']/i)?.[1] || "").trim();
}

function htmlToText(html: string): string {
  return decodeEntities(
    html
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/(p|div|li|h[1-6]|tr|blockquote|section|pre|dd|dt)\s*>/gi, "\n\n")
      .replace(/<[^>]+>/g, " ")
  )
    .replace(/[^\S\n]+/g, " ")
    .replace(/ ?\n ?/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Finds the article the way Firefox's Reader View does. Null if the page doesn't look like one. */
function readArticle(html: string, url: string): ExtractedPage | null {
  if (html.length > MAX_PARSE_CHARS) return null;
  let dom: JSDOM | undefined;
  try {
    // Page scripts never run and nothing is downloaded. The empty console hides the page's CSS errors.
    dom = new JSDOM(html, { url, virtualConsole: new VirtualConsole() });
    const article = new Readability(dom.window.document, { maxElemsToParse: MAX_PARSE_ELEMENTS }).parse();
    const text = htmlToText(article?.content || "");
    if (text.length < MIN_TEXT) return null;
    return { text, publisher: article?.siteName || "", publishedDate: parseDate(article?.publishedTime) };
  } catch {
    return null;
  } finally {
    dom?.window.close();
  }
}

export function parseHtml(html: string, url: string): ExtractedPage {
  const article = readArticle(html, url);
  const publisher = (meta(html, "og:site_name") || article?.publisher || "").slice(0, 80);
  const publishedDate =
    parseDate(meta(html, "article:published_time")) ||
    parseDate(meta(html, "datePublished")) ||
    parseDate(html.match(/"datePublished"\s*:\s*"([^"]+)"/)?.[1]) ||
    article?.publishedDate ||
    null;
  if (article) return { text: article.text, publisher, publishedDate };

  const cleaned = html
    // Can hold ">" (Wikipedia keeps whole templates in them), which would end the tag early below
    .replace(/\sdata-[\w-]+=(?:"[^"]*"|'[^']*')/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|noscript|svg|nav|header|footer|aside|form|iframe|template|button|select)\b[\s\S]*?<\/\1\s*>/gi, " ");
  const main =
    cleaned.match(/<article\b[\s\S]*<\/article>/i)?.[0] ||
    cleaned.match(/<main\b[\s\S]*<\/main>/i)?.[0] ||
    cleaned.match(/<body\b[\s\S]*/i)?.[0] ||
    cleaned;
  return { text: htmlToText(main), publisher, publishedDate, partial: true };
}
