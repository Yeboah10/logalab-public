import React from "react";

interface DemoNoticeProps {
  notice: string | null;
  compact?: boolean;
  banner?: boolean;
}

export const DemoNotice: React.FC<DemoNoticeProps> = ({ notice, compact = false, banner = false }) => {
  if (!notice) return null;

  if (banner) {
    return (
      <div
        role="note"
        aria-label="Demo data notice"
        className="w-full bg-demo-surface text-on-demo-surface border-b border-rule px-lg py-xs flex items-center justify-center gap-xs"
      >
        <span className="w-2 h-2 rounded-full bg-sun inline-block shrink-0" aria-hidden="true" />
        <span className="font-label text-label-sm">{notice}</span>
      </div>
    );
  }

  return (
    <span
      role="note"
      className={`inline-flex items-center gap-xs bg-demo-surface text-on-demo-surface border border-rule rounded-full shrink-0 ${
        compact ? "px-sm py-xs text-label-sm" : "px-md py-sm text-label-sm"
      } font-label`}
    >
      <span className="w-2 h-2 rounded-full bg-sun inline-block shrink-0" aria-hidden="true" />
      <span>{notice}</span>
    </span>
  );
};
