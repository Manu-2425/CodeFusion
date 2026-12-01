const test = require("node:test");
const assert = require("node:assert/strict");

const nvd = require("../services/nvd");

const chrome = { id: "chrome", name: "Google Chrome", cpes: ["google:chrome"] };

function cve(id, { score = 7.5, status = "Analyzed", matches = [] } = {}) {
  return {
    cve: {
      id,
      vulnStatus: status,
      published: "2026-01-01T00:00:00.000",
      lastModified: "2026-02-01T00:00:00.000",
      descriptions: [{ lang: "en", value: `Summary of ${id}` }],
      metrics: {
        cvssMetricV31: [{ type: "Primary", cvssData: { baseScore: score, baseSeverity: "HIGH" } }]
      },
      configurations: [{ nodes: [{ cpeMatch: matches }] }]
    }
  };
}

function page(items, totalResults = items.length, startIndex = 0) {
  return { resultsPerPage: items.length, startIndex, totalResults, vulnerabilities: items };
}

function fakeStore({ state = null, rows = [] } = {}) {
  return {
    saved: [],
    errors: [],
    async getState() { return state; },
    async getRanges() { return rows; },
    async saveProduct(product, cves) { this.saved.push({ product, cves }); },
    async saveError(product, message) { this.errors.push({ product, message }); }
  };
}

test("CVSS prefers version 3.1 and the NVD's own score", () => {
  const result = nvd.pickCvss({
    cvssMetricV2: [{ type: "Primary", cvssData: { baseScore: 5.0 }, baseSeverity: "MEDIUM" }],
    cvssMetricV31: [
      { type: "Secondary", cvssData: { baseScore: 9.8, baseSeverity: "CRITICAL" } },
      { type: "Primary", cvssData: { baseScore: 8.1, baseSeverity: "HIGH" } }
    ]
  });
  assert.deepEqual(result, { score: 8.1, severity: "HIGH" });
  assert.deepEqual(nvd.pickCvss({}), { score: null, severity: null });
  assert.equal(nvd.pickCvss({ cvssMetricV2: [{ cvssData: { baseScore: 4.3 }, baseSeverity: "MEDIUM" }] }).score, 4.3);
});

test("Parsing keeps version ranges for the program and skips the rest", () => {
  const json = page([
    cve("CVE-2026-0001", {
      matches: [
        { vulnerable: true, criteria: "cpe:2.3:a:google:chrome:*:*:*:*:*:*:*:*", versionEndExcluding: "120.0.6099.71" },
        { vulnerable: false, criteria: "cpe:2.3:o:microsoft:windows:-:*:*:*:*:*:*:*" },
        { vulnerable: true, criteria: "cpe:2.3:a:mozilla:firefox:*:*:*:*:*:*:*:*" }
      ]
    }),
    cve("CVE-2026-0002", { matches: [{ vulnerable: true, criteria: "cpe:2.3:a:google:chrome:118.0.1:*:*:*:*:*:*:*" }] }),
    cve("CVE-2026-0003", { status: "Rejected", matches: [{ vulnerable: true, criteria: "cpe:2.3:a:google:chrome:*:*:*:*:*:*:*:*" }] }),
    cve("CVE-2026-0004", { matches: [{ vulnerable: true, criteria: "cpe:2.3:a:mozilla:firefox:*:*:*:*:*:*:*:*" }] }),
    cve("CVE-2026-0005", { matches: [{ vulnerable: true, criteria: "cpe:2.3:a:google:chrome:-:*:*:*:*:*:*:*" }] }),
    // Old records that list every version, like CVE-2012-4929 (CRIME)
    cve("CVE-2012-4929", { matches: [{ vulnerable: true, criteria: "cpe:2.3:a:google:chrome:*:*:*:*:*:*:*:*" }] })
  ]);

  const cves = nvd.parseCves(json, ["google:chrome"]);
  assert.deepEqual(cves.map(item => item.cveId), ["CVE-2026-0001", "CVE-2026-0002"]);
  assert.equal(cves[0].summary, "Summary of CVE-2026-0001");
  assert.equal(cves[0].cvss, 7.5);
  assert.deepEqual(cves[0].ranges, [{
    cpe: "google:chrome",
    versionExact: null,
    startIncluding: null,
    startExcluding: null,
    endIncluding: null,
    endExcluding: "120.0.6099.71"
  }]);
  assert.equal(cves[1].ranges[0].versionExact, "118.0.1");
  assert.deepEqual(nvd.parseCves({}, ["google:chrome"]), []);
});

