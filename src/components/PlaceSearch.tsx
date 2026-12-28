import React, { useMemo, useRef, useState } from "react";
import { trackEvent } from "../lib/analytics";
import { formatCompactNaira } from "../lib/decimal";
import { formatMonthShort } from "../lib/periods";
import { buildHref, navigateTo } from "../lib/router";
import { searchPlaces } from "../lib/search";
import type { SearchIndexEntry } from "../types/publicData";
import { IconArrowRight, IconMap, IconPin, IconSearch } from "./Icons";

interface PlaceSearchProps {
  entries: SearchIndexEntry[];
  initialQuery?: string;
  placeholder?: string;
  submitLabel?: string;
  autoFocus?: boolean;
  alwaysShowResults?: boolean;
  idPrefix?: string;
  onSelectEntry?: (entry: SearchIndexEntry) => void;
  onQueryChange?: (q: string) => void;
  onExploreSubmit?: (q: string) => void;
}

export const PlaceSearch: React.FC<PlaceSearchProps> = ({
  entries,
  initialQuery = "",
  placeholder = "Search by state or local government",
  submitLabel = "Explore",
  autoFocus = false,
  alwaysShowResults = false,
  idPrefix = "place-search",
  onSelectEntry,
  onQueryChange,
  onExploreSubmit,
}) => {
  const [query, setQuery] = useState(initialQuery);
  const [open, setOpen] = useState(alwaysShowResults);
  const [activeIndex, setActiveIndex] = useState(-1);
  const inputRef = useRef<HTMLInputElement>(null);

  const popularEntries = useMemo(() => {
    return entries
      .filter((e) => e.popular_rank !== undefined)
      .sort((a, b) => (a.popular_rank as number) - (b.popular_rank as number));
  }, [entries]);

  const grouped = useMemo(() => searchPlaces(entries, query), [entries, query]);
  const hasQuery = query.trim().length > 0;
  const flatOptions = hasQuery ? [...grouped.jurisdictions, ...grouped.councils] : popularEntries;
  const showPanel = alwaysShowResults || open;
  const listboxId = `${idPrefix}-listbox`;

  const chooseEntry = (entry: SearchIndexEntry) => {
    setOpen(false);
    setActiveIndex(-1);
    trackEvent("search_success", {
      result_kind: entry.kind,
      place_code: entry.kind === "council" ? entry.id : undefined,
      jurisdiction_slug: entry.jurisdiction_slug,
    });
    if (onSelectEntry) {
      onSelectEntry(entry);
      return;
    }
    if (entry.kind === "jurisdiction") {
      navigateTo({ name: "jurisdiction", slug: entry.jurisdiction_slug });
    } else {
      navigateTo({
        name: "place",
        placeCode: entry.id,
        month: entry.latest_sharing_month || undefined,
      });
    }
  };

  const handleSubmit = (event?: React.FormEvent) => {
    if (event) event.preventDefault();
    if (activeIndex >= 0 && flatOptions[activeIndex]) {
      chooseEntry(flatOptions[activeIndex]);
      return;
    }
    if (hasQuery && flatOptions.length === 1) {
      chooseEntry(flatOptions[0]);
      return;
    }
    if (onExploreSubmit) {
      onExploreSubmit(query);
      return;
    }
    navigateTo({ name: "places", query: query.trim() || undefined });
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (!showPanel) setOpen(true);
      if (flatOptions.length > 0) {
        setActiveIndex((prev) => (prev + 1) % flatOptions.length);
      }
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      if (!showPanel) setOpen(true);
      if (flatOptions.length > 0) {
        setActiveIndex((prev) => (prev <= 0 ? flatOptions.length - 1 : prev - 1));
      }
    } else if (event.key === "Escape") {
      setOpen(false);
      setActiveIndex(-1);
    } else if (event.key === "Enter") {
      handleSubmit(event);
    }
  };

  const renderOption = (entry: SearchIndexEntry, globalIdx: number) => {
    const isActive = activeIndex === globalIdx;
    const optionId = `${idPrefix}-opt-${globalIdx}`;
    const labelText =
      entry.kind === "jurisdiction"
        ? `${entry.name} · ${entry.type_label}`
        : `${entry.name} · ${entry.jurisdiction_name} · ${entry.type_label}`;
    const href =
      entry.kind === "jurisdiction"
        ? buildHref({ name: "jurisdiction", slug: entry.jurisdiction_slug })
        : buildHref({
            name: "place",
            placeCode: entry.id,
            month: entry.latest_sharing_month || undefined,
          });

    return (
      <a
        key={`${entry.kind}-${entry.id}`}
        id={optionId}
        href={href}
        role="option"
        aria-selected={isActive}
        onMouseEnter={() => setActiveIndex(globalIdx)}
        onClick={(e) => {
          e.preventDefault();
          chooseEntry(entry);
        }}
        className={`min-h-[48px] px-lg py-md flex items-center justify-between gap-md transition-colors duration-state-change ${
          isActive ? "bg-mint" : "hover:bg-surface-container"
        }`}
      >
        <div className="flex items-center gap-sm min-w-0">
          {entry.kind === "jurisdiction" ? (
            <IconMap className="w-[18px] h-[18px] text-primary shrink-0" />
          ) : (
            <IconPin className="w-[18px] h-[18px] text-primary shrink-0" />
          )}
          <span className="font-label text-label-md text-on-surface-card break-words">{labelText}</span>
        </div>
        <div className="flex items-center gap-sm shrink-0">
          {entry.kind === "council" && entry.has_published_data && entry.latest_net_allocation_ngn ? (
            <span className="font-body text-body-sm text-primary tabular-nums whitespace-nowrap">
              {formatCompactNaira(entry.latest_net_allocation_ngn)}
              {entry.latest_sharing_month ? ` (${formatMonthShort(entry.latest_sharing_month)})` : ""}
            </span>
          ) : entry.kind === "council" ? (
            <span className="font-body text-label-sm text-on-demo-surface bg-demo-surface px-sm py-xs rounded-full whitespace-nowrap">
              No published figure
            </span>
          ) : (
            <span className="font-body text-body-sm text-slate whitespace-nowrap">
              {entry.has_published_data ? "Browse councils" : "Directory"}
            </span>
          )}
          <IconArrowRight className="w-4 h-4 text-primary hidden sm:block" />
        </div>
      </a>
    );
  };

  let cursor = 0;

  return (
    <div className="relative w-full">
      <form
        onSubmit={handleSubmit}
        className="flex flex-col sm:flex-row sm:items-center gap-sm bg-surface-card border border-rule rounded-md p-xs sm:pl-lg card-elevation focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/20"
      >
        <div className="flex items-center gap-sm flex-1 min-w-0 px-sm sm:px-0">
          <IconSearch className="w-[20px] h-[20px] text-slate shrink-0" />
          <label htmlFor={`${idPrefix}-input`} className="sr-only">
            {placeholder}
          </label>
          <input
            ref={inputRef}
            id={`${idPrefix}-input`}
            type="search"
            role="combobox"
            aria-expanded={showPanel}
            aria-controls={listboxId}
            aria-autocomplete="list"
            aria-activedescendant={activeIndex >= 0 ? `${idPrefix}-opt-${activeIndex}` : undefined}
            autoFocus={autoFocus}
            value={query}
            placeholder={placeholder}
            onFocus={() => setOpen(true)}
            onBlur={() => {
              if (!alwaysShowResults) {
                window.setTimeout(() => setOpen(false), 160);
              }
            }}
            onChange={(e) => {
              const next = e.target.value;
              setQuery(next);
              setOpen(true);
              setActiveIndex(-1);
              onQueryChange?.(next);
            }}
            onKeyDown={handleKeyDown}
            className="w-full min-h-[44px] bg-transparent border-0 font-body text-body-md text-on-surface-card placeholder:text-slate focus:outline-none p-0"
          />
        </div>
        <button
          type="submit"
          className="inline-flex items-center justify-center gap-sm min-h-[44px] px-xl rounded bg-primary text-on-primary font-label text-label-md shrink-0 hover:opacity-95 transition-opacity duration-state-change"
        >
          <span>{submitLabel}</span>
          <IconArrowRight className="w-4 h-4" />
        </button>
      </form>

      {showPanel && (
        <div
          id={listboxId}
          role="listbox"
          aria-label="Place search suggestions"
          onMouseDown={(e) => e.preventDefault()}
          className={`${
            alwaysShowResults ? "mt-md" : "absolute left-0 right-0 z-30 mt-sm"
          } bg-surface-card border border-rule rounded-xl card-elevation overflow-hidden divide-y divide-rule max-h-[380px] overflow-y-auto`}
        >
          {!hasQuery ? (
            <>
              <div className="px-lg py-xs bg-surface-container">
                <span className="font-label text-label-sm uppercase text-slate">Popular lookups</span>
              </div>
              {popularEntries.map((entry) => renderOption(entry, cursor++))}
            </>
          ) : grouped.totalCount === 0 ? (
            <div className="p-lg flex flex-col gap-xs">
              <p className="font-label text-label-md text-on-surface">
                No match found for “{query.trim()}”
              </p>
              <p className="font-body text-body-sm text-slate">
                Try searching for a state (such as Bayelsa, Delta, or FCT Abuja) or a council (such as Ekeremor, Burutu, or Obi).
              </p>
              <a
                href={buildHref({ name: "places" })}
                onClick={(e) => {
                  e.preventDefault();
                  setOpen(false);
                  navigateTo({ name: "places" });
                }}
                className="font-label text-label-sm text-primary hover:underline self-start pt-xs min-h-[44px] inline-flex items-center"
              >
                Browse all 36 states &amp; FCT →
              </a>
            </div>
          ) : (
            <>
              {grouped.usedFuzzyMatch && (
                <div className="px-lg py-xs bg-demo-surface/60 text-on-demo-surface font-body text-body-sm">
                  Showing canonical place names matching your spelling.
                </div>
              )}
              {grouped.jurisdictions.length > 0 && (
                <>
                  <div className="px-lg py-xs bg-surface-container">
                    <span className="font-label text-label-sm uppercase text-slate">States &amp; FCT</span>
                  </div>
                  {grouped.jurisdictions.map((entry) => renderOption(entry, cursor++))}
                </>
              )}
              {grouped.councils.length > 0 && (
                <>
                  <div className="px-lg py-xs bg-surface-container">
                    <span className="font-label text-label-sm uppercase text-slate">
                      Councils (LGAs &amp; FCT area councils)
                    </span>
                  </div>
                  {grouped.councils.map((entry) => renderOption(entry, cursor++))}
                </>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
};
