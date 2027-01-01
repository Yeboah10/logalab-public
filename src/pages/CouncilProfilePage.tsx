import React, { useEffect, useState } from "react";
import { AllocationHistoryChart } from "../components/AllocationHistoryChart";
import { CouncilBreakdownCard } from "../components/council/CouncilBreakdownCard";
import { CouncilNetAllocationCard } from "../components/council/CouncilNetAllocationCard";
import { CouncilUnavailableState } from "../components/council/CouncilUnavailableState";
import {
  IconCalendar,
  IconChevronRight,
  IconCompare,
  IconDocument,
  IconDownload,
  IconShare,
} from "../components/Icons";
import { ReportProblemSheet } from "../components/ReportProblemSheet";
import { ShareSheet } from "../components/ShareSheet";
import { SourceDrawer } from "../components/SourceDrawer";
import { trackEvent } from "../lib/analytics";
import { loadPlaceHistory } from "../lib/dataLoader";
import { computeMonthOverMonth, formatExactNaira } from "../lib/decimal";
import { buildFilteredCouncilCsv, downloadFilteredCouncilCsv } from "../lib/filteredCsv";
import { formatIsoDateHuman, formatMonthLong, nextCalendarMonth, previousCalendarMonth } from "../lib/periods";
import { buildAbsoluteUrl, buildHref, navigateTo } from "../lib/router";
import { buildShareCardModel } from "../lib/shareCardPng";
import type { PublicationPolicy, PublicCouncilPeriodRecord, PublicPlaceHistory } from "../types/publicData";

interface CouncilProfilePageProps {
  placeCode: string;
  month?: string;
  pinnedVersion?: number;
  versionInvalid?: boolean;
  compareWith?: string;
  demoNotice: string | null;
  publicationPolicy?: PublicationPolicy;
}

