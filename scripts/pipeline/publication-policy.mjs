/**
 * Configurable publication modes for LogaLab Public builds.
 *
 * Pilot default ("charts_tables"): interactive charts, exact selectable amounts,
 * accessible tables, copyable links & citations, verified original government source
 * links, and 1080x1080 branded PNG cards. Omits bulk CSV, bulk JSON, checksums, and
 * complete monthly row arrays from static assets.
 */

export const DEFAULT_PUBLICATION_MODE = "charts_tables";
export const VALID_PUBLICATION_MODES = new Set(["charts_tables", "filtered_csv", "bulk_exports"]);

export function resolvePublicationPolicy(rawMode) {
  const mode = String(rawMode || process.env.LOGALAB_PUBLICATION_MODE || DEFAULT_PUBLICATION_MODE)
    .trim()
    .toLowerCase();
  if (!VALID_PUBLICATION_MODES.has(mode)) {
    throw new Error(
      `Invalid publication mode "${mode}". Expected one of: ${[...VALID_PUBLICATION_MODES].join(", ")}.`
    );
  }
  return {
    mode,
    charts_and_tables: true,
    branded_png: true,
    copy_links_and_citations: true,
    original_source_links: true,
    filtered_csv: mode === "filtered_csv" || mode === "bulk_exports",
    bulk_exports: mode === "bulk_exports",
  };
}
