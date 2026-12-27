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
    const titles: Record<AppRoute["name"], string> = {
      home: "LogaLab — Public Local Government Allocation Index",
      places: "Explore places — LogaLab",
      jurisdiction: "Council directory — LogaLab",
      place: "Council allocation profile — LogaLab",
      compare: "Compare two councils — LogaLab",
      data: "Data & sources — LogaLab",
      understanding: "Understanding allocations — LogaLab",
    };
    document.title = titles[route.name];
  }, [route.name]);

  const demoNotice = siteIndex?.is_demo ? siteIndex.demo_notice || "Demo data · Illustrative figures" : null;
  const searchEntries = searchIndex?.entries || [];

  return (
    <Layout route={route} demoNotice={demoNotice} searchEntries={searchEntries}>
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
          demoNotice={demoNotice}
        />
      ) : route.name === "compare" ? (
        <ComparePage
          defaultPair={siteIndex.default_compare_pair || ["NG-BAYELSA-EKEREMOR", "NG-DELTA-BURUTU"]}
          codeA={route.a}
          codeB={route.b}
          month={route.month}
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
