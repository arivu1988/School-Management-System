const express = require("express");
const pool = require("../config/db");
const { authenticateToken } = require("../middleware/auth");
const { logAudit } = require("../utils/auditLogger");

const router = express.Router();

router.use(authenticateToken);

function tenantIdOf(req) {
  return req.user?.tenantId;
}

function requireTenant(req, res) {
  const tenantId = tenantIdOf(req);
  if (!tenantId) {
    res.status(401).json({
      success: false,
      message: "Tenant authentication required.",
    });
    return null;
  }
  return tenantId;
}

/* ==========================================================================
   ANNOUNCEMENTS & NOTICES (Circulars, School Notices, Events)
   ========================================================================== */

// GET /api/communication/announcements or /api/communication/notices
router.get(["/announcements", "/notices"], async (req, res, next) => {
  const tenantId = requireTenant(req, res);
  if (!tenantId) return;

  try {
    const { category, priority, status } = req.query;

    const query = `
      SELECT
        id,
        tenant_id,
        title,
        content,
        content AS body,
        target_roles,
        CASE
          WHEN target_roles IS NULL OR array_length(target_roles, 1) = 0 THEN 'all'
          ELSE array_to_string(target_roles, ', ')
        END AS target_audience,
        published_by,
        publish_date AS published_at,
        publish_date,
        expiry_date,
        expiry_date AS expires_at,
        is_pinned,
        attachment_url,
        'published'::varchar AS status,
        COALESCE($2::varchar, 'general') AS category,
        COALESCE($3::varchar, 'medium') AS priority,
        created_at
      FROM notices
      WHERE tenant_id = $1
      ORDER BY is_pinned DESC, publish_date DESC, created_at DESC
    `;

    const result = await pool.query(query, [tenantId, category || null, priority || null]);

    res.json({
      success: true,
      count: result.rowCount,
      data: result.rows,
    });
  } catch (error) {
    next(error);
  }
});

// GET /api/communication/announcements/:id or /notices/:id
router.get(["/announcements/:id", "/notices/:id"], async (req, res, next) => {
  const tenantId = requireTenant(req, res);
  if (!tenantId) return;

  const { id } = req.params;

  try {
    const result = await pool.query(
      `SELECT
         id,
         tenant_id,
         title,
         content,
         content AS body,
         target_roles,
         CASE
           WHEN target_roles IS NULL OR array_length(target_roles, 1) = 0 THEN 'all'
           ELSE array_to_string(target_roles, ', ')
         END AS target_audience,
         published_by,
         publish_date AS published_at,
         publish_date,
         expiry_date,
         expiry_date AS expires_at,
         is_pinned,
         attachment_url,
         'published'::varchar AS status,
         'general'::varchar AS category,
         'medium'::varchar AS priority,
         created_at
       FROM notices
       WHERE tenant_id = $1 AND id = $2`,
      [tenantId, id]
    );

    if (result.rowCount === 0) {
      return res.status(404).json({
        success: false,
        message: "Announcement not found.",
      });
    }

    res.json({
      success: true,
      data: result.rows[0],
    });
  } catch (error) {
    next(error);
  }
});

// POST /api/communication/announcements or /notices
router.post(["/announcements", "/notices"], async (req, res, next) => {
  const tenantId = requireTenant(req, res);
  if (!tenantId) return;

  const {
    title,
    content,
    category = "general",
    targetAudience = "all",
    priority = "medium",
    attachmentUrl,
    expiresAt,
    publishDate,
  } = req.body;

  if (!title || typeof title !== "string" || !title.trim()) {
    return res.status(400).json({
      success: false,
      message: "Announcement title is required.",
    });
  }

  if (!content || typeof content !== "string" || !content.trim()) {
    return res.status(400).json({
      success: false,
      message: "Announcement content is required.",
    });
  }

  try {
    const result = await pool.query(
      `INSERT INTO notices (
         tenant_id,
         title,
         content,
         published_by,
         publish_date,
         expiry_date,
         attachment_url
       )
       VALUES ($1, $2, $3, $4, COALESCE($5::date, CURRENT_DATE), $6, $7)
       RETURNING
         id,
         tenant_id,
         title,
         content,
         content AS body,
         target_roles,
         CASE
           WHEN target_roles IS NULL OR array_length(target_roles, 1) = 0 THEN 'all'
           ELSE array_to_string(target_roles, ', ')
         END AS target_audience,
         published_by,
         publish_date AS published_at,
         publish_date,
         expiry_date,
         expiry_date AS expires_at,
         is_pinned,
         attachment_url,
         'published'::varchar AS status,
         $8::varchar AS category,
         $9::varchar AS priority,
         created_at`,
      [
        tenantId,
        title.trim(),
        content.trim(),
        req.user?.id || null,
        publishDate || null,
        expiresAt || null,
        attachmentUrl?.trim() || null,
        category,
        priority,
      ]
    );

    await logAudit(req, {
      action: "CREATE",
      entityType: "announcement",
      entityId: result.rows[0].id,
      details: { title, targetAudience, priority },
    });

    res.status(201).json({
      success: true,
      message: "Announcement published successfully.",
      data: result.rows[0],
    });
  } catch (error) {
    next(error);
  }
});

