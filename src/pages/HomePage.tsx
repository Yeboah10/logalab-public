import React, { useEffect, useState } from "react";
import riversideIllustration from "../assets/niger-delta-riverside.webp";
import { AllocationHistoryChart } from "../components/AllocationHistoryChart";
import { IconArrowRight, IconTrendDown, IconTrendUp } from "../components/Icons";
import { PlaceSearch } from "../components/PlaceSearch";
import { loadPlaceHistory } from "../lib/dataLoader";
import { computeMonthOverMonth, formatCompactNaira, formatExactNaira } from "../lib/decimal";
import { formatMonthLong, previousCalendarMonth } from "../lib/periods";
import { buildHref, navigateTo } from "../lib/router";
import type { PublicPlaceHistory, PublicSiteIndex, SearchIndexEntry } from "../types/publicData";

interface HomePageProps {
  siteIndex: PublicSiteIndex;
  searchEntries: SearchIndexEntry[];
}

export const HomePage: React.FC<HomePageProps> = ({ siteIndex, searchEntries }) => {
  const [featured, setFeatured] = useState<PublicPlaceHistory | null>(null);
  const [featuredMonth, setFeaturedMonth] = useState<string>(siteIndex.latest_sharing_month || "");

  useEffect(() => {
    const code = siteIndex.featured_place_code;
    if (!code) return;
    let active = true;
    loadPlaceHistory(code)
      .then((data) => {
        if (!active) return;
        setFeatured(data);
        setFeaturedMonth(data.latest_sharing_month || siteIndex.latest_sharing_month || "");
      })
      .catch(() => {
        if (active) setFeatured(null);
      });
    return () => {
      active = false;
    };
  }, [siteIndex.featured_place_code, siteIndex.latest_sharing_month]);

  const activeRecord = featured?.records.find((r) => r.sharing_month === featuredMonth) || null;
  const prevYm = featuredMonth ? previousCalendarMonth(featuredMonth) : "";
  const prevRecord = featured?.records.find((r) => r.sharing_month === prevYm) || null;
  const mom =
    activeRecord && featured
      ? computeMonthOverMonth(activeRecord.total_net_allocation_ngn, prevRecord?.total_net_allocation_ngn, {
          previousMonthLabel: formatMonthLong(prevYm),
          hasGap: !prevRecord && featured.all_sharing_months.includes(prevYm),
        })
      : null;

  const quickLinks: Array<{ label: string; click: () => void; href: string }> = searchEntries
    .filter((e) => e.popular_rank !== undefined)
    .sort((x, y) => (x.popular_rank as number) - (y.popular_rank as number))
    .slice(0, 3)
    .map((e) => {
      if (e.kind === "jurisdiction") {
        return {
          label: e.jurisdiction_type === "state" ? `${e.name} State` : e.name,
          href: buildHref({ name: "jurisdiction", slug: e.jurisdiction_slug }),
          click: () => navigateTo({ name: "jurisdiction", slug: e.jurisdiction_slug }),
        };
      }
      const month = siteIndex.latest_sharing_month || undefined;
      return {
        label: e.name,
        href: buildHref({ name: "place", placeCode: e.id, month }),
        click: () => navigateTo({ name: "place", placeCode: e.id, month }),
      };
    });

  const isPilotSubset = siteIndex.publication_scope?.scope_kind === "pilot_subset";

  return (
    <div className="flex flex-col gap-section">
      {/* Hero Grid */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-xl lg:gap-2xl items-center">
        <div className="lg:col-span-6 flex flex-col gap-lg lg:gap-xl">
          <div className="flex flex-col gap-md">
            <span className="font-label text-label-sm uppercase text-primary">
              {isPilotSubset
                ? `Public Allocation Index · ${siteIndex.publication_scope?.label || "Pilot"}`
                : "Public Allocation Index · Nigeria"}
            </span>
            <h1 className="font-display text-display-lg-mobile sm:text-[48px] sm:leading-[54px] lg:text-display-lg text-on-surface">
              How much was allocated to <em className="italic text-primary">your council?</em>
            </h1>
            <p className="font-body text-body-md sm:text-body-lg text-slate max-w-prose">
              {isPilotSubset
                ? `Explore monthly FAAC allocations in nominal naira for the ${siteIndex.publication_scope?.label || "Bayelsa State pilot"} (${siteIndex.publication_scope?.expected_councils || 8} local government areas across a rolling ${siteIndex.publication_scope?.rolling_months || 120}-month window; ${siteIndex.publication_scope?.observed_observations ?? 0} of ${siteIndex.publication_scope?.expected_observations ?? 960} LGA-month records verified).`
                : "Find your local government, compare months and check the source of every figure."}
            </p>
          </div>

          <PlaceSearch
            entries={searchEntries}
            placeholder={
              isPilotSubset
                ? "Search Bayelsa’s 8 local governments"
                : "Search by state or local government"
            }
            submitLabel="Explore"
            idPrefix="home-search"
          />

          <div className="flex flex-wrap items-center gap-sm">
            <span className="font-body text-body-sm text-slate mr-xs">Popular lookups:</span>
            {quickLinks.map((ql) => (
              <a
                key={ql.label}
                href={ql.href}
                onClick={(e) => {
                  e.preventDefault();
                  ql.click();
                }}
                className="inline-flex items-center min-h-[44px] sm:min-h-[36px] px-md py-xs rounded-full bg-surface-card border border-rule font-label text-label-sm text-primary hover:bg-mint transition-colors duration-state-change"
              >
                {ql.label}
              </a>
            ))}
          </div>
        </div>

        {/* Mat-Framed Editorial Illustration (sits below search on mobile) */}
        <figure className="lg:col-span-6 flex flex-col gap-sm">
          <div className="bg-surface-card border border-rule rounded-xl p-sm card-elevation">
            <img
              src={riversideIllustration}
              alt="Editorial illustration of a Niger Delta riverside community with stilt houses, palm trees, a canoe, and a warm yellow sun"
              className="w-full h-[220px] sm:h-[300px] lg:h-[360px] object-cover rounded-lg"
            />
          </div>
          <figcaption className="font-body text-body-sm text-slate text-right">
            {siteIndex.is_demo
              ? "Illustrative preview · Niger Delta example records"
              : isPilotSubset
              ? `${siteIndex.publication_scope?.label || "Pilot"} · ${siteIndex.publication_scope?.expected_councils || 8} councils`
              : "Public allocation schedule records"}
          </figcaption>
        </figure>
      </section>

      {/* Featured Council Dossier */}
      {featured && (
        <section aria-labelledby="featured-council-heading" className="flex flex-col gap-md">
          <article className="bg-surface-card border border-rule rounded-xl card-elevation overflow-hidden">
            <div className="px-lg sm:px-2xl py-md bg-surface-container border-b border-rule flex flex-wrap items-center justify-between gap-sm">
              <span className="font-label text-label-sm uppercase text-primary">
                {isPilotSubset ? "Pilot council" : "Example council"} · {featured.jurisdiction_name} State
              </span>
              {activeRecord && (
                <span className="font-body text-body-sm text-slate">
                  {formatMonthLong(activeRecord.sharing_month)} schedule · {formatMonthLong(activeRecord.revenue_month)} revenue
                </span>
              )}
            </div>

            <div className="p-lg sm:p-2xl grid grid-cols-1 lg:grid-cols-12 gap-xl lg:gap-2xl items-center">
              <div className="lg:col-span-5 flex flex-col gap-md lg:border-r lg:border-rule lg:pr-2xl">
                <h2 id="featured-council-heading" className="font-headline text-headline-lg-mobile sm:text-headline-lg text-on-surface-card">
                  {featured.canonical_council_name}
                </h2>
                {activeRecord ? (
                  <>
                    <p className="font-body text-body-md text-slate">
                      Net allocation shared in {formatMonthLong(activeRecord.sharing_month)}
                    </p>
                    <div className="flex flex-col gap-xs">
                      <p className="font-amount text-amount-lg-mobile sm:text-amount-lg text-on-surface-card tabular-nums">
                        {formatCompactNaira(activeRecord.total_net_allocation_ngn)}
                      </p>
                      <p className="font-body text-body-sm text-slate tabular-nums select-text">
                        {formatExactNaira(activeRecord.total_net_allocation_ngn, 2)}
                      </p>
                    </div>
                    {mom?.available ? (
                      <div className="flex flex-wrap items-center gap-sm pt-xs">
                        <span className="inline-flex items-center gap-xs px-md py-xs rounded-full bg-mint text-on-mint font-label text-label-sm tabular-nums">
                          {mom.direction === "down" ? (
                            <IconTrendDown className="w-4 h-4" />
                          ) : (
                            <IconTrendUp className="w-4 h-4" />
                          )}
                          <span>{mom.percentText?.replace("+", "")}</span>
                        </span>
                        <span className="font-body text-body-sm text-slate tabular-nums">
                          {mom.deltaCompact?.replace(/^[+-]/, "")}{" "}
                          {mom.direction === "down" ? "less" : "more"} than {formatMonthLong(prevYm)}
                        </span>
                      </div>
                    ) : (
                      <p className="font-body text-body-sm text-on-demo-surface bg-demo-surface/60 border border-rule rounded-lg px-md py-sm">
                        {mom?.reason}
                      </p>
                    )}
                  </>
                ) : (
                  <p className="font-body text-body-md text-on-demo-surface bg-demo-surface/60 border border-rule rounded-lg px-md py-sm">
                    No published figure for {formatMonthLong(featuredMonth)}.
                  </p>
                )}

                <div className="pt-sm">
                  <a
                    href={buildHref({
                      name: "place",
                      placeCode: featured.place_code,
                      month: featuredMonth || undefined,
                    })}
                    onClick={(e) => {
                      e.preventDefault();
                      navigateTo({
                        name: "place",
                        placeCode: featured.place_code,
                        month: featuredMonth || undefined,
                      });
                    }}
                    className="inline-flex items-center justify-center gap-sm min-h-[44px] px-lg rounded bg-primary text-on-primary font-label text-label-md hover:opacity-95 transition-opacity duration-state-change w-full sm:w-auto"
                  >
                    <span>View council profile</span>
                    <IconArrowRight className="w-4 h-4" />
                  </a>
                </div>
              </div>

              <div className="lg:col-span-7">
                <AllocationHistoryChart
                  records={featured.records}
                  allSharingMonths={featured.all_sharing_months}
                  officialWindowEnd={featured.official_window_end_month}
                  selectedMonth={featuredMonth}
                  onSelectMonth={setFeaturedMonth}
                  compact
                  showPeriodButtons={false}
                />
              </div>
            </div>
          </article>

          <p className="font-body text-body-sm text-slate text-center">
            An allocation is the amount listed in a public schedule. It does not confirm receipt in a bank account, spending, or project delivery.
          </p>
        </section>
      )}

      {/* How allocations work */}
      <section className="bg-surface-card border border-rule rounded-xl card-elevation p-lg sm:p-2xl flex flex-col gap-xl">
        <div className="flex flex-wrap items-center justify-between gap-md">
          <h2 className="font-headline text-headline-md text-on-surface">How allocations work</h2>
          <a
            href={buildHref({ name: "understanding" })}
            onClick={(e) => {
              e.preventDefault();
              navigateTo({ name: "understanding" });
            }}
            className="inline-flex items-center gap-xs font-label text-label-md text-primary hover:underline min-h-[44px]"
          >
            <span>Read how LogaLab checks every figure</span>
            <IconArrowRight className="w-4 h-4" />
          </a>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-xl divide-y md:divide-y-0 md:divide-x divide-rule">
          <div className="flex flex-col gap-xs pt-md first:pt-0 md:pt-0">
            <span className="font-label text-label-sm uppercase text-primary">FAAC Schedule</span>
            <h3 className="font-title text-title-md text-on-surface">Monthly public sharing</h3>
            <p className="font-body text-body-sm text-slate">
              Each month, the Federation Account Allocation Committee (FAAC) shares national revenue with federal, state, and local government areas (LGAs) and FCT area councils.
            </p>
          </div>
          <div className="flex flex-col gap-xs pt-md md:pt-0 md:pl-xl">
            <span className="font-label text-label-sm uppercase text-primary">Two Dates</span>
            <h3 className="font-title text-title-md text-on-surface">Revenue vs. sharing month</h3>
            <p className="font-body text-body-sm text-slate">
              Revenue collected in one month (for example, June) is typically shared at the committee meeting in the following month (July).
            </p>
          </div>
          <div className="flex flex-col gap-xs pt-md md:pt-0 md:pl-xl">
            <span className="font-label text-label-sm uppercase text-primary">Source Trail</span>
            <h3 className="font-title text-title-md text-on-surface">Checked against public records</h3>
            <p className="font-body text-body-sm text-slate">
              Every figure cites its issuing body, report title, and period — clearly noting that an allocation alone does not confirm spending or project delivery.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
};
