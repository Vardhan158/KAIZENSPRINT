const express = require("express");
const router = express.Router();
const { requireAdmin } = require("../middleware/authorization");
const { authenticateToken } = require("../middleware/auth");
const { exportData } = require("../controllers/exportController");

router.get("/:entity", authenticateToken, requireAdmin, exportData);

module.exports = router;