// PUT /api/communication/announcements/:id or /notices/:id
router.put(["/announcements/:id", "/notices/:id"], async (req, res, next) => {
  const tenantId = requireTenant(req, res);
  if (!tenantId) return;

  const { id } = req.params;
  const {
    title,
    content,
    attachmentUrl,
    expiresAt,
    isPinned,
  } = req.body;

  try {
    const result = await pool.query(
      `UPDATE notices
       SET
         title = COALESCE($1, title),
         content = COALESCE($2, content),
         attachment_url = COALESCE($3, attachment_url),
         expiry_date = COALESCE($4, expiry_date),
         is_pinned = COALESCE($5, is_pinned)
       WHERE tenant_id = $6 AND id = $7
       RETURNING
         id,
         tenant_id,
         title,
         content,
         content AS body,
         target_roles,
         published_by,
         publish_date AS published_at,
         publish_date,
         expiry_date,
         expiry_date AS expires_at,
         is_pinned,
         attachment_url,
         'published'::varchar AS status,
         'general'::varchar AS category,
         'medium'::varchar AS priority,
         created_at`,
      [
        title?.trim() || null,
        content?.trim() || null,
        attachmentUrl?.trim() || null,
        expiresAt || null,
        typeof isPinned === "boolean" ? isPinned : null,
        tenantId,
        id,
      ]
    );

    if (result.rowCount === 0) {
      return res.status(404).json({
        success: false,
        message: "Announcement not found.",
      });
    }

    await logAudit(req, {
      action: "UPDATE",
      entityType: "announcement",
      entityId: id,
      details: { changes: req.body },
    });

    res.json({
      success: true,
      message: "Announcement updated.",
      data: result.rows[0],
    });
  } catch (error) {
    next(error);
  }
});

// DELETE /api/communication/announcements/:id or /notices/:id
router.delete(["/announcements/:id", "/notices/:id"], async (req, res, next) => {
  const tenantId = requireTenant(req, res);
  if (!tenantId) return;

  const { id } = req.params;

  try {
    const result = await pool.query(
      `DELETE FROM notices WHERE tenant_id = $1 AND id = $2 RETURNING id, title`,
      [tenantId, id]
    );

    if (result.rowCount === 0) {
      return res.status(404).json({
        success: false,
        message: "Announcement not found.",
      });
    }

    await logAudit(req, {
      action: "DELETE",
      entityType: "announcement",
      entityId: id,
      details: { deleted: result.rows[0] },
    });

    res.json({
      success: true,
      message: "Announcement deleted successfully.",
    });
  } catch (error) {
    next(error);
  }
});

/* ==========================================================================
   IN-APP NOTIFICATIONS (User-specific alerts & activity notifications)
   ========================================================================== */

// GET /api/communication/notifications or /api/communication/messages
router.get(["/notifications", "/messages"], async (req, res, next) => {
  const tenantId = requireTenant(req, res);
  if (!tenantId) return;

  try {
    const userId = req.user?.id || req.user?.sub;
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 50, 1), 100);

    const unreadResult = await pool.query(
      `SELECT COUNT(*) FROM notifications
       WHERE tenant_id = $1 AND user_id = $2 AND is_read = false`,
      [tenantId, userId]
    );

    const listResult = await pool.query(
      `SELECT
         id,
         tenant_id,
         user_id,
         title,
         body,
         body AS message,
         type,
         type AS category,
         is_read,
         action_url,
         action_url AS link,
         created_at
       FROM notifications
       WHERE tenant_id = $1 AND user_id = $2
       ORDER BY is_read ASC, created_at DESC
       LIMIT $3`,
      [tenantId, userId, limit]
    );

    res.json({
      success: true,
      unreadCount: parseInt(unreadResult.rows[0].count, 10),
      data: listResult.rows,
    });
  } catch (error) {
    next(error);
  }
});

