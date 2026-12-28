import contact from "../config/public-contact.json";

/** The single owner-approved public corrections address. Change only in src/config/public-contact.json. */
export const CORRECTIONS_EMAIL: string = contact.corrections_email;

export function buildCorrectionsMailto(subject: string, body: string): string {
  return `mailto:${CORRECTIONS_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}
