declare const __LOGALAB_CORRECTIONS_EMAIL__: string;

/** The single owner-approved public corrections address injected at build time (default corrections@egberi.com; configurable to corrections@logalab.ng). */
export const CORRECTIONS_EMAIL: string = __LOGALAB_CORRECTIONS_EMAIL__;

export function buildCorrectionsMailto(subject: string, body: string): string {
  return `mailto:${CORRECTIONS_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}