// PATCH or PUT /api/communication/notifications/:id/read
router.all(["/notifications/:id/read", "/notifications/:id", "/messages/:id/read"], async (req, res, next) => {
  if (req.method !== "PATCH" && req.method !== "PUT") return next();
  const tenantId = requireTenant(req, res);
  if (!tenantId) return;

  const { id } = req.params;
  const userId = req.user?.id || req.user?.sub;

  try {
    const result = await pool.query(
      `UPDATE notifications
       SET is_read = true
       WHERE tenant_id = $1 AND id = $2 AND user_id = $3
       RETURNING *, body AS message, action_url AS link`,
      [tenantId, id, userId]
    );

    if (result.rowCount === 0) {
      return res.status(404).json({
        success: false,
        message: "Notification not found.",
      });
    }

    res.json({
      success: true,
      data: result.rows[0],
    });
  } catch (error) {
    next(error);
  }
});

// POST or PUT /api/communication/notifications/mark-all-read
router.all(["/notifications/mark-all-read", "/notifications/read-all"], async (req, res, next) => {
  if (req.method !== "POST" && req.method !== "PUT") return next();
  const tenantId = requireTenant(req, res);
  if (!tenantId) return;

  const userId = req.user?.id || req.user?.sub;

  try {
    await pool.query(
      `UPDATE notifications
       SET is_read = true
       WHERE tenant_id = $1 AND user_id = $2 AND is_read = false`,
      [tenantId, userId]
    );

    res.json({
      success: true,
      message: "All notifications marked as read.",
    });
  } catch (error) {
    next(error);
  }
});

// POST /api/communication/notifications/send
router.post("/notifications/send", async (req, res, next) => {
  const tenantId = requireTenant(req, res);
  if (!tenantId) return;

  const {
    userId,
    targetRole,
    title,
    message,
    body,
    type = "info",
    link,
    actionUrl,
    // parent sourcing from parents/student_parents
    studentId,
    parentsOnly,
    isBilling,
    isPrimary,
  } = req.body;

  const finalBody = message || body;
  const finalLink = link || actionUrl;

  if (!title || !finalBody) {
    return res.status(400).json({
      success: false,
      message: "Both title and message are required.",
    });
  }

  try {
    if (userId) {
      const result = await pool.query(
        `INSERT INTO notifications (
           tenant_id,
           user_id,
           title,
           body,
           type,
           action_url
         )
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING *, body AS message, action_url AS link`,
        [tenantId, userId, title.trim(), finalBody.trim(), type, finalLink?.trim() || null]
      );

      return res.status(201).json({
        success: true,
        message: "Notification sent to user.",
        data: result.rows[0],
      });
    }

    // target parents/guardians sourced from `parents` + `student_parents` (+ `parent_users` + `parents.user_id`)
    if ((parentsOnly || targetRole === "parent" || targetRole === "parents") && !userId) {
      const conds = [`u.tenant_id = $1`, `(p.user_id = u.id OR pu.user_id = u.id)`];
      const params = [tenantId];
      if (studentId) { params.push(studentId); conds.push(`sp.student_id = $${params.length}`); }
      if (isBilling === true) conds.push(`sp.is_billing = true`);
      if (isPrimary === true) conds.push(`sp.is_primary = true`);

      const usersRes = await pool.query(
        `SELECT DISTINCT u.id
           FROM users u
           JOIN student_parents sp ON sp.tenant_id = u.tenant_id
           JOIN parents p ON p.id = sp.parent_id AND p.tenant_id = u.tenant_id
           LEFT JOIN parent_users pu ON pu.parent_id = p.id AND pu.tenant_id = u.tenant_id
          WHERE ${conds.join(" AND ")}`,
        params
      );

      for (const u of usersRes.rows) {
        await pool.query(
          `INSERT INTO notifications (tenant_id, user_id, title, body, type, action_url)
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [tenantId, u.id, title.trim(), finalBody.trim(), type, finalLink?.trim() || null]
        );
      }

      return res.status(201).json({
        success: true,
        message: `Notification sent to ${usersRes.rowCount} parent(s)/guardian(s).`,
      });
    }

    if (targetRole && typeof targetRole === "string") {
      const usersRes = await pool.query(
        `SELECT u.id
         FROM users u
         WHERE u.tenant_id = $1 AND u.role = $2`,
        [tenantId, targetRole]
      );

      for (const u of usersRes.rows) {
        await pool.query(
          `INSERT INTO notifications (
             tenant_id,
             user_id,
             title,
             body,
             type,
             action_url
           )
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [tenantId, u.id, title.trim(), finalBody.trim(), type, finalLink?.trim() || null]
        );
      }

      return res.status(201).json({
        success: true,
        message: `Notification broadcasted to ${usersRes.rowCount} users with role '${targetRole}'.`,
      });
    }

    return res.status(400).json({
      success: false,
      message: "Either userId or targetRole must be specified.",
    });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
