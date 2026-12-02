// Dismissing a recommendation (R19).
//
// A user can dismiss a fix they don't want to act on, so it stops
// appearing in their active list, and restore it later. Dismissals are
// stored by the recommendation's stable id ("os:<device_id>" or
// "software:<software_id>", see services/recommendations.js) in the
// dismissed_recommendations table (migration 004).

const ID_PATTERN = /^(os|software):[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// True for a well-formed recommendation id.
function isRecommendationId(id) {
  return typeof id === "string" && ID_PATTERN.test(id);
}

// Ids of the recommendations this user has dismissed.
async function getDismissedIds(pool, userId) {
  const result = await pool.query(
    `SELECT recommendation_id
     FROM dismissed_recommendations
     WHERE user_id = $1`,
    [userId]
  );

  return new Set(result.rows.map(row => row.recommendation_id));
}

// Dismissing twice is not an error; the first dismissal is kept.
async function dismiss(pool, userId, recommendationId) {
  await pool.query(
    `INSERT INTO dismissed_recommendations (user_id, recommendation_id)
     VALUES ($1, $2)
     ON CONFLICT (user_id, recommendation_id) DO NOTHING`,
    [userId, recommendationId]
  );
}

// Restoring a fix that was not dismissed is not an error either.
async function restore(pool, userId, recommendationId) {
  await pool.query(
    `DELETE FROM dismissed_recommendations
     WHERE user_id = $1 AND recommendation_id = $2`,
    [userId, recommendationId]
  );
}

/*
 * Splits ranked recommendations into the active list and the dismissed
 * list. The active list is numbered again from 1, so rank always means
 * "what to do first" among the fixes the user still sees.
 */
function splitDismissed(recommendations, dismissedIds) {
  const active = [];
  const dismissed = [];

  for (const fix of recommendations) {
    if (dismissedIds.has(fix.id)) {
      dismissed.push({ ...fix, dismissed: true });
    } else {
      active.push({ ...fix, rank: active.length + 1, dismissed: false });
    }
  }

  return { active, dismissed };
}

module.exports = {
  isRecommendationId,
  getDismissedIds,
  dismiss,
  restore,
  splitDismissed
};
