import React, { useEffect, useState } from "react";
import { Layout } from "./components/Layout";
import { loadJurisdictions, loadSearchIndex, loadSiteIndex } from "./lib/dataLoader";
import { parseLocation, type AppRoute } from "./lib/router";
import { ComparePage } from "./pages/ComparePage";
import { CouncilProfilePage } from "./pages/CouncilProfilePage";
import { DataSourcesPage } from "./pages/DataSourcesPage";
import { ExplorePlacesPage } from "./pages/ExplorePlacesPage";
import { HomePage } from "./pages/HomePage";
import { UnderstandingPage } from "./pages/UnderstandingPage";
import type { PublicJurisdictionsPayload, PublicSearchIndex, PublicSiteIndex } from "./types/publicData";

function readRoute(): AppRoute {
  return parseLocation(window.location.pathname, window.location.search, window.location.hash);
}

export const App: React.FC = () => {
  const [route, setRoute] = useState<AppRoute>(readRoute);
  const [siteIndex, setSiteIndex] = useState<PublicSiteIndex | null>(null);
  const [searchIndex, setSearchIndex] = useState<PublicSearchIndex | null>(null);
  const [jurisdictions, setJurisdictions] = useState<PublicJurisdictionsPayload | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const loadBootData = () => {
    setLoadError(null);
    Promise.all([loadSiteIndex(), loadSearchIndex(), loadJurisdictions()])
      .then(([idx, srch, jur]) => {
        setSiteIndex(idx);
        setSearchIndex(srch);
        setJurisdictions(jur);
      })
      .catch(() => {
        setLoadError("Unable to load public allocation data. Check your connection and try again.");
      });
  };

  useEffect(() => {
    loadBootData();
  }, []);

  useEffect(() => {
    const syncRoute = () => {
      setRoute(readRoute());
      window.scrollTo({ top: 0, behavior: "auto" });
    };
    window.addEventListener("popstate", syncRoute);
    window.addEventListener("logalab:navigate", syncRoute);
    return () => {
      window.removeEventListener("popstate", syncRoute);
      window.removeEventListener("logalab:navigate", syncRoute);
    };
  }, []);

  useEffect(() => {
    const isPilot = siteIndex?.publication_scope?.scope_kind === "pilot_subset";
    const scopeSuffix = isPilot ? ` (${siteIndex?.publication_scope?.label || "Bayelsa Pilot"})` : "";
    const titles: Record<AppRoute["name"], string> = {
      home: isPilot
        ? `LogaLab — ${siteIndex?.publication_scope?.label || "Bayelsa State Pilot"} Allocation Index`
        : "LogaLab — Public Local Government Allocation Index",
      places: `Explore places${scopeSuffix} — LogaLab`,
      jurisdiction: `Council directory${scopeSuffix} — LogaLab`,
      place: `Council allocation profile${scopeSuffix} — LogaLab`,
      compare: `Compare two councils${scopeSuffix} — LogaLab`,
      data: `Data & sources${scopeSuffix} — LogaLab`,
      understanding: `Understanding allocations${scopeSuffix} — LogaLab`,
    };
    document.title = titles[route.name];
  }, [route.name, siteIndex?.publication_scope]);

  const demoNotice = siteIndex?.is_demo ? siteIndex.demo_notice || "Illustrative data" : null;
  const searchEntries = searchIndex?.entries || [];
  // Default comparison pair comes from release data only — never from hard-coded demo place codes.
  const defaultPair: [string, string] | null = (() => {
    if (siteIndex?.default_compare_pair) return siteIndex.default_compare_pair;
    const councils = searchEntries
      .filter((e) => e.kind === "council")
      .sort((a, b) => Number(b.has_published_data) - Number(a.has_published_data));
    return councils.length >= 2 ? [councils[0].id, councils[1].id] : null;
  })();

  return (
    <Layout
      route={route}
      demoNotice={demoNotice}
      searchEntries={searchEntries}
      bulkExportsEnabled={siteIndex?.publication_policy?.bulk_exports === true}
    >
      {loadError ? (
        <div role="alert" className="bg-surface-card border border-rule rounded-xl p-2xl max-w-lg flex flex-col gap-md">
          <h1 className="font-headline text-headline-md text-on-surface">Connection unavailable</h1>
          <p className="font-body text-body-md text-slate">{loadError}</p>
          <button
            type="button"
            onClick={loadBootData}
            className="self-start min-h-[44px] px-xl rounded bg-primary text-on-primary font-label text-label-md"
          >
            Retry connection
          </button>
        </div>
      ) : !siteIndex || !jurisdictions ? (
        <div role="status" aria-label="Loading LogaLab" className="flex flex-col gap-lg">
          <div className="h-12 w-72 rounded bg-surface-container animate-pulse" />
          <div className="h-48 w-full rounded-xl bg-surface-container animate-pulse" />
        </div>
      ) : route.name === "home" ? (
        <HomePage siteIndex={siteIndex} searchEntries={searchEntries} />
      ) : route.name === "places" ? (
        <ExplorePlacesPage
          data={jurisdictions}
          searchEntries={searchEntries}
          initialQuery={route.query}
        />
      ) : route.name === "jurisdiction" ? (
        <ExplorePlacesPage
          data={jurisdictions}
          searchEntries={searchEntries}
          activeSlug={route.slug}
          initialMonth={route.month}
        />
      ) : route.name === "place" ? (
        <CouncilProfilePage
          placeCode={route.placeCode}
          month={route.month}
          pinnedVersion={route.version}
          versionInvalid={route.versionInvalid}
          compareWith={defaultPair?.find((c) => c !== route.placeCode)}
          demoNotice={demoNotice}
          publicationPolicy={siteIndex.publication_policy}
        />
      ) : route.name === "compare" ? (
        <ComparePage
          defaultPair={defaultPair}
          codeA={route.a}
          codeB={route.b}
          month={route.month}
          initialPeriod={route.period}
          initialFrom={route.from}
          initialTo={route.to}
          searchEntries={searchEntries}
          demoNotice={demoNotice}
        />
      ) : route.name === "data" ? (
        <DataSourcesPage
          siteIndex={siteIndex}
          searchEntries={searchEntries}
          initialMonth={route.month}
          initialPlace={route.place}
        />
      ) : (
        <UnderstandingPage siteIndex={siteIndex} section={route.section} />
      )}
    </Layout>
  );
};
