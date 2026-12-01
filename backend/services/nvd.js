// Software vulnerability check with the National Vulnerability Database (R5).
//
// For each program in config/products.json, the known vulnerabilities
// (CVEs) are downloaded from the NVD API 2.0 and stored, with the version
// ranges each CVE affects (migration 003). A user's software version is
// then matched against those ranges locally, so scoring never waits for
// the NVD and works the same when it is slow or down (NF3).
//
// Each program is downloaded again at most once a day (NF6). If a
// download fails, the last good data is kept; if there has never been a
// good download, the program stays "Can't check" (DR12).

const config = require("../config/sources.json").nvd;
const { compareVersions } = require("./endOfLife");

const BASE_URL = process.env.NVD_API_URL || config.baseUrl;
const CACHE_MS = config.cacheHours * 60 * 60 * 1000;
const RETRY_MS = config.retryMinutes * 60 * 1000;

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

// ---------------------------------------------------------------- parsing

// CVSS score and severity, preferring CVSS 3.1, then 3.0, 4.0 and 2.0,
// and the NVD's own ("Primary") score over other sources.
function pickCvss(metrics = {}) {
  for (const key of ["cvssMetricV31", "cvssMetricV30", "cvssMetricV40", "cvssMetricV2"]) {
    const list = metrics[key];
    if (!Array.isArray(list) || list.length === 0) continue;

    const metric = list.find(item => item.type === "Primary") || list[0];
    const score = metric?.cvssData?.baseScore;
    if (typeof score !== "number") continue;

    return {
      score,
      severity: metric.cvssData.baseSeverity || metric.baseSeverity || null
    };
  }
  return { score: null, severity: null };
}

// "cpe:2.3:a:google:chrome:*:*:..." -> ["cpe", "2.3", "a", "google", "chrome", "*", ...]
// Colons escaped with a backslash are part of a value, not separators.
function splitCpe(criteria) {
  return String(criteria).split(/(?<!\\):/).map(part => part.replace(/\\(.)/g, "$1"));
}

function clip(value, length = 100) {
  return value == null ? null : String(value).slice(0, length);
}

/*
 * Version ranges a cpeMatch entry gives for one of the program's CPEs,
 * or null if the entry is about another product or is not vulnerable
 * (for example "only when running on Windows" entries).
 */
function rangeFromMatch(match, cpes) {
  if (!match || match.vulnerable !== true) return null;

  const parts = splitCpe(match.criteria);
  const cpe = `${parts[3]}:${parts[4]}`;
  if (!cpes.includes(cpe)) return null;

  const version = parts[5];
  if (version === "-") return null;

  const range = {
    cpe,
    versionExact: version && version !== "*" ? clip(version) : null,
    startIncluding: clip(match.versionStartIncluding),
    startExcluding: clip(match.versionStartExcluding),
    endIncluding: clip(match.versionEndIncluding),
    endExcluding: clip(match.versionEndExcluding)
  };
  return hasVersionInfo(range) ? range : null;
}

/*
 * Turns one NVD API response into CVEs for the given CPEs:
 * [{ cveId, summary, cvss, severity, published, lastModified, ranges }]
 * Rejected CVEs and CVEs with no range for these CPEs are skipped.
 */
function parseCves(json, cpes) {
  const results = [];

  for (const { cve } of json?.vulnerabilities ?? []) {
    if (!cve?.id || cve.vulnStatus === "Rejected") continue;

    const ranges = [];
    const seen = new Set();
    for (const configuration of cve.configurations ?? []) {
      for (const node of configuration.nodes ?? []) {
        for (const match of node.cpeMatch ?? []) {
          const range = rangeFromMatch(match, cpes);
          if (!range) continue;
          const key = JSON.stringify(range);
          if (!seen.has(key)) {
            seen.add(key);
            ranges.push(range);
          }
        }
      }
    }
    if (ranges.length === 0) continue;

    const { score, severity } = pickCvss(cve.metrics);
    const summary = (cve.descriptions ?? []).find(item => item.lang === "en")?.value ?? null;

    results.push({
      cveId: cve.id,
      summary: summary ? summary.slice(0, 2000) : null,
      cvss: score,
      severity,
      published: cve.published ?? null,
      lastModified: cve.lastModified ?? null,
      ranges
    });
  }

  return results;
}

// ---------------------------------------------------------------- matching

/*
 * Whether an NVD entry says which versions are affected. Entries with no
 * version and no bounds are mostly old records that list a program as a
 * platform (for example 2012 TLS attacks listing every Chrome); counting
 * them would flag even the newest version, so they are skipped.
 */
function hasVersionInfo(range) {
  return Boolean(
    range.versionExact || range.startIncluding || range.startExcluding ||
    range.endIncluding || range.endExcluding
  );
}

/*
 * Whether a user's version falls in a range. An exact version must be
 * equal; bounds may be inclusive or exclusive. Ranges without any
 * version information never match (see hasVersionInfo).
 */
