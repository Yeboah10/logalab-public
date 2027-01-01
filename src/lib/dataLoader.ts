import type {
  PublicJurisdictionsPayload,
  PublicMonthPayload,
  PublicPlaceHistory,
  PublicScopeCoverageReport,
  PublicSearchIndex,
  PublicSiteIndex,
} from "../types/publicData";

const DATA_BASE = `${(import.meta.env.BASE_URL || "/").replace(/\/+$/, "")}/data`;

const cache = new Map<string, Promise<unknown>>();

async function fetchJson<T>(relativePath: string): Promise<T> {
  const url = `${DATA_BASE}/${relativePath.replace(/^\/+/, "")}`;
  const existing = cache.get(url);
  if (existing) return existing as Promise<T>;

  const promise = fetch(url, { credentials: "omit", cache: "default" })
    .then(async (res) => {
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} while loading ${relativePath}`);
      }
      return (await res.json()) as T;
    })
    .catch((err) => {
      cache.delete(url);
      throw err;
    });

  cache.set(url, promise);
  return promise;
}

export function resolveDataUrl(relativePath: string): string {
  return `${DATA_BASE}/${relativePath.replace(/^\/+/, "")}`;
}

export function loadSiteIndex(): Promise<PublicSiteIndex> {
  return fetchJson<PublicSiteIndex>("index.json");
}

export function loadSearchIndex(): Promise<PublicSearchIndex> {
  return fetchJson<PublicSearchIndex>("search-index.json");
}

export function loadJurisdictions(): Promise<PublicJurisdictionsPayload> {
  return fetchJson<PublicJurisdictionsPayload>("jurisdictions.json");
}

export function loadPlaceHistory(placeCode: string): Promise<PublicPlaceHistory> {
  const safe = placeCode.toUpperCase().replace(/[^A-Z0-9-]/g, "");
  return fetchJson<PublicPlaceHistory>(`places/${safe}.json`);
}

export function loadMonthSchedule(sharingMonth: string): Promise<PublicMonthPayload> {
  const safe = sharingMonth.replace(/[^0-9-]/g, "");
  return fetchJson<PublicMonthPayload>(`months/${safe}.json`);
}

export function loadCoverageReport(relativePath = "coverage-report.json"): Promise<PublicScopeCoverageReport> {
  const safe = relativePath.replace(/^\/+/, "");
  return fetchJson<PublicScopeCoverageReport>(safe);
}

export function clearDataCache(): void {
  cache.clear();
}
