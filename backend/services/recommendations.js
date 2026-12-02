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
    count: found.count,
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

module.exports = { buildFixes, splitOsName, fill };
