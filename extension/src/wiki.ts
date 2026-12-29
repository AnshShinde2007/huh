// src/wiki.ts
// Finds the Wikipedia article (and photo) for a person the AI has identified.

export interface PersonInfo {
  wikiUrl: string;
  photo: string | null; // data: URL, so the host page never sees the request
}

interface PersonQuery {
  title: string;
  subtitle?: string;
  description?: string;
}

interface WikiPage {
  title: string;
  index?: number;
  missing?: boolean;
  fullurl: string;
  description?: string;
  extract?: string;
  thumbnail?: { source: string };
  pageprops?: { wikibase_item?: string; disambiguation?: string };
}

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'who', 'was', 'were', 'are', 'has', 'had', 'his', 'her', 'their', 'they',
  'this', 'that', 'with', 'from', 'here', 'context', 'known', 'best', 'born', 'person', 'which',
  'american', 'british', 'indian', 'former', 'famous', 'local', 'also', 'served', 'one', 'its', 'into', 'about', 'where', 'been', 'text', 'mentioned',
]);

const words = (text: string): string[] =>
  text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];

async function getJson(host: string, params: Record<string, string>): Promise<any> {
  const query = new URLSearchParams({ format: 'json', formatversion: '2', origin: '*', ...params });
  const url = `https://${host}/w/api.php?${query}`;
  let res = await fetch(url);
  if (res.status === 429) {
    // Rate limited: wait as asked and try once more, unless the wait is long
    const seconds = Number(res.headers.get('retry-after')) || 2;
    if (seconds <= 5) {
      await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
      res = await fetch(url);
    }
  }
  if (!res.ok) throw new Error(`Wikipedia error (${res.status})`);
  return res.json();
}

async function fetchPages(params: Record<string, string>): Promise<WikiPage[]> {
  const data = await getJson('en.wikipedia.org', {
    action: 'query',
    redirects: '1',
    prop: 'pageimages|info|description|extracts|pageprops',
    inprop: 'url',
    piprop: 'thumbnail',
    pithumbsize: '330',
    pilicense: 'any',
    exintro: '1',
    explaintext: '1',
    exlimit: 'max',
    ...params,
  });
  return data.query?.pages || [];
}

async function isHuman(itemId: string): Promise<boolean> {
  const data = await getJson('www.wikidata.org', {
    action: 'wbgetclaims',
    entity: itemId,
    property: 'P31',
  });
  return (data.claims?.P31 || []).some((c: any) => c.mainsnak?.datavalue?.value?.id === 'Q5');
}

async function fetchImage(url: string): Promise<string | null> {
  const res = await fetch(url);
  const mime = res.headers.get('content-type') || '';
  if (!res.ok || !mime.startsWith('image/')) return null;
  const bytes = new Uint8Array(await res.arrayBuffer());
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return `data:${mime};base64,${btoa(binary)}`;
}

/** Returns null unless an article matches both the name and the explanation. */
export async function lookupPerson({ title, subtitle = '', description = '' }: PersonQuery): Promise<PersonInfo | null> {
  const name = title.replace(/\s*\(.*?\)\s*/g, ' ').trim();
  const nameWords = words(name);
  if (nameWords.length === 0) return null;

  const clues = new Set(
    words(`${subtitle} ${description}`).filter(
      (w) => w.length > 2 && !STOP_WORDS.has(w) && !nameWords.includes(w)
    )
  );

  const score = (page: WikiPage) => {
    const all = new Set(words(`${page.title} ${page.description || ''} ${page.extract || ''}`));
    const short = new Set(words(`${page.title} ${page.description || ''}`));
    const shared = [...clues].filter((w) => all.has(w));
    // Too little in common: probably someone else with the same name
    if (shared.length < 2) return 0;
    // The one-line description says who someone is, so it counts for more
    return shared.reduce((n, w) => n + (short.has(w) ? 3 : 1), 0);
  };

  const sameName = (page: WikiPage) => {
    const pageName = words(page.title.replace(/\(.*?\)/g, ''));
    return nameWords.every((w) => pageName.includes(w)) ||
      (pageName.length > 1 && pageName.every((w) => nameWords.includes(w)));
  };

  const rank = (pages: WikiPage[]) => pages
    .filter((p) => !p.missing && p.pageprops?.wikibase_item && p.pageprops.disambiguation === undefined)
    .map((page) => ({ page, score: score(page) }))
    .filter((c) => c.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);

  // The exact title also follows redirects (e.g. a real name to a stage name).
  // Unless it is a clear match, search for namesakes too.
  const exact = await fetchPages({ titles: name });
  let candidates = rank(exact);
  if (!candidates.length || candidates[0].score < 5) {
    const found = await fetchPages({
      generator: 'search',
      gsrsearch: `${name} ${subtitle}`.trim(),
      gsrlimit: '8',
    });
    candidates = rank([...exact, ...found.filter(sameName)]);
  }

  for (const { page } of candidates) {
    if (!(await isHuman(page.pageprops!.wikibase_item!))) continue;
    const photo = page.thumbnail
      ? await fetchImage(page.thumbnail.source).catch(() => null)
      : null;
    return { wikiUrl: page.fullurl, photo };
  }
  return null;
}