function versionMatches(version, range) {
  const value = String(version ?? "").trim();
  if (!/\d/.test(value) || !hasVersionInfo(range)) return false;

  if (range.versionExact) {
    return compareVersions(value, range.versionExact) === 0;
  }
  if (range.startIncluding && compareVersions(value, range.startIncluding) < 0) return false;
  if (range.startExcluding && compareVersions(value, range.startExcluding) <= 0) return false;
  if (range.endIncluding && compareVersions(value, range.endIncluding) > 0) return false;
  if (range.endExcluding && compareVersions(value, range.endExcluding) >= 0) return false;
  return true;
}

/*
 * CVEs from stored rows that affect a version:
 * { cvss, severity, count, cves: [top five by score] }
 * cvss is 0 when no known CVE affects the version.
 */
function summarizeMatches(rows, version) {
  const byCve = new Map();
  for (const row of rows) {
    if (byCve.has(row.cveId) || !versionMatches(version, row)) continue;
    byCve.set(row.cveId, { id: row.cveId, cvss: row.cvss, severity: row.severity });
  }

  const cves = [...byCve.values()].sort((a, b) => (b.cvss ?? -1) - (a.cvss ?? -1));
  const top = cves.find(item => typeof item.cvss === "number");

  return {
    cvss: top ? top.cvss : 0,
    severity: top ? top.severity : null,
    count: cves.length,
    cves: cves.slice(0, 5)
  };
}

// ---------------------------------------------------------------- NVD API

// One shared pace for every request (script, background downloads and
// several CVE pages alike), so the NVD's rate limit is never exceeded.
let nextRequestAt = 0;

async function throttle(delay, wait) {
  const now = Date.now();
  const at = Math.max(now, nextRequestAt);
  nextRequestAt = at + delay;
  if (at > now) await wait(at - now);
}

async function fetchPage(url, { fetchImpl, apiKey }) {
  const response = await fetchImpl(url, {
    headers: apiKey ? { apiKey } : {},
    signal: AbortSignal.timeout(config.timeoutMs)
  });
  if (!response.ok) {
    throw new Error(`NVD returned ${response.status}`);
  }
  return response.json();
}

/*
 * All CVEs for one CPE (vendor:product), following the NVD's pages and
 * waiting between requests to stay under its rate limit.
 */
async function fetchCpe(cpe, {
  fetchImpl = fetch,
  apiKey = process.env.NVD_API_KEY,
  wait = sleep
} = {}) {
  const delay = apiKey ? config.delayMsWithKey : config.delayMsWithoutKey;
  const results = [];
  let startIndex = 0;
  let total = Infinity;

  while (startIndex < total) {
    await throttle(delay, wait);

    const url = `${BASE_URL}?virtualMatchString=${encodeURIComponent(`cpe:2.3:a:${cpe}`)}` +
      `&resultsPerPage=${config.resultsPerPage}&startIndex=${startIndex}`;
    const page = await fetchPage(url, { fetchImpl, apiKey });

    results.push(...parseCves(page, [cpe]));
    total = Number(page.totalResults) || 0;
    const size = Number(page.resultsPerPage) || (page.vulnerabilities?.length ?? 0);
    if (size === 0) break;
    startIndex += size;
  }

  return results;
}

// ---------------------------------------------------------------- storage

/*
 * Database access for the NVD data (tables from migration 003).
 * Kept separate so the logic above can be tested with a stub store.
 */
