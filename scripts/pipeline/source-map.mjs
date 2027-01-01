/**
 * Reviewed public-source mapping keyed to primary workbook document + release version.
 * Only verified https links to approved public publishers are allowed.
 * Supporting PDFs are kept separate. For live/production releases, generic source fallback is disabled.
 */
import fs from "node:fs";

const BLOCKED_HOSTS = [
  /drive\.google\./i,
  /docs\.google\./i,
  /googleusercontent\./i,
  /supabase\./i,
  /onrender\.com$/i,
  /egberi\.com$/i,
  /admin(?:-staging)?\.logalab\.ng$/i,
];

function urlEndsWithZip(rawUrl) {
  if (!rawUrl) return false;
  try {
    return new URL(rawUrl).pathname.toLowerCase().endsWith(".zip");
  } catch {
    return false;
  }
}

export function validateSourceMap(raw, label = "source map") {
  if (!Array.isArray(raw)) throw new Error(`${label}: must be a JSON array`);
  const seen = new Set();
  for (const e of raw) {
    const ctx = `${label}[${e?.sharing_month}/v${e?.release_version}]`;
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(e?.sharing_month || "")) throw new Error(`${ctx}: invalid sharing_month`);
    if (!Number.isInteger(e.release_version) || e.release_version < 1) throw new Error(`${ctx}: invalid release_version`);
    if (!/^[a-f0-9]{64}$/i.test(e.document_sha256 || "")) {
      throw new Error(`${ctx}: document_sha256 required to key the link to a primary workbook document`);
    }
    if (!e.publisher || !e.report_title) throw new Error(`${ctx}: publisher and report_title required`);
    if (e.role !== undefined && e.role !== null && e.role !== "workbook" && e.role !== "primary_workbook") {
      throw new Error(`${ctx}: source map accepts originating workbook entries only (keep supporting PDFs separate)`);
    }
    if (e.zip_member !== undefined && e.zip_member !== null && (typeof e.zip_member !== "string" || !e.zip_member.trim())) {
      throw new Error(`${ctx}: zip_member must be a non-empty string or null`);
    }
    if (/@/.test(`${e.publisher}${e.report_title}${e.zip_member || ""}`)) {
      throw new Error(`${ctx}: email-like text not allowed`);
    }
    if (e.public_url !== null && e.public_url !== undefined) {
      let u;
      try {
        u = new URL(e.public_url);
      } catch {
        throw new Error(`${ctx}: public_url is not a valid URL`);
      }
      if (u.protocol !== "https:" || u.username || u.password) {
        throw new Error(`${ctx}: public_url must be plain https`);
      }
      if (BLOCKED_HOSTS.some((re) => re.test(u.hostname))) {
        throw new Error(`${ctx}: public_url host is not an approved public publisher`);
      }
      if (e.verified !== true) throw new Error(`${ctx}: public_url must be marked verified: true`);
      const hasZipMember = typeof (e.zip_member || e.original_publisher_zip_entry) === "string" && String(e.zip_member || e.original_publisher_zip_entry).trim().length > 0;
      if ((urlEndsWithZip(e.public_url) || e.publisher_is_archive === true) && !hasZipMember) {
        throw new Error(`${ctx}: zip_member is required when public_url points to a publisher archive (including extensionless download endpoints)`);
      }
    }
    const key = `${e.sharing_month}|${e.release_version}`;
    if (seen.has(key)) throw new Error(`${ctx}: duplicate mapping`);
    seen.add(key);
  }
  return raw;
}

export function loadSourceMap(filePath, { required = false } = {}) {
  if (!filePath) {
    if (required) {
      throw new Error("Reviewed source map (--sources) is required for live/production releases");
    }
    return [];
  }
  if (!fs.existsSync(filePath)) throw new Error(`Source map not found: ${filePath}`);
  return validateSourceMap(JSON.parse(fs.readFileSync(filePath, "utf8")), filePath);
}

/**
 * Resolve public source metadata for a primary workbook.
 * When requireVerified is true (production/live releases), a verified primary workbook mapping
 * matching month, version, document digest, and archive zip_member (where applicable) is mandatory;
 * generic source fallback is strictly disabled.
 */
export function resolveSource(
  map,
  { sharingMonth, releaseVersion, documentSha256, expectedZipMember = null, requireVerified = true }
) {
  const ctx = `${sharingMonth}/v${releaseVersion}`;
  if (requireVerified && !/^[a-f0-9]{64}$/i.test(documentSha256 || "")) {
    throw new Error(`Bundle ${ctx}: missing primary_workbook SHA-256 digest required for verified source matching`);
  }

  const hit = map.find((e) => e.sharing_month === sharingMonth && e.release_version === releaseVersion);
  if (!hit) {
    if (requireVerified) {
      throw new Error(
        `Missing verified primary workbook source mapping for ${ctx} (generic source fallback is disabled for live releases)`
      );
    }
    return {
      issuingBody: "Official government allocation report",
      reportTitle: `Official allocation schedule · ${sharingMonth}`,
      publicUrl: null,
      zipMember: null,
    };
  }

  if (documentSha256 && hit.document_sha256.toLowerCase() !== String(documentSha256).toLowerCase()) {
    throw new Error(`Source map entry ${ctx} does not match the bundle's document digest`);
  }

  if (requireVerified) {
    if (hit.verified !== true || !hit.public_url) {
      throw new Error(`Source map entry ${ctx} must include a verified primary workbook public_url`);
    }
  }

  const mappedZipMember = hit.zip_member ? hit.zip_member.trim() : null;
  const expectedMember = expectedZipMember ? String(expectedZipMember).trim() : null;
  if (urlEndsWithZip(hit.public_url) && !mappedZipMember) {
    throw new Error(`Source map entry ${ctx}: archive public_url requires a non-empty zip_member`);
  }
  if (expectedMember && mappedZipMember !== expectedMember) {
    throw new Error(
      `Source map zip_member mismatch for ${ctx}: expected "${expectedMember}", got "${mappedZipMember || "(none)"}"`
    );
  }

  return {
    issuingBody: hit.publisher,
    reportTitle: hit.report_title,
    publicUrl: hit.public_url || null,
    zipMember: mappedZipMember,
  };
}
