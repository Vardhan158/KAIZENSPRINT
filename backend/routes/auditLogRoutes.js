const express = require("express");
const router = express.Router();
const { requireAdmin } = require("../middleware/authorization");
const { authenticateToken } = require("../middleware/auth");
const { getAuditLogs } = require("../controllers/auditLogController");

router.get("/", authenticateToken, requireAdmin, getAuditLogs);

module.exports = router;