export const CouncilProfilePage: React.FC<CouncilProfilePageProps> = ({
  placeCode,
  month,
  pinnedVersion,
  versionInvalid,
  compareWith,
  demoNotice,
  publicationPolicy,
}) => {
  const [data, setData] = useState<PublicPlaceHistory | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sourceOpen, setSourceOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [reportCitation, setReportCitation] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setError(null);
    loadPlaceHistory(placeCode)
      .then((res) => {
        if (!active) return;
        setData(res);
        trackEvent("council_view", {
          place_code: res.place_code,
          jurisdiction_slug: res.jurisdiction_slug,
          sharing_month: month || res.latest_sharing_month || undefined,
          publication_mode: publicationPolicy?.mode,
        });
      })
      .catch(() => {
        if (active) {
          setData(null);
          setError(`We could not find a council record for "${placeCode}" in the current publication scope.`);
        }
      });
    return () => {
      active = false;
    };
  }, [placeCode]);

  useEffect(() => {
    if (!sourceOpen || !data) return;
    trackEvent("source_open", {
      action: "open_drawer",
      place_code: data.place_code,
      sharing_month: month || data.latest_sharing_month || undefined,
      version: pinnedVersion,
    });
  }, [sourceOpen, data, month, pinnedVersion]);

  useEffect(() => {
    if (!shareOpen || !data) return;
    trackEvent("share_attempt", {
      action: "open_sheet",
      place_code: data.place_code,
      sharing_month: month || data.latest_sharing_month || undefined,
      version: pinnedVersion,
    });
  }, [shareOpen, data, month, pinnedVersion]);

  if (error) {
    return (
      <div role="alert" className="bg-surface-card border border-rule rounded-xl p-2xl flex flex-col gap-md max-w-xl">
        <h1 className="font-headline text-headline-md text-on-surface">Place not available</h1>
        <p className="font-body text-body-md text-slate">{error}</p>
        <a
          href={buildHref({ name: "places" })}
          onClick={(e) => {
            e.preventDefault();
            navigateTo({ name: "places" });
          }}
          className="inline-flex items-center gap-xs min-h-[44px] px-lg rounded bg-primary text-on-primary font-label text-label-md self-start"
        >
          Browse available places
        </a>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="flex flex-col gap-lg" role="status" aria-label="Loading council profile">
        <div className="h-6 w-48 rounded bg-surface-container animate-pulse" />
        <div className="h-12 w-72 rounded bg-surface-container animate-pulse" />
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-xl">
          <div className="lg:col-span-5 h-64 rounded-xl bg-surface-container animate-pulse" />
          <div className="lg:col-span-7 h-64 rounded-xl bg-surface-container animate-pulse" />
        </div>
      </div>
    );
  }

  const allMonthsSorted = [...data.all_sharing_months].sort();
  const monthRequested = Boolean(month);
  const monthKnown = !monthRequested || allMonthsSorted.includes(month as string);
  const selectedMonth = monthRequested
    ? (month as string)
    : data.latest_sharing_month || allMonthsSorted[allMonthsSorted.length - 1] || "";

  const currentRecord = data.records.find((r) => r.sharing_month === selectedMonth) || null;
  const pinnedList = data.pinned_versions[selectedMonth] || [];
  const releasesForMonth = [...(currentRecord ? [currentRecord] : []), ...pinnedList].sort(
    (a, b) => b.release_version - a.release_version
  );

  // One selected release drives headline, components, chart bar, table row, change, drawer, share and citation.
  let activeRecord: PublicCouncilPeriodRecord | null = null;
  let selectionProblem: string | null = null;
  if (!monthKnown) {
    selectionProblem = `No LogaLab release exists for the requested sharing month "${month}".`;
  } else if (versionInvalid) {
    selectionProblem = "The requested version in this link is not valid.";
  } else if (pinnedVersion !== undefined) {
    activeRecord = releasesForMonth.find((r) => r.release_version === pinnedVersion) || null;
    if (!activeRecord) {
      selectionProblem = `Version ${pinnedVersion} of the ${formatMonthLong(selectedMonth)} schedule is not available for ${data.canonical_council_name}.`;
    }
  } else {
    activeRecord = currentRecord;
  }

  if (selectionProblem) {
    return (
      <CouncilUnavailableState
        data={data}
        selectedMonth={selectedMonth}
        monthKnown={monthKnown}
        selectionProblem={selectionProblem}
        releasesForMonth={releasesForMonth}
        allMonthsSorted={allMonthsSorted}
      />
    );
  }

  const prevYm = selectedMonth ? previousCalendarMonth(selectedMonth) : "";
  const nextYm = selectedMonth ? nextCalendarMonth(selectedMonth) : "";
  const prevRecord = data.records.find((r) => r.sharing_month === prevYm) || null;
  const hasPrevPublishedInSchedule = allMonthsSorted.includes(prevYm);
  const hasNextPublishedInSchedule = allMonthsSorted.includes(nextYm);

  const mom =
    activeRecord && currentRecord
      ? computeMonthOverMonth(activeRecord.total_net_allocation_ngn, prevRecord?.total_net_allocation_ngn, {
          previousMonthLabel: formatMonthLong(prevYm),
          hasGap: !prevRecord && hasPrevPublishedInSchedule,
        })
      : null;

  const selectMonth = (ym: string) => {
    if (ym === selectedMonth) return;
    navigateTo({ name: "place", placeCode: data.place_code, month: ym }, { replace: false });
  };

  const versionLabel = activeRecord
    ? `Version ${activeRecord.release_version}${activeRecord.is_current_version ? " · Current" : " · Older snapshot"}`
    : "Unavailable";

  const shareUrl = buildAbsoluteUrl({
    name: "place",
    placeCode: data.place_code,
    month: selectedMonth || undefined,
    version: activeRecord?.release_version,
  });

  const publishedAtRaw = activeRecord?.published_at || activeRecord?.time_basis?.published_at || null;
  const publishedAtHuman = publishedAtRaw ? formatIsoDateHuman(publishedAtRaw) : null;

  const citationText = activeRecord
    ? [
        demoNotice ? `[${demoNotice}] ` : "",
        `${data.canonical_council_name}, ${data.jurisdiction_name} — `,
        `${formatExactNaira(activeRecord.total_net_allocation_ngn, 2)} net allocation `,
        `(${formatMonthLong(activeRecord.revenue_month)} revenue, shared in ${formatMonthLong(activeRecord.sharing_month)}). `,
        `Source: ${activeRecord.source.reference_line} · Version ${activeRecord.release_version}`,
        publishedAtHuman ? ` (published ${publishedAtHuman})` : "",
        ". ",
        `URL: ${shareUrl}`,
      ].join("")
    : `${data.canonical_council_name}, ${data.jurisdiction_name} — No published figure for ${formatMonthLong(selectedMonth)}`;

  return (
    <div className="flex flex-col gap-xl lg:gap-2xl">
      <section className="flex flex-col gap-md">
        <nav aria-label="Breadcrumb">
          <ol className="flex flex-wrap items-center gap-xs sm:gap-sm text-primary">
            <li className="inline-flex items-center gap-xs sm:gap-sm">
              <a
                href={buildHref({ name: "places" })}
                onClick={(e) => {
                  e.preventDefault();
                  navigateTo({ name: "places" });
                }}
                className="font-label text-label-md text-primary hover:underline min-h-[36px] inline-flex items-center"
              >
                Nigeria
              </a>
              <IconChevronRight className="w-4 h-4 text-slate" />
            </li>
            <li className="inline-flex items-center gap-xs sm:gap-sm">
              <a
                href={buildHref({ name: "jurisdiction", slug: data.jurisdiction_slug, month: selectedMonth })}
                onClick={(e) => {
                  e.preventDefault();
                  navigateTo({ name: "jurisdiction", slug: data.jurisdiction_slug, month: selectedMonth });
                }}
                className="font-label text-label-md text-primary hover:underline min-h-[36px] inline-flex items-center"
              >
                {data.jurisdiction_name}
              </a>
              <IconChevronRight className="w-4 h-4 text-slate" />
            </li>
            <li aria-current="page">
              <span className="font-label text-label-md text-on-surface">{data.canonical_council_name}</span>
            </li>
          </ol>
        </nav>

        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-lg">
          <div className="flex flex-col gap-xs">
            <h1 className="font-headline text-headline-lg-mobile sm:text-headline-lg text-on-surface">
              {data.canonical_council_name}
            </h1>
            <p className="font-body text-body-md sm:text-body-lg text-slate">
              {data.council_type_label} · {data.jurisdiction_name}
            </p>
          </div>

          <div className="hidden lg:flex items-center gap-md">
            <label className="relative inline-flex items-center bg-surface-card border border-rule rounded px-md min-h-[44px]">
              <IconCalendar className="w-4 h-4 text-primary mr-sm shrink-0" />
              <span className="sr-only">Sharing month</span>
              <select
                value={selectedMonth}
                onChange={(e) => selectMonth(e.target.value)}
                className="bg-transparent border-0 font-label text-label-md text-on-surface pr-sm focus:outline-none"
              >
                {[...allMonthsSorted].reverse().map((ym) => (
                  <option key={ym} value={ym}>
                    {formatMonthLong(ym)}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              disabled={!activeRecord}
              onClick={() => setSourceOpen(true)}
              className="inline-flex items-center justify-center gap-sm min-h-[44px] px-xl rounded bg-primary text-on-primary font-label text-label-md hover:opacity-95 disabled:opacity-50"
            >
              <IconDocument className="w-4 h-4" />
              <span>See source</span>
            </button>
            <button
              type="button"
              disabled={!activeRecord}
              onClick={() => setShareOpen(true)}
              className="inline-flex items-center justify-center gap-sm min-h-[44px] px-xl rounded bg-surface-card text-primary border border-rule font-label text-label-md hover:bg-surface-container disabled:opacity-50"
            >
              <IconShare className="w-4 h-4" />
              <span>Share</span>
            </button>
          </div>
        </div>
      </section>

      {activeRecord && !activeRecord.is_current_version && currentRecord && (
        <div role="note" className="bg-demo-surface text-on-demo-surface border border-rule rounded-xl p-lg flex flex-wrap items-center justify-between gap-md">
          <p className="font-body text-body-sm">
            You are viewing <strong>Version {activeRecord.release_version}</strong> (superseded citation snapshot for{" "}
            {formatMonthLong(selectedMonth)}). A revised figure is now current (Version {currentRecord.release_version}).
          </p>
          <button
            type="button"
            onClick={() => navigateTo({ name: "place", placeCode: data.place_code, month: selectedMonth })}
            className="min-h-[44px] px-md rounded bg-surface-card text-primary border border-rule font-label text-label-sm hover:bg-mint"
          >
            View current version (v{currentRecord.release_version})
          </button>
        </div>
      )}

      <section className="grid grid-cols-1 lg:grid-cols-12 gap-xl lg:gap-2xl items-start">
        <div className="lg:col-span-5 flex flex-col gap-xl">
          <CouncilNetAllocationCard
            data={data}
            selectedMonth={selectedMonth}
            allMonthsSorted={allMonthsSorted}
            activeRecord={activeRecord}
            mom={mom}
            prevYm={prevYm}
            nextYm={nextYm}
            hasPrevPublishedInSchedule={hasPrevPublishedInSchedule}
            hasNextPublishedInSchedule={hasNextPublishedInSchedule}
            publishedAtHuman={publishedAtHuman}
            onSelectMonth={selectMonth}
            onOpenSource={() => setSourceOpen(true)}
            onOpenShare={() => setShareOpen(true)}
          />
          {activeRecord && (
            <CouncilBreakdownCard
              activeRecord={activeRecord}
              onOpenSource={() => setSourceOpen(true)}
            />
          )}
        </div>

        <div className="lg:col-span-7 flex flex-col gap-xl">
          <article className="bg-surface-card border border-rule rounded-xl card-elevation p-lg sm:p-2xl flex flex-col gap-xl">
            <AllocationHistoryChart
              records={data.records}
              allSharingMonths={data.all_sharing_months}
              officialWindowEnd={data.official_window_end_month}
              selectedMonth={selectedMonth}
              selectedRecord={activeRecord}
              onSelectMonth={selectMonth}
              onOpenSource={() => setSourceOpen(true)}
            />

            <div className="flex flex-wrap items-center justify-end gap-sm">
              {publicationPolicy?.filtered_csv && data.records.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    const out = buildFilteredCouncilCsv({
                      place: data,
                      records: data.records,
                      demoNotice,
                    });
                    downloadFilteredCouncilCsv(out);
                    trackEvent("filtered_csv_download", {
                      place_code: data.place_code,
                      publication_mode: publicationPolicy.mode,
                    });
                  }}
                  className="inline-flex items-center justify-center gap-sm min-h-[44px] px-lg rounded bg-surface-container text-primary border border-rule font-label text-label-md hover:bg-mint w-full sm:w-auto"
                >
                  <IconDownload className="w-4 h-4" />
                  <span>Download filtered CSV</span>
                </button>
              )}
              <a
                href={buildHref({
                  name: "compare",
                  a: data.place_code,
                  b: compareWith,
                  month: selectedMonth,
                })}
                onClick={(e) => {
                  e.preventDefault();
                  navigateTo({
                    name: "compare",
                    a: data.place_code,
                    b: compareWith,
                    month: selectedMonth,
                  });
                }}
                className="inline-flex items-center justify-center gap-sm min-h-[44px] px-xl rounded bg-surface-card text-primary border border-rule font-label text-label-md hover:bg-surface-container w-full sm:w-auto"
              >
                <IconCompare className="w-4 h-4" />
                <span>Compare with another council</span>
              </a>
            </div>
          </article>

          {activeRecord && (
            <article className="bg-surface-card border border-rule rounded-xl card-elevation p-lg sm:p-xl flex flex-col sm:flex-row sm:items-center justify-between gap-md">
              <div className="flex flex-col gap-xs min-w-0">
                <span className="font-label text-label-sm uppercase text-slate">
                  Source citation · {versionLabel}
                  {publishedAtHuman ? ` · Published ${publishedAtHuman}` : ""}
                </span>
                <p className="font-body text-body-sm text-on-surface-card break-words">
                  {activeRecord.source.issuing_body} · {activeRecord.source.reference_line}
                </p>
                {activeRecord.national_note && (
                  <p className="font-body text-[12px] text-slate">
                    <strong>National reconciliation note:</strong> {activeRecord.national_note.summary}
                  </p>
                )}
                {activeRecord.limitations && activeRecord.limitations.length > 0 && (
                  <p className="font-body text-[12px] text-slate">
                    <strong>Release limitations:</strong> {activeRecord.limitations.join(" · ")}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setReportCitation(citationText)}
                className="font-label text-label-md text-primary hover:underline shrink-0 self-start sm:self-center min-h-[44px] inline-flex items-center"
              >
                Report a problem
              </button>
            </article>
          )}
        </div>
      </section>

      <SourceDrawer
        open={sourceOpen}
        onClose={() => setSourceOpen(false)}
        onReportProblem={(citation) => {
          setSourceOpen(false);
          setReportCitation(citation);
        }}
        placeCode={data.place_code}
        councilName={data.canonical_council_name}
        jurisdictionName={data.jurisdiction_name}
        record={activeRecord}
        demoNotice={demoNotice}
      />

      <ShareSheet
        open={shareOpen}
        onClose={() => setShareOpen(false)}
        demoNotice={demoNotice}
        heading="Share this figure"
        placeLabel={`${data.canonical_council_name} · ${data.jurisdiction_name}`}
        monthLabel={formatMonthLong(selectedMonth)}
        amountExact={activeRecord ? formatExactNaira(activeRecord.total_net_allocation_ngn, 2) : "Unavailable"}
        versionLabel={versionLabel}
        shareUrl={shareUrl}
        citationText={citationText}
        cardModel={
          activeRecord
            ? buildShareCardModel({
                place: data,
                record: activeRecord,
                comparisonBasis: mom?.available
                  ? `${mom.percentText} (${mom.deltaCompact} vs ${formatMonthLong(prevYm)})`
                  : mom?.reason || "Monthly change unavailable for this period",
                permanentUrl: shareUrl,
                demoNotice,
              })
            : null
        }
      />

      <ReportProblemSheet
        open={reportCitation !== null}
        onClose={() => setReportCitation(null)}
        demoNotice={demoNotice}
        prefilledCitation={reportCitation || citationText}
      />
    </div>
  );
};
