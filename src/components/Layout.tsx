import React, { useRef, useState } from "react";
import { buildHref, navigateTo, type AppRoute } from "../lib/router";
import type { SearchIndexEntry } from "../types/publicData";
import { DemoNotice } from "./DemoNotice";
import { IconClose, IconMenu, IconSearch, LogaLabMark } from "./Icons";
import { PlaceSearch } from "./PlaceSearch";
import { useDialogFocusTrap } from "./useDialogFocusTrap";

interface LayoutProps {
  route: AppRoute;
  demoNotice: string | null;
  searchEntries: SearchIndexEntry[];
  bulkExportsEnabled?: boolean;
  children: React.ReactNode;
}

const NAV_ITEMS: Array<{ key: AppRoute["name"]; label: string; route: AppRoute }> = [
  { key: "places", label: "Explore places", route: { name: "places" } },
  { key: "compare", label: "Compare", route: { name: "compare" } },
  { key: "data", label: "Data & sources", route: { name: "data" } },
  { key: "understanding", label: "Understanding allocations", route: { name: "understanding" } },
];

export const Layout: React.FC<LayoutProps> = ({ route, demoNotice, searchEntries, bulkExportsEnabled = false, children }) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLDivElement>(null);

  useDialogFocusTrap({ active: menuOpen, onClose: () => setMenuOpen(false), containerRef: menuRef });
  useDialogFocusTrap({ active: searchOpen, onClose: () => setSearchOpen(false), containerRef: searchRef });

  const isNavActive = (key: AppRoute["name"]) => {
    if (key === "places") {
      return route.name === "places" || route.name === "jurisdiction" || route.name === "place";
    }
    return route.name === key;
  };

  const handleNavClick = (event: React.MouseEvent<HTMLAnchorElement>, target: AppRoute) => {
    event.preventDefault();
    setMenuOpen(false);
    setSearchOpen(false);
    navigateTo(target);
  };

  return (
    <div className="min-h-screen flex flex-col bg-surface text-on-surface">
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>

      <header className="bg-surface-card border-b border-rule sticky top-0 z-40">
        <div className="max-w-[1240px] mx-auto px-page-mobile sm:px-2xl py-md lg:py-lg flex items-center justify-between gap-lg">
          <a
            href={buildHref({ name: "home" })}
            onClick={(e) => handleNavClick(e, { name: "home" })}
            className="inline-flex items-center gap-sm sm:gap-md rounded-sm min-h-[44px]"
          >
            <LogaLabMark className="w-8 h-8" />
            <span className="font-title text-title-lg text-on-surface">LogaLab</span>
          </a>

          <nav aria-label="Primary navigation" className="hidden lg:flex items-center gap-2xl">
            {NAV_ITEMS.map((item) => {
              const active = isNavActive(item.key);
              return (
                <a
                  key={item.key}
                  href={buildHref(item.route)}
                  aria-current={active ? "page" : undefined}
                  onClick={(e) => handleNavClick(e, item.route)}
                  className={`font-label text-label-md transition-colors duration-state-change whitespace-nowrap py-xs ${
                    active
                      ? "text-primary underline underline-offset-8 decoration-2"
                      : "text-on-surface hover:text-primary"
                  }`}
                >
                  {item.label}
                </a>
              );
            })}
          </nav>

          <div className="hidden lg:flex items-center">
            <DemoNotice notice={demoNotice} />
          </div>

          <div className="flex lg:hidden items-center gap-xs">
            <button
              type="button"
              aria-label="Open search"
              onClick={() => setSearchOpen(true)}
              className="w-[44px] h-[44px] inline-flex items-center justify-center rounded text-on-surface hover:bg-surface-container"
            >
              <IconSearch className="w-5 h-5" />
            </button>
            <button
              type="button"
              aria-label="Open menu"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen(true)}
              className="w-[44px] h-[44px] inline-flex items-center justify-center rounded text-on-surface hover:bg-surface-container"
            >
              <IconMenu className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Persistent mobile demo notice banner */}
        <div className="lg:hidden">
          <DemoNotice notice={demoNotice} banner />
        </div>
      </header>

      <main
        id="main-content"
        tabIndex={-1}
        className="flex-1 max-w-[1240px] w-full mx-auto px-page-mobile sm:px-2xl py-xl lg:py-2xl outline-none"
      >
        {children}
      </main>

      <footer className="border-t border-rule bg-surface-card mt-section">
        <div className="max-w-[1240px] mx-auto px-page-mobile sm:px-2xl py-2xl flex flex-col lg:flex-row items-start lg:items-center justify-between gap-xl">
          <div className="flex flex-col gap-xs">
            <span className="font-title text-title-md text-on-surface">LogaLab</span>
            <p className="font-body text-body-sm text-slate">
              Independent civic transparency project. Not affiliated with any government agency.
            </p>
          </div>
          <nav aria-label="Footer navigation" className="flex flex-wrap items-center gap-x-xl gap-y-sm">
            <a
              href={buildHref({ name: "understanding", section: "about" })}
              onClick={(e) => handleNavClick(e, { name: "understanding", section: "about" })}
              className="font-body text-body-sm text-primary hover:underline min-h-[44px] inline-flex items-center"
            >
              About LogaLab
            </a>
            <a
              href={buildHref({ name: "data" })}
              onClick={(e) => handleNavClick(e, { name: "data" })}
              className="font-body text-body-sm text-primary hover:underline min-h-[44px] inline-flex items-center"
            >
              {bulkExportsEnabled ? "Download data" : "Data & sources"}
            </a>
            <a
              href={buildHref({ name: "understanding", section: "corrections" })}
              onClick={(e) => handleNavClick(e, { name: "understanding", section: "corrections" })}
              className="font-body text-body-sm text-primary hover:underline min-h-[44px] inline-flex items-center"
            >
              Corrections
            </a>
            <a
              href={buildHref({ name: "understanding", section: "privacy" })}
              onClick={(e) => handleNavClick(e, { name: "understanding", section: "privacy" })}
              className="font-body text-body-sm text-primary hover:underline min-h-[44px] inline-flex items-center"
            >
              Privacy
            </a>
            <a
              href={buildHref({ name: "understanding", section: "contact" })}
              onClick={(e) => handleNavClick(e, { name: "understanding", section: "contact" })}
              className="font-body text-body-sm text-primary hover:underline min-h-[44px] inline-flex items-center"
            >
              Contact
            </a>
          </nav>
        </div>
      </footer>

      {/* Mobile full-screen search modal */}
      {searchOpen && (
        <div
          className="fixed inset-0 z-50 bg-surface flex flex-col"
          role="dialog"
          aria-modal="true"
          aria-label="Search Nigerian states and councils"
        >
          <div ref={searchRef} className="flex flex-col h-full">
            <div className="bg-surface-card border-b border-rule px-page-mobile py-md flex items-center justify-between gap-md">
              <span className="font-title text-title-md text-on-surface">Search places</span>
              <button
                type="button"
                aria-label="Close search"
                onClick={() => setSearchOpen(false)}
                className="w-[44px] h-[44px] inline-flex items-center justify-center rounded text-on-surface hover:bg-surface-container"
              >
                <IconClose className="w-5 h-5" />
              </button>
            </div>
            <DemoNotice notice={demoNotice} banner />
            <div className="p-page-mobile flex-1 overflow-y-auto">
              <PlaceSearch
                entries={searchEntries}
                autoFocus
                alwaysShowResults
                idPrefix="mobile-search"
                onSelectEntry={(entry) => {
                  setSearchOpen(false);
                  if (entry.kind === "jurisdiction") {
                    navigateTo({ name: "jurisdiction", slug: entry.jurisdiction_slug });
                  } else {
                    navigateTo({
                      name: "place",
                      placeCode: entry.id,
                      month: entry.latest_sharing_month || undefined,
                    });
                  }
                }}
                onExploreSubmit={(q) => {
                  setSearchOpen(false);
                  navigateTo({ name: "places", query: q.trim() || undefined });
                }}
              />
            </div>
          </div>
        </div>
      )}

      {/* Mobile navigation drawer */}
      {menuOpen && (
        <div
          className="fixed inset-0 z-50 bg-on-surface/40 flex justify-end"
          role="dialog"
          aria-modal="true"
          aria-label="Navigation menu"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMenuOpen(false);
          }}
        >
          <div
            ref={menuRef}
            className="w-full max-w-[320px] bg-surface-card h-full border-l border-rule flex flex-col"
          >
            <div className="px-page-mobile py-md border-b border-rule flex items-center justify-between">
              <span className="font-title text-title-md text-on-surface">Menu</span>
              <button
                type="button"
                aria-label="Close menu"
                onClick={() => setMenuOpen(false)}
                className="w-[44px] h-[44px] inline-flex items-center justify-center rounded text-on-surface hover:bg-surface-container"
              >
                <IconClose className="w-5 h-5" />
              </button>
            </div>
            <DemoNotice notice={demoNotice} banner />
            <nav aria-label="Mobile navigation" className="p-page-mobile flex flex-col gap-xs">
              <a
                href={buildHref({ name: "home" })}
                onClick={(e) => handleNavClick(e, { name: "home" })}
                className={`min-h-[48px] px-md rounded-lg flex items-center font-label text-label-md ${
                  route.name === "home" ? "bg-mint text-primary" : "text-on-surface hover:bg-surface-container"
                }`}
              >
                Home
              </a>
              {NAV_ITEMS.map((item) => {
                const active = isNavActive(item.key);
                return (
                  <a
                    key={item.key}
                    href={buildHref(item.route)}
                    aria-current={active ? "page" : undefined}
                    onClick={(e) => handleNavClick(e, item.route)}
                    className={`min-h-[48px] px-md rounded-lg flex items-center font-label text-label-md ${
                      active ? "bg-mint text-primary" : "text-on-surface hover:bg-surface-container"
                    }`}
                  >
                    {item.label}
                  </a>
                );
              })}
            </nav>
          </div>
        </div>
      )}
    </div>
  );
};
