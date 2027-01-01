import React, { useEffect, useMemo, useRef, useState } from "react";
import { CompareCouncilCard } from "../components/compare/CompareCouncilCard";
import { CompareTimelineSection } from "../components/compare/CompareTimelineSection";
import { IconCalendar, IconChevronRight, IconClose, IconShare, IconSwap } from "../components/Icons";
import { PlaceSearch } from "../components/PlaceSearch";
import { ReportProblemSheet } from "../components/ReportProblemSheet";
import { ShareSheet } from "../components/ShareSheet";
import { SourceDrawer } from "../components/SourceDrawer";
import { useDialogFocusTrap } from "../components/useDialogFocusTrap";
import { trackEvent } from "../lib/analytics";
import { buildCompareShareCardModel } from "../lib/compareShareCardPng";
import { loadPlaceHistory } from "../lib/dataLoader";
import { absDecimal, compareDecimal, formatCompactNaira, formatExactNaira, subDecimal } from "../lib/decimal";
import {
  DEFAULT_PERIOD_PRESET,
  resolvePeriodBounds,
  resolvePeriodWindowMonths,
  type PeriodFilterSelection,
  type PeriodPreset,
} from "../lib/periodFilters";
import { buildContinuousMonths, formatMonthLong, formatMonthRange } from "../lib/periods";
import { buildAbsoluteUrl, buildHref, navigateTo } from "../lib/router";
import type { PublicPlaceHistory, SearchIndexEntry } from "../types/publicData";

interface ComparePageProps {
  defaultPair: [string, string] | null;
  codeA?: string;
  codeB?: string;
  month?: string;
  initialPeriod?: PeriodPreset;
  initialFrom?: string;
  initialTo?: string;
  searchEntries: SearchIndexEntry[];
  demoNotice: string | null;
}

