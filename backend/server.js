const express = require("express");
const cors = require("cors");
const pool = require("./db");
const { getRiskReport } = require("./services/riskReport");
const { getRecommendations, summarize } = require("./services/recommendations");
const {
  isRecommendationId,
  getDismissedIds,
  dismiss,
  restore,
  splitDismissed
} = require("./services/dismissals");
const {
  saveSnapshotIfChanged,
  getScoreHistory,
  HISTORY_RANGES
} = require("./services/scoreSnapshots");
const { searchProducts, findProduct } = require("./services/products");
require("dotenv").config();

const session = require("express-session");
const PgSession = require("connect-pg-simple")(session);
const bcrypt = require("bcrypt");
const app = express();
const PORT = process.env.PORT || 5000;

// Middleware
app.use(cors());
app.use(express.json());


if (!process.env.SESSION_SECRET) {
  throw new Error("SESSION_SECRET is missing from .env");
}

app.use(
  session({
    store: new PgSession({
      pool: pool,
      tableName: "user_sessions",
      createTableIfMissing: true
    }),
    name: "cyberbuddy.sid",
    secret: process.env.SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    rolling: false,
    cookie: {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      maxAge: 24 * 60 * 60 * 1000
    }
  })
);

// Home route
app.get("/", (req, res) => {
  res.json({
    message: "Welcome to Cyber Buddy API",
    status: "Running",
    team: "Code Fusion"
  });
});

// Health check route
app.get("/api/health", (req, res) => {
  res.status(200).json({
    status: "OK",
    message: "Cyber Buddy backend is running"
  });
});

/*
 * requireAuth
 * Inventory and score routes need a logged-in user. The user ID comes
 * only from the server-side session, never from the request, so every
 * query below is limited to the logged-in user's own rows (NF2).
 */
function requireAuth(req, res, next) {
  if (!req.session.userId) {
    return res.status(401).json({
      success: false,
      message: "Not authenticated"
    });
  }

  next();
}

app.use(
  [
    "/api/devices",
    "/api/software",
    "/api/risk-score",
    "/api/recommendations",
    "/api/score-history",
    "/api/products"
  ],
  requireAuth
);

/*
 * After a device or software change, save a score snapshot if the score
 * changed (R15). A failure here is logged but never fails the user's
 * request: the change itself has already been saved.
 */
/*
 * match_status and cpe_name for a program name: "verified" with its CPE
 * when it is in config/products.json, so the NVD check can score it.
 */
function productMatch(name) {
  const product = findProduct(name);
  return product
    ? { matchStatus: "verified", cpeName: `cpe:2.3:a:${product.cpes[0]}` }
    : { matchStatus: "unverified", cpeName: null };
}

async function recordScoreChange(userId) {
  try {
    await saveSnapshotIfChanged(pool, userId);
  } catch (error) {
    console.error("Error saving score snapshot:", error);
  }
}

/*
 * Database column sizes for device fields (see schema.sql).
 * Checking them here returns a clear 400 instead of a database error (D-01).
 */
const DEVICE_FIELD_LIMITS = {
  name: 100,
  device_type: 50,
  os_name: 100,
  os_version: 100
};

function deviceFieldsTooLong(fields) {
  return Object.entries(DEVICE_FIELD_LIMITS).some(
    ([field, max]) => fields[field].trim().length > max
  );
}

/*
 * GET /api/products?q=chr&limit=10
 * Suggestions for the Add Software form from the list of programs
 * Cyber Buddy can check (config/products.json). Best matches first.
 * Empty q returns the list in alphabetical order. limit is 1 to 50.
 */
app.get("/api/products", (req, res) => {
  const { q = "", limit = "10" } = req.query;
  const max = Number(limit);

  if (typeof q !== "string" || q.length > 100) {
    return res.status(400).json({
      success: false,
      message: "q must be text of at most 100 characters"
    });
  }

  if (!Number.isInteger(max) || max < 1 || max > 50) {
    return res.status(400).json({
      success: false,
      message: "limit must be a whole number from 1 to 50"
    });
  }

  const products = searchProducts(q, max);

  // The listed program this exact name will be checked as (by name or by
  // another name such as "VS Code"), so the form can say so before saving.
  const found = findProduct(q);
  const match = found
    ? { id: found.id, name: found.name, vendor: found.vendor }
    : null;

  return res.status(200).json({
    success: true,
    count: products.length,
    products,
    match
  });
});

