// Loads a user's inventory and runs it through the risk scoring engine.
// Scores are calculated on request; scoreSnapshots saves them over time.

const { calculateRisk } = require("./riskScoring");
const { checkOperatingSystem } = require("./endOfLife");
const { findProduct } = require("./products");
const nvd = require("./nvd");

/*
 * Turns database rows into scoring input.
 *
 * osChecks maps device_id to the end-of-life result for its operating
 * system ({ status, ... } or null). A checked OS is scored on its age
 * (current, outdated or end_of_life) with no CVEs yet; an unchecked OS
 * stays "Can't check".
 *
 * softwareChecks maps software_id to the NVD result for that program and
 * version ({ cvss, count, ... } or null). A checked program is scored on
 * its highest CVSS; a program we can't check stays "Can't check" (DR12).
 */
function toScoringInput(deviceRows, softwareRows, osChecks = {}, softwareChecks = {}) {
  return deviceRows.map(device => {
    const check = osChecks[device.device_id] || null;
    const osName = `${device.os_name} ${device.os_version}`;

    return {
      id: device.device_id,
      name: device.name,
      os: check
        ? { name: osName, verified: true, cvss: 0, status: check.status }
        : { name: osName, verified: false },
      software: softwareRows
        .filter(item => item.device_id === device.device_id)
        .map(item => {
          const check = softwareChecks[item.software_id] || null;
          return check
            ? { id: item.software_id, name: item.name, verified: true, cvss: check.cvss, status: "current" }
            : { id: item.software_id, name: item.name, verified: false };
        })
    };
  });
}

// Default software check: stored NVD data for programs in products.json.
function nvdChecker(pool) {
  const store = nvd.createStore(pool);
  return (product, version) => nvd.checkSoftwareVersion(product, version, { store });
}

async function getRiskReport(pool, userId, {
  checkOs = checkOperatingSystem,
  checkSoftware = nvdChecker(pool)
} = {}) {
  const devicesResult = await pool.query(
    `SELECT d.device_id, d.name, d.os_name, d.os_version
     FROM devices d
     WHERE d.user_id = $1
       AND d.deleted_at IS NULL
     ORDER BY d.created_at DESC`,
    [userId]
  );

  const softwareResult = await pool.query(
    `SELECT s.software_id, s.device_id, s.name, s.version, s.match_status
     FROM software s
     JOIN devices d ON d.device_id = s.device_id
     WHERE d.user_id = $1
       AND s.deleted_at IS NULL
       AND d.deleted_at IS NULL
     ORDER BY s.created_at DESC`,
    [userId]
  );

  const osChecks = {};
  await Promise.all(
    devicesResult.rows.map(async device => {
      osChecks[device.device_id] = await checkOs(device.os_name, device.os_version);
    })
  );

  const softwareChecks = {};
  const listed = {};
  await Promise.all(
    softwareResult.rows.map(async item => {
      const product = findProduct(item.name);
      listed[item.software_id] = Boolean(product);
      softwareChecks[item.software_id] = product
        ? await checkSoftware(product, item.version)
        : null;
    })
  );

  const report = calculateRisk({
    devices: toScoringInput(devicesResult.rows, softwareResult.rows, osChecks, softwareChecks)
  });

  // Pass the details through so the device page can say why.
  report.devices.forEach((device, index) => {
    device.os.endOfLife = osChecks[devicesResult.rows[index].device_id] || null;
    device.software.forEach(item => {
      const check = softwareChecks[item.id] || null;
      item.knownProgram = listed[item.id] ?? false;
      item.vulnerabilities = check && {
        count: check.count,
        highestCvss: check.count > 0 ? check.cvss : null,
        severity: check.severity,
        cves: check.cves,
        checkedAt: check.lastSyncedAt
      };
    });
  });

  return report;
}

module.exports = { getRiskReport, toScoringInput };
