const test = require("node:test");
const assert = require("node:assert/strict");
const {
  isRecommendationId,
  getDismissedIds,
  dismiss,
  restore,
  splitDismissed
} = require("../services/dismissals");

const DEVICE_ID = "11111111-1111-4111-8111-111111111111";
const USER_ID = "22222222-2222-4222-8222-222222222222";

test("Recommendation ids must be os: or software: with a UUID", () => {
  assert.equal(isRecommendationId(`os:${DEVICE_ID}`), true);
  assert.equal(isRecommendationId(`software:${DEVICE_ID}`), true);
  assert.equal(isRecommendationId(`device:${DEVICE_ID}`), false);
  assert.equal(isRecommendationId("os:not-a-uuid"), false);
  assert.equal(isRecommendationId(""), false);
  assert.equal(isRecommendationId(undefined), false);
});

test("Dismissed fixes leave the active list, which is ranked again from 1", () => {
  const ranked = [
    { id: "software:a", rank: 1 },
    { id: "os:b", rank: 2 },
    { id: "os:c", rank: 3 }
  ];
  const { active, dismissed } = splitDismissed(ranked, new Set(["software:a"]));

  assert.deepEqual(active.map(fix => [fix.rank, fix.id]), [[1, "os:b"], [2, "os:c"]]);
  assert.deepEqual(dismissed.map(fix => fix.id), ["software:a"]);
  assert.equal(dismissed[0].dismissed, true);
  assert.equal(active[0].dismissed, false);
});

test("With nothing dismissed, every fix stays active", () => {
  const { active, dismissed } = splitDismissed([{ id: "os:b", rank: 1 }], new Set());

  assert.equal(active.length, 1);
  assert.deepEqual(dismissed, []);
});

test("Dismiss, restore and the dismissed list only use the user's own rows", async () => {
  const calls = [];
  const fakePool = {
    query: async (sql, params) => {
      calls.push({ sql, params });
      return { rows: [{ recommendation_id: `os:${DEVICE_ID}` }] };
    }
  };

  await dismiss(fakePool, USER_ID, `os:${DEVICE_ID}`);
  await restore(fakePool, USER_ID, `os:${DEVICE_ID}`);
  const ids = await getDismissedIds(fakePool, USER_ID);

  assert.match(calls[0].sql, /ON CONFLICT .* DO NOTHING/s);
  assert.match(calls[1].sql, /DELETE FROM dismissed_recommendations/);
  for (const call of calls) {
    assert.equal(call.params[0], USER_ID);
  }
  assert.deepEqual([...ids], [`os:${DEVICE_ID}`]);
});
