// Cyber Buddy recommendations (R8, R16, F6).
//
// Turns a risk report (services/riskReport.js) into a list of fixes:
//   - an operating system that is outdated or past end of life
//   - a program with known vulnerabilities (NVD)
// Each fix has a plain-language title, why it was suggested, and
// step-by-step instructions. The wording lives in
// config/recommendations.json so it can change without code changes.

const text = require("../config/recommendations.json");
const { findProduct } = require("./products");
const { scoreItem, combineScores, scoreOverall, getRiskLevel } = require("./riskScoring");

const OS_STATUSES = ["end_of_life", "outdated"];
const OS_NAMES = Object.keys(text.os.steps).filter(name => name !== "default");

// Replaces {name} placeholders. Unknown placeholders are left as they are.
function fill(template, values) {
  return template.replace(/\{(\w+)\}/g, (match, key) =>
    values[key] === undefined || values[key] === null ? match : String(values[key])
  );
}

/*
 * The report names an operating system as "<name> <version>", for example
 * "macOS 26.6.2". Splits it back into { osName, version }.
 */
function splitOsName(fullName) {
  const name = String(fullName || "").trim();
  const osName = OS_NAMES.find(known => name === known || name.startsWith(`${known} `));

  if (!osName) {
    const [first = "", ...rest] = name.split(" ");
    return { osName: first, version: rest.join(" ") };
  }

  return { osName, version: name.slice(osName.length).trim() };
}

// "CRITICAL" -> "critical". NVD severities are upper case.
function severityText(severity) {
  return severity ? String(severity).toLowerCase() : "severity not given";
}

function osFix(device) {
  const os = device.os;
  const status = os?.endOfLife?.status;

  if (!OS_STATUSES.includes(status) || !(os.riskScore > 0)) {
    return null;
  }

  const { osName, version } = splitOsName(os.name);
  const values = {
    device: device.name,
    os: osName,
    version,
    latest: os.endOfLife.latest || "a newer version"
  };

  return {
    id: `os:${device.id}`,
    kind: "os",
    reason: status,
    deviceId: device.id,
    deviceName: device.name,
    itemId: null,
    itemName: os.name,
    riskScore: os.riskScore,
    riskLevel: os.riskLevel,
    title: fill(text.os[status].title, values),
    why: fill(text.os[status].why, values),
    steps: (text.os.steps[osName] || text.os.steps.default).map(step => fill(step, values))
  };
}

function softwareFix(device, item) {
  const found = item.vulnerabilities;

  if (!found || !(found.count > 0) || !(item.riskScore > 0)) {
    return null;
  }

  const product = findProduct(item.name);
  const values = {
    device: device.name,
    program: product ? product.name : item.name,
    vendor: product ? product.vendor : "maker's",
    // Popular programs can have thousands: "5,125", not "5125".
    count: found.count.toLocaleString("en-US"),
    problems: found.count === 1 ? "problem" : "problems",
    cvss: found.highestCvss,
    severity: severityText(found.severity)
  };
  const steps = (product && text.software.steps[product.id]) || text.software.steps.default;

  return {
    id: `software:${item.id}`,
    kind: "software",
    reason: "vulnerable",
    deviceId: device.id,
    deviceName: device.name,
    itemId: item.id,
    itemName: item.name,
    riskScore: item.riskScore,
    riskLevel: item.riskLevel,
    title: fill(text.software.vulnerable.title, values),
    why: fill(text.software.vulnerable.why, values),
    steps: steps.map(step => fill(step, values))
  };
}

/*
 * One fix for every item that has a clear action. Items that can't be
 * checked are left out: there is nothing to tell the user to fix yet.
 */
function buildFixes(report) {
  const fixes = [];

  for (const device of report?.devices || []) {
    const os = osFix(device);
    if (os) fixes.push(os);

    for (const item of device.software || []) {
      const fix = softwareFix(device, item);
      if (fix) fixes.push(fix);
    }
  }

  return fixes;
}

/*
 * Points saved (R8): how much the overall score drops if this one fix is
 * done and nothing else changes. Uses the same scoring engine as the
 * Dashboard, so the numbers always match the score the user sees.
 *
 * A fixed operating system counts as "current" with no CVEs; a fixed
 * program counts as having no known vulnerabilities (the latest version
 * usually has none). Every other item keeps its current score.
 */
const FIXED_SCORE = scoreItem({ verified: true, cvss: 0, status: "current" });

/*
 * Scores the report again with the given fixes done.
 * Returns the overall score and each device's score, by device id.
 */
function scoreAfterFixes(report, fixes) {
  const fixedIds = new Set(fixes.map(fix => fix.id));
  const deviceScores = {};

  for (const device of report.devices || []) {
    const osScore = fixedIds.has(`os:${device.id}`) ? FIXED_SCORE : device.os.riskScore;
    const softwareScores = (device.software || []).map(item =>
      fixedIds.has(`software:${item.id}`) ? FIXED_SCORE : item.riskScore
    );

    deviceScores[device.id] = combineScores([osScore, ...softwareScores]);
  }

  return {
    deviceScores,
    riskScore: scoreOverall({
      inventoryScore: combineScores(Object.values(deviceScores)),
      checklistScore: report.checklistScore ?? null
    })
  };
}

function scoreAfterFix(report, fix) {
  const after = scoreAfterFixes(report, [fix]);
  return { deviceScore: after.deviceScores[fix.deviceId] ?? null, riskScore: after.riskScore };
}

function withPointsSaved(report, fix) {
  const after = scoreAfterFix(report, fix);
  const device = report.devices.find(item => item.id === fix.deviceId);

  return {
    ...fix,
    pointsSaved: Math.max(0, (report.riskScore ?? 0) - (after.riskScore ?? 0)),
    scoreAfter: after.riskScore,
    devicePointsSaved: Math.max(0, (device?.riskScore ?? 0) - (after.deviceScore ?? 0))
  };
}

/*
 * Summary for the top of the recommendations page: the score now and
 * the score if every fix in the list is done. Fixes overlap (the score
 * weighs the riskiest item most), so this is calculated directly rather
 * than by adding up each fix's points saved.
 */
function summarize(report, fixes) {
  const after = scoreAfterFixes(report, fixes);

  return {
    count: fixes.length,
    riskScore: report.riskScore ?? null,
    riskLevel: report.riskLevel ?? getRiskLevel(report.riskScore ?? null),
    scoreIfAllFixed: fixes.length > 0 ? after.riskScore : report.riskScore ?? null,
    levelIfAllFixed: getRiskLevel(fixes.length > 0 ? after.riskScore : report.riskScore ?? null)
  };
}

/*
 * Ranked list of fixes, the one that saves the most points first.
 * Ties go to the riskier item, then alphabetically by title, so the
 * order is the same every time the page loads.
 */
function compareFixes(a, b) {
  return (
    b.pointsSaved - a.pointsSaved ||
    b.riskScore - a.riskScore ||
    a.title.localeCompare(b.title)
  );
}

function getRecommendations(report) {
  return buildFixes(report)
    .map(fix => withPointsSaved(report, fix))
    .sort(compareFixes)
    .map((fix, index) => ({ rank: index + 1, ...fix }));
}

module.exports = {
  getRecommendations,
  summarize,
  buildFixes,
  scoreAfterFix,
  scoreAfterFixes,
  withPointsSaved,
  compareFixes,
  splitOsName,
  fill
};