function createStore(pool) {
  return {
    async getState(productId) {
      const result = await pool.query(
        `SELECT last_synced_at, last_status
         FROM source_sync_state
         WHERE source_name = $1`,
        [`nvd:${productId}`]
      );
      const row = result.rows[0];
      return row ? { lastSyncedAt: row.last_synced_at, lastStatus: row.last_status } : null;
    },

    async getRanges(cpes) {
      const result = await pool.query(
        `SELECT r.cve_id, r.version_exact, r.start_including, r.start_excluding,
                r.end_including, r.end_excluding, v.cvss_score, v.severity
         FROM vulnerability_ranges r
         JOIN vulnerabilities v ON v.cve_id = r.cve_id
         WHERE r.cpe = ANY($1)`,
        [cpes]
      );
      return result.rows.map(row => ({
        cveId: row.cve_id,
        versionExact: row.version_exact,
        startIncluding: row.start_including,
        startExcluding: row.start_excluding,
        endIncluding: row.end_including,
        endExcluding: row.end_excluding,
        cvss: row.cvss_score === null ? null : Number(row.cvss_score),
        severity: row.severity
      }));
    },

    // Replaces a program's ranges with a fresh download, all or nothing.
    async saveProduct(product, cves) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");

        if (cves.length > 0) {
          await client.query(
            `INSERT INTO vulnerabilities
               (cve_id, summary, cvss_score, severity, published_at, last_modified)
             SELECT * FROM unnest($1::text[], $2::text[], $3::numeric[],
                                  $4::text[], $5::timestamptz[], $6::timestamptz[])
             ON CONFLICT (cve_id) DO UPDATE
               SET summary = EXCLUDED.summary,
                   cvss_score = EXCLUDED.cvss_score,
                   severity = EXCLUDED.severity,
                   published_at = EXCLUDED.published_at,
                   last_modified = EXCLUDED.last_modified`,
            [
              cves.map(c => c.cveId),
              cves.map(c => c.summary),
              cves.map(c => c.cvss),
              cves.map(c => c.severity),
              cves.map(c => c.published),
              cves.map(c => c.lastModified)
            ]
          );
        }

        await client.query(
          "DELETE FROM vulnerability_ranges WHERE cpe = ANY($1)",
          [product.cpes]
        );

        const ranges = cves.flatMap(c => c.ranges.map(r => ({ ...r, cveId: c.cveId })));
        if (ranges.length > 0) {
          await client.query(
            `INSERT INTO vulnerability_ranges
               (cve_id, cpe, version_exact, start_including, start_excluding,
                end_including, end_excluding)
             SELECT * FROM unnest($1::text[], $2::text[], $3::text[], $4::text[],
                                  $5::text[], $6::text[], $7::text[])`,
            [
              ranges.map(r => r.cveId),
              ranges.map(r => r.cpe),
              ranges.map(r => r.versionExact),
              ranges.map(r => r.startIncluding),
              ranges.map(r => r.startExcluding),
              ranges.map(r => r.endIncluding),
              ranges.map(r => r.endExcluding)
            ]
          );
        }

        await client.query(
          `INSERT INTO source_sync_state
             (source_name, last_synced_at, last_status, item_count, last_error)
           VALUES ($1, now(), 'ok', $2, NULL)
           ON CONFLICT (source_name) DO UPDATE
             SET last_synced_at = now(), last_status = 'ok',
                 item_count = EXCLUDED.item_count, last_error = NULL`,
          [`nvd:${product.id}`, cves.length]
        );

        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
    },

    // Records a failed download, keeping the last good data and its date.
    async saveError(product, message) {
      await pool.query(
        `INSERT INTO source_sync_state (source_name, last_status, last_error)
         VALUES ($1, 'error', $2)
         ON CONFLICT (source_name) DO UPDATE
           SET last_status = 'error', last_error = EXCLUDED.last_error`,
        [`nvd:${product.id}`, String(message).slice(0, 500)]
      );
    }
  };
}

// ---------------------------------------------------------------- sync

/*
 * Downloads a program's CVEs and stores them.
 * Returns { ok: true, count } or { ok: false, error } - never throws.
 */
async function syncProduct(product, { store, ...fetchOptions }) {
  try {
    const cves = [];
    for (const cpe of product.cpes) {
      cves.push(...await fetchCpe(cpe, fetchOptions));
    }

    // A CVE can list several of the program's CPEs: keep one copy.
    const merged = new Map();
    for (const cve of cves) {
      const existing = merged.get(cve.cveId);
      if (existing) existing.ranges.push(...cve.ranges);
      else merged.set(cve.cveId, { ...cve, ranges: [...cve.ranges] });
    }

    await store.saveProduct(product, [...merged.values()]);
    return { ok: true, count: merged.size };
  } catch (error) {
    console.error(`NVD download failed for ${product.name}:`, error.message);
    try {
      await store.saveError(product, error.message);
    } catch (saveError) {
      console.error("Could not record the NVD error:", saveError.message);
    }
    return { ok: false, error: error.message };
  }
}

const inFlight = new Map();
const lastAttempt = new Map();

function isFresh(state, now = Date.now()) {
  return Boolean(state?.lastSyncedAt) &&
    now - new Date(state.lastSyncedAt).getTime() < CACHE_MS;
}

/*
 * Starts a download in the background if a program's data is missing or
 * older than a day. Never waits for it. One download per program at a
 * time, and failed programs are retried after a pause.
 */
function refreshInBackground(product, state, options, now = Date.now()) {
  if (isFresh(state, now) || inFlight.has(product.id)) return null;
  if (now - (lastAttempt.get(product.id) ?? -Infinity) < RETRY_MS) return null;

  lastAttempt.set(product.id, now);
  const job = syncProduct(product, options).finally(() => inFlight.delete(product.id));
  inFlight.set(product.id, job);
  return job;
}

function resetBackgroundState() {
  inFlight.clear();
  lastAttempt.clear();
  nextRequestAt = 0;
}

/*
 * Known vulnerabilities for a program version, from stored data:
 * { cvss, severity, count, cves, lastSyncedAt } or null when the program
 * has never been downloaded. Refreshes old data in the background.
 */
async function checkSoftwareVersion(product, version, { store, background = true, ...options }) {
  const state = await store.getState(product.id);
  if (background) refreshInBackground(product, state, { store, ...options });
  if (!state?.lastSyncedAt) return null;

  const rows = await store.getRanges(product.cpes);
  return { ...summarizeMatches(rows, version), lastSyncedAt: state.lastSyncedAt };
}

module.exports = {
  pickCvss,
  splitCpe,
  parseCves,
  versionMatches,
  summarizeMatches,
  fetchCpe,
  createStore,
  syncProduct,
  isFresh,
  refreshInBackground,
  resetBackgroundState,
  checkSoftwareVersion
};
