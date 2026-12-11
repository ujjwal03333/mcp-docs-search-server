/** BM25 ranking over doc sections, with a query-centred snippet for each hit. */
import type { DocSection } from "./corpus.js";

const STOPWORDS = new Set(
  ("a an and are as at be by can do does for from how i if in into is it its of on or " +
    "should that the their then there these this to was what when where which who why " +
    "will with you your").split(" "),
);

export function tokenize(text: string): string[] {
  return (text.toLowerCase().match(/[a-z0-9]+/g) ?? []).filter(
    (t) => t.length > 1 && !STOPWORDS.has(t),
  );
}

export interface SearchHit {
  section: DocSection;
  score: number;
  snippet: string;
}

export interface SearchIndex {
  search(query: string, limit?: number): SearchHit[];
}

export function buildIndex(sections: DocSection[], k1 = 1.2, b = 0.75): SearchIndex {
  const docs = sections.map((s) => {
    // Headings and paths count extra so "session ownership" finds that section.
    const tokens = tokenize(`${s.heading} ${s.heading} ${s.path.replace(/[/.\-_]/g, " ")} ${s.text}`);
    const tf = new Map<string, number>();
    for (const t of tokens) tf.set(t, (tf.get(t) ?? 0) + 1);
    return { tf, len: tokens.length };
  });
  const n = docs.length;
  const avgLen = docs.reduce((a, d) => a + d.len, 0) / Math.max(n, 1);
  const df = new Map<string, number>();
  for (const d of docs) for (const t of d.tf.keys()) df.set(t, (df.get(t) ?? 0) + 1);

  return {
    search(query: string, limit = 5): SearchHit[] {
      const terms = [...new Set(tokenize(query))];
      if (terms.length === 0) return [];
      const scored: { i: number; score: number }[] = [];
      docs.forEach((d, i) => {
        let score = 0;
        for (const t of terms) {
          const f = d.tf.get(t);
          if (!f) continue;
          const dft = df.get(t) ?? 0;
          const idf = Math.log(1 + (n - dft + 0.5) / (dft + 0.5));
          score += idf * ((f * (k1 + 1)) / (f + k1 * (1 - b + (b * d.len) / avgLen)));
        }
        if (score > 0) scored.push({ i, score });
      });
      scored.sort((x, y) => y.score - x.score || x.i - y.i);
      return scored.slice(0, Math.max(1, Math.min(limit, 20))).map(({ i, score }) => ({
        section: sections[i],
        score: Math.round(score * 1000) / 1000,
        snippet: makeSnippet(sections[i].text, terms),
      }));
    },
  };
}

export function makeSnippet(text: string, terms: string[], width = 240): string {
  const flat = text.replace(/\s+/g, " ").trim();
  if (flat.length <= width) return flat;
  const lower = flat.toLowerCase();
  const positions = terms.map((t) => lower.indexOf(t)).filter((p) => p >= 0);
  const centre = positions.length ? Math.min(...positions) : 0;
  const start = Math.max(0, Math.min(centre - Math.floor(width / 3), flat.length - width));
  const body = flat.slice(start, start + width);
  return `${start > 0 ? "…" : ""}${body}${start + width < flat.length ? "…" : ""}`;
}
