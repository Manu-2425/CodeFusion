const test = require("node:test");
const assert = require("node:assert/strict");
const { calculateRisk } = require("../services/riskScoring");
const {
  getRecommendations,
  buildFixes,
  splitOsName,
  fill
} = require("../services/recommendations");

/*
 * Builds a report the way riskReport.js does: scores from the real
 * scoring engine, plus the end-of-life and vulnerability details.
 * Fictional devices and programs.
 */
function makeReport(devices) {
  const report = calculateRisk({
    devices: devices.map(device => ({
      id: device.id,
      name: device.name,
      os: device.os.status
        ? { name: device.os.name, verified: true, cvss: 0, status: device.os.status }
        : { name: device.os.name, verified: false },
      software: (device.software || []).map(item =>
        item.cvss === undefined
          ? { id: item.id, name: item.name, verified: false }
          : { id: item.id, name: item.name, verified: true, cvss: item.cvss, status: "current" }
      )
    }))
  });

  report.devices.forEach((device, index) => {
    const input = devices[index];
    device.os.endOfLife = input.os.status
      ? { status: input.os.status, latest: input.os.latest ?? null }
      : null;
    device.software.forEach((item, i) => {
      const source = input.software[i];
      item.vulnerabilities = source.cvss === undefined
        ? null
        : {
          count: source.count ?? (source.cvss > 0 ? 1 : 0),
          highestCvss: source.cvss > 0 ? source.cvss : null,
          severity: source.severity ?? null
        };
    });
  });

  return report;
}

const mac = {
  id: "d1",
  name: "Sample Mac",
  os: { name: "macOS 26.6.2", status: "outdated", latest: "26.7" },
  software: [
    { id: "s1", name: "Chrome", cvss: 8.8, count: 3, severity: "HIGH" },
    { id: "s2", name: "Sample Tool" }
  ]
};

const phone = {
  id: "d2",
  name: "Sample Phone",
  os: { name: "Android 12", status: "end_of_life" },
  software: []
};

test("An outdated operating system gets an update fix", () => {
  const [fix] = buildFixes(makeReport([{ ...mac, software: [] }]));

  assert.equal(fix.id, "os:d1");
  assert.equal(fix.kind, "os");
  assert.equal(fix.reason, "outdated");
  assert.equal(fix.title, "Update macOS on Sample Mac");
  assert.match(fix.why, /newer update for macOS is available \(26\.7\)/);
  assert.match(fix.steps[1], /System Settings/);
});

test("An operating system past end of life gets an upgrade fix", () => {
  const [fix] = buildFixes(makeReport([phone]));

  assert.equal(fix.reason, "end_of_life");
  assert.equal(fix.title, "Upgrade Android on Sample Phone");
  assert.match(fix.why, /no longer gets security updates/);
  assert.ok(fix.steps.some(step => /Software update/.test(step)));
});

test("A program with known vulnerabilities gets an update fix with its own steps", () => {
  const fixes = buildFixes(makeReport([mac]));
  const chrome = fixes.find(fix => fix.kind === "software");

  assert.equal(chrome.id, "software:s1");
  assert.equal(chrome.itemId, "s1");
  assert.equal(chrome.title, "Update Google Chrome on Sample Mac");
  assert.match(chrome.why, /3 known security problems/);
  assert.match(chrome.why, /8\.8 out of 10 \(high\)/);
  assert.match(chrome.steps[1], /About Google Chrome/);
});

test("A listed program without its own steps gets the general steps", () => {
  const report = makeReport([{
    ...mac,
    os: { name: "macOS 26.6.2", status: "current" },
    software: [{ id: "s3", name: "VLC", cvss: 7.5, count: 1, severity: "HIGH" }]
  }]);
  const [fix] = buildFixes(report);

  assert.match(fix.why, /1 known security problem\./);
  assert.match(fix.steps[0], /Open VLC media player/);
  assert.match(fix.steps[1], /official VideoLAN website/);
});

test("Items that are current, safe or can't be checked get no fix", () => {
  const report = makeReport([{
    id: "d3",
    name: "Sample Laptop",
    os: { name: "Windows 11", status: "current" },
    software: [
      { id: "s4", name: "Firefox", cvss: 0 },
      { id: "s5", name: "Sample Tool" }
    ]
  }, {
    id: "d4",
    name: "Unknown Device",
    os: { name: "Sample OS 1" },
    software: []
  }]);

  assert.deepEqual(buildFixes(report), []);
});

test("Fixes are ranked by points saved, most first", () => {
  const recommendations = getRecommendations(makeReport([mac, phone]));

  assert.deepEqual(
    recommendations.map(fix => [fix.rank, fix.id]),
    [[1, "software:s1"], [2, "os:d2"], [3, "os:d1"]]
  );

  for (let i = 1; i < recommendations.length; i += 1) {
    assert.ok(recommendations[i - 1].pointsSaved >= recommendations[i].pointsSaved);
  }
});

test("The operating system name is split from its version", () => {
  assert.deepEqual(splitOsName("macOS 26.6.2"), { osName: "macOS", version: "26.6.2" });
  assert.deepEqual(splitOsName("iPadOS 18"), { osName: "iPadOS", version: "18" });
  assert.deepEqual(splitOsName("Sample OS 1"), { osName: "Sample", version: "OS 1" });
});

test("Placeholders are filled in, and unknown ones are left alone", () => {
  assert.equal(fill("Update {program} on {device}", { program: "Zoom", device: "Laptop" }), "Update Zoom on Laptop");
  assert.equal(fill("Hello {missing}", {}), "Hello {missing}");
});