/*
 * GET /api/devices
 * The logged-in user's devices.
 */
app.get("/api/devices", async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT device_id, name, device_type, os_name, os_version, risk_score, source
       FROM devices
       WHERE user_id = $1
         AND deleted_at IS NULL
       ORDER BY created_at DESC`,
      [req.session.userId]
    );

    res.status(200).json({
      success: true,
      count: result.rows.length,
      devices: result.rows
    });
  } catch (error) {
    console.error("Error fetching devices:", error);
    res.status(500).json({
      success: false,
      message: "Unable to retrieve devices"
    });
  }
});

/*
 * POST /api/devices
 * Add a device for the logged-in user.
 *
 * Optional fields for "Detect this computer" (DR13):
 *   source:  "manual" (default) or "detected"
 *   browser: { name, version } - saved as a software item on the new device
 * The device and its browser are saved together: either both or neither.
 */
app.post("/api/devices", async (req, res) => {
  try {
    const { name, device_type, os_name, os_version, browser } = req.body;
    const source = req.body.source === undefined ? "manual" : req.body.source;

    if (
      typeof name !== "string" || !name.trim() ||
      typeof device_type !== "string" || !device_type.trim() ||
      typeof os_name !== "string" || !os_name.trim() ||
      typeof os_version !== "string" || !os_version.trim()
    ) {
      return res.status(400).json({
        success: false,
        message: "All device fields are required"
      });
    }

    if (deviceFieldsTooLong({ name, device_type, os_name, os_version })) {
      return res.status(400).json({
        success: false,
        message: "One or more device fields are too long"
      });
    }

    // "extension" is reserved for the browser extension's own sync route.
    if (source !== "manual" && source !== "detected") {
      return res.status(400).json({
        success: false,
        message: "Source must be manual or detected"
      });
    }

    if (
      browser !== undefined &&
      (
        browser === null || typeof browser !== "object" ||
        typeof browser.name !== "string" || !browser.name.trim() ||
        browser.name.trim().length > 150 ||
        typeof browser.version !== "string" || !browser.version.trim() ||
        browser.version.trim().length > 100
      )
    ) {
      return res.status(400).json({
        success: false,
        message: "Browser needs a valid name and version"
      });
    }

    const userId = req.session.userId;
    const client = await pool.connect();

    try {
      await client.query("BEGIN");

      const deviceResult = await client.query(
        `INSERT INTO devices
         (user_id, name, device_type, os_name, os_version, source)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING *`,
        [
          userId,
          name.trim(),
          device_type.trim(),
          os_name.trim(),
          os_version.trim(),
          source
        ]
      );
      const device = deviceResult.rows[0];

      let software = null;
      if (browser !== undefined) {
        const match = productMatch(browser.name.trim());
        const softwareResult = await client.query(
          `INSERT INTO software
           (device_id, name, version, source, match_status, cpe_name)
           VALUES ($1, $2, $3, $4, $5, $6)
           RETURNING software_id, device_id, name, version,
                     vendor, match_status, risk_score, source`,
          [device.device_id, browser.name.trim(), browser.version.trim(), source,
           match.matchStatus, match.cpeName]
        );
        software = softwareResult.rows[0];
      }

      await client.query("COMMIT");
      await recordScoreChange(userId);

      res.status(201).json({
        success: true,
        message: "Device added successfully",
        device,
        software
      });
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }

  } catch (error) {
    console.error("Error adding device:", error);

    res.status(500).json({
      success: false,
      message: "Unable to add device"
    });
  }
});


/*
 * PUT /api/devices/:id
 * Edit a device owned by the logged-in user.
 */
app.put("/api/devices/:id", async (req, res) => {
  try {
    const { id } = req.params;
    const { name, device_type, os_name, os_version } = req.body;

    const fields = { name, device_type, os_name, os_version };

    if (
      Object.values(fields).some(
        value => typeof value !== "string" || !value.trim()
      )
    ) {
      return res.status(400).json({
        success: false,
        message: "All device fields are required"
      });
    }

    if (deviceFieldsTooLong(fields)) {
      return res.status(400).json({
        success: false,
        message: "One or more device fields are too long"
      });
    }

    const result = await pool.query(
      `UPDATE devices
       SET name = $1,
           device_type = $2,
           os_name = $3,
           os_version = $4,
           updated_at = CURRENT_TIMESTAMP
       WHERE device_id = $5
         AND user_id = $6
         AND deleted_at IS NULL
       RETURNING *`,
      [
        name.trim(),
        device_type.trim(),
        os_name.trim(),
        os_version.trim(),
        id,
        req.session.userId
      ]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Device not found"
      });
    }

    await recordScoreChange(req.session.userId);

    res.status(200).json({
      success: true,
      message: "Device updated successfully",
      device: result.rows[0]
    });
  } catch (error) {
    if (error.code === "22P02") {
      return res.status(400).json({
        success: false,
        message: "Invalid device ID"
      });
    }

    console.error("Error updating device:", error);
    res.status(500).json({
      success: false,
      message: "Unable to update device"
    });
  }
});


/*
 * DELETE /api/devices/:id
 * Soft-delete a device owned by the logged-in user.
 */
app.delete("/api/devices/:id", async (req, res) => {
  try {
    const { id } = req.params;

    const result = await pool.query(
      `UPDATE devices
       SET deleted_at = CURRENT_TIMESTAMP,
           updated_at = CURRENT_TIMESTAMP
       WHERE device_id = $1
         AND user_id = $2
         AND deleted_at IS NULL
       RETURNING device_id, name`,
      [id, req.session.userId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Device not found"
      });
    }

    await recordScoreChange(req.session.userId);

    res.status(200).json({
      success: true,
      message: "Device removed successfully",
      device: result.rows[0]
    });

  } catch (error) {
    if (error.code === "22P02") {
      return res.status(400).json({
        success: false,
        message: "Invalid device ID"
      });
    }

    console.error("Error removing device:", error);

    res.status(500).json({
      success: false,
      message: "Unable to remove device"
    });
  }
});


/*
 * POST /api/devices/:deviceId/software
 * Add software to a device owned by the logged-in user.
 */
app.post("/api/devices/:deviceId/software", async (req, res) => {
  try {
    const { deviceId } = req.params;
    const { name, version, vendor } = req.body;

    if (
      typeof name !== "string" || !name.trim() ||
      name.trim().length > 150 ||
      typeof version !== "string" || !version.trim() ||
      version.trim().length > 100 ||
      (vendor !== undefined &&
        (typeof vendor !== "string" || vendor.length > 150))
    ) {
      return res.status(400).json({
        success: false,
        message: "Valid software name and version are required"
      });
    }

    const match = productMatch(name.trim());
    const result = await pool.query(
      `INSERT INTO software (device_id, name, version, vendor, match_status, cpe_name)
       SELECT d.device_id, $2, $3, $4, $6, $7
       FROM devices d
       WHERE d.device_id = $1
         AND d.user_id = $5
         AND d.deleted_at IS NULL
       RETURNING *`,
      [
        deviceId,
        name.trim(),
        version.trim(),
        vendor?.trim() || null,
        req.session.userId,
        match.matchStatus,
        match.cpeName
      ]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Device not found"
      });
    }

    await recordScoreChange(req.session.userId);

    return res.status(201).json({
      success: true,
      message: "Software added successfully",
      software: result.rows[0]
    });

  } catch (error) {
    if (error.code === "22P02") {
      return res.status(400).json({
        success: false,
        message: "Invalid device ID"
      });
    }

    console.error("Error adding software:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to add software"
    });
  }
});


/*
 * GET /api/devices/:deviceId/software
 * Software on a device owned by the logged-in user.
 */
app.get("/api/devices/:deviceId/software", async (req, res) => {
  try {
    const { deviceId } = req.params;

    const deviceResult = await pool.query(
      `SELECT d.device_id
       FROM devices d
       WHERE d.device_id = $1
         AND d.user_id = $2
         AND d.deleted_at IS NULL`,
      [deviceId, req.session.userId]
    );

    if (deviceResult.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Device not found"
      });
    }

    const result = await pool.query(
      `SELECT software_id, device_id, name, version,
              vendor, match_status, risk_score, source
       FROM software
       WHERE device_id = $1
         AND deleted_at IS NULL
       ORDER BY created_at DESC`,
      [deviceId]
    );

    return res.status(200).json({
      success: true,
      count: result.rows.length,
      software: result.rows
    });

  } catch (error) {
    if (error.code === "22P02") {
      return res.status(400).json({
        success: false,
        message: "Invalid device ID"
      });
    }

    console.error("Error fetching software:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to retrieve software"
    });
  }
});


/*
 * PUT /api/software/:id
 * Update software on a device owned by the logged-in user.
 */
app.put("/api/software/:id", async (req, res) => {
  try {
    const { id } = req.params;
    const { name, version, vendor } = req.body;

    if (
      typeof name !== "string" || !name.trim() ||
      name.length > 150 ||
      typeof version !== "string" || !version.trim() ||
      version.length > 100 ||
      (vendor != null &&
        (typeof vendor !== "string" || vendor.length > 150))
    ) {
      return res.status(400).json({
        success: false,
        message: "Valid software name and version are required"
      });
    }

    const match = productMatch(name.trim());
    const result = await pool.query(
      `UPDATE software AS s
       SET name = $1,
           version = $2,
           vendor = $3,
           match_status = $6,
           cpe_name = $7,
           risk_score = NULL,
           updated_at = CURRENT_TIMESTAMP
       FROM devices AS d
       WHERE s.software_id = $4
         AND s.device_id = d.device_id
         AND d.user_id = $5
         AND s.deleted_at IS NULL
         AND d.deleted_at IS NULL
       RETURNING s.*`,
      [
        name.trim(),
        version.trim(),
        vendor?.trim() || null,
        id,
        req.session.userId,
        match.matchStatus,
        match.cpeName
      ]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Software not found"
      });
    }

    await recordScoreChange(req.session.userId);

    return res.status(200).json({
      success: true,
      message: "Software updated successfully",
      software: result.rows[0]
    });

  } catch (error) {
    if (error.code === "22P02") {
      return res.status(400).json({
        success: false,
        message: "Invalid software ID"
      });
    }

    console.error("Error updating software:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to update software"
    });
  }
});


/*
 * DELETE /api/software/:id
 * Soft-delete software on a device owned by the logged-in user.
 */
app.delete("/api/software/:id", async (req, res) => {
  try {
    const { id } = req.params;

    const result = await pool.query(
      `UPDATE software AS s
       SET deleted_at = CURRENT_TIMESTAMP,
           updated_at = CURRENT_TIMESTAMP
       FROM devices AS d
       WHERE s.software_id = $1
         AND s.device_id = d.device_id
         AND d.user_id = $2
         AND s.deleted_at IS NULL
         AND d.deleted_at IS NULL
       RETURNING s.software_id, s.name`,
      [id, req.session.userId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Software not found"
      });
    }

    await recordScoreChange(req.session.userId);

    return res.status(200).json({
      success: true,
      message: "Software removed successfully",
      software: result.rows[0]
    });

  } catch (error) {
    if (error.code === "22P02") {
      return res.status(400).json({
        success: false,
        message: "Invalid software ID"
      });
    }

    console.error("Error removing software:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to remove software"
    });
  }
});

/*
 * GET /api/score-history?days=30|90|365
 * The logged-in user's saved score snapshots, oldest first (R15, S11).
 */
app.get("/api/score-history", async (req, res) => {
  const days = req.query.days === undefined ? 30 : Number(req.query.days);

  if (!HISTORY_RANGES.includes(days)) {
    return res.status(400).json({
      success: false,
      message: "days must be 30, 90 or 365"
    });
  }

  try {
    const snapshots = await getScoreHistory(pool, req.session.userId, days);

    return res.status(200).json({
      success: true,
      days,
      count: snapshots.length,
      snapshots
    });
  } catch (error) {
    console.error("Error fetching score history:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to retrieve score history"
    });
  }
});

/*
 * GET /api/risk-score
 * Risk report for the logged-in user's inventory.
 * Read-only; scores are not saved yet.
 */
app.get("/api/risk-score", async (req, res) => {
  try {
    const report = await getRiskReport(pool, req.session.userId);

    return res.status(200).json({
      success: true,
      ...report
    });

  } catch (error) {
    console.error("Error calculating risk score:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to calculate risk score"
    });
  }
});

/*
 * GET /api/recommendations
 * Ranked fixes for the logged-in user's inventory (R8), each with why it
 * was suggested and step-by-step instructions (R16). The fix that saves
 * the most points comes first. Fixes the user dismissed (R19) are listed
 * separately and left out of the summary. Read-only, like /api/risk-score.
 */
app.get("/api/recommendations", async (req, res) => {
  try {
    const report = await getRiskReport(pool, req.session.userId);
    const dismissedIds = await getDismissedIds(pool, req.session.userId);
    const { active, dismissed } = splitDismissed(getRecommendations(report), dismissedIds);

    return res.status(200).json({
      success: true,
      summary: { ...summarize(report, active), dismissedCount: dismissed.length },
      recommendations: active,
      dismissed
    });
  } catch (error) {
    console.error("Error building recommendations:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to build recommendations"
    });
  }
});

/*
 * POST /api/recommendations/:id/dismiss
 * Hides one of the logged-in user's current recommendations from the
 * active list (R19). The id must be one of the user's own fixes.
 */
app.post("/api/recommendations/:id/dismiss", async (req, res) => {
  const { id } = req.params;

  if (!isRecommendationId(id)) {
    return res.status(400).json({
      success: false,
      message: "Invalid recommendation ID"
    });
  }

  try {
    const report = await getRiskReport(pool, req.session.userId);
    const isOwnFix = getRecommendations(report).some(fix => fix.id === id);

    if (!isOwnFix) {
      return res.status(404).json({
        success: false,
        message: "Recommendation not found"
      });
    }

    await dismiss(pool, req.session.userId, id);

    return res.status(200).json({
      success: true,
      message: "Recommendation dismissed",
      id
    });
  } catch (error) {
    console.error("Error dismissing recommendation:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to dismiss recommendation"
    });
  }
});

/*
 * DELETE /api/recommendations/:id/dismiss
 * Puts a dismissed recommendation back in the active list (R19).
 * Only the logged-in user's own dismissals can be removed.
 */
app.delete("/api/recommendations/:id/dismiss", async (req, res) => {
  const { id } = req.params;

  if (!isRecommendationId(id)) {
    return res.status(400).json({
      success: false,
      message: "Invalid recommendation ID"
    });
  }

  try {
    await restore(pool, req.session.userId, id);

    return res.status(200).json({
      success: true,
      message: "Recommendation restored",
      id
    });
  } catch (error) {
    console.error("Error restoring recommendation:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to restore recommendation"
    });
  }
});


/*
 * POST /api/auth/register
 * Create a Cyber Buddy account securely.
 */
app.post("/api/auth/register", async (req, res) => {
  try {
    const { email, password, display_name } = req.body;

    if (
      typeof email !== "string" ||
      typeof password !== "string" ||
      typeof display_name !== "string" ||
      !email.trim() ||
      !display_name.trim()
    ) {
      return res.status(400).json({
        success: false,
        message: "Email, password and name are required"
      });
    }

    const cleanEmail = email.trim().toLowerCase();

    if (
      cleanEmail.length > 255 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail) ||
      display_name.trim().length > 100
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid email or display name"
      });
    }

    if (
      password.length < 12 ||
      Buffer.byteLength(password, "utf8") > 72
    ) {
      return res.status(400).json({
        success: false,
        message: "Password must be at least 12 characters and at most 72 UTF-8 bytes"
      });
    }

    const passwordHash = await bcrypt.hash(password, 12);

    const result = await pool.query(
      `INSERT INTO users
         (email, display_name, auth_provider, password_hash)
       VALUES ($1, $2, 'email', $3)
       RETURNING user_id, email, display_name, created_at`,
      [cleanEmail, display_name.trim(), passwordHash]
    );

    return res.status(201).json({
      success: true,
      message: "Account created successfully",
      user: result.rows[0]
    });

  } catch (error) {
    if (error.code === "23505") {
      return res.status(409).json({
        success: false,
        message: "An account with this email already exists"
      });
    }

    console.error("Registration error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to create account"
    });
  }
});


/*
 * POST /api/auth/login
 * Authenticate a user and create a session.
 */
app.post("/api/auth/login", async (req, res) => {
  try {
    const { email, password } = req.body;

    if (
      typeof email !== "string" ||
      typeof password !== "string" ||
      !email.trim() ||
      !password
    ) {
      return res.status(400).json({
        success: false,
        message: "Email and password are required"
      });
    }

    const cleanEmail = email.trim().toLowerCase();

    const result = await pool.query(
      `SELECT user_id, email, display_name, password_hash
       FROM users
       WHERE email = $1 AND auth_provider = 'email'`,
      [cleanEmail]
    );

    const user = result.rows[0];

    if (
      !user ||
      !user.password_hash ||
      !(await bcrypt.compare(password, user.password_hash))
    ) {
      return res.status(401).json({
        success: false,
        message: "Invalid email or password"
      });
    }

    req.session.regenerate((error) => {
      if (error) {
        console.error("Session error:", error);
        return res.status(500).json({
          success: false,
          message: "Unable to create login session"
        });
      }

      req.session.userId = user.user_id;

      req.session.save((error) => {
        if (error) {
          console.error("Session save error:", error);
          return res.status(500).json({
            success: false,
            message: "Unable to save login session"
          });
        }

        return res.status(200).json({
          success: true,
          message: "Login successful",
          user: {
            user_id: user.user_id,
            email: user.email,
            display_name: user.display_name
          }
        });
      });
    });

  } catch (error) {
    console.error("Login error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to log in"
    });
  }
});


/*
 * GET /api/auth/me
 * Return the currently authenticated user.
 */
app.get("/api/auth/me", async (req, res) => {
  try {
    if (!req.session.userId) {
      return res.status(401).json({
        success: false,
        message: "Not authenticated"
      });
    }

    const result = await pool.query(
      `SELECT user_id, email, display_name
       FROM users
       WHERE user_id = $1`,
      [req.session.userId]
    );

    if (result.rows.length === 0) {
      return res.status(401).json({
        success: false,
        message: "User not found"
      });
    }

    return res.status(200).json({
      success: true,
      user: result.rows[0]
    });
  } catch (error) {
    console.error("Session verification error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to verify session"
    });
  }
});


/*
 * POST /api/auth/logout
 * Destroy the user's authenticated session.
 */
app.post("/api/auth/logout", (req, res) => {
  if (!req.session.userId) {
    return res.status(401).json({
      success: false,
      message: "Not authenticated"
    });
  }

  req.session.destroy((error) => {
    if (error) {
      console.error("Logout error:", error);

      return res.status(500).json({
        success: false,
        message: "Unable to log out"
      });
    }

    res.clearCookie("cyberbuddy.sid", {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/"
    });

    return res.status(200).json({
      success: true,
      message: "Logout successful"
    });
  });
});

app.listen(PORT, () => {
  console.log(`Cyber Buddy server running on port ${PORT}`);
});