export const ComparePage: React.FC<ComparePageProps> = ({
  defaultPair,
  codeA,
  codeB,
  month,
  initialPeriod,
  initialFrom,
  initialTo,
  searchEntries,
  demoNotice,
}) => {
  const pairA = codeA || defaultPair?.[0] || "";
  const pairB = codeB || defaultPair?.[1] || "";

  const [histA, setHistA] = useState<PublicPlaceHistory | null>(null);
  const [histB, setHistB] = useState<PublicPlaceHistory | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<"chart" | "table">("chart");
  const [periodSelection, setPeriodSelection] = useState<PeriodFilterSelection>(() => ({
    preset: initialPeriod || DEFAULT_PERIOD_PRESET,
    customStart: initialPeriod === "custom" ? initialFrom : undefined,
    customEnd: initialPeriod === "custom" ? initialTo : undefined,
  }));
  const [pickerSlot, setPickerSlot] = useState<"a" | "b" | null>(null);
  const [sourceSlot, setSourceSlot] = useState<"a" | "b" | null>(null);
  const [shareOpen, setShareOpen] = useState(false);
  const [reportCitation, setReportCitation] = useState<string | null>(null);
  const pickerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!initialPeriod) return;
    setPeriodSelection({
      preset: initialPeriod,
      customStart: initialPeriod === "custom" ? initialFrom : undefined,
      customEnd: initialPeriod === "custom" ? initialTo : undefined,
    });
  }, [initialPeriod, initialFrom, initialTo]);

  useDialogFocusTrap({
    active: pickerSlot !== null,
    onClose: () => setPickerSlot(null),
    containerRef: pickerRef,
  });

  useEffect(() => {
    if (!pairA || !pairB) return undefined;
    let active = true;
    setLoadError(null);
    Promise.all([loadPlaceHistory(pairA), loadPlaceHistory(pairB)])
      .then(([a, b]) => {
        if (!active) return;
        setHistA(a);
        setHistB(b);
        trackEvent("comparison_view", {
          place_code: a.place_code,
          secondary_place_code: b.place_code,
          sharing_month: month,
        });
      })
      .catch(() => {
        if (active) {
          setHistA(null);
          setHistB(null);
          setLoadError(
            `One or both requested councils (${pairA}, ${pairB}) are not available in the current publication scope.`
          );
        }
      });
    return () => {
      active = false;
    };
  }, [pairA, pairB]);

  const unionMonthsSorted = useMemo(() => {
    if (!histA || !histB) return [];
    return [...new Set([...histA.all_sharing_months, ...histB.all_sharing_months])].sort();
  }, [histA, histB]);

  const publishedTimelineMonths = useMemo(() => {
    if (unionMonthsSorted.length === 0) return [];
    return buildContinuousMonths(unionMonthsSorted[0], unionMonthsSorted[unionMonthsSorted.length - 1]);
  }, [unionMonthsSorted]);

  const latestUnionMonth = histA?.official_window_end_month || histB?.official_window_end_month || unionMonthsSorted[unionMonthsSorted.length - 1] || "";
  const periodBounds = useMemo(
    () => resolvePeriodBounds(latestUnionMonth, unionMonthsSorted),
    [latestUnionMonth, unionMonthsSorted]
  );

  const timelineMonths = useMemo(
    () =>
      latestUnionMonth
        ? resolvePeriodWindowMonths(latestUnionMonth, periodSelection, {
            minMonth: periodBounds.minMonth,
            maxMonth: periodBounds.maxMonth,
          })
        : [],
    [latestUnionMonth, periodSelection, periodBounds.minMonth, periodBounds.maxMonth]
  );

  const overlappingMonths = useMemo(() => {
    if (!histA || !histB) return [];
    const setA = new Set(histA.records.map((r) => r.sharing_month));
    return histB.records.map((r) => r.sharing_month).filter((m) => setA.has(m)).sort();
  }, [histA, histB]);

  const selectedMonth =
    month && publishedTimelineMonths.includes(month)
      ? month
      : overlappingMonths.length > 0
      ? overlappingMonths[overlappingMonths.length - 1]
      : publishedTimelineMonths[publishedTimelineMonths.length - 1] || "";

  const councilEntriesOnly = useMemo(
    () => searchEntries.filter((e) => e.kind === "council"),
    [searchEntries]
  );

  if (loadError) {
    return (
      <div role="alert" className="bg-surface-card border border-rule rounded-xl p-2xl flex flex-col gap-md max-w-xl">
        <span className="font-label text-label-sm uppercase text-primary">Comparison unavailable</span>
        <h1 className="font-headline text-headline-md text-on-surface">Council outside current publication scope</h1>
        <p className="font-body text-body-md text-slate">{loadError}</p>
        <div className="flex flex-wrap gap-sm">
          {defaultPair && (
            <a
              href={buildHref({ name: "compare", a: defaultPair[0], b: defaultPair[1] })}
              onClick={(e) => {
                e.preventDefault();
                navigateTo({ name: "compare", a: defaultPair[0], b: defaultPair[1] });
              }}
              className="inline-flex items-center gap-xs min-h-[44px] px-lg rounded bg-primary text-on-primary font-label text-label-md"
            >
              Compare available councils
            </a>
          )}
          <a
            href={buildHref({ name: "places" })}
            onClick={(e) => {
              e.preventDefault();
              navigateTo({ name: "places" });
            }}
            className="inline-flex items-center gap-xs min-h-[44px] px-lg rounded bg-surface-container border border-rule text-primary font-label text-label-md"
          >
            Browse available places
          </a>
        </div>
      </div>
    );
  }

  if (!histA || !histB) {
    return (
      <div className="flex flex-col gap-lg" role="status" aria-label="Loading comparison">
        <div className="h-10 w-64 rounded bg-surface-container animate-pulse" />
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-lg">
          <div className="h-48 rounded-xl bg-surface-container animate-pulse" />
          <div className="h-48 rounded-xl bg-surface-container animate-pulse" />
        </div>
      </div>
    );
  }

  const recA = histA.records.find((r) => r.sharing_month === selectedMonth) || null;
  const recB = histB.records.find((r) => r.sharing_month === selectedMonth) || null;
  const hasNoOverlap = overlappingMonths.length === 0;

  let differenceCard: { heading: string; body: string; suppressed: boolean } = {
    heading: "No overlapping sharing months",
    body: `${histA.canonical_council_name} (${histA.jurisdiction_name}) and ${histB.canonical_council_name} (${histB.jurisdiction_name}) share no common published month in this dataset, so a side-by-side difference is suppressed.`,
    suppressed: true,
  };

  if (!hasNoOverlap && (!recA || !recB)) {
    const missingName = !recA ? histA.canonical_council_name : histB.canonical_council_name;
    differenceCard = {
      heading: `Pair difference unavailable for ${formatMonthLong(selectedMonth)}`,
      body: `${missingName} has no published figure for ${formatMonthLong(selectedMonth)}, so the monetary difference is suppressed.`,
      suppressed: true,
    };
  } else if (recA && recB) {
    const cmp = compareDecimal(recA.total_net_allocation_ngn, recB.total_net_allocation_ngn);
    const absDiff = absDecimal(subDecimal(recA.total_net_allocation_ngn, recB.total_net_allocation_ngn));
    if (cmp === 0) {
      differenceCard = {
        heading: `Equal net allocations in ${formatMonthLong(selectedMonth)}`,
        body: `Both ${histA.canonical_council_name} and ${histB.canonical_council_name} list ${formatExactNaira(recA.total_net_allocation_ngn, 2)}. Allocations reflect published schedules and do not rank council performance.`,
        suppressed: false,
      };
    } else {
      const higher = cmp > 0 ? histA : histB;
      const lower = cmp > 0 ? histB : histA;
      differenceCard = {
        heading: `${formatCompactNaira(absDiff)} difference in ${formatMonthLong(selectedMonth)}`,
        body: `${higher.canonical_council_name}’s published ${formatMonthLong(selectedMonth)} net allocation is ${formatExactNaira(absDiff, 2)} higher than ${lower.canonical_council_name}’s. Allocations reflect published schedules and do not rank council performance.`,
        suppressed: false,
      };
    }
  }

  let maxRefNgn = 1_000_000_000n;
  for (const r of [...histA.records, ...histB.records]) {
    const intPart = r.total_net_allocation_ngn.split(".")[0].replace("-", "");
    const v = BigInt(intPart || "0");
    if (v > maxRefNgn) {
      const step = 250_000_000n;
      maxRefNgn = ((v + step - 1n) / step) * step;
    }
  }
  const maxRefStr = maxRefNgn.toString();
  const halfRefStr = (maxRefNgn / 2n).toString();

  const buildCurrentRoute = (
    nextA: string,
    nextB: string,
    nextMonth?: string,
    nextPeriod: PeriodFilterSelection = periodSelection
  ) => ({
    name: "compare" as const,
    a: nextA,
    b: nextB,
    month: nextMonth || selectedMonth,
    period: nextPeriod.preset !== DEFAULT_PERIOD_PRESET ? nextPeriod.preset : undefined,
    from: nextPeriod.preset === "custom" ? nextPeriod.customStart : undefined,
    to: nextPeriod.preset === "custom" ? nextPeriod.customEnd : undefined,
  });

  const updateRoute = (nextA: string, nextB: string, nextMonth?: string) => {
    navigateTo(buildCurrentRoute(nextA, nextB, nextMonth), { replace: false });
  };

  const handlePeriodChange = (next: PeriodFilterSelection) => {
    setPeriodSelection(next);
    navigateTo(buildCurrentRoute(pairA, pairB, selectedMonth, next), { replace: true });
  };

  const shareUrl = buildAbsoluteUrl(buildCurrentRoute(pairA, pairB, selectedMonth, periodSelection));
  const compareCardModel = buildCompareShareCardModel({
    histA,
    histB,
    timelineMonths,
    periodSelection,
    selectedMonth,
    permanentUrl: shareUrl,
    demoNotice,
  });

  const shareCitation = [
    demoNotice ? `[${demoNotice}] ` : "",
    `Comparison (${compareCardModel.periodPresetLabel}: ${formatMonthRange(timelineMonths)}): `,
    `${histA.canonical_council_name} (${histA.jurisdiction_name}) cumulative ${compareCardModel.cumulativeExactA} `,
    `(${compareCardModel.verifiedMonthsA}/${compareCardModel.windowMonthCount} verified months) vs `,
    `${histB.canonical_council_name} (${histB.jurisdiction_name}) cumulative ${compareCardModel.cumulativeExactB} `,
    `(${compareCardModel.verifiedMonthsB}/${compareCardModel.windowMonthCount} verified months). `,
    `Focus month ${formatMonthLong(selectedMonth)}: ${compareCardModel.selectedAmountA} vs ${compareCardModel.selectedAmountB}. `,
    `Nominal NGN. URL: ${shareUrl}`,
  ].join("");

  return (
    <div className="flex flex-col gap-xl lg:gap-2xl">
      <section className="flex flex-col gap-md">
        <nav aria-label="Breadcrumb">
          <ol className="flex flex-wrap items-center gap-xs sm:gap-sm text-primary">
            <li className="inline-flex items-center gap-xs">
              <a
                href={buildHref({ name: "place", placeCode: histA.place_code, month: selectedMonth })}
                onClick={(e) => {
                  e.preventDefault();
                  navigateTo({ name: "place", placeCode: histA.place_code, month: selectedMonth });
                }}
                className="font-label text-label-md text-primary hover:underline"
              >
                {histA.canonical_council_name}
              </a>
              <IconChevronRight className="w-4 h-4 text-slate" />
            </li>
            <li aria-current="page">
              <span className="font-label text-label-md text-on-surface">Compare councils</span>
            </li>
          </ol>
        </nav>

        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-lg">
          <div className="flex flex-col gap-xs">
            <h1 className="font-headline text-headline-lg-mobile sm:text-headline-lg text-on-surface">
              Compare two councils
            </h1>
            <p className="font-body text-body-md sm:text-body-lg text-slate">
              Side-by-side published allocations for the same sharing month and multi-year window.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-sm">
            <label className="relative inline-flex items-center bg-surface-card border border-rule rounded px-md min-h-[44px]">
              <IconCalendar className="w-4 h-4 text-primary mr-sm shrink-0" />
              <span className="sr-only">Shared month</span>
              <select
                value={selectedMonth}
                onChange={(e) => updateRoute(pairA, pairB, e.target.value)}
                className="bg-transparent border-0 font-label text-label-md text-on-surface pr-sm focus:outline-none"
              >
                {[...publishedTimelineMonths].reverse().map((ym) => (
                  <option key={ym} value={ym}>
                    {formatMonthLong(ym)}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              onClick={() => setShareOpen(true)}
              className="inline-flex items-center justify-center gap-sm min-h-[44px] px-xl rounded bg-primary text-on-primary font-label text-label-md hover:opacity-95"
            >
              <IconShare className="w-4 h-4" />
              <span>Share comparison</span>
            </button>
          </div>
        </div>
      </section>

      <section aria-label="Selected councils" className="grid grid-cols-1 lg:grid-cols-11 gap-md lg:gap-lg items-stretch">
        <CompareCouncilCard
          hist={histA}
          rec={recA}
          selectedMonth={selectedMonth}
          swatchClass="bg-primary"
          onChangeCouncil={() => setPickerSlot("a")}
          onOpenSource={() => setSourceSlot("a")}
        />
        <div className="lg:col-span-1 flex items-center justify-center">
          <button
            type="button"
            aria-label="Swap councils"
            onClick={() => updateRoute(pairB, pairA, selectedMonth)}
            className="w-[48px] h-[48px] rounded-full bg-surface-card border border-rule text-primary card-elevation inline-flex items-center justify-center hover:bg-mint"
          >
            <IconSwap className="w-5 h-5" />
          </button>
        </div>
        <CompareCouncilCard
          hist={histB}
          rec={recB}
          selectedMonth={selectedMonth}
          swatchClass="pattern-hatched"
          onChangeCouncil={() => setPickerSlot("b")}
          onOpenSource={() => setSourceSlot("b")}
        />
      </section>

      <section
        aria-live="polite"
        className={`border border-rule rounded-xl p-lg sm:p-xl flex flex-col gap-xs ${
          differenceCard.suppressed ? "bg-demo-surface/70 text-on-demo-surface" : "bg-surface-card text-on-surface"
        }`}
      >
        <span className="font-label text-label-sm uppercase">
          {differenceCard.suppressed ? "Comparison notice" : "Monetary difference · Nominal NGN"}
        </span>
        <h2 className="font-title text-title-lg">{differenceCard.heading}</h2>
        <p className={`font-body text-body-sm ${differenceCard.suppressed ? "" : "text-slate"}`}>
          {differenceCard.body}
        </p>
      </section>

      <CompareTimelineSection
        histA={histA}
        histB={histB}
        timelineMonths={timelineMonths}
        selectedMonth={selectedMonth}
        viewMode={viewMode}
        onViewModeChange={setViewMode}
        periodSelection={periodSelection}
        onPeriodChange={handlePeriodChange}
        selectableMonthsDesc={periodBounds.selectableMonthsDesc}
        maxRefStr={maxRefStr}
        halfRefStr={halfRefStr}
        onSelectMonth={(ym) => updateRoute(pairA, pairB, ym)}
      />

      {pickerSlot && (
        <div
          className="fixed inset-0 z-50 bg-on-surface/40 flex items-center justify-center p-page-mobile"
          role="dialog"
          aria-modal="true"
          aria-label="Choose a council to compare"
          onClick={(e) => {
            if (e.target === e.currentTarget) setPickerSlot(null);
          }}
        >
          <div ref={pickerRef} className="w-full max-w-lg bg-surface-card border border-rule rounded-xl p-lg sm:p-xl flex flex-col gap-md">
            <div className="flex items-center justify-between gap-sm">
              <h2 className="font-title text-title-lg text-on-surface">
                Choose council {pickerSlot === "a" ? "A" : "B"}
              </h2>
              <button
                type="button"
                aria-label="Close picker"
                onClick={() => setPickerSlot(null)}
                className="w-[44px] h-[44px] inline-flex items-center justify-center rounded hover:bg-surface-container"
              >
                <IconClose className="w-5 h-5" />
              </button>
            </div>
            <PlaceSearch
              entries={councilEntriesOnly}
              placeholder="Search for a council (e.g. Brass, Ekeremor, Yenagoa)"
              submitLabel="Select"
              autoFocus
              alwaysShowResults
              idPrefix="compare-picker"
              onSelectEntry={(entry) => {
                setPickerSlot(null);
                if (pickerSlot === "a") updateRoute(entry.id, pairB);
                else updateRoute(pairA, entry.id);
              }}
            />
          </div>
        </div>
      )}

      <SourceDrawer
        open={sourceSlot !== null}
        onClose={() => setSourceSlot(null)}
        onReportProblem={(c) => {
          setSourceSlot(null);
          setReportCitation(c);
        }}
        placeCode={sourceSlot === "b" ? histB.place_code : histA.place_code}
        councilName={sourceSlot === "b" ? histB.canonical_council_name : histA.canonical_council_name}
        jurisdictionName={sourceSlot === "b" ? histB.jurisdiction_name : histA.jurisdiction_name}
        record={sourceSlot === "b" ? recB : recA}
        demoNotice={demoNotice}
      />

      <ShareSheet
        open={shareOpen}
        onClose={() => setShareOpen(false)}
        demoNotice={demoNotice}
        heading="Share this comparison"
        placeLabel={`${histA.canonical_council_name} vs ${histB.canonical_council_name}`}
        monthLabel={`${compareCardModel.periodPresetLabel} · ${compareCardModel.periodRangeLabel}`}
        amountExact={differenceCard.suppressed ? "Difference suppressed" : differenceCard.heading}
        versionLabel={`v${recA?.release_version || 1} / v${recB?.release_version || 1}`}
        shareUrl={shareUrl}
        citationText={shareCitation}
        compareCardModel={compareCardModel}
      />

      <ReportProblemSheet
        open={reportCitation !== null}
        onClose={() => setReportCitation(null)}
        demoNotice={demoNotice}
        prefilledCitation={reportCitation || shareCitation}
      />
    </div>
  );
};