test("CPE names with escaped colons are split correctly", () => {
  const parts = nvd.splitCpe("cpe:2.3:a:vendor:prod\\:uct:1.0:*:*:*:*:*:*:*");
  assert.equal(parts[4], "prod:uct");
  assert.equal(parts[5], "1.0");
});

test("Version ranges follow inclusive and exclusive bounds", () => {
  const range = { startIncluding: "2.0", endExcluding: "2.5.3" };
  assert.equal(nvd.versionMatches("1.9", range), false);
  assert.equal(nvd.versionMatches("2.0", range), true);
  assert.equal(nvd.versionMatches("2.5.2", range), true);
  assert.equal(nvd.versionMatches("2.5.3", range), false);

  assert.equal(nvd.versionMatches("3.0", { startExcluding: "3.0", endIncluding: "3.2" }), false);
  assert.equal(nvd.versionMatches("3.2", { startExcluding: "3.0", endIncluding: "3.2" }), true);
  assert.equal(nvd.versionMatches("118.0.1", { versionExact: "118.0.1" }), true);
  assert.equal(nvd.versionMatches("118.0.2", { versionExact: "118.0.1" }), false);
  assert.equal(nvd.versionMatches("5.0", {}), false, "no version information is never matched");
  assert.equal(nvd.versionMatches("", {}), false, "a missing version is never matched");
  assert.equal(nvd.versionMatches("latest", {}), false);
});

test("Matches are summarized with the highest score first", () => {
  const rows = [
    { cveId: "CVE-A", endExcluding: "120", cvss: 6.5, severity: "MEDIUM" },
    { cveId: "CVE-B", endExcluding: "110", cvss: 9.8, severity: "CRITICAL" },
    { cveId: "CVE-C", endExcluding: "130", cvss: 8.8, severity: "HIGH" },
    { cveId: "CVE-C", versionExact: "1.0", cvss: 8.8, severity: "HIGH" }
  ];

  const result = nvd.summarizeMatches(rows, "115.0");
  assert.equal(result.count, 2);
  assert.equal(result.cvss, 8.8);
  assert.deepEqual(result.cves.map(item => item.id), ["CVE-C", "CVE-A"]);

  const clean = nvd.summarizeMatches(rows, "131.0");
  assert.deepEqual(clean, { cvss: 0, severity: null, count: 0, cves: [] });

  // Data downloaded before entries without versions were skipped
  const stored = [{ cveId: "CVE-2012-4929", cvss: 2.6, severity: "LOW" }];
  assert.equal(nvd.summarizeMatches(stored, "159.0.8154.33").count, 0);
});

test("Downloads follow the NVD's pages, wait between them and send the API key", async () => {
  nvd.resetBackgroundState();
  const urls = [];
  const waits = [];
  let headers;
  const match = { vulnerable: true, criteria: "cpe:2.3:a:google:chrome:*:*:*:*:*:*:*:*", versionEndExcluding: "130.0" };
  const pages = [
    page([cve("CVE-1", { matches: [match] }), cve("CVE-2", { matches: [match] })], 3, 0),
    page([cve("CVE-3", { matches: [match] })], 3, 2)
  ];

  const fetchImpl = async (url, options) => {
    urls.push(url);
    headers = options.headers;
    return { ok: true, json: async () => pages[urls.length - 1] };
  };

  const cves = await nvd.fetchCpe("google:chrome", {
    fetchImpl, apiKey: "test-key", wait: async ms => waits.push(ms)
  });

  assert.deepEqual(cves.map(item => item.cveId), ["CVE-1", "CVE-2", "CVE-3"]);
  assert.equal(urls.length, 2);
  assert.match(urls[0], /virtualMatchString=cpe%3A2\.3%3Aa%3Agoogle%3Achrome/);
  assert.match(urls[0], /startIndex=0/);
  assert.match(urls[1], /startIndex=2/);
  assert.deepEqual(headers, { apiKey: "test-key" });
  assert.equal(waits.length, 1);
});

