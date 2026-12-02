-- Migration 004: remember which recommendations a user has dismissed (R19).
-- recommendation_id is the stable id from GET /api/recommendations,
-- "os:<device_id>" or "software:<software_id>". A dismissed fix stays
-- out of the active list until the user restores it.
-- Safe to run more than once.

CREATE TABLE IF NOT EXISTS dismissed_recommendations (
  user_id uuid NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  recommendation_id varchar(80) NOT NULL,
  dismissed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, recommendation_id)
);
