import type { SearchIndexEntry } from "../types/publicData";

export interface GroupedSearchResults {
  query: string;
  jurisdictions: SearchIndexEntry[];
  councils: SearchIndexEntry[];
  totalCount: number;
  usedFuzzyMatch: boolean;
}

function normalize(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;
  const prev = new Array<number>(b.length + 1);
  const curr = new Array<number>(b.length + 1);
  for (let j = 0; j <= b.length; j += 1) prev[j] = j;
  for (let i = 1; i <= a.length; i += 1) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= b.length; j += 1) prev[j] = curr[j];
  }
  return prev[b.length];
}

function matchesFuzzy(query: string, target: string): boolean {
  if (query.length < 4) return false;
  const words = target.split(" ").filter(Boolean);
  for (const w of words) {
    if (Math.abs(w.length - query.length) <= 1 && levenshtein(query, w) <= 1) {
      return true;
    }
    // Prefix-deletion tolerance: e.g. "ekermor" vs "ekeremor" (edit distance 1)
    if (w.length >= query.length && w.length - query.length <= 2) {
      if (levenshtein(query, w) <= 1) return true;
    }
  }
  return levenshtein(query, target) <= 1;
}

function scoreEntry(entry: SearchIndexEntry, q: string): { score: number; fuzzy: boolean } {
  const nameNorm = normalize(entry.name);
  const jurNorm = normalize(entry.jurisdiction_name);
  const codeNorm = normalize(entry.id);

  if (nameNorm === q) return { score: 100, fuzzy: false };
  if (nameNorm.startsWith(q)) return { score: 90, fuzzy: false };
  if (jurNorm === q && entry.kind === "jurisdiction") return { score: 95, fuzzy: false };
  if (jurNorm.startsWith(q) && entry.kind === "jurisdiction") return { score: 82, fuzzy: false };
  if (nameNorm.includes(q)) return { score: 75, fuzzy: false };
  if (entry.kind === "council" && jurNorm.includes(q)) return { score: 55, fuzzy: false };
  if (codeNorm.includes(q)) return { score: 45, fuzzy: false };
  if (matchesFuzzy(q, nameNorm) || (entry.kind === "jurisdiction" && matchesFuzzy(q, jurNorm))) {
    return { score: 40, fuzzy: true };
  }
  return { score: 0, fuzzy: false };
}

export function searchPlaces(entries: SearchIndexEntry[], rawQuery: string): GroupedSearchResults {
  const q = normalize(rawQuery);
  if (!q) {
    return {
      query: rawQuery,
      jurisdictions: [],
      councils: [],
      totalCount: 0,
      usedFuzzyMatch: false,
    };
  }

  const scored = entries
    .map((entry) => {
      const { score, fuzzy } = scoreEntry(entry, q);
      return { entry, score, fuzzy };
    })
    .filter((item) => item.score > 0)
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      if (a.entry.has_published_data !== b.entry.has_published_data) {
        return a.entry.has_published_data ? -1 : 1;
      }
      const nameCmp = a.entry.name.localeCompare(b.entry.name);
      if (nameCmp !== 0) return nameCmp;
      return a.entry.jurisdiction_name.localeCompare(b.entry.jurisdiction_name);
    });

  const jurisdictions = scored
    .filter((s) => s.entry.kind === "jurisdiction")
    .map((s) => s.entry)
    .slice(0, 8);
  const councils = scored
    .filter((s) => s.entry.kind === "council")
    .map((s) => s.entry)
    .slice(0, 12);
  const usedFuzzyMatch = scored.some((s) => s.fuzzy);

  return {
    query: rawQuery,
    jurisdictions,
    councils,
    totalCount: jurisdictions.length + councils.length,
    usedFuzzyMatch,
  };
}
