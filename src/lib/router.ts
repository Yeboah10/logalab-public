import type { PeriodPreset } from "./periodFilters";

const VALID_PERIOD_PRESETS = new Set<string>(["12m", "3y", "5y", "10y", "custom"]);

export type AppRoute =
  | { name: "home" }
  | { name: "places"; query?: string }
  | { name: "jurisdiction"; slug: string; month?: string }
  | { name: "place"; placeCode: string; month?: string; version?: number; versionInvalid?: boolean }
  | { name: "compare"; a?: string; b?: string; month?: string; period?: PeriodPreset; from?: string; to?: string }
  | { name: "data"; month?: string; place?: string }
  | { name: "understanding"; section?: string };

const BASE_PATH = (import.meta.env.BASE_URL || "/").replace(/\/+$/, "");

export function getBasePrefix(): string {
  return BASE_PATH;
}

export function stripBase(pathname: string): string {
  if (!BASE_PATH) return pathname || "/";
  if (pathname === BASE_PATH || pathname === `${BASE_PATH}/`) return "/";
  if (pathname.startsWith(`${BASE_PATH}/`)) return pathname.slice(BASE_PATH.length);
  return pathname || "/";
}

export function buildHref(route: AppRoute): string {
  const qs = new URLSearchParams();
  let path = "/";
  let hash = "";

  switch (route.name) {
    case "home":
      path = "/";
      break;
    case "places":
      path = "/places";
      if (route.query) qs.set("q", route.query);
      break;
    case "jurisdiction":
      path = `/jurisdictions/${encodeURIComponent(route.slug)}`;
      if (route.month) qs.set("month", route.month);
      break;
    case "place":
      path = `/places/${encodeURIComponent(route.placeCode)}`;
      if (route.month) qs.set("month", route.month);
      if (route.version && route.version > 0) qs.set("v", String(route.version));
      break;
    case "compare":
      path = "/compare";
      if (route.a) qs.set("a", route.a);
      if (route.b) qs.set("b", route.b);
      if (route.month) qs.set("month", route.month);
      if (route.period) qs.set("period", route.period);
      if (route.from) qs.set("from", route.from);
      if (route.to) qs.set("to", route.to);
      break;
    case "data":
      path = "/data";
      if (route.month) qs.set("month", route.month);
      if (route.place) qs.set("place", route.place);
      break;
    case "understanding":
      path = "/understanding";
      if (route.section) hash = `#${route.section}`;
      break;
  }

  const query = qs.toString();
  return `${BASE_PATH}${path}${query ? `?${query}` : ""}${hash}`;
}

const CONFIGURED_PUBLIC_ORIGIN = (
  typeof import.meta !== "undefined" && import.meta.env?.VITE_PUBLIC_ORIGIN
    ? String(import.meta.env.VITE_PUBLIC_ORIGIN).trim().replace(/\/+$/, "")
    : ""
);

export function buildAbsoluteUrl(route: AppRoute): string {
  if (CONFIGURED_PUBLIC_ORIGIN) {
    return `${CONFIGURED_PUBLIC_ORIGIN}${buildHref(route)}`;
  }
  if (typeof window === "undefined") return buildHref(route);
  return `${window.location.origin}${buildHref(route)}`;
}

export function parseLocation(pathname: string, search: string, hash = ""): AppRoute {
  const cleanPath = stripBase(pathname).replace(/\/+$/, "") || "/";
  const qs = new URLSearchParams(search);
  const month = qs.get("month") || undefined;

  if (cleanPath === "/" || cleanPath === "/index.html") {
    return { name: "home" };
  }
  if (cleanPath === "/places") {
    return { name: "places", query: qs.get("q") || undefined };
  }
  if (cleanPath.startsWith("/jurisdictions/")) {
    const slug = decodeURIComponent(cleanPath.slice("/jurisdictions/".length));
    return { name: "jurisdiction", slug, month };
  }
  if (cleanPath.startsWith("/places/")) {
    const placeCode = decodeURIComponent(cleanPath.slice("/places/".length)).toUpperCase();
    const vRaw = qs.get("v");
    const validVersion = vRaw !== null && /^[1-9]\d{0,5}$/.test(vRaw);
    const version = validVersion ? Number(vRaw) : undefined;
    return { name: "place", placeCode, month, version, versionInvalid: vRaw !== null && !validVersion };
  }
  if (cleanPath === "/compare") {
    const rawPeriod = qs.get("period");
    const period = rawPeriod && VALID_PERIOD_PRESETS.has(rawPeriod) ? (rawPeriod as PeriodPreset) : undefined;
    return {
      name: "compare",
      a: qs.get("a")?.toUpperCase() || undefined,
      b: qs.get("b")?.toUpperCase() || undefined,
      month,
      period,
      from: qs.get("from") || undefined,
      to: qs.get("to") || undefined,
    };
  }
  if (cleanPath === "/data") {
    return { name: "data", month, place: qs.get("place")?.toUpperCase() || undefined };
  }
  if (cleanPath === "/understanding") {
    return { name: "understanding", section: hash.replace(/^#/, "") || undefined };
  }
  return { name: "home" };
}

export function navigateTo(route: AppRoute, options: { replace?: boolean } = {}): void {
  const href = buildHref(route);
  if (options.replace) {
    window.history.replaceState(null, "", href);
  } else {
    window.history.pushState(null, "", href);
  }
  window.dispatchEvent(new Event("logalab:navigate"));
}
