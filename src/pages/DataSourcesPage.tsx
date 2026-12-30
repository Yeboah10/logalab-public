import React, { useEffect, useMemo, useState } from "react";
import { CoverageAvailabilityPanel } from "../components/CoverageAvailabilityPanel";
import { IconCalendar, IconDownload, IconPin } from "../components/Icons";
import { loadCoverageReport, resolveDataUrl } from "../lib/dataLoader";
import { formatIsoDateHuman, formatMonthLong } from "../lib/periods";
import { buildHref, navigateTo } from "../lib/router";
import type { PublicScopeCoverageReport, PublicSiteIndex, SearchIndexEntry } from "../types/publicData";

interface DataSourcesPageProps {
  siteIndex: PublicSiteIndex;
  searchEntries: SearchIndexEntry[];
  initialMonth?: string;
  initialPlace?: string;
}

export const DataSourcesPage: React.FC<DataSourcesPageProps> = ({
  siteIndex,
  searchEntries,
  initialMonth = "all",
  initialPlace = "all",
}) => {
  const [yearFilter, setYearFilter] = useState("all");
  const [periodFilter, setPeriodFilter] = useState(initialMonth || "all");
  const [placeFilter, setPlaceFilter] = useState(initialPlace || "all");
  const [coverageReport, setCoverageReport] = useState<PublicScopeCoverageReport | null>(null);

  useEffect(() => {
    const relPath = siteIndex.coverage_report_path || "coverage-report.json";
    let active = true;
    loadCoverageReport(relPath)
      .then((rep) => {
        if (active) setCoverageReport(rep);
      })
      .catch(() => {
        if (active) setCoverageReport(null);
      });
    return () => {
      active = false;
    };
  }, [siteIndex.coverage_report_path]);

  const availableYears = useMemo(() => {
    const yrs = new Set<string>();
    for (const ym of siteIndex.available_months) {
      if (ym.length >= 4) yrs.add(ym.slice(0, 4));
    }
    return [...yrs].sort().reverse();
  }, [siteIndex.available_months]);

  const councilOptions = useMemo(
    () =>
      searchEntries
        .filter((e) => e.kind === "council")
        .sort((a, b) => a.name.localeCompare(b.name) || a.jurisdiction_name.localeCompare(b.jurisdiction_name)),
    [searchEntries]
  );

  const selectedCouncil = councilOptions.find((c) => c.id === placeFilter) || null;

  const filteredReleases = useMemo(() => {
    return siteIndex.releases.filter((rel) => {
      if (yearFilter !== "all" && !rel.sharing_month.startsWith(`${yearFilter}-`)) return false;
      if (periodFilter !== "all" && rel.sharing_month !== periodFilter) return false;
      if (placeFilter !== "all") {
        return rel.places_covered_codes.includes(placeFilter);
      }
      return true;
    });
  }, [siteIndex.releases, yearFilter, periodFilter, placeFilter]);

  const bulkExportsEnabled = siteIndex.publication_policy?.bulk_exports === true;
  const filteredCsvEnabled = siteIndex.publication_policy?.filtered_csv === true;
  const primaryDownloadRelease = bulkExportsEnabled ? filteredReleases.find((r) => Boolean(r.csv_download_path)) || null : null;

  return (
    <div className="flex flex-col gap-2xl">
      <section className="flex flex-col lg:flex-row lg:items-end justify-between gap-lg">
        <div className="flex flex-col gap-xs max-w-xl">
          <h1 className="font-headline text-headline-lg-mobile sm:text-headline-lg text-on-surface">
            Data &amp; sources
          </h1>
          <p className="font-body text-body-md sm:text-body-lg text-slate">
            {siteIndex.is_demo
              ? bulkExportsEnabled
                ? "Illustrative demo schedules, issuing bodies, documented corrections, and downloadable CSV/JSON files stamped with the demo notice."
                : "Illustrative demo schedules, issuing bodies, documented corrections, and source citations stamped with the demo notice."
              : bulkExportsEnabled
                ? "Published FAAC allocation schedules, issuing bodies, documented corrections, and verified public downloads."
                : "Published FAAC allocation schedules, issuing bodies, documented corrections, and verified source trails."}
          </p>
        </div>

        <div className="flex flex-col sm:items-end gap-sm shrink-0">
          <div className="flex flex-wrap items-center gap-sm">
            {availableYears.length > 1 && (
              <label className="relative inline-flex items-center bg-surface-card border border-rule rounded px-md min-h-[44px]">
                <span className="sr-only">Filter by sharing year</span>
                <select
                  aria-label="Filter by sharing year"
                  value={yearFilter}
                  onChange={(e) => {
                    setYearFilter(e.target.value);
                    setPeriodFilter("all");
                  }}
                  className="bg-transparent border-0 font-label text-label-md text-on-surface pr-sm focus:outline-none"
                >
                  <option value="all">All years ({availableYears.length})</option>
                  {availableYears.map((yr) => (
                    <option key={yr} value={yr}>
                      {yr}
                    </option>
                  ))}
                </select>
              </label>
            )}

            <label className="relative inline-flex items-center bg-surface-card border border-rule rounded px-md min-h-[44px]">
              <IconCalendar className="w-4 h-4 text-primary mr-sm shrink-0" />
              <span className="sr-only">Filter by sharing month</span>
              <select
                value={periodFilter}
                onChange={(e) => {
                  const v = e.target.value;
                  setPeriodFilter(v);
                  if (v !== "all") setYearFilter("all");
                  navigateTo(
                    { name: "data", month: v === "all" ? undefined : v, place: placeFilter === "all" ? undefined : placeFilter },
                    { replace: true }
                  );
                }}
                className="bg-transparent border-0 font-label text-label-md text-on-surface pr-sm focus:outline-none"
              >
                <option value="all">All months ({siteIndex.available_months.length})</option>
                {siteIndex.available_months.map((ym) => (
                  <option key={ym} value={ym}>
                    {formatMonthLong(ym)}
                  </option>
                ))}
              </select>
            </label>

            <label className="relative inline-flex items-center bg-surface-card border border-rule rounded px-md min-h-[44px]">
              <IconPin className="w-4 h-4 text-primary mr-sm shrink-0" />
              <span className="sr-only">Filter by place</span>
              <select
                value={placeFilter}
                onChange={(e) => {
                  const v = e.target.value;
                  setPlaceFilter(v);
                  navigateTo(
                    { name: "data", month: periodFilter === "all" ? undefined : periodFilter, place: v === "all" ? undefined : v },
                    { replace: true }
                  );
                }}
                className="bg-transparent border-0 font-label text-label-md text-on-surface pr-sm focus:outline-none"
              >
                <option value="all">All places</option>
                {councilOptions.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} · {c.jurisdiction_name}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {primaryDownloadRelease && primaryDownloadRelease.csv_download_path && (
            <a
              href={resolveDataUrl(primaryDownloadRelease.csv_download_path)}
              download
              className="inline-flex items-center justify-center gap-sm min-h-[44px] px-xl rounded bg-primary text-on-primary font-label text-label-md hover:opacity-95 self-start sm:self-end"
            >
              <IconDownload className="w-4 h-4" />
              <span>Download CSV ({formatMonthLong(primaryDownloadRelease.sharing_month)})</span>
            </a>
          )}
        </div>
      </section>

      {coverageReport && <CoverageAvailabilityPanel report={coverageReport} />}

      {/* Published schedules */}
      <section className="bg-surface-card border border-rule rounded-xl card-elevation overflow-hidden">
        <div className="px-lg sm:px-xl py-lg border-b border-rule flex flex-wrap items-center justify-between gap-sm">
          <h2 className="font-title text-title-lg text-on-surface">Published schedules</h2>
          <span className="font-label text-label-sm text-slate">
            Showing {filteredReleases.length} of {siteIndex.releases.length} monthly schedule(s)
          </span>
        </div>

        {filteredReleases.length === 0 ? (
          <div className="p-lg sm:p-2xl flex flex-col gap-sm">
            <p className="font-label text-label-md text-on-surface">
              No published schedule matches the selected filter
            </p>
            <p className="font-body text-body-sm text-slate">
              {selectedCouncil
                ? `${selectedCouncil.name} (${selectedCouncil.jurisdiction_name}) has no published figures for this period${siteIndex.is_demo ? " in the demo dataset" : ""}.`
                : "Try selecting All months or All places."}
            </p>
            <button
              type="button"
              onClick={() => {
                setYearFilter("all");
                setPeriodFilter("all");
                setPlaceFilter("all");
                navigateTo({ name: "data" }, { replace: true });
              }}
              className="self-start min-h-[44px] px-md rounded bg-surface-container border border-rule font-label text-label-sm text-primary hover:bg-mint"
            >
              Reset filters
            </button>
          </div>
        ) : (
          <>
            {/* Desktop table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse text-body-sm">
                <thead>
                  <tr className="bg-surface-container border-b border-rule">
                    <th scope="col" className="py-md px-xl font-label text-label-sm uppercase text-slate">Sharing month</th>
                    <th scope="col" className="py-md px-md font-label text-label-sm uppercase text-slate">Revenue month</th>
                    <th scope="col" className="py-md px-md font-label text-label-sm uppercase text-slate">Issuing body</th>
                    <th scope="col" className="py-md px-md font-label text-label-sm uppercase text-slate">Public report</th>
                    <th scope="col" className="py-md px-md font-label text-label-sm uppercase text-slate">Places covered</th>
                    <th scope="col" className="py-md px-md font-label text-label-sm uppercase text-slate">Limitations &amp; corrections</th>
                    <th scope="col" className="py-md px-xl font-label text-label-sm uppercase text-slate text-right">
                      {bulkExportsEnabled ? "Downloads" : "Verification"}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-rule">
                  {filteredReleases.map((rel) => (
                    <tr key={rel.id} className="align-top">
                      <td className="py-lg px-xl font-label text-primary whitespace-nowrap">
                        {formatMonthLong(rel.sharing_month)}
                        <div className="font-body text-[12px] text-slate">
                          v{rel.release_version}
                          {rel.published_at ? ` · ${formatIsoDateHuman(rel.published_at)}` : ""}
                        </div>
                      </td>
                      <td className="py-lg px-md text-on-surface whitespace-nowrap">
                        {formatMonthLong(rel.revenue_month)}
                      </td>
                      <td className="py-lg px-md text-on-surface">{rel.issuing_body}</td>
                      <td className="py-lg px-md">
                        <span className="font-label text-on-surface">{rel.report_title}</span>
                        {rel.zip_member && (
                          <div className="font-body text-[12px] text-slate">Archive file: {rel.zip_member}</div>
                        )}
                        <div className="font-body text-[12px] text-slate">
                          {rel.public_url ? (
                            <a href={rel.public_url} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">
                              Open official report ↗
                            </a>
                          ) : (
                            "No confirmed public link"
                          )}
                        </div>
                      </td>
                      <td className="py-lg px-md text-on-surface">
                        {rel.places_covered_names.join(", ")}
                        {rel.missing_expected_places.length > 0 && (
                          <div className="text-[12px] text-on-demo-surface">
                            Not in release: {rel.missing_expected_places.join(", ")}
                          </div>
                        )}
                      </td>
                      <td className="py-lg px-md text-slate">
                        {rel.correction_summary && (
                          <p className="text-on-surface font-label mb-xs">{rel.correction_summary}</p>
                        )}
                        {rel.national_note && <p className="mb-xs">{rel.national_note.summary}</p>}
                        {rel.limitations.map((lim) => (
                          <p key={lim}>{lim}</p>
                        ))}
                      </td>
                      <td className="py-lg px-xl text-right whitespace-nowrap">
                        {bulkExportsEnabled && rel.csv_download_path && rel.json_download_path ? (
                          <div className="flex flex-col items-end gap-xs">
                            <a
                              href={resolveDataUrl(rel.csv_download_path)}
                              download
                              className="font-label text-label-sm text-primary hover:underline"
                            >
                              CSV ↓
                            </a>
                            <a
                              href={resolveDataUrl(rel.json_download_path)}
                              download
                              className="font-label text-label-sm text-primary hover:underline"
                            >
                              JSON ↓
                            </a>
                            {rel.csv_sha256 && (
                              <span className="font-mono text-[11px] text-slate" title={`SHA-256: ${rel.csv_sha256}`}>
                                {rel.csv_sha256.slice(0, 10)}…
                              </span>
                            )}
                          </div>
                        ) : (
                          <div className="flex flex-col items-end gap-xs">
                            <span className="font-label text-label-sm text-on-surface">Charts &amp; tables</span>
                            {rel.document_sha256 ? (
                              <span className="font-mono text-[11px] text-slate" title={`Source SHA-256: ${rel.document_sha256}`}>
                                {rel.document_sha256.slice(0, 10)}…
                              </span>
                            ) : (
                              <span className="font-body text-[12px] text-slate">v{rel.release_version}</span>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile stacked schedule cards */}
            <div className="md:hidden divide-y divide-rule">
              {filteredReleases.map((rel) => (
                <article key={rel.id} className="p-lg flex flex-col gap-sm">
                  <div className="flex items-baseline justify-between gap-sm">
                    <h3 className="font-label text-title-md text-primary">
                      {formatMonthLong(rel.sharing_month)}
                    </h3>
                    <span className="font-label text-label-sm text-slate">v{rel.release_version}</span>
                  </div>
                  <p className="font-body text-body-sm text-slate">
                    {formatMonthLong(rel.revenue_month)} revenue · {rel.issuing_body}
                  </p>
                  <p className="font-body text-body-sm text-on-surface">
                    <strong>Covered:</strong> {rel.places_covered_names.join(", ")}
                  </p>
                  {rel.correction_summary && (
                    <p className="font-body text-body-sm text-on-surface bg-demo-surface/60 rounded p-sm">
                      {rel.correction_summary}
                    </p>
                  )}
                  {bulkExportsEnabled && rel.csv_download_path && rel.json_download_path ? (
                    <div className="flex flex-wrap gap-sm pt-xs">
                      <a
                        href={resolveDataUrl(rel.csv_download_path)}
                        download
                        className="inline-flex items-center gap-xs min-h-[44px] px-md rounded bg-primary text-on-primary font-label text-label-sm"
                      >
                        CSV ↓
                      </a>
                      <a
                        href={resolveDataUrl(rel.json_download_path)}
                        download
                        className="inline-flex items-center gap-xs min-h-[44px] px-md rounded bg-surface-container border border-rule text-primary font-label text-label-sm"
                      >
                        JSON ↓
                      </a>
                    </div>
                  ) : rel.public_url ? (
                    <a
                      href={rel.public_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-xs min-h-[44px] text-primary font-label text-label-sm hover:underline"
                    >
                      Open official report ↗
                    </a>
                  ) : null}
                </article>
              ))}
            </div>
          </>
        )}
      </section>

      {/* Checksums / Publication Policy & Corrections Log */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-xl">
        <div className="lg:col-span-7 bg-surface-card border border-rule rounded-xl card-elevation p-lg sm:p-xl flex flex-col gap-md">
          <h2 className="font-title text-title-lg text-on-surface">Documented corrections</h2>
          {siteIndex.corrections_log.length === 0 ? (
            <p className="font-body text-body-sm text-slate">No corrections logged in the current dataset.</p>
          ) : (
            <ul className="divide-y divide-rule">
              {siteIndex.corrections_log.map((c) => (
                <li key={`${c.place_code}-${c.sharing_month}-v${c.version}`} className="py-md first:pt-0 last:pb-0 flex flex-col gap-xs">
                  <div className="flex flex-wrap items-center justify-between gap-sm">
                    <a
                      href={buildHref({
                        name: "place",
                        placeCode: c.place_code || "",
                        month: c.sharing_month,
                      })}
                      onClick={(e) => {
                        if (!c.place_code) return;
                        e.preventDefault();
                        navigateTo({ name: "place", placeCode: c.place_code, month: c.sharing_month });
                      }}
                      className="font-label text-body-sm text-primary hover:underline"
                    >
                      {c.place_label} · {formatMonthLong(c.sharing_month)} (v{c.version})
                    </a>
                    <span className="font-body text-label-sm text-slate">{c.changed_at ? formatIsoDateHuman(c.changed_at) : ""}</span>
                  </div>
                  <p className="font-body text-body-sm text-slate">{c.summary}</p>
                  {c.effect_text && (
                    <span className="font-label text-label-sm text-on-surface tabular-nums">
                      Effect: {c.effect_text}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="lg:col-span-5 bg-surface-container border border-rule rounded-xl p-lg sm:p-xl flex flex-col gap-sm">
          {bulkExportsEnabled && siteIndex.checksums_path ? (
            <>
              <h2 className="font-title text-title-lg text-on-surface">File verification</h2>
              <p className="font-body text-body-sm text-slate">
                Every downloadable CSV and JSON file is generated from an explicit public field allowlist and published with a fresh SHA-256 checksum so anyone can verify file integrity.
              </p>
              <a
                href={resolveDataUrl(siteIndex.checksums_path)}
                download
                className="self-start inline-flex items-center gap-xs min-h-[44px] px-md rounded bg-surface-card border border-rule font-label text-label-sm text-primary hover:bg-mint mt-xs"
              >
                Download checksums.json
              </a>
            </>
          ) : (
            <>
              <h2 className="font-title text-title-lg text-on-surface">Publication policy</h2>
              <p className="font-body text-body-sm text-slate">
                This build publishes interactive charts, exact selectable amounts, accessible tables, copyable links and citations, original government source links, and 1080 × 1080 branded PNG cards without registration.
              </p>
              <p className="font-body text-body-sm text-slate">
                {filteredCsvEnabled
                  ? "Single-council filtered CSV exports are enabled on individual council profiles. Bulk monthly archives are disabled in this mode."
                  : "Bulk CSV and JSON downloads are disabled in this pilot mode. Use any council profile to inspect exact tables, copy citations, or save a branded PNG card."}
              </p>
              {siteIndex.publication_scope?.scope_kind === "pilot_subset" && (
                <p className="font-body text-body-sm text-on-surface pt-xs border-t border-rule">
                  <strong>Active pilot scope:</strong> {siteIndex.publication_scope.label} (
                  {siteIndex.publication_scope.expected_councils} LGAs · rolling{" "}
                  {siteIndex.publication_scope.rolling_months || siteIndex.publication_scope.expected_months}-month window ·{" "}
                  {siteIndex.publication_scope.expected_observations} expected council-month observations).
                </p>
              )}
            </>
          )}
        </div>
      </section>

      {/* Column glossary */}
      <section className="bg-surface-card border border-rule rounded-xl card-elevation p-lg sm:p-2xl flex flex-col gap-lg">
        <div>
          <h2 className="font-title text-title-lg text-on-surface">What each column means</h2>
          <p className="font-body text-body-sm text-slate">
            Everyday definitions for the fields shown in our source table and council profiles.
          </p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-lg">
          {[
            {
              title: "Sharing month",
              desc: "The month the Federation Account Allocation Committee (FAAC) met and published the allocation schedule.",
            },
            {
              title: "Revenue month",
              desc: "The earlier month in which the shared revenue was collected — usually one month before the sharing month.",
            },
            {
              title: "Issuing body",
              desc: "The public institution that compiled and released the allocation schedule.",
            },
            {
              title: "Public report",
              desc: "The title and period of the source document so anyone can check a figure independently.",
            },
            {
              title: "Places covered",
              desc: "Local government areas and FCT area councils included in that published release.",
            },
            {
              title: "Limitations & corrections",
              desc: "Missing council rows, documented revisions, or national-total differences affecting how a figure should be read.",
            },
          ].map((item) => (
            <div key={item.title} className="bg-surface-container border border-rule rounded-xl p-lg flex flex-col gap-xs">
              <h3 className="font-title text-title-md text-on-surface">{item.title}</h3>
              <p className="font-body text-body-sm text-slate">{item.desc}</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
};
