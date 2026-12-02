
# Cyber Buddy Backend

Team: Code Fusion
Project: Cyber Buddy – Capstone Sprint 1

## Overview

Cyber Buddy is a cybersecurity application that helps users
manage their devices, track software, and identify security risks.

This backend uses Node.js, Express, and PostgreSQL.

## Requirements

- Node.js and npm
- PostgreSQL
- GitHub repository access

## Installation

1. Open the backend folder.
2. Install dependencies:

   npm ci

3. Copy .env.example to .env.
4. Update DB_USER and any other database settings.

## Database Setup

Create a PostgreSQL database named cyberbuddy.

Run the schema:

   psql -d cyberbuddy -f schema.sql

Note: The development API currently uses a local test user.
Create that user in your local database before testing device creation.
Never use the development placeholder for real authentication.

## Start the Server

   npm start

The server uses the PORT value in .env (default: 5000).

## API Endpoints

GET     /api/health          Check backend status
GET     /api/devices         Retrieve active devices
POST    /api/devices         Add a device
PUT     /api/devices/:id     Update a device
DELETE  /api/devices/:id     Soft-delete a device

## Current Implementation

- Express server and health-check endpoint
- PostgreSQL database connection
- Users, devices, and software tables
- Basic device management REST APIs
- Soft deletion support

## Important Limitations

The current device endpoints are for local development only.
Authentication and user-specific access controls must be
completed before deployment.

Software vulnerability checking covers the programs in
config/products.json only (see "Software vulnerability check" below).

## Security

Do not commit .env files, passwords, or node_modules to GitHub.

## Software Management APIs

The backend supports managing installed software
associated with a device.

POST   /api/devices/:deviceId/software
GET    /api/devices/:deviceId/software
PUT    /api/software/:id
DELETE /api/software/:id

Features:
- Add installed software to an existing device
- Retrieve software associated with a device
- Update software name, version, and vendor
- Soft-delete software without immediately removing its record
- Validate required fields and device/software identifiers

## Automated API Testing

The backend includes six automated API tests
using Node.js's built-in test runner.

Before running tests:
1. Start PostgreSQL.
2. Configure the local .env file.
3. Create the cyberbuddy database using schema.sql.
4. Create the development-only test user.
5. Start the Express backend.

Run tests in a separate terminal:

    node --test tests/api.test.js

The tests cover:
- Health-check endpoint
- Device retrieval
- Missing device fields
- Invalid device ID
- Missing software version
- Unknown device software retrieval

All six tests passed during local development.

## Risk Scoring

Risk scoring follows the Risk Scoring Model in the design document (DR5).
All scores run from 0 to 100, and higher means riskier.

Endpoint:

    GET /api/risk-score

Returns the overall score and level, plus a score for each device,
its operating system, and each installed program.

How scores are calculated:
- Program or OS: 10 x highest CVSS score, plus 0 if current,
  15 if outdated, or 30 if end-of-life (capped at 100)
- Device: 0.6 x highest item score + 0.4 x average item score
- Inventory: 0.6 x highest device score + 0.4 x average device score
- Checklist: No counts fully, Not sure counts as half
- Overall: 0.8 x inventory + 0.2 x checklist

Risk levels:
- 0–24 Low
- 25–49 Moderate
- 50–74 High
- 75–100 Critical

Items without vulnerability data are shown as "Can't check"
instead of being treated as safe.

Weights and levels are stored in config/scoring.json.

Run the risk-scoring tests (no database or server needed):

    node --test tests/riskScoring.test.js tests/riskReport.test.js

Current limitations:
- Vulnerability (NVD/CVE) and end-of-life data are not connected yet,
  so most items currently show "Can't check".
- The security checklist and browser extensions are not scored yet.
- Scores are calculated on request and not saved to the database.

## Development Limitations

Authentication is not yet implemented.
Some endpoints currently use a fixed development test account.
The GET Devices endpoint is not yet restricted by user.

These limitations must be resolved before public deployment.

## Database migrations

When a change needs new database columns, it comes with a file in `migrations/`.
Run each new migration once against your local database (it is safe to run again):

