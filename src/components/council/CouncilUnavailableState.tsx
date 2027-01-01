import React from "react";
import { formatMonthLong } from "../../lib/periods";
import { buildHref, navigateTo } from "../../lib/router";
import type { PublicCouncilPeriodRecord, PublicPlaceHistory } from "../../types/publicData";

interface CouncilUnavailableStateProps {
  data: PublicPlaceHistory;
  selectedMonth: string;
  monthKnown: boolean;
  selectionProblem: string;
  releasesForMonth: PublicCouncilPeriodRecord[];
  allMonthsSorted: string[];
}

export const CouncilUnavailableState: React.FC<CouncilUnavailableStateProps> = ({
  data,
  selectedMonth,
  monthKnown,
  selectionProblem,
  releasesForMonth,
  allMonthsSorted,
}) => {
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
};
