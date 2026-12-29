import React, { useEffect, useState } from "react";
import { AllocationHistoryChart } from "../components/AllocationHistoryChart";
import {
  IconArrowLeft,
  IconArrowRight,
  IconCalendar,
  IconChevronRight,
  IconCompare,
  IconDocument,
  IconDownload,
  IconShare,
  IconTrendDown,
  IconTrendUp,
} from "../components/Icons";
import { ReportProblemSheet } from "../components/ReportProblemSheet";
import { ShareSheet } from "../components/ShareSheet";
import { SourceDrawer } from "../components/SourceDrawer";
import { trackEvent } from "../lib/analytics";
import { loadPlaceHistory } from "../lib/dataLoader";
import {
  componentStatus,
  computeMonthOverMonth,
  formatCompactNaira,
  formatExactNaira,
  toChartHeightRatio,
} from "../lib/decimal";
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
  // A requested month or version that does not exist is NEVER silently replaced with the latest release.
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
    const latestRelease = data.records.find((r) => r.sharing_month === data.latest_sharing_month) || null;
    return (
      <div className="flex flex-col gap-xl max-w-2xl">
        <h1 className="font-headline text-headline-lg-mobile sm:text-headline-lg text-on-surface">
          {data.canonical_council_name}
        </h1>
        <div role="alert" className="bg-demo-surface text-on-demo-surface border border-rule rounded-xl p-lg flex flex-col gap-md">
          <p className="font-label text-label-md">Requested release unavailable</p>
          <p className="font-body text-body-md">{selectionProblem} No figure is shown in its place.</p>
          {monthKnown && releasesForMonth.length > 0 && (
            <div className="flex flex-col gap-xs">
              <span className="font-label text-label-sm">Available releases for {formatMonthLong(selectedMonth)}</span>
              <ul className="flex flex-wrap gap-sm">
                {releasesForMonth.map((r) => (
                  <li key={r.release_version}>
                    <a
                      href={buildHref({ name: "place", placeCode: data.place_code, month: selectedMonth, version: r.release_version })}
                      onClick={(e) => {
                        e.preventDefault();
                        navigateTo({ name: "place", placeCode: data.place_code, month: selectedMonth, version: r.release_version });
                      }}
                      className="inline-flex items-center min-h-[44px] px-md rounded bg-surface-card text-primary border border-rule font-label text-label-sm hover:bg-mint"
                    >
                      Version {r.release_version}
                      {r.is_current_version ? " · Current" : " · Earlier"}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div className="flex flex-wrap gap-sm">
            {latestRelease && (
              <a
                href={buildHref({ name: "place", placeCode: data.place_code })}
                onClick={(e) => {
                  e.preventDefault();
                  navigateTo({ name: "place", placeCode: data.place_code });
                }}
                className="inline-flex items-center min-h-[44px] px-md rounded bg-primary text-on-primary font-label text-label-sm"
              >
                View latest release ({formatMonthLong(latestRelease.sharing_month)}, v{latestRelease.release_version})
              </a>
            )}
          </div>
          {!monthKnown && (
            <div className="flex flex-col gap-xs">
              <span className="font-label text-label-sm">Choose a published sharing month</span>
              <ul className="flex flex-wrap gap-sm">
                {[...allMonthsSorted].reverse().map((ym) => (
                  <li key={ym}>
                    <a
                      href={buildHref({ name: "place", placeCode: data.place_code, month: ym })}
                      onClick={(e) => {
                        e.preventDefault();
                        navigateTo({ name: "place", placeCode: data.place_code, month: ym });
                      }}
                      className="inline-flex items-center min-h-[44px] px-md rounded bg-surface-card text-primary border border-rule font-label text-label-sm hover:bg-mint"
                    >
                      {formatMonthLong(ym)}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>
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
    // Re-selecting the month already shown keeps its pinned release (e.g. "See source" in the same row).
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

  const breakdownItems: Array<{ label: string; raw: string | null; dotClass: string }> = activeRecord
    ? [
        { label: "Net statutory allocation", raw: activeRecord.components.net_statutory_ngn, dotClass: "bg-primary" },
        { label: "VAT", raw: activeRecord.components.vat_ngn, dotClass: "bg-chart-muted" },
        { label: "Augmentation", raw: activeRecord.components.augmentation_ngn, dotClass: "bg-sun" },
        {
          label: "Net ecology",
          raw: activeRecord.components.net_ecology_ngn,
          dotClass: "bg-surface-container border border-rule",
        },
      ]
    : [];

  const dedStatus = activeRecord ? componentStatus(activeRecord.components.signed_deduction_ngn) : null;

  return (
    <div className="flex flex-col gap-xl lg:gap-2xl">
      {/* Breadcrumb & Header */}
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

      {/* Pinned older version warning */}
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

      {/* Main 2-column grid */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-xl lg:gap-2xl items-start">
        {/* Left: Amount Card + Component Breakdown */}
        <div className="lg:col-span-5 flex flex-col gap-xl">
          <article className="bg-surface-card border border-rule rounded-xl card-elevation overflow-hidden">
            <div className="bg-surface-container/70 border-b border-rule px-lg sm:px-2xl py-md flex items-center justify-between gap-sm">
              <span className="font-label text-label-sm uppercase text-primary">Net allocation · Nominal NGN</span>
              <div className="lg:hidden">
                <label className="relative inline-flex items-center bg-surface-card border border-rule rounded px-sm min-h-[36px]">
                  <IconCalendar className="w-3.5 h-3.5 text-primary mr-xs shrink-0" />
                  <span className="sr-only">Sharing month</span>
                  <select
                    value={selectedMonth}
                    onChange={(e) => selectMonth(e.target.value)}
                    className="bg-transparent border-0 font-label text-label-sm text-on-surface focus:outline-none"
                  >
                    {[...allMonthsSorted].reverse().map((ym) => (
                      <option key={ym} value={ym}>
                        {formatMonthLong(ym)}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <span className="hidden lg:inline font-body text-body-sm text-slate">
                {formatMonthLong(selectedMonth)} schedule
              </span>
            </div>

            <div className="p-lg sm:p-2xl flex flex-col gap-lg">
              {activeRecord ? (
                <>
                  <div className="flex flex-col gap-xs">
                    <p className="font-amount text-amount-lg-mobile sm:text-amount-lg text-on-surface-card tabular-nums">
                      {formatCompactNaira(activeRecord.total_net_allocation_ngn)}
                    </p>
                    <p className="font-body text-body-md text-slate tabular-nums select-text">
                      {formatExactNaira(activeRecord.total_net_allocation_ngn, 2)}
                    </p>
                  </div>

                  {mom?.available ? (
                    <div className="flex flex-wrap items-center gap-sm">
                      <span className="inline-flex items-center gap-xs px-md py-xs rounded-full bg-mint text-on-mint font-label text-label-sm tabular-nums">
                        {mom.direction === "down" ? (
                          <IconTrendDown className="w-4 h-4" />
                        ) : (
                          <IconTrendUp className="w-4 h-4" />
                        )}
                        <span>{mom.percentText}</span>
                      </span>
                      <span className="font-body text-body-sm text-slate tabular-nums">
                        {mom.deltaCompact} {mom.direction === "down" ? "less" : "more"} than {formatMonthLong(prevYm)}
                      </span>
                    </div>
                  ) : (
                    <p className="font-body text-body-sm text-on-demo-surface bg-demo-surface/60 border border-rule rounded-lg px-md py-sm">
                      {mom?.reason}
                    </p>
                  )}

                  {activeRecord.correction && (
                    <p className="font-body text-body-sm text-slate bg-surface-container border border-rule rounded-lg px-md py-sm">
                      <strong className="text-on-surface">Version {activeRecord.release_version}:</strong> Revised
                      {activeRecord.correction.changed_at ? ` ${formatIsoDateHuman(activeRecord.correction.changed_at)}` : ""}
                      {activeRecord.correction.effect_on_total_ngn
                        ? ` (${activeRecord.correction.effect_on_total_ngn.startsWith("-") ? "" : "+"}${formatCompactNaira(activeRecord.correction.effect_on_total_ngn)})`
                        : ""}
                      .{" "}
                      <button
                        type="button"
                        onClick={() => setSourceOpen(true)}
                        className="text-primary font-label hover:underline"
                      >
                        See details
                      </button>
                    </p>
                  )}

                  <hr className="border-rule" />
                  <div className="flex flex-col gap-xs">
                    <p className="font-body text-body-sm text-slate">
                      {formatMonthLong(activeRecord.revenue_month)} revenue · Shared in{" "}
                      {formatMonthLong(activeRecord.sharing_month)}
                      {publishedAtHuman ? ` · Published ${publishedAtHuman}` : ""}
                    </p>
                    <p className="font-body text-body-sm text-on-surface-card">
                      An allocation alone cannot establish spending, receipt in a bank account, or project delivery.
                    </p>
                  </div>

                  {/* Mobile above-the-fold primary actions */}
                  <div className="grid grid-cols-2 gap-sm lg:hidden">
                    <button
                      type="button"
                      onClick={() => setSourceOpen(true)}
                      className="inline-flex items-center justify-center gap-xs min-h-[44px] px-md rounded bg-primary text-on-primary font-label text-label-md"
                    >
                      <IconDocument className="w-4 h-4" />
                      <span>See source</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setShareOpen(true)}
                      className="inline-flex items-center justify-center gap-xs min-h-[44px] px-md rounded bg-surface-container text-primary border border-rule font-label text-label-md"
                    >
                      <IconShare className="w-4 h-4" />
                      <span>Share</span>
                    </button>
                  </div>
                </>
              ) : (
                <div className="flex flex-col gap-md">
                  <span className="inline-flex items-center gap-xs px-md py-xs rounded-full bg-demo-surface text-on-demo-surface font-label text-label-sm self-start">
                    <span className="w-2 h-2 rounded-full bg-sun inline-block shrink-0" aria-hidden="true" />
                    <span>No published figure for this month</span>
                  </span>
                  <p className="font-body text-body-md text-slate">
                    {data.canonical_council_name} has no published allocation for {formatMonthLong(selectedMonth)}. Missing figures are never replaced with zero.
                  </p>
                  <div className="flex flex-wrap gap-sm">
                    {hasPrevPublishedInSchedule && (
                      <button
                        type="button"
                        onClick={() => selectMonth(prevYm)}
                        className="inline-flex items-center gap-xs min-h-[44px] px-md rounded bg-surface-container text-primary border border-rule font-label text-label-sm hover:bg-mint"
                      >
                        <IconArrowLeft className="w-4 h-4" />
                        <span>View {formatMonthLong(prevYm)}</span>
                      </button>
                    )}
                    {hasNextPublishedInSchedule && (
                      <button
                        type="button"
                        onClick={() => selectMonth(nextYm)}
                        className="inline-flex items-center gap-xs min-h-[44px] px-md rounded bg-surface-container text-primary border border-rule font-label text-label-sm hover:bg-mint"
                      >
                        <span>View {formatMonthLong(nextYm)}</span>
                        <IconArrowRight className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          </article>

          {/* Breakdown Card */}
          {activeRecord && (
            <article className="bg-surface-card border border-rule rounded-xl card-elevation p-lg sm:p-2xl flex flex-col gap-lg">
              <h2 className="font-title text-title-lg text-on-surface-card">What makes up this amount?</h2>

              {/* Proportional segment bar using positive components only */}
              <div className="w-full h-sm flex gap-xs rounded-sm overflow-hidden bg-surface-container" aria-hidden="true">
                {breakdownItems.map((item) => {
                  const st = componentStatus(item.raw);
                  if (st.kind !== "positive") return null;
                  const pct = Math.max(2, toChartHeightRatio(item.raw, activeRecord.total_net_allocation_ngn));
                  return <div key={item.label} style={{ width: `${pct}%` }} className={`h-full ${item.dotClass} rounded-sm`} />;
                })}
              </div>

              <div className="flex flex-col divide-y divide-rule">
                {breakdownItems.map((item) => {
                  const st = componentStatus(item.raw);
                  return (
                    <div key={item.label} className="py-md flex items-center justify-between gap-md">
                      <div className="flex items-center gap-sm min-w-0">
                        <span className={`w-3 h-3 rounded-sm shrink-0 ${item.dotClass}`} aria-hidden="true" />
                        <span className="font-body text-body-md text-on-surface-card">{item.label}</span>
                      </div>
                      {st.kind === "unavailable" ? (
                        <div className="flex items-center gap-xs shrink-0">
                          <span className="font-label text-label-md text-slate">—</span>
                          <span className="px-sm py-xs rounded-full bg-surface-container border border-rule font-label text-label-sm text-slate">
                            Unavailable
                          </span>
                        </div>
                      ) : (
                        <span
                          className={`font-label text-label-md tabular-nums shrink-0 ${
                            st.kind === "negative" ? "text-error" : "text-on-surface-card"
                          }`}
                        >
                          {st.compact}
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>

              {dedStatus && (
                <p
                  className={`font-body text-body-sm ${
                    dedStatus.kind === "negative" ? "text-error font-label" : "text-slate"
                  }`}
                >
                  {dedStatus.kind === "unavailable"
                    ? "Signed deductions: Unavailable."
                    : dedStatus.kind === "zero"
                    ? "Signed deductions were ₦0."
                    : `Signed deductions applied: ${dedStatus.exact} (${dedStatus.compact}).`}
                </p>
              )}

              <button
                type="button"
                onClick={() => setSourceOpen(true)}
                className="inline-flex items-center gap-xs font-label text-label-md text-primary hover:underline self-start min-h-[44px]"
              >
                <span>See all source values</span>
                <IconArrowRight className="w-4 h-4" />
              </button>
            </article>
          )}
        </div>

        {/* Right: History Chart/Table + Citation Card */}
        <div className="lg:col-span-7 flex flex-col gap-xl">
          <article className="bg-surface-card border border-rule rounded-xl card-elevation p-lg sm:p-2xl flex flex-col gap-xl">
            <AllocationHistoryChart
              records={data.records}
              allSharingMonths={data.all_sharing_months}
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
