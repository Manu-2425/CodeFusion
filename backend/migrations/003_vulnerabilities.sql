-- Migration 003: store known vulnerabilities (CVEs) from the NVD (R5).
--
-- vulnerabilities       one row per CVE, with its CVSS score (ER Diagram 1)
-- vulnerability_ranges  which versions of which program each CVE affects,
--                       so a user's version can be matched without asking
--                       the NVD again (replaces software_vulns: matches are
--                       worked out when the score is calculated)
-- source_sync_state     when each program was last downloaded from the NVD,
--                       so data is refreshed at most once a day (NF6)
--
-- Safe to run more than once.

CREATE TABLE IF NOT EXISTS vulnerabilities (
  cve_id varchar(20) PRIMARY KEY,
  source varchar(30) NOT NULL DEFAULT 'nvd',
  summary text,
  cvss_score numeric(3,1) CHECK (cvss_score >= 0 AND cvss_score <= 10),
  severity varchar(20),
  published_at timestamptz,
  last_modified timestamptz
);

CREATE TABLE IF NOT EXISTS vulnerability_ranges (
  range_id bigserial PRIMARY KEY,
  cve_id varchar(20) NOT NULL REFERENCES vulnerabilities(cve_id) ON DELETE CASCADE,
  cpe varchar(150) NOT NULL,
  version_exact varchar(100),
  start_including varchar(100),
  start_excluding varchar(100),
  end_including varchar(100),
  end_excluding varchar(100)
);

CREATE INDEX IF NOT EXISTS idx_vulnerability_ranges_cpe
  ON vulnerability_ranges (cpe);

CREATE TABLE IF NOT EXISTS source_sync_state (
  source_name varchar(200) PRIMARY KEY,
  last_synced_at timestamptz,
  last_status varchar(20) NOT NULL,
  item_count integer NOT NULL DEFAULT 0,
  last_error text
);