test("Syncing saves one copy of each CVE and records failures", async () => {
  const product = { id: "zoom", name: "Zoom", cpes: ["zoom:meetings", "zoom:zoom"] };
  const shared = cve("CVE-SHARED", {
    matches: [
      { vulnerable: true, criteria: "cpe:2.3:a:zoom:meetings:*:*:*:*:*:*:*:*", versionEndExcluding: "6.0" },
      { vulnerable: true, criteria: "cpe:2.3:a:zoom:zoom:*:*:*:*:*:*:*:*", versionEndExcluding: "5.0" }
    ]
  });
  const fetchImpl = async () => ({ ok: true, json: async () => page([shared]) });

  const store = fakeStore();
  const result = await nvd.syncProduct(product, { store, fetchImpl, wait: async () => {} });
  assert.deepEqual(result, { ok: true, count: 1 });
  assert.equal(store.saved[0].cves.length, 1);
  assert.deepEqual(store.saved[0].cves[0].ranges.map(r => r.cpe), ["zoom:meetings", "zoom:zoom"]);

  const failing = fakeStore();
  const quiet = console.error;
  console.error = () => {};
  try {
    const failed = await nvd.syncProduct(product, {
      store: failing,
      fetchImpl: async () => ({ ok: false, status: 503 }),
      wait: async () => {}
    });
    assert.equal(failed.ok, false);
    assert.match(failed.error, /503/);
  } finally {
    console.error = quiet;
  }
  assert.equal(failing.saved.length, 0, "a failed download keeps the old data");
  assert.match(failing.errors[0].message, /503/);
});

test("A program never downloaded can't be checked yet and starts a download", async () => {
  nvd.resetBackgroundState();
  let calls = 0;
  const fetchImpl = async () => { calls += 1; return { ok: true, json: async () => page([]) }; };
  const store = fakeStore();

  const result = await nvd.checkSoftwareVersion(chrome, "120.0", { store, fetchImpl, wait: async () => {} });
  assert.equal(result, null);

  await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls, 1);

  // A second check while waiting to retry does not download again.
  await nvd.checkSoftwareVersion(chrome, "120.0", { store, fetchImpl, wait: async () => {} });
  assert.equal(calls, 1);
  nvd.resetBackgroundState();
});

test("Stored data gives the version's vulnerabilities without downloading", async () => {
  nvd.resetBackgroundState();
  let calls = 0;
  const fetchImpl = async () => { calls += 1; return { ok: true, json: async () => page([]) }; };
  const store = fakeStore({
    state: { lastSyncedAt: new Date(), lastStatus: "ok" },
    rows: [{ cveId: "CVE-A", endExcluding: "121", cvss: 8.8, severity: "HIGH" }]
  });

  const old = await nvd.checkSoftwareVersion(chrome, "120.0", { store, fetchImpl });
  assert.equal(old.count, 1);
  assert.equal(old.cvss, 8.8);

  const current = await nvd.checkSoftwareVersion(chrome, "121.0", { store, fetchImpl });
  assert.equal(current.count, 0);
  assert.equal(current.cvss, 0);
  assert.equal(calls, 0, "fresh data is not downloaded again");
});

test("Data older than a day is refreshed", () => {
  const now = Date.now();
  assert.equal(nvd.isFresh({ lastSyncedAt: new Date(now - 60 * 60 * 1000) }, now), true);
  assert.equal(nvd.isFresh({ lastSyncedAt: new Date(now - 25 * 60 * 60 * 1000) }, now), false);
  assert.equal(nvd.isFresh(null, now), false);
});
