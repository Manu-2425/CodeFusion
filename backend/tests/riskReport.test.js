const test = require("node:test");
const assert = require("node:assert/strict");
const { getRiskReport, toScoringInput } = require("../services/riskReport");

// Fictional rows shaped like the devices and software tables.
const deviceRows = [
  { device_id: "d1", name: "Sample Laptop", os_name: "Windows", os_version: "10" },
  { device_id: "d2", name: "Sample Phone", os_name: "Android", os_version: "14" }
];

const softwareRows = [
  { software_id: "s1", device_id: "d1", name: "Sample Browser", version: "1.0", match_status: "unverified" },
  { software_id: "s2", device_id: "d1", name: "Google Chrome", version: "120.0", match_status: "verified" }
];

const noVulnerabilities = { cvss: 0, severity: null, count: 0, cves: [], lastSyncedAt: "2026-12-01T00:00:00Z" };

test("Rows are grouped into devices with their software", () => {
  const [laptop, phone] = toScoringInput(deviceRows, softwareRows, {}, { s2: noVulnerabilities });

  assert.equal(laptop.os.name, "Windows 10");
  assert.equal(laptop.os.verified, false);
  assert.deepEqual(
    laptop.software.map(item => [item.id, item.verified]),
    [["s1", false], ["s2", true]]
  );
  assert.deepEqual(phone.software, []);
});

test("Report reads the user's inventory and scores it", async () => {
  const calls = [];
  const fakePool = {
    query: async (sql, params) => {
      calls.push(params);
      return { rows: calls.length === 1 ? deviceRows : softwareRows };
    }
  };

  const userId = "11111111-1111-4111-8111-111111111111";
  // Stub: no end-of-life data, so operating systems stay "Can't check".
  const checked = [];
  const report = await getRiskReport(fakePool, userId, {
    checkOs: async () => null,
    checkSoftware: async (product, version) => {
      checked.push([product.id, version]);
      return noVulnerabilities;
    }
  });

  assert.deepEqual(calls, [[userId], [userId]]);
  assert.equal(report.devices.length, 2);

  // Only listed programs are looked up; "Sample Browser" is not listed.
  assert.deepEqual(checked, [["chrome", "120.0"]]);

  // Chrome 120.0 with no known vulnerabilities scores 0; the rest can't be checked.
  assert.equal(report.devices[0].riskScore, 0);
  assert.equal(report.devices[0].os.riskLevel, "Can't check");
  assert.equal(report.devices[1].riskScore, null);
  assert.equal(report.riskScore, 0);
});

test("Empty inventory returns no score", async () => {
  const fakePool = { query: async () => ({ rows: [] }) };
  const report = await getRiskReport(fakePool, "11111111-1111-4111-8111-111111111111", {
    checkOs: async () => null,
    checkSoftware: async () => null
  });

  assert.equal(report.riskScore, null);
  assert.equal(report.riskLevel, "Can't check");
});

test("A checked operating system is scored on its age", async () => {
  let call = 0;
  const fakePool = {
    query: async () => {
      call += 1;
      return { rows: call === 1 ? deviceRows : [] };
    }
  };
  const checks = {
    Windows: { status: "end_of_life", cycle: "10", eolDate: "2025-10-14", latest: null },
    Android: { status: "current", cycle: "14", eolDate: null, latest: null }
  };

  const report = await getRiskReport(fakePool, "u1", {
    checkOs: async osName => checks[osName],
    checkSoftware: async () => null
  });

  // Windows 10 end of life: 0 CVSS + 30 penalty. Android current: 0.
  assert.equal(report.devices[0].os.riskScore, 30);
  assert.equal(report.devices[0].os.riskLevel, "Moderate");
  assert.equal(report.devices[0].os.endOfLife.eolDate, "2025-10-14");
  assert.equal(report.devices[1].os.riskScore, 0);
  // Overall: 0.6 x 30 + 0.4 x 15 = 24.
  assert.equal(report.riskScore, 24);
  assert.equal(report.riskLevel, "Low");
});

test("Known vulnerabilities score a program and are passed to the device page", async () => {
  let call = 0;
  const rows = [
    { software_id: "s1", device_id: "d1", name: "Zoom", version: "5.0", match_status: "verified" },
    { software_id: "s2", device_id: "d1", name: "VLC media player", version: "3.0.21", match_status: "verified" },
    { software_id: "s3", device_id: "d1", name: "Firefox", version: "1.0", match_status: "verified" }
  ];
  const fakePool = {
    query: async () => {
      call += 1;
      return { rows: call === 1 ? [deviceRows[0]] : rows };
    }
  };
  const results = {
    zoom: {
      cvss: 8.8, severity: "HIGH", count: 3, lastSyncedAt: "2026-12-01T00:00:00Z",
      cves: [{ id: "CVE-2026-0001", cvss: 8.8, severity: "HIGH" }]
    },
    vlc: noVulnerabilities,
    firefox: null // listed, but not downloaded yet
  };

  const report = await getRiskReport(fakePool, "u1", {
    checkOs: async () => null,
    checkSoftware: async product => results[product.id]
  });

  const [zoom, vlc, firefox] = report.devices[0].software;
  assert.equal(zoom.riskScore, 88);
  assert.equal(zoom.riskLevel, "Critical");
  assert.equal(zoom.knownProgram, true);
  assert.equal(zoom.vulnerabilities.count, 3);
  assert.equal(zoom.vulnerabilities.highestCvss, 8.8);
  assert.equal(zoom.vulnerabilities.cves[0].id, "CVE-2026-0001");

  assert.equal(vlc.riskScore, 0);
  assert.equal(vlc.vulnerabilities.count, 0);
  assert.equal(vlc.vulnerabilities.highestCvss, null);

  assert.equal(firefox.riskScore, null);
  assert.equal(firefox.riskLevel, "Can't check");
  assert.equal(firefox.knownProgram, true);
  assert.equal(firefox.vulnerabilities, null);

  // Device: 0.6 x 88 + 0.4 x average(88, 0) = 52.8 + 17.6 = 70
  assert.equal(report.devices[0].riskScore, 70);
});
