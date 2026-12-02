// API tests. Run against a running backend:
//   npm start            (in one terminal)
//   node --test tests/api.test.js   (in another)
// Each run signs up two fresh users, so the tests can be repeated.

const { test, before } = require("node:test");
const assert = require("node:assert/strict");

const BASE_URL = process.env.API_URL || "http://localhost:5001";
const UNKNOWN_ID = "00000000-0000-4000-8000-000000000000";

// Sends a request, keeping the session cookie for a logged-in user.
async function call(path, { method = "GET", body, cookie } = {}) {
  const headers = {};
  if (body) headers["Content-Type"] = "application/json";
  if (cookie) headers.Cookie = cookie;

  const response = await fetch(`${BASE_URL}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined
  });

  const data = await response.json().catch(() => null);
  return { status: response.status, data, headers: response.headers };
}

// Creates an account, logs in and returns the session cookie.
async function signUpAndLogIn(label) {
  const email = `${label}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@test.local`;
  const password = "correct-horse-battery";

  const registered = await call("/api/auth/register", {
    method: "POST",
    body: { email, password, display_name: label }
  });
  assert.equal(registered.status, 201);

  const login = await call("/api/auth/login", {
    method: "POST",
    body: { email, password }
  });
  assert.equal(login.status, 200);

  return login.headers.get("set-cookie").split(";")[0];
}

const laptop = {
  name: "Test Laptop",
  device_type: "Laptop/Desktop",
  os_name: "Windows",
  os_version: "11"
};

let alice;
let bob;

before(async () => {
  alice = await signUpAndLogIn("alice");
  bob = await signUpAndLogIn("bob");
});

test("Health API returns OK", async () => {
  const { status, data } = await call("/api/health");

  assert.equal(status, 200);
  assert.equal(data.status, "OK");
});

test("Inventory and score routes require login", async () => {
  const checks = [
    ["GET", "/api/devices"],
    ["POST", "/api/devices"],
    ["PUT", `/api/devices/${UNKNOWN_ID}`],
    ["DELETE", `/api/devices/${UNKNOWN_ID}`],
    ["GET", `/api/devices/${UNKNOWN_ID}/software`],
    ["POST", `/api/devices/${UNKNOWN_ID}/software`],
    ["PUT", `/api/software/${UNKNOWN_ID}`],
    ["DELETE", `/api/software/${UNKNOWN_ID}`],
    ["GET", "/api/risk-score"],
    ["GET", "/api/recommendations"],
    ["POST", `/api/recommendations/os:${UNKNOWN_ID}/dismiss`],
    ["DELETE", `/api/recommendations/os:${UNKNOWN_ID}/dismiss`],
    ["GET", "/api/score-history"],
    ["GET", "/api/products?q=chrome"]
  ];

  for (const [method, path] of checks) {
    const body = method === "GET" || method === "DELETE" ? undefined : {};
    const { status, data } = await call(path, { method, body });
    assert.equal(status, 401, `${method} ${path}`);
    assert.equal(data.message, "Not authenticated");
  }
});

test("A new user starts with an empty inventory", async () => {
  const { status, data } = await call("/api/devices", { cookie: bob });

  assert.equal(status, 200);
  assert.deepEqual(data.devices, []);
});

test("Users only see their own devices", async () => {
  const added = await call("/api/devices", {
    method: "POST",
    body: laptop,
    cookie: alice
  });
  assert.equal(added.status, 201);
  const deviceId = added.data.device.device_id;

  const aliceList = await call("/api/devices", { cookie: alice });
  assert.ok(aliceList.data.devices.some(d => d.device_id === deviceId));

  const bobList = await call("/api/devices", { cookie: bob });
  assert.ok(!bobList.data.devices.some(d => d.device_id === deviceId));
});

test("Users cannot edit, remove or add software to another user's device", async () => {
  const added = await call("/api/devices", {
    method: "POST",
    body: laptop,
    cookie: alice
  });
  const deviceId = added.data.device.device_id;

  const edit = await call(`/api/devices/${deviceId}`, {
    method: "PUT",
    body: { ...laptop, name: "Taken over" },
    cookie: bob
  });
  assert.equal(edit.status, 404);

  const remove = await call(`/api/devices/${deviceId}`, {
    method: "DELETE",
    cookie: bob
  });
  assert.equal(remove.status, 404);

  const listSoftware = await call(`/api/devices/${deviceId}/software`, {
    cookie: bob
  });
  assert.equal(listSoftware.status, 404);

  const addSoftware = await call(`/api/devices/${deviceId}/software`, {
    method: "POST",
    body: { name: "Sneaky App", version: "1.0" },
    cookie: bob
  });
  assert.equal(addSoftware.status, 404);

  // Alice's device is unchanged and still there.
  const aliceList = await call("/api/devices", { cookie: alice });
  const device = aliceList.data.devices.find(d => d.device_id === deviceId);
  assert.equal(device.name, laptop.name);
});

test("Users cannot edit or remove another user's software", async () => {
  const added = await call("/api/devices", {
    method: "POST",
    body: laptop,
    cookie: alice
  });
  const deviceId = added.data.device.device_id;

  const software = await call(`/api/devices/${deviceId}/software`, {
    method: "POST",
    body: { name: "Google Chrome", version: "126.0", vendor: "Google" },
    cookie: alice
  });
  assert.equal(software.status, 201);
  const softwareId = software.data.software.software_id;

  const edit = await call(`/api/software/${softwareId}`, {
    method: "PUT",
    body: { name: "Changed", version: "0.1" },
    cookie: bob
  });
  assert.equal(edit.status, 404);

  const remove = await call(`/api/software/${softwareId}`, {
    method: "DELETE",
    cookie: bob
  });
  assert.equal(remove.status, 404);

  const ownEdit = await call(`/api/software/${softwareId}`, {
    method: "PUT",
    body: { name: "Google Chrome", version: "127.0", vendor: "Google" },
    cookie: alice
  });
  assert.equal(ownEdit.status, 200);
  assert.equal(ownEdit.data.software.version, "127.0");
});

test("Risk score only covers the logged-in user's devices", async () => {
  const aliceDevices = await call("/api/devices", { cookie: alice });
  const aliceReport = await call("/api/risk-score", { cookie: alice });
  assert.equal(aliceReport.status, 200);
  assert.equal(aliceReport.data.devices.length, aliceDevices.data.devices.length);

  const bobReport = await call("/api/risk-score", { cookie: bob });
  assert.equal(bobReport.status, 200);
  assert.deepEqual(bobReport.data.devices, []);
});

test("POST device rejects missing fields", async () => {
  const { status, data } = await call("/api/devices", {
    method: "POST",
    body: { name: "Test Laptop", device_type: "Laptop" },
    cookie: alice
  });

  assert.equal(status, 400);
  assert.equal(data.success, false);
  assert.equal(data.message, "All device fields are required");
});

test("PUT device rejects invalid ID", async () => {
  const { status, data } = await call("/api/devices/invalid-id", {
    method: "PUT",
    body: laptop,
    cookie: alice
  });

  assert.equal(status, 400);
  assert.equal(data.message, "Invalid device ID");
});

test("POST software rejects missing version", async () => {
  const { status, data } = await call(`/api/devices/${UNKNOWN_ID}/software`, {
    method: "POST",
    body: { name: "Google Chrome", vendor: "Google" },
    cookie: alice
  });

  assert.equal(status, 400);
  assert.equal(data.message, "Valid software name and version are required");
});

test("GET software returns 404 for an unknown device", async () => {
  const { status, data } = await call(`/api/devices/${UNKNOWN_ID}/software`, {
    cookie: alice
  });

  assert.equal(status, 404);
  assert.equal(data.success, false);
  assert.equal(data.message, "Device not found");
});

test("Over-long device fields are rejected with 400 (D-01)", async () => {
  const atLimit = await call("/api/devices", {
    method: "POST",
    body: { ...laptop, name: "x".repeat(100) },
    cookie: alice
  });
  assert.equal(atLimit.status, 201);

  const tooLong = await call("/api/devices", {
    method: "POST",
    body: { ...laptop, name: "x".repeat(101) },
    cookie: alice
  });
  assert.equal(tooLong.status, 400);
  assert.equal(tooLong.data.message, "One or more device fields are too long");

  const editTooLong = await call(`/api/devices/${atLimit.data.device.device_id}`, {
    method: "PUT",
    body: { ...laptop, os_version: "1".repeat(101) },
    cookie: alice
  });
  assert.equal(editTooLong.status, 400);
});

test("Over-long software fields are rejected with 400 (D-01)", async () => {
  const added = await call("/api/devices", {
    method: "POST",
    body: laptop,
    cookie: alice
  });
  const deviceId = added.data.device.device_id;
  const addSoftware = body =>
    call(`/api/devices/${deviceId}/software`, { method: "POST", body, cookie: alice });

  assert.equal((await addSoftware({ name: "s".repeat(150), version: "1" })).status, 201);
  assert.equal((await addSoftware({ name: "s".repeat(151), version: "1" })).status, 400);
  assert.equal((await addSoftware({ name: "App", version: "1".repeat(100) })).status, 201);
  assert.equal((await addSoftware({ name: "App", version: "1".repeat(101) })).status, 400);
});

test("Detected device saves its browser as software (Detect this computer)", async () => {
  const added = await call("/api/devices", {
    method: "POST",
    body: {
      ...laptop,
      os_name: "macOS",
      os_version: "26.6.2",
      source: "detected",
      browser: { name: "Google Chrome", version: "141.0.7390.55" }
    },
    cookie: alice
  });
  assert.equal(added.status, 201);
  assert.equal(added.data.device.source, "detected");
  assert.equal(added.data.software.name, "Google Chrome");
  assert.equal(added.data.software.source, "detected");
  assert.equal(added.data.software.match_status, "verified");

  const deviceId = added.data.device.device_id;
  const list = await call(`/api/devices/${deviceId}/software`, { cookie: alice });
  assert.equal(list.status, 200);
  assert.equal(list.data.software.length, 1);
  assert.equal(list.data.software[0].version, "141.0.7390.55");
  assert.equal(list.data.software[0].source, "detected");

  const devices = await call("/api/devices", { cookie: alice });
  const device = devices.data.devices.find(d => d.device_id === deviceId);
  assert.equal(device.source, "detected");
});

test("Devices added without a source are manual and have no software", async () => {
  const added = await call("/api/devices", {
    method: "POST",
    body: laptop,
    cookie: alice
  });
  assert.equal(added.status, 201);
  assert.equal(added.data.device.source, "manual");
  assert.equal(added.data.software, null);
});

test("Invalid source or browser is rejected and nothing is saved", async () => {
  const before = await call("/api/devices", { cookie: bob });

  for (const source of ["extension", "unknown", 5]) {
    const result = await call("/api/devices", {
      method: "POST",
      body: { ...laptop, source },
      cookie: bob
    });
    assert.equal(result.status, 400, `source ${source}`);
    assert.equal(result.data.message, "Source must be manual or detected");
  }

  const badBrowsers = [
    null,
    "Chrome",
    { name: "Chrome" },
    { name: "", version: "1" },
    { name: "Chrome", version: "1".repeat(101) }
  ];
  for (const browser of badBrowsers) {
    const result = await call("/api/devices", {
      method: "POST",
      body: { ...laptop, source: "detected", browser },
      cookie: bob
    });
    assert.equal(result.status, 400, `browser ${JSON.stringify(browser)}`);
    assert.equal(result.data.message, "Browser needs a valid name and version");
  }

  const after = await call("/api/devices", { cookie: bob });
  assert.equal(after.data.devices.length, before.data.devices.length);
});

test("Score history starts empty while scores are Can't check", async () => {
  const cookie = await signUpAndLogIn("dana");

  // Linux isn't on endoflife.date, so this device stays "Can't check".
  await call("/api/devices", {
    method: "POST",
    body: { ...laptop, os_name: "Linux", os_version: "6.8" },
    cookie
  });

  const history = await call("/api/score-history", { cookie });
  assert.equal(history.status, 200);
  assert.equal(history.data.days, 30);
  assert.deepEqual(history.data.snapshots, []);

  for (const days of [90, 365]) {
    const result = await call(`/api/score-history?days=${days}`, { cookie });
    assert.equal(result.status, 200);
    assert.equal(result.data.days, days);
  }
});

test("Score history rejects an unsupported range", async () => {
  for (const days of ["7", "abc", "0"]) {
    const result = await call(`/api/score-history?days=${days}`, { cookie: alice });
    assert.equal(result.status, 400, `days ${days}`);
    assert.equal(result.data.message, "days must be 30, 90 or 365");
  }
});

test("Product search suggests listed programs, best match first", async () => {
  const result = await call("/api/products?q=chr", { cookie: alice });
  assert.equal(result.status, 200);
  assert.equal(result.data.products[0].name, "Google Chrome");

  const all = await call("/api/products?limit=50", { cookie: alice });
  assert.equal(all.status, 200);
  assert.ok(all.data.count >= 20);

  const none = await call("/api/products?q=zzzz", { cookie: alice });
  assert.deepEqual(none.data.products, []);
  assert.equal(none.data.match, null);
});

test("Product search says which listed program a typed name matches", async () => {
  const partial = await call("/api/products?q=chr", { cookie: alice });
  assert.equal(partial.data.match, null, "a partial name is not a match yet");

  const exact = await call("/api/products?q=google%20chrome", { cookie: alice });
  assert.deepEqual(exact.data.match, { id: "chrome", name: "Google Chrome", vendor: "Google" });

  const otherName = await call("/api/products?q=VS%20Code", { cookie: alice });
  assert.equal(otherName.data.match.name, "Visual Studio Code");
});

test("Product search rejects bad input", async () => {
  const long = await call(`/api/products?q=${"a".repeat(101)}`, { cookie: alice });
  assert.equal(long.status, 400);

  for (const limit of ["0", "51", "abc"]) {
    const result = await call(`/api/products?limit=${limit}`, { cookie: alice });
    assert.equal(result.status, 400, `limit ${limit}`);
  }
});

test("Listed programs are marked for the vulnerability check", async () => {
  const cookie = await signUpAndLogIn("erin");
  const device = await call("/api/devices", {
    method: "POST",
    body: { ...laptop, os_name: "Linux", os_version: "6.8" },
    cookie
  });
  const deviceId = device.data.device.device_id;

  const chrome = await call(`/api/devices/${deviceId}/software`, {
    method: "POST",
    body: { name: "Google Chrome", version: "120.0.6099.71" },
    cookie
  });
  assert.equal(chrome.status, 201);
  assert.equal(chrome.data.software.match_status, "verified");
  assert.equal(chrome.data.software.cpe_name, "cpe:2.3:a:google:chrome");

  const own = await call(`/api/devices/${deviceId}/software`, {
    method: "POST",
    body: { name: "My Own Tool", version: "1.0" },
    cookie
  });
  assert.equal(own.data.software.match_status, "unverified");
  assert.equal(own.data.software.cpe_name, null);

  // Renaming changes the match both ways.
  const chromeId = chrome.data.software.software_id;
  const renamed = await call(`/api/software/${chromeId}`, {
    method: "PUT",
    body: { name: "My Other Tool", version: "2.0" },
    cookie
  });
  assert.equal(renamed.data.software.match_status, "unverified");
  assert.equal(renamed.data.software.cpe_name, null);

  const back = await call(`/api/software/${chromeId}`, {
    method: "PUT",
    body: { name: "vs code", version: "1.95.0" },
    cookie
  });
  assert.equal(back.data.software.match_status, "verified");
  assert.equal(back.data.software.cpe_name, "cpe:2.3:a:microsoft:visual_studio_code");

  // The report says which programs aren't on the list.
  const report = await call("/api/risk-score", { cookie });
  assert.equal(report.status, 200);
  const items = report.data.devices[0].software;
  const ownItem = items.find(item => item.name === "My Own Tool");
  assert.equal(ownItem.knownProgram, false);
  assert.equal(ownItem.vulnerabilities, null);
  assert.equal(ownItem.riskLevel, "Can't check");
  assert.equal(items.find(item => item.name === "vs code").knownProgram, true);
});

test("A new user has no recommendations", async () => {
  const cookie = await signUpAndLogIn("frank");
  const { status, data } = await call("/api/recommendations", { cookie });

  assert.equal(status, 200);
  assert.deepEqual(data.recommendations, []);
  assert.equal(data.summary.count, 0);
  assert.equal(data.summary.riskScore, null);
});

test("Recommendations only cover the logged-in user's devices", async () => {
  const aliceDevices = await call("/api/devices", { cookie: alice });
  const aliceIds = new Set(aliceDevices.data.devices.map(device => device.device_id));

  const aliceList = await call("/api/recommendations", { cookie: alice });
  assert.equal(aliceList.status, 200);
  for (const fix of aliceList.data.recommendations) {
    assert.ok(aliceIds.has(fix.deviceId), fix.id);
  }

  const bobList = await call("/api/recommendations", { cookie: bob });
  assert.equal(bobList.status, 200);
  for (const fix of bobList.data.recommendations) {
    assert.ok(!aliceIds.has(fix.deviceId), fix.id);
  }
});

test("Recommendations are ranked and match the risk score", async () => {
  // Works with or without downloaded vulnerability data: an old macOS
  // gets an upgrade fix whenever endoflife.date can be reached.
  const cookie = await signUpAndLogIn("gina");
  const device = await call("/api/devices", {
    method: "POST",
    body: { ...laptop, name: "Old Mac", os_name: "macOS", os_version: "13.0" },
    cookie
  });
  const deviceId = device.data.device.device_id;
  await call(`/api/devices/${deviceId}/software`, {
    method: "POST",
    body: { name: "Google Chrome", version: "100.0.4896.60" },
    cookie
  });

  const report = await call("/api/risk-score", { cookie });
  const { status, data } = await call("/api/recommendations", { cookie });
  assert.equal(status, 200);
  assert.equal(data.summary.riskScore, report.data.riskScore);
  assert.equal(data.summary.count, data.recommendations.length);

  data.recommendations.forEach((fix, index) => {
    assert.equal(fix.rank, index + 1);
    assert.equal(fix.deviceId, deviceId);
    assert.ok(fix.title && fix.why, fix.id);
    assert.ok(Array.isArray(fix.steps) && fix.steps.length > 0, fix.id);
    assert.ok(Number.isInteger(fix.pointsSaved) && fix.pointsSaved >= 0, fix.id);
    if (index > 0) {
      assert.ok(data.recommendations[index - 1].pointsSaved >= fix.pointsSaved);
    }
  });

  if (report.data.devices[0].os.endOfLife?.status === "end_of_life") {
    const upgrade = data.recommendations.find(fix => fix.id === `os:${deviceId}`);
    assert.equal(upgrade.title, "Upgrade macOS on Old Mac");
  }
});

test("A dismissed recommendation leaves the active list until restored", async () => {
  const cookie = await signUpAndLogIn("hana");
  const device = await call("/api/devices", {
    method: "POST",
    body: { ...laptop, name: "Old Mac", os_name: "macOS", os_version: "13.0" },
    cookie
  });
  const deviceId = device.data.device.device_id;
  await call(`/api/devices/${deviceId}/software`, {
    method: "POST",
    body: { name: "Google Chrome", version: "100.0.4896.60" },
    cookie
  });

  const before = await call("/api/recommendations", { cookie });
  assert.equal(before.status, 200);
  assert.deepEqual(before.data.dismissed, []);

  // Needs at least one fix: endoflife.date or NVD data must be available.
  const [first] = before.data.recommendations;
  if (!first) return;

  const dismissed = await call(`/api/recommendations/${first.id}/dismiss`, { method: "POST", cookie });
  assert.equal(dismissed.status, 200);

  const after = await call("/api/recommendations", { cookie });
  assert.ok(!after.data.recommendations.some(fix => fix.id === first.id));
  assert.deepEqual(after.data.dismissed.map(fix => fix.id), [first.id]);
  assert.equal(after.data.summary.dismissedCount, 1);
  after.data.recommendations.forEach((fix, index) => assert.equal(fix.rank, index + 1));

  const restored = await call(`/api/recommendations/${first.id}/dismiss`, { method: "DELETE", cookie });
  assert.equal(restored.status, 200);

  const again = await call("/api/recommendations", { cookie });
  assert.equal(again.data.recommendations[0].id, first.id);
  assert.deepEqual(again.data.dismissed, []);
});

test("Users cannot dismiss another user's recommendation", async () => {
  const owner = await signUpAndLogIn("ivan");
  const device = await call("/api/devices", {
    method: "POST",
    body: { ...laptop, name: "Old Mac", os_name: "macOS", os_version: "13.0" },
    cookie: owner
  });
  const id = `os:${device.data.device.device_id}`;

  const other = await signUpAndLogIn("judy");
  const attempt = await call(`/api/recommendations/${id}/dismiss`, { method: "POST", cookie: other });
  assert.equal(attempt.status, 404);
});

test("Dismissing rejects a malformed recommendation id", async () => {
  const cookie = await signUpAndLogIn("kim");

  for (const method of ["POST", "DELETE"]) {
    const { status, data } = await call("/api/recommendations/os:not-a-uuid/dismiss", { method, cookie });
    assert.equal(status, 400, method);
    assert.equal(data.message, "Invalid recommendation ID");
  }
});

test("Logging out ends access to inventory", async () => {
  const cookie = await signUpAndLogIn("carol");

  const logout = await call("/api/auth/logout", { method: "POST", cookie });
  assert.equal(logout.status, 200);

  const after = await call("/api/devices", { cookie });
  assert.equal(after.status, 401);
});
