const express = require("express");
const router = express.Router();

const Sprint = require("../../../models/Sprint");
const Task = require("../../../models/Task");
const { authenticateToken } = require("../../../middleware/auth");
const { requireAdmin } = require("../../../middleware/authorization");
const {
  requireOpenSprint,
} = require("../../../middleware/taskSprintProtection");
const {
  validateTaskSprintMove,
} = require("../../../middleware/taskAssignmentValidation");
const SprintService = require("../../modules/sprints/sprint.service");
const {
  queueAssignmentEmail,
} = require("../../../services/EmailNotificationService");
const { getSprintMetrics } = require("../../../services/sprintMetricsService");
const { withAssigneeFilter } = require("../../../utils/taskAssigneeQuery");
const { logAudit } = require("../../../utils/notifier");
const sprintNameKey = (value) =>
  String(value || "")
    .normalize("NFKC")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();
const duplicateNameError =
  "A sprint with this name already exists in this project.";
async function sprintNameExists(projectId, name, excludeId) {
  const rows = await Sprint.find({
    projectId,
    ...(excludeId ? { _id: { $ne: excludeId } } : {}),
  })
    .select("name")
    .lean();
  return rows.some((row) => sprintNameKey(row.name) === sprintNameKey(name));
}

// GET /sprints
router.get("/", authenticateToken, async (req, res) => {
  try {
    const isAdmin = String(req.user?.role || "").toLowerCase() === "admin";
    const sprints = await Sprint.find(isAdmin ? {} : { members: req.user.id })
      .populate("projectId", "_id name key")
      .populate("projectIds", "_id name key")
      .populate("members", "name email avatar designation")
      .populate("managerId", "name email avatar designation")
      .sort({ startDate: -1, createdAt: -1 })
      .lean();
    res.json(sprints);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /sprints (Admin only)
router.post("/", authenticateToken, requireAdmin, async (req, res) => {
  try {
    const sprint = await SprintService.createSprint(req.body, req.user, req.io);
    res.json(sprint);
  } catch (err) {
    if (err?.code === 11000 && err?.keyPattern?.sprintNameKey)
      return res.status(409).json({ error: duplicateNameError });
    res.status(err.status || 500).json({ error: err.message });
  }
});

// GET /sprints/:id
router.get("/:id", authenticateToken, async (req, res) => {
  try {
    const sprint = await Sprint.findById(req.params.id)
      .populate("projectId")
      .populate("members", "name email avatar designation");
    if (!sprint) return res.status(404).json({ error: "Sprint not found" });
    const isAdmin = String(req.user?.role || "").toLowerCase() === "admin";
    const isAssigned = (sprint.members || []).some(
      (member) => String(member._id || member) === String(req.user.id),
    );
    if (!isAdmin && !isAssigned)
      return res
        .status(403)
        .json({ error: "Access denied. You are not assigned to this sprint." });
    res.json(sprint);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PATCH /sprints/:id (Admin only)
router.patch("/:id", authenticateToken, requireAdmin, async (req, res) => {
  try {
    const existing = await Sprint.findById(req.params.id);
    if (!existing) return res.status(404).json({ error: "Sprint not found" });
    const isReviewOnly =
      req.body.review !== undefined || req.body.reviewNotes !== undefined;
    if (
      !isReviewOnly &&
      !["planned", "planning"].includes(
        String(existing.status || "").toLowerCase(),
      )
    ) {
      return res
        .status(400)
        .json({ error: "Only planned sprints can be edited." });
    }
    if (isReviewOnly && req.body.review !== undefined) {
      existing.reviewNotes = String(
        req.body.review.notes || req.body.review || "",
      ).trim();
      if (req.body.review.outcomes)
        existing.reviewOutcomes = String(req.body.review.outcomes).trim();
      await existing.save();
      return res.json(existing);
    }
    const updates = { ...req.body };
    delete updates.emailNotificationVersion;
    if (
      updates.name &&
      (await sprintNameExists(existing.projectId, updates.name, existing._id))
    ) {
      return res.status(409).json({ error: duplicateNameError });
    }
    if (updates.name) updates.sprintNameKey = sprintNameKey(updates.name);
    await Sprint.collection.createIndex(
      { projectId: 1, sprintNameKey: 1 },
      {
        unique: true,
        name: "uniq_sprint_project_name_key",
        partialFilterExpression: { sprintNameKey: { $type: "string" } },
      },
    );
    const oldMembers = new Set((existing.members || []).map(String));
    const addedMembers = Array.isArray(updates.members)
      ? updates.members.filter((id) => !oldMembers.has(String(id)))
      : [];
    const endDateChanged =
      updates.endDate &&
      String(updates.endDate) !== String(existing.endDate || "");
    const startDateChanged =
      updates.startDate &&
      String(updates.startDate) !== String(existing.startDate || "");
    if (addedMembers.length || endDateChanged || startDateChanged)
      updates.emailNotificationVersion =
        (existing.emailNotificationVersion || 0) + 1;
    const updated = await Sprint.findByIdAndUpdate(req.params.id, updates, {
      new: true,
    });
    const changedFields = Object.keys(updates).filter(
      (key) => key !== "emailNotificationVersion",
    );
    await logAudit(
      req.user.id,
      req.user.name || "Admin",
      "SPRINT_UPDATED",
      "Sprints",
      `Updated sprint ${updated.name}.`,
      {
        affectedType: "Sprint",
        affectedId: updated._id,
        previousValue: Object.fromEntries(
          changedFields.map((key) => [key, existing[key]]),
        ),
        newValue: Object.fromEntries(
          changedFields.map((key) => [key, updated[key]]),
        ),
      },
    );
    if (addedMembers.length)
      await queueAssignmentEmail({
        eventType: "sprint_assigned",
        sourceType: "sprint",
        sourceId: updated._id,
        recipientIds: addedMembers,
        actorId: req.user.id,
        eventVersion: updated.emailNotificationVersion,
      });
    if (endDateChanged || startDateChanged)
      await queueAssignmentEmail({
        eventType: "sprint_deadline_changed",
        sourceType: "sprint",
        sourceId: updated._id,
        recipientIds: updated.members,
        actorId: req.user.id,
        details: { startDate: updated.startDate, endDate: updated.endDate },
        eventVersion: updated.emailNotificationVersion,
      });
    if (req.io) req.io.emit("sprint_updated", updated);
    res.json(updated);
  } catch (err) {
    if (err?.code === 11000 && err?.keyPattern?.sprintNameKey)
      return res.status(409).json({ error: duplicateNameError });
    res.status(err.status || 500).json({ error: err.message });
  }
});

// POST /sprints/:id/start (Admin only)
router.post("/:id/start", authenticateToken, requireAdmin, async (req, res) => {
  try {
    const updated = await SprintService.updateSprintStatus(
      req.params.id,
      "active",
      req.user,
      req.io,
    );
    res.json(updated);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /sprints/:id/complete (Admin only)
router.post(
  "/:id/complete",
  authenticateToken,
  requireAdmin,
  async (req, res) => {
    try {
      const carryoverSprintId = Object.hasOwn(
        req.body || {},
        "carryoverSprintId",
      )
        ? req.body.carryoverSprintId
        : undefined;
      const updated = await SprintService.updateSprintStatus(
        req.params.id,
        "completed",
        req.user,
        req.io,
        carryoverSprintId,
      );
      res.json(updated);
    } catch (err) {
      res
        .status(err.status || 500)
        .json({
          error: err.message,
          ...(err.pendingTaskCount !== undefined
            ? { pendingTaskCount: err.pendingTaskCount }
            : {}),
        });
    }
  },
);

// POST /sprints/:id/issues (Admin only)
router.post(
  "/:id/issues",
  authenticateToken,
  requireAdmin,
  requireOpenSprint,
  validateTaskSprintMove,
  async (req, res) => {
    try {
      const { issueId } = req.body;
      await Task.findByIdAndUpdate(issueId, { sprintId: req.params.id });
      res.json({ success: true });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  },
);

// DELETE /sprints/:id/issues/:issueId (Admin only)
router.delete(
  "/:id/issues/:issueId",
  authenticateToken,
  requireAdmin,
  requireOpenSprint,
  async (req, res) => {
    try {
      await Task.findByIdAndUpdate(req.params.issueId, { sprintId: null });
      res.json({ success: true });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  },
);

// GET /sprints/:id/board
router.get("/:id/board", authenticateToken, async (req, res) => {
  try {
    const sprint = await Sprint.findById(req.params.id).select("members");
    if (!sprint) return res.status(404).json({ error: "Sprint not found." });
    const isAdmin = String(req.user?.role || "").toLowerCase() === "admin";
    const isAssigned = (sprint.members || []).some(
      (member) => String(member) === String(req.user.id),
    );
    if (!isAdmin && !isAssigned)
      return res
        .status(403)
        .json({ error: "Access denied. You are not assigned to this sprint." });
    const filter = isAdmin
      ? { sprintId: req.params.id }
      : withAssigneeFilter(req.user.id, { sprintId: req.params.id });
    const tasks = await Task.find(filter)
      .populate("assigneeIds", "name email avatar designation")
      .populate("assigneeId", "name email avatar designation")
      .populate("projectId");
    res.json(tasks);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /sprints/:id/capacity
router.get("/:id/capacity", authenticateToken, async (req, res) => {
  try {
    const sprint = await Sprint.findById(req.params.id).select("members");
    if (!sprint) return res.status(404).json({ error: "Sprint not found." });
    const isAdmin = String(req.user?.role || "").toLowerCase() === "admin";
    const isAssigned = (sprint.members || []).some(
      (member) => String(member) === String(req.user?.id),
    );
    if (!isAdmin && !isAssigned)
      return res.status(403).json({ error: "Access denied." });
    const metrics = await getSprintMetrics(req.params.id);
    res.json({
      ...metrics,
      warningMessage: metrics?.isExceeded
        ? `Planning Warning: Allocated workload (${metrics.allocatedHours}h) exceeds sprint capacity (${metrics.capacityHours}h).`
        : null,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /sprints/:id/metrics
router.get("/:id/metrics", authenticateToken, async (req, res) => {
  try {
    const sprint = await Sprint.findById(req.params.id).select("members");
    if (!sprint) return res.status(404).json({ error: "Sprint not found." });
    const isAdmin = String(req.user?.role || "").toLowerCase() === "admin";
    const isAssigned = (sprint.members || []).some(
      (member) => String(member) === String(req.user?.id),
    );
    if (!isAdmin && !isAssigned)
      return res.status(403).json({ error: "Access denied." });
    const metrics = await getSprintMetrics(req.params.id);
    const historicalUnavailable =
      metrics?.historicalSnapshotAvailable === false;
    res.json({
      ...metrics,
      baselineStoryPoints: historicalUnavailable
        ? null
        : (metrics?.plannedStoryPoints ?? 0),
      currentScopePoints: historicalUnavailable
        ? null
        : (metrics?.plannedStoryPoints ?? 0),
      remainingWorkPoints: historicalUnavailable
        ? null
        : Math.max(
            0,
            (metrics?.plannedStoryPoints || 0) -
              (metrics?.completedPoints || 0),
          ),
      scopeChangePoints: historicalUnavailable ? null : 0,
      velocity: historicalUnavailable ? null : (metrics?.completedPoints ?? 0),
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /sprints/:id/retrospective (Admin only)
router.post(
  "/:id/retrospective",
  authenticateToken,
  requireAdmin,
  async (req, res) => {
    try {
      const updated = await Sprint.findByIdAndUpdate(
        req.params.id,
        { retrospective: { ...req.body, updatedAt: new Date() } },
        { new: true },
      )
        .populate("projectId")
        .populate("members", "name email avatar designation")
        .populate("retrospective.actionItems.owner", "name email avatar")
        .populate("retrospective.teamFeedback.author", "name email avatar");
      res.json(updated);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  },
);

module.exports = router;
