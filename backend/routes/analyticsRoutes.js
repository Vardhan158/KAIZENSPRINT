const express = require("express");
const router = express.Router();
const { getWorkloadAnalytics } = require("../controllers/analyticsController");
const { requireAdmin } = require("../middleware/authorization");
const { authenticateToken } = require("../middleware/auth");

router.get("/workload", authenticateToken, requireAdmin, getWorkloadAnalytics);

module.exports = router;
