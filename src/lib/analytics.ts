/**
 * Privacy-conscious, cookieless, zero-PII aggregate analytics for LogaLab Public.
 *
 * - Never sets cookies, never reads or persists user identifiers, never logs free-text queries
 *   or share recipients, and respects DoNotTrack / Global Privacy Control.
 * - Zero external network requests by default: sends beacons ONLY if VITE_ANALYTICS_ENDPOINT
 *   is explicitly configured to a first-party HTTPS endpoint.
 */

export type AggregateEventName =
  | "search_success"
  | "council_view"
  | "comparison_view"
  | "source_open"
  | "chart_download"
  | "share_attempt"
  | "filtered_csv_download";

export interface AggregateEventPayload {
  event: AggregateEventName;
  place_code?: string;
  secondary_place_code?: string;
  jurisdiction_slug?: string;
  sharing_month?: string;
  result_kind?: "council" | "jurisdiction";
  action?: "open_sheet" | "copy_link" | "copy_citation" | "native_share" | "open_drawer" | "open_official_url";
  version?: number;
  publication_mode?: string;
}

const ALLOWED_KEYS: ReadonlySet<string> = new Set([
  "place_code",
  "secondary_place_code",
  "jurisdiction_slug",
  "sharing_month",
  "result_kind",
  "action",
  "version",
  "publication_mode",
]);

function isTrackingOptedOut(): boolean {
  if (typeof navigator === "undefined") return true;
  const nav = navigator as Navigator & { globalPrivacyControl?: boolean };
  return nav.doNotTrack === "1" || nav.globalPrivacyControl === true;
}

export function sanitizeAnalyticsPayload(
  event: AggregateEventName,
  props: Omit<AggregateEventPayload, "event"> = {}
): AggregateEventPayload {
  const clean: AggregateEventPayload = { event };
  for (const [k, v] of Object.entries(props)) {
    if (!ALLOWED_KEYS.has(k) || v === undefined || v === null || v === "") continue;
    // Strip any email-like or overly long strings defensively
    if (typeof v === "string" && (/@/.test(v) || v.length > 80)) continue;
    (clean as unknown as Record<string, unknown>)[k] = v;
  }
  return clean;
}

declare global {
  interface Window {
    __logalabAnalyticsQueue?: AggregateEventPayload[];
  }
}

export function trackEvent(
  event: AggregateEventName,
  props: Omit<AggregateEventPayload, "event"> = {}
): void {
  if (typeof window === "undefined") return;
  const payload = sanitizeAnalyticsPayload(event, props);

  // Bounded in-memory queue (zero persistence, zero cookies) for diagnostics & E2E verification.
  if (!Array.isArray(window.__logalabAnalyticsQueue)) {
    window.__logalabAnalyticsQueue = [];
  }
  window.__logalabAnalyticsQueue.push(payload);
  if (window.__logalabAnalyticsQueue.length > 50) {
    window.__logalabAnalyticsQueue.shift();
  }

  if (isTrackingOptedOut()) return;

  const endpoint = (import.meta.env?.VITE_ANALYTICS_ENDPOINT as string | undefined)?.trim();
  if (!endpoint || !endpoint.startsWith("https://")) return;

  try {
    const body = JSON.stringify(payload);
    if (typeof navigator.sendBeacon === "function") {
      navigator.sendBeacon(endpoint, new Blob([body], { type: "application/json" }));
    }
  } catch {
    // Analytics must never interrupt core public access.
  }
}
