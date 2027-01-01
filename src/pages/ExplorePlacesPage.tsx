import React, { useMemo, useState } from "react";
import { IconArrowRight, IconCalendar } from "../components/Icons";
import { PeriodFilterBar } from "../components/PeriodFilterBar";
import { PlaceSearch } from "../components/PlaceSearch";
import { computeMonthOverMonth, formatCompactNaira, formatExactNaira } from "../lib/decimal";
import {
  DEFAULT_PERIOD_PRESET,
  NOMINAL_NGN_LABEL,
  resolvePeriodBounds,
  resolvePeriodWindowMonths,
  summarizeJurisdictionPeriod,
  type PeriodFilterSelection,
} from "../lib/periodFilters";
import { formatMonthLong, previousCalendarMonth } from "../lib/periods";
import { buildHref, navigateTo } from "../lib/router";
import type { PublicJurisdictionsPayload, SearchIndexEntry } from "../types/publicData";

interface ExplorePlacesPageProps {
  data: PublicJurisdictionsPayload;
  searchEntries: SearchIndexEntry[];
  activeSlug?: string;
  initialMonth?: string;
  initialQuery?: string;
}

export const ExplorePlacesPage: React.FC<ExplorePlacesPageProps> = ({
  data,
  searchEntries,
  activeSlug,
  initialMonth,
  initialQuery = "",
}) => {
  const isPilotSubset = data.publication_scope?.scope_kind === "pilot_subset";
  const isRequestedOutOfScope = Boolean(
    activeSlug && !data.jurisdictions.some((j) => j.slug === activeSlug)
  );

  const defaultSlug = useMemo(() => {
    if (activeSlug && data.jurisdictions.some((j) => j.slug === activeSlug)) return activeSlug;
    return data.jurisdictions.find((j) => j.councils.some((c) => c.has_published_data))?.slug || data.jurisdictions[0]?.slug || "bayelsa";
  }, [activeSlug, data.jurisdictions]);

  const [selectedSlug, setSelectedSlug] = useState(defaultSlug);
  const [selectedMonth, setSelectedMonth] = useState(
    initialMonth && data.available_months.includes(initialMonth)
      ? initialMonth
      : data.latest_sharing_month || data.available_months[data.available_months.length - 1] || ""
  );
  const [periodSelection, setPeriodSelection] = useState<PeriodFilterSelection>({
    preset: DEFAULT_PERIOD_PRESET,
  });
  const [filterMode, setFilterMode] = useState<"all" | "with_data">("all");

  // Keep local state in sync when route params change
  React.useEffect(() => {
    if (activeSlug && data.jurisdictions.some((j) => j.slug === activeSlug)) {
      setSelectedSlug(activeSlug);
    }
  }, [activeSlug, data.jurisdictions]);

  React.useEffect(() => {
    if (initialMonth && data.available_months.includes(initialMonth)) {
      setSelectedMonth(initialMonth);
    }
  }, [initialMonth, data.available_months]);

  const latestMonth = data.publication_scope?.latest_confirmed_official_sharing_month || data.latest_sharing_month || data.available_months[data.available_months.length - 1] || "";
  const periodBounds = useMemo(
    () => resolvePeriodBounds(latestMonth, data.available_months, data.publication_scope?.window_start_month),
    [latestMonth, data.available_months, data.publication_scope?.window_start_month]
  );
  const periodWindowMonths = useMemo(
    () =>
      resolvePeriodWindowMonths(latestMonth, periodSelection, {
        minMonth: periodBounds.minMonth,
        maxMonth: periodBounds.maxMonth,
      }),
    [latestMonth, periodSelection, periodBounds.minMonth, periodBounds.maxMonth]
  );

  if (isRequestedOutOfScope) {
    return (
      <div role="alert" className="bg-surface-card border border-rule rounded-xl p-2xl flex flex-col gap-md max-w-xl">
        <span className="font-label text-label-sm uppercase text-primary">Publication scope</span>
        <h1 className="font-headline text-headline-md text-on-surface">Jurisdiction outside current publication scope</h1>
        <p className="font-body text-body-md text-slate">
          No published council records are included for &ldquo;{activeSlug}&rdquo; in this{" "}
          {isPilotSubset ? `${data.publication_scope?.label || "pilot"} release` : "dataset"}. Out-of-scope records are
          never exposed or fabricated.
        </p>
        <div className="flex flex-wrap gap-sm">
          {data.jurisdictions.slice(0, 4).map((jur) => (
            <a
              key={jur.slug}
              href={buildHref({ name: "jurisdiction", slug: jur.slug })}
              onClick={(e) => {
                e.preventDefault();
                navigateTo({ name: "jurisdiction", slug: jur.slug });
              }}
              className="inline-flex items-center gap-xs min-h-[44px] px-lg rounded bg-primary text-on-primary font-label text-label-md"
            >
              Browse {jur.name}
            </a>
          ))}
        </div>
      </div>
    );
  }

  const activeJurisdiction =
    data.jurisdictions.find((j) => j.slug === selectedSlug) || data.jurisdictions[0];
  const subtotal = activeJurisdiction.subtotals_by_month[selectedMonth] || null;
  const periodOverview = summarizeJurisdictionPeriod(
    periodWindowMonths,
    activeJurisdiction.expected_council_count,
    activeJurisdiction.councils
  );
  const visibleJurisdictions =
    filterMode === "with_data"
      ? data.jurisdictions.filter((j) => j.councils.some((c) => c.has_published_data))
      : data.jurisdictions;
  const monthsDesc = [...data.available_months].reverse();

  const selectJurisdiction = (slug: string) => {
    setSelectedSlug(slug);
    navigateTo({ name: "jurisdiction", slug, month: selectedMonth || undefined });
  };

  return (
    <div className="flex flex-col gap-2xl">
      <section className="flex flex-col gap-lg">
        <div className="flex flex-col gap-xs max-w-prose">
          <span className="font-label text-label-sm uppercase text-primary">
            {isPilotSubset ? `${data.publication_scope?.label || "Pilot"} · Overview` : "Place search & directory"}
          </span>
          <h1 className="font-headline text-headline-lg-mobile sm:text-headline-lg text-on-surface">
            {isPilotSubset ? `${activeJurisdiction.name} State overview` : "Explore places"}
          </h1>
          <p className="font-body text-body-md sm:text-body-lg text-slate">
            {isPilotSubset ? (
              <>
                Approved 10-year public pilot covering {data.jurisdictions.map((j) => j.name).join(", ")} (
                {data.total_expected_councils} local government areas across a rolling{" "}
                {data.publication_scope?.rolling_months || data.publication_scope?.expected_months || 120}-month window;{" "}
                <strong>
                  {data.publication_scope?.observed_observations ?? 0} of{" "}
                  {data.publication_scope?.expected_observations ?? 960}
                </strong>{" "}
                LGA-month records verified). Monetary figures are shown in nominal naira.
              </>
            ) : (
              <>
                Browse Nigeria’s 36 states and FCT Abuja (target: {data.total_expected_councils} councils, including the 6 FCT area councils).
                {data.is_demo ? " Only a labelled demo subset is populated in this preview." : ""}
              </>
            )}
          </p>
        </div>

        <div className="max-w-2xl">
          <PlaceSearch
            entries={searchEntries}
            initialQuery={initialQuery}
            idPrefix="explore-search"
            alwaysShowResults={Boolean(initialQuery)}
          />
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-xl items-start">
        {/* Active Jurisdiction Council Directory */}
        <section
          aria-labelledby="jurisdiction-heading"
          className="lg:col-span-8 lg:order-2 flex flex-col gap-md"
        >
          <div className="bg-surface-card border border-rule rounded-xl card-elevation overflow-hidden">
            <div className="p-lg sm:p-2xl border-b border-rule flex flex-col gap-md">
              <div className="flex flex-wrap items-start justify-between gap-md">
                <div className="flex flex-col gap-xs">
                  <div className="flex flex-wrap items-center gap-sm">
                    <h2
                      id="jurisdiction-heading"
                      className="font-headline text-headline-md text-on-surface"
                    >
                      {activeJurisdiction.jurisdiction_type === "fct"
                        ? "Area councils in FCT Abuja"
                        : `Local councils in ${activeJurisdiction.name}`}
                    </h2>
                    {activeJurisdiction.jurisdiction_type === "fct" && (
                      <span className="px-sm py-xs rounded-full bg-surface-container border border-rule font-label text-label-sm text-primary">
                        FCT · 6 area councils
                      </span>
                    )}
                  </div>
                  <p className="font-body text-body-sm text-slate">
                    {data.is_demo
                      ? "Only example records are shown. Unlisted councils are not fabricated."
                      : `Showing certified roster entries for ${activeJurisdiction.name}. ${NOMINAL_NGN_LABEL}.`}
                  </p>
                </div>

                {monthsDesc.length > 0 && (
                  <label className="relative inline-flex items-center bg-surface-card border border-rule rounded px-md min-h-[44px]">
                    <IconCalendar className="w-4 h-4 text-primary mr-sm shrink-0" />
                    <span className="sr-only">Sharing month</span>
                    <select
                      value={selectedMonth}
                      onChange={(e) => {
                        const next = e.target.value;
                        setSelectedMonth(next);
                        navigateTo(
                          { name: "jurisdiction", slug: activeJurisdiction.slug, month: next },
                          { replace: true }
                        );
                      }}
                      className="bg-transparent border-0 font-label text-label-md text-on-surface pr-sm focus:outline-none"
                    >
                      {monthsDesc.map((ym) => (
                        <option key={ym} value={ym}>
                          {formatMonthLong(ym)}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </div>

              {/* Multi-Period State Cumulative Overview (Nominal NGN + Data Availability) */}
              {activeJurisdiction.councils.length > 0 && periodWindowMonths.length > 0 && (
                <PeriodFilterBar
                  idPrefix="jurisdiction-period"
                  selection={periodSelection}
                  onChange={setPeriodSelection}
                  selectableMonthsDesc={periodBounds.selectableMonthsDesc}
                  windowMonths={periodWindowMonths}
                  totalNominalNgn={periodOverview.totalNominalNgn}
                  verifiedCount={periodOverview.verifiedObservations}
                  expectedCount={periodOverview.expectedObservations}
                  unitLabel="LGA-month records"
                  coveragePercentText={periodOverview.coveragePercentText}
                  isComplete={periodOverview.isComplete}
                  summaryHeading={`${activeJurisdiction.name} councils cumulative`}
                />
              )}

              {/* Honest Single-Month Council-Sum Subtotal Card (strictly labelled, never state-government receipts!) */}
              {subtotal && subtotal.total_allocated_ngn && (
                <div className="bg-surface-container/70 border border-rule rounded-xl p-md sm:p-lg flex flex-col gap-xs">
                  <div className="flex flex-wrap items-baseline justify-between gap-sm">
                    <span className="font-label text-label-sm text-on-surface">
                      Total allocated to councils in {activeJurisdiction.name} ({formatMonthLong(selectedMonth)} · Nominal NGN)
                      {subtotal.is_partial ? " (partial demo subset)" : ""}
                    </span>
                    <span className="font-amount text-title-lg text-primary tabular-nums">
                      {formatExactNaira(subtotal.total_allocated_ngn, 2)}
                    </span>
                  </div>
                  <p className="font-body text-body-sm text-slate">
                    Coverage: <strong>{subtotal.published_council_count} of {subtotal.expected_council_count}</strong>{" "}
                    {activeJurisdiction.council_term_plural} published for {formatMonthLong(selectedMonth)}.
                    {subtotal.is_partial && " State-government receipts require a separate dataset."}
                  </p>
                  {subtotal.mom_suppressed_reason ? (
                    <p className="font-body text-body-sm text-on-demo-surface">
                      {subtotal.mom_suppressed_reason}
                    </p>
                  ) : subtotal.mom_percent_text ? (
                    <p className="font-body text-body-sm text-primary tabular-nums">
                      {subtotal.mom_percent_text} vs {formatMonthLong(subtotal.previous_comparable_month)}
                    </p>
                  ) : null}
                </div>
              )}
            </div>

            {activeJurisdiction.councils.length === 0 ? (
              <div className="p-lg sm:p-2xl flex flex-col gap-sm">
                <p className="font-label text-label-md text-on-surface">
                  No councils loaded for {activeJurisdiction.name} in this demo subset
                </p>
                <p className="font-body text-body-sm text-slate">
                  {activeJurisdiction.name} has {activeJurisdiction.expected_council_count}{" "}
                  {activeJurisdiction.council_term_plural}. LogaLab does not fabricate council rows when a certified roster is not connected.
                </p>
                <div className="flex flex-wrap gap-sm pt-xs">
                  {["bayelsa", "delta", "benue", "fct"].map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => selectJurisdiction(s)}
                      className="min-h-[44px] px-md rounded bg-surface-container border border-rule font-label text-label-sm text-primary hover:bg-mint"
                    >
                      View {data.jurisdictions.find((j) => j.slug === s)?.name}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="divide-y divide-rule">
                {activeJurisdiction.councils.map((council) => {
                  const total = council.monthly_totals[selectedMonth] ?? null;
                  const revMonth = council.monthly_revenue[selectedMonth] || null;
                  const prevYm = previousCalendarMonth(selectedMonth);
                  const prevTotal = council.monthly_totals[prevYm] ?? null;
                  const councilPeriod = periodOverview.perCouncilTotals[council.place_code];
                  const mom = total
                    ? computeMonthOverMonth(total, prevTotal, {
                        previousMonthLabel: formatMonthLong(prevYm),
                        hasGap: !prevTotal && data.available_months.includes(prevYm),
                      })
                    : null;

                  return (
                    <div
                      key={council.place_code}
                      className="p-lg sm:p-xl flex flex-col sm:flex-row sm:items-center justify-between gap-md"
                    >
                      <div className="flex flex-col gap-xs min-w-0">
                        <div className="flex flex-wrap items-center gap-sm">
                          <h3 className="font-headline text-headline-md text-on-surface">
                            {council.canonical_council_name}
                          </h3>
                          <span
                            className={`px-sm py-xs rounded-full font-label text-label-sm ${
                              total ? "bg-mint text-on-mint" : "bg-surface-container text-slate"
                            }`}
                          >
                            {council.council_type_label}
                          </span>
                        </div>
                        <p className="font-body text-body-sm text-slate">
                          {activeJurisdiction.name}
                          {revMonth
                            ? ` · ${formatMonthLong(revMonth)} revenue · Shared in ${formatMonthLong(selectedMonth)}`
                            : ""}
                        </p>
                        {councilPeriod && councilPeriod.expectedMonths > 0 && (
                          <p className="font-body text-[12px] text-slate tabular-nums">
                            Selected period total:{" "}
                            <strong className="text-on-surface">
                              {councilPeriod.totalNominalNgn
                                ? `${formatCompactNaira(councilPeriod.totalNominalNgn)} Nominal NGN`
                                : "No verified records"}
                            </strong>{" "}
                            ({councilPeriod.verifiedMonths} of {councilPeriod.expectedMonths} mo
                            {!councilPeriod.isComplete ? " · incomplete" : ""})
                          </p>
                        )}
                      </div>

                      {total ? (
                        <div className="flex flex-col sm:flex-row sm:items-center gap-md shrink-0">
                          <div className="flex flex-col sm:items-end">
                            <span className="font-amount text-title-lg text-on-surface tabular-nums">
                              {formatCompactNaira(total)}
                            </span>
                            {mom?.available ? (
                              <span className="font-body text-body-sm text-primary tabular-nums">
                                {mom.percentText} vs {formatMonthLong(prevYm)}
                              </span>
                            ) : (
                              <span className="font-body text-body-sm text-slate">No monthly comparison</span>
                            )}
                          </div>
                          <a
                            href={buildHref({
                              name: "place",
                              placeCode: council.place_code,
                              month: selectedMonth,
                            })}
                            onClick={(e) => {
                              e.preventDefault();
                              navigateTo({
                                name: "place",
                                placeCode: council.place_code,
                                month: selectedMonth,
                              });
                            }}
                            className="inline-flex items-center justify-center gap-xs min-h-[44px] px-lg rounded bg-primary text-on-primary font-label text-label-md hover:opacity-95"
                          >
                            <span>View council</span>
                            <IconArrowRight className="w-4 h-4" />
                          </a>
                        </div>
                      ) : (
                        <div className="flex flex-wrap items-center gap-sm shrink-0">
                          <span className="inline-flex items-center gap-xs px-md py-xs rounded-full bg-demo-surface text-on-demo-surface font-label text-label-sm">
                            <span className="w-2 h-2 rounded-full bg-sun inline-block shrink-0" aria-hidden="true" />
                            <span>
                              {council.has_published_data
                                ? `No published figure for ${formatMonthLong(selectedMonth)}`
                                : data.is_demo
                                ? "No published figure in this demo"
                                : "No published figure"}
                            </span>
                          </span>
                          {council.has_published_data && (
                            <a
                              href={buildHref({
                                name: "place",
                                placeCode: council.place_code,
                                month: council.latest_sharing_month || undefined,
                              })}
                              onClick={(e) => {
                                e.preventDefault();
                                navigateTo({
                                  name: "place",
                                  placeCode: council.place_code,
                                  month: council.latest_sharing_month || undefined,
                                });
                              }}
                              className="font-label text-label-sm text-primary hover:underline min-h-[44px] inline-flex items-center"
                            >
                              Latest ({formatMonthLong(council.latest_sharing_month)}) →
                            </a>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <p className="font-body text-body-sm text-slate">
            An allocation is the amount listed in a public schedule. It does not confirm payment, spending, or council rankings.
          </p>
        </section>

        {/* Browse by State & FCT */}
        <aside className="lg:col-span-4 lg:order-1 flex flex-col gap-md">
          <div className="bg-surface-card border border-rule rounded-xl card-elevation overflow-hidden">
            <div className="p-lg border-b border-rule flex flex-col gap-sm">
              <div className="flex items-center justify-between gap-sm">
                <h2 className="font-title text-title-md text-on-surface">
                  {isPilotSubset ? "Approved pilot jurisdiction" : "Browse by state & FCT"}
                </h2>
                <span className="font-label text-label-sm text-slate">{data.jurisdictions.length}</span>
              </div>
              {data.jurisdictions.length > 1 && (
                <div className="inline-flex p-xs rounded-md bg-surface-container border border-rule self-start">
                  <button
                    type="button"
                    aria-pressed={filterMode === "all"}
                    onClick={() => setFilterMode("all")}
                    className={`min-h-[36px] px-md rounded font-label text-label-sm ${
                      filterMode === "all" ? "bg-surface-card text-primary border border-rule" : "text-slate"
                    }`}
                  >
                    All {data.jurisdictions.length}
                  </button>
                  <button
                    type="button"
                    aria-pressed={filterMode === "with_data"}
                    onClick={() => setFilterMode("with_data")}
                    className={`min-h-[36px] px-md rounded font-label text-label-sm ${
                      filterMode === "with_data" ? "bg-surface-card text-primary border border-rule" : "text-slate"
                    }`}
                  >
                    With figures
                  </button>
                </div>
              )}
            </div>

            <ul
              className="divide-y divide-rule max-h-[520px] overflow-y-auto"
              aria-label={isPilotSubset ? "Approved pilot jurisdictions" : "States and Federal Capital Territory"}
            >
              {visibleJurisdictions.map((jur) => {
                const isSelected = jur.slug === activeJurisdiction.slug;
                const publishedCount = jur.councils.filter((c) => c.has_published_data).length;
                return (
                  <li key={jur.slug}>
                    <button
                      type="button"
                      onClick={() => selectJurisdiction(jur.slug)}
                      aria-current={isSelected ? "true" : undefined}
                      className={`w-full min-h-[48px] px-lg py-sm flex items-center justify-between gap-sm text-left transition-colors duration-state-change ${
                        isSelected ? "bg-mint/60 text-primary" : "hover:bg-surface-container text-on-surface"
                      }`}
                    >
                      <div className="flex flex-col min-w-0">
                        <span className="font-label text-label-md truncate">{jur.name}</span>
                        <span className="font-body text-[12px] text-slate">
                          {jur.jurisdiction_type === "fct"
                            ? "6 Area councils (not LGAs)"
                            : `${jur.expected_council_count} LGAs`}
                        </span>
                      </div>
                      <span
                        className={`font-label text-label-sm shrink-0 ${
                          publishedCount > 0 ? "text-primary" : "text-slate"
                        }`}
                      >
                        {publishedCount > 0
                          ? `${publishedCount} published`
                          : data.is_demo
                          ? "Not in demo"
                          : "Pending"}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>

          <div className="bg-surface-container border border-rule rounded-xl p-lg flex flex-col gap-xs">
            <span className="font-label text-label-sm uppercase text-primary">
              {isPilotSubset ? "Pilot scope note" : "Directory note"}
            </span>
            <p className="font-body text-body-sm text-slate">
              {isPilotSubset ? (
                <>
                  This release publishes the approved <strong>{data.publication_scope?.label || "Bayelsa State pilot"}</strong>{" "}
                  ({data.total_expected_councils} councils, {data.publication_scope?.expected_observations || 960}{" "}
                  expected council-month observations). Full national 774-council validation runs before publication.
                </>
              ) : (
                <>
                  Federal Capital Territory councils (such as Abuja Municipal and Bwari) are classified as{" "}
                  <strong>Area councils</strong> rather than state local government areas.
                </>
              )}
            </p>
          </div>
        </aside>
      </div>
    </div>
  );
};