```
psql -d cyberbuddy -f migrations/001_add_source.sql
```

| Migration | What it adds |
|---|---|
| 001_add_source.sql | `source` column (manual, detected or extension) on `devices` and `software`, for "Detect this computer" |
| 002_score_snapshots.sql | `score_snapshots` table for score history (R15) |
| 003_vulnerabilities.sql | `vulnerabilities`, `vulnerability_ranges` and `source_sync_state` tables for the software vulnerability check (R5) |
| 004_dismissed_recommendations.sql | `dismissed_recommendations` table for dismissing a recommendation (R19) |

`schema.sql` already includes every migration, so a brand-new database only needs `schema.sql`.

## Detect this computer: request format

`POST /api/devices` accepts two optional fields:

```
{
  "name": "Manu's MacBook",
  "device_type": "Laptop/Desktop",
  "os_name": "macOS",
  "os_version": "26.6.2",
  "source": "detected",
  "browser": { "name": "Google Chrome", "version": "141.0.7390.55" }
}
```

- `source` is `manual` (the default) or `detected`.
- If `browser` is sent, it is saved as a software item on the new device. The device and browser are saved together, or not at all.
- The response includes `device` and `software` (or `software: null` when no browser was sent).

## Score history

Whenever a device or software entry is added, edited or removed, the backend asks the scoring engine for the user's current overall score and saves a snapshot, but only when:

- the score is a real number (nothing is saved while scores are "Can't check"), and
- it is different from the user's last snapshot.

`GET /api/score-history?days=30` returns the snapshots, oldest first. `days` can be 30, 90 or 365 (default 30). Each snapshot has `overall_score`, `risk_level`, `device_scores` and `created_at`.

## Operating system end-of-life check

`services/endOfLife.js` looks up each device's operating system on [endoflife.date](https://endoflife.date) (configured in `config/sources.json`) and gives the scoring engine an age status:

| Status | Meaning | Points |
|---|---|---|
| current | Supported and on the latest update | 0 |
| outdated | Supported, but a newer update is available (macOS, iOS, iPadOS) | 15 |
| end_of_life | No longer supported | 30 |

- Checked: macOS, Windows (10 or 11), iOS, iPadOS, Android. ChromeOS and Linux stay "Can't check".
- Results are cached for 24 hours per operating system (NF6).
- If endoflife.date can't be reached, the OS stays "Can't check" and the request still succeeds (NF3).
- For testing, `END_OF_LIFE_API_URL` in `.env` can point to a local copy of the API.

## Software vulnerability check

