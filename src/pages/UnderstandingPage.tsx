import { CORRECTIONS_EMAIL, buildCorrectionsMailto } from "../lib/contact";
import React, { useEffect } from "react";
import { buildHref, navigateTo } from "../lib/router";
import type { PublicSiteIndex } from "../types/publicData";

interface UnderstandingPageProps {
  siteIndex: PublicSiteIndex;
  section?: string;
}

export const UnderstandingPage: React.FC<UnderstandingPageProps> = ({ siteIndex, section }) => {
  useEffect(() => {
    if (!section) return;
    const el = document.getElementById(section);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [section]);

  return (
    <div className="flex flex-col gap-2xl">
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-xl items-start">
        <div className="lg:col-span-7 flex flex-col gap-md">
          <h1 className="font-headline text-headline-lg-mobile sm:text-headline-lg text-on-surface">
            Understanding allocations
          </h1>
          <p className="font-body text-body-md sm:text-body-lg text-slate max-w-prose">
            {siteIndex.is_demo
              ? "Plain-language answers to what public monthly FAAC figures mean for residents, using Ekeremor’s July 2026 schedule as a worked example."
              : "Plain-language answers to what public monthly FAAC allocation figures mean for residents and how to verify every source."}
          </p>
        </div>

        <aside className="lg:col-span-5 bg-surface-card border border-rule rounded-xl card-elevation p-lg sm:p-xl flex flex-col gap-sm">
          {siteIndex.is_demo ? (
            <>
              <span className="font-label text-label-sm uppercase text-primary">
                Worked example · July 2026 (Demo)
              </span>
              <div className="flex items-baseline justify-between gap-md">
                <h2 className="font-headline text-headline-md text-on-surface">Ekeremor, Bayelsa</h2>
                <span className="font-amount text-title-lg text-primary tabular-nums">₦842.5m</span>
              </div>
              <p className="font-body text-body-sm text-slate">
                June 2026 revenue · Shared in July 2026 · +₦42.5m (+5.31%) from June.
              </p>
              <a
                href={buildHref({ name: "place", placeCode: "NG-BAYELSA-EKEREMOR", month: "2026-07" })}
                onClick={(e) => {
                  e.preventDefault();
                  navigateTo({ name: "place", placeCode: "NG-BAYELSA-EKEREMOR", month: "2026-07" });
                }}
                className="font-label text-label-md text-primary hover:underline self-start min-h-[44px] inline-flex items-center"
              >
                Open Ekeremor profile →
              </a>
            </>
          ) : (
            <>
              <span className="font-label text-label-sm uppercase text-primary">
                Latest published release
              </span>
              <h2 className="font-headline text-headline-md text-on-surface">
                {siteIndex.latest_sharing_month || "Explore approved releases"}
              </h2>
              <p className="font-body text-body-sm text-slate">
                Inspect exact council amounts, separate revenue and sharing months, and public source citations.
              </p>
              {siteIndex.featured_place_code ? (
                <a
                  href={buildHref({
                    name: "place",
                    placeCode: siteIndex.featured_place_code,
                    month: siteIndex.latest_sharing_month || undefined,
                  })}
                  onClick={(e) => {
                    e.preventDefault();
                    navigateTo({
                      name: "place",
                      placeCode: siteIndex.featured_place_code!,
                      month: siteIndex.latest_sharing_month || undefined,
                    });
                  }}
                  className="font-label text-label-md text-primary hover:underline self-start min-h-[44px] inline-flex items-center"
                >
                  Open featured council profile →
                </a>
              ) : (
                <a
                  href={buildHref({ name: "places" })}
                  onClick={(e) => {
                    e.preventDefault();
                    navigateTo({ name: "places" });
                  }}
                  className="font-label text-label-md text-primary hover:underline self-start min-h-[44px] inline-flex items-center"
                >
                  Explore places →
                </a>
              )}
            </>
          )}
        </aside>
      </section>

      <section className="bg-surface-card border border-rule rounded-xl card-elevation p-lg sm:p-2xl flex flex-col gap-lg">
        <h2 className="font-title text-title-lg text-on-surface">
          {siteIndex.is_demo ? "Questions residents ask about July" : "Questions residents ask"}
        </h2>
        <div className="divide-y divide-rule">
          {[
            {
              q: "What is FAAC?",
              a: "The Federation Account Allocation Committee (FAAC) meets each month to share federally collected revenue — such as statutory revenue and Value Added Tax (VAT) — between the federal government, states, and Nigeria’s 774 local governments (including the six FCT area councils).",
            },
            {
              q: "Why does the sharing month differ from the revenue month?",
              a: siteIndex.is_demo
                ? "Revenue is collected first and shared the following month. Ekeremor’s July 2026 demo figure (₦842.5m) comes from revenue collected in June 2026. LogaLab always displays both the sharing month and the revenue month so they are never confused."
                : "Revenue is collected first and shared the following month. LogaLab always displays both the sharing month and the revenue month so they are never confused.",
            },
            {
              q: "Does this mean my council received or spent this money?",
              a: "No. An allocation alone cannot establish spending, receipt in a bank account, or project delivery. It shows only the amount scheduled in the published national allocation release.",
            },
            {
              q: "How is the monthly change calculated?",
              a: siteIndex.is_demo
                ? "We compare the current sharing month’s net allocation against the immediately preceding sharing month using exact decimal arithmetic. In July 2026, Ekeremor’s ₦842.5m is ₦42.5m higher than June’s ₦800m — an increase of 5.31%. Changes are suppressed across missing months, partial coverage, changed council membership, or zero prior values."
                : "We compare the current sharing month’s net allocation against the immediately preceding sharing month using exact decimal arithmetic. Changes are suppressed across missing months, partial coverage, changed council membership, or zero prior values.",
            },
            {
              q: "Why is a month missing or a component labelled Unavailable?",
              a: siteIndex.is_demo
                ? "If a council row is absent from a public release — like Ekeremor in April 2026 — we leave a genuine gap rather than inserting zero. Likewise, when a component column does not appear in a schedule layout, we label it Unavailable rather than substituting another number."
                : "If a council row is absent from a public release, we leave a genuine gap rather than inserting zero. Likewise, when a component column does not appear in a schedule layout, we label it Unavailable rather than substituting another number.",
            },
          ].map((faq) => (
            <article key={faq.q} className="py-lg first:pt-0 last:pb-0 flex flex-col gap-xs max-w-prose">
              <h3 className="font-title text-title-md text-on-surface">{faq.q}</h3>
              <p className="font-body text-body-md text-slate">{faq.a}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="grid grid-cols-1 lg:grid-cols-12 gap-xl items-stretch">
        <div className="lg:col-span-7 bg-surface-card border border-rule rounded-xl card-elevation p-lg sm:p-xl flex flex-col gap-md">
          <h2 className="font-title text-title-lg text-on-surface">How to read the breakdown</h2>
          <p className="font-body text-body-md text-slate">
            Every net allocation is the sum of published components including any signed deductions:
          </p>
          <dl className="divide-y divide-rule text-body-sm">
            <div className="py-sm flex flex-wrap items-center justify-between gap-sm">
              <dt className="font-label text-on-surface">Net statutory</dt>
              <dd className="text-slate tabular-nums">
                {siteIndex.is_demo ? "₦510m · Core statutory share" : "Core statutory share"}
              </dd>
            </div>
            <div className="py-sm flex flex-wrap items-center justify-between gap-sm">
              <dt className="font-label text-on-surface">VAT</dt>
              <dd className="text-slate tabular-nums">
                {siteIndex.is_demo ? "₦310m · Value Added Tax share" : "Value Added Tax share"}
              </dd>
            </div>
            <div className="py-sm flex flex-wrap items-center justify-between gap-sm">
              <dt className="font-label text-on-surface">Augmentation</dt>
              <dd className="text-slate tabular-nums">
                {siteIndex.is_demo ? "₦22.5m · Supplementary balance" : "Supplementary balance when published"}
              </dd>
            </div>
            <div className="py-sm flex flex-wrap items-center justify-between gap-sm">
              <dt className="font-label text-on-surface">Net ecology &amp; signed deductions</dt>
              <dd className="text-slate tabular-nums">
                {siteIndex.is_demo
                  ? "₦0 · Explicitly shown when zero; deductions preserve negative sign"
                  : "Explicitly shown when zero; deductions preserve negative sign"}
              </dd>
            </div>
          </dl>
        </div>

        <div className="lg:col-span-5 flex flex-col gap-xl">
          <div id="corrections" className="scroll-mt-24 bg-surface-card border border-rule rounded-xl card-elevation p-lg sm:p-xl flex flex-col gap-sm">
            <h2 className="font-title text-title-lg text-on-surface">Verify &amp; request corrections</h2>
            <p className="font-body text-body-sm text-slate">
              Every figure cites its issuing body and report title in{" "}
              <a
                href={buildHref({ name: "data" })}
                onClick={(e) => {
                  e.preventDefault();
                  navigateTo({ name: "data" });
                }}
                className="text-primary font-label hover:underline"
              >
                Data &amp; sources
              </a>
              . Spot a discrepancy? Open “Report a problem” on any council profile to copy a prefilled report with the exact citation.
            </p>
          </div>

          <div id="about" className="scroll-mt-24 bg-surface-container border border-rule rounded-xl p-lg sm:p-xl flex flex-col gap-sm">
            <h2 className="font-title text-title-lg text-on-surface">About LogaLab</h2>
            <p className="font-body text-body-sm text-slate">
              LogaLab is an independent civic transparency project helping Nigerian residents read, verify, and share published local government allocation figures. Not affiliated with any government agency.
            </p>
          </div>
        </div>
      </section>

      <section className="grid grid-cols-1 md:grid-cols-2 gap-xl">
        <div id="privacy" className="scroll-mt-24 bg-surface-card border border-rule rounded-xl card-elevation p-lg sm:p-xl flex flex-col gap-sm">
          <h2 className="font-title text-title-lg text-on-surface">Privacy</h2>
          <p className="font-body text-body-sm text-slate">
            LogaLab Public requires no account, sets no tracking cookies, and serves only precomputed public allocation summaries. Any aggregate usage counts (such as successful lookups, source opens, or chart saves) collect no personal identifiers or share recipients and honour browser Do Not Track settings. Sending a correction never subscribes you to any newsletter or alert list.
          </p>
        </div>

        <div id="contact" className="scroll-mt-24 bg-surface-card border border-rule rounded-xl card-elevation p-lg sm:p-xl flex flex-col gap-sm">
          <h2 className="font-title text-title-lg text-on-surface">Contact</h2>
          <p className="font-body text-body-sm text-slate">
            To report a possible error in a published figure, email{" "}
            <a href={buildCorrectionsMailto("LogaLab figure report", "")} className="text-primary underline">
              {CORRECTIONS_EMAIL}
            </a>
            . Include the page link or the citation copied from the source panel. Do not send personal details, phone numbers, or bank information. Sending an email never signs you up for alerts.
            {siteIndex.is_demo ? " This is a demo preview: reports about illustrative figures are not processed." : ""}
          </p>
        </div>
      </section>
    </div>
  );
};