Programs are matched to known vulnerabilities (CVEs) from the [National Vulnerability Database](https://nvd.nist.gov/) (R5).

How it works:

1. `config/products.json` lists the programs we can check, with their NVD product names (CPE) and other names people type. `GET /api/products?q=...` searches it (for the add-software form).
2. Adding or editing software marks it `verified` when its name is on the list.
3. `services/nvd.js` downloads each program's CVEs and the version ranges they affect, and stores them (migration 003).
4. The risk report compares the user's version with the stored ranges: **item score = 10 x highest CVSS** of the matching CVEs, or 0 when none match. The device page shows the count, the highest CVSS and links to the CVEs.

| Situation | Shown as |
|---|---|
| Not on the program list | Can't check: not on our list of programs yet |
| On the list, never downloaded | Not checked yet (download starts in the background) |
| Downloaded, no CVE for this version | No known vulnerabilities (0) |
| Downloaded, CVEs for this version | N known vulnerabilities (score from the highest CVSS) |

Commands and settings:

- `npm run nvd-sync` downloads all programs not updated in the last day. `npm run nvd-sync -- --force` downloads all of them; `npm run nvd-sync -- chrome zoom` only those (ids from `config/products.json`).
- `NVD_API_KEY` in `.env` (optional): without a key the NVD allows about 5 requests every 30 seconds, so requests are spaced 6.5 s apart; with a key, 0.7 s.
- Data is refreshed at most once a day per program (NF6). Scoring only reads the database, so it never waits for the NVD (NF3). If a download fails, the last good data is kept.
- For testing, `NVD_API_URL` in `.env` can point to a local copy of the API.

Known limitations:

- Only the programs in `config/products.json` are checked. Their CPE names should be confirmed against the [NVD CPE search](https://nvd.nist.gov/products/cpe/search) when programs are added.
- CVEs that only apply on a certain platform (for example "Zoom on Windows") are counted for every platform.
- NVD entries that name a program without any version (mostly old records, such as the 2012 CRIME attack listing every Chrome) are skipped, because they would flag even the newest version. A rare unfixed problem listed this way would be missed.
- Versions are compared number by number (120.0.6099.71); versions with letters such as "2.10.38-beta" are compared by their numbers only.
- When the background download finishes, the new score shows on the next page load; score history records it at the user's next change.

## Recommendations

`GET /api/recommendations` returns a ranked, plain-language list of fixes for the logged-in user (R8), each with why it was suggested and step-by-step instructions (R16). It reads the same risk report as `GET /api/risk-score` and saves nothing.

How it works (`services/recommendations.js`):

1. Every risky item gets one fix: an operating system that is **outdated** ("Update macOS on ...") or **past end of life** ("Upgrade Android on ..."), and a program with **known vulnerabilities** ("Update Google Chrome on ..."). Items that are current, have no known vulnerabilities or can't be checked get no fix.
2. **Points saved** = the overall score now minus the overall score with only that item fixed, using the same scoring engine as the Dashboard. A fixed operating system counts as current; a fixed program counts as having no known vulnerabilities.
3. Fixes are sorted by points saved, most first. Ties go to the riskier item, then alphabetically by title, so the order is stable.
4. The titles, reasons and steps come from `config/recommendations.json` (steps per operating system, and per program for common ones, with general steps for the rest). Wording can be changed there without code changes.

Response:

```json
{
  "success": true,
  "summary": {
    "count": 3,
    "riskScore": 90,
    "riskLevel": "Critical",
    "scoreIfAllFixed": 0,
    "levelIfAllFixed": "Low"
  },
  "recommendations": [
    {
      "rank": 1,
      "id": "software:<software_id>",
      "kind": "software",
      "reason": "vulnerable",
      "deviceId": "<device_id>",
      "deviceName": "Old Mac",
      "itemId": "<software_id>",
      "itemName": "Google Chrome",
      "riskScore": 100,
      "riskLevel": "Critical",
      "title": "Update Google Chrome on Old Mac",
      "why": "This version of Google Chrome has 5,125 known security problems. The most serious is rated 10 out of 10 (critical). Updating to the latest version usually fixes them.",
      "steps": ["Open Chrome and click the three-dot menu at the top right.", "..."],
      "pointsSaved": 14,
      "scoreAfter": 76,
      "devicePointsSaved": 14
    }
  ]
}
```

- `id` is stable for the same item (`os:<device_id>` or `software:<software_id>`), so a page can link to one fix (R16) or remember a dismissed one (R19).
- `kind` is `os` or `software`; `reason` is `outdated`, `end_of_life` or `vulnerable`.
- `pointsSaved` is for the overall score; `devicePointsSaved` is for that device's score.
- `scoreIfAllFixed` is scored with every fix done together. It is not the sum of each fix's points saved, because the score weighs the riskiest item most.
- An empty inventory returns an empty list and a `null` score.

### Dismissing a recommendation (R19)

A user can dismiss a fix they don't want to act on, so it stops appearing in their active list, and restore it later. Dismissals are saved in the `dismissed_recommendations` table (migration 004) by the fix's `id`.

```
POST   /api/recommendations/:id/dismiss   Hide a fix from the active list
DELETE /api/recommendations/:id/dismiss   Put it back
```

- `:id` is a fix id such as `os:<device_id>` (URL-encoded in the browser). A malformed id returns 400.
- Only the logged-in user's own current fixes can be dismissed; any other id returns 404. Dismissing or restoring twice is not an error.
- `GET /api/recommendations` then returns the active fixes in `recommendations` (ranked again from 1), the hidden ones in `dismissed`, and `summary.dismissedCount`. The summary's `count` and `scoreIfAllFixed` cover the active fixes only. Dismissed fixes still count toward the risk score.
