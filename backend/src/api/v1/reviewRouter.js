const express = require("express");
const router = express.Router();

const Task = require("../../../models/Task");
const { authenticateToken } = require("../../../middleware/auth");
const { sendNotification, logAudit } = require("../../../utils/notifier");
const {
  queueAssignmentEmail,
} = require("../../../services/EmailNotificationService");
const {
  requireMutableTask,
} = require("../../../middleware/taskSprintProtection");
const SocketService = require("../../../infrastructure/sockets/SocketService");

const requireAdmin = (req, res, next) => {
  if (String(req.user?.role || "").toLowerCase() !== "admin") {
    return res
      .status(403)
      .json({ error: "Access denied. Admin privileges required." });
  }
  next();
};

// GET /reviews/pending (Admin only)
router.get("/pending", authenticateToken, requireAdmin, async (req, res) => {
  try {
    const tasks = await Task.find({ status: "review" })
      .populate("assigneeId", "name email avatar designation")
      .populate("sprintId", "_id name status")
      .populate("projectId");
    res.json(tasks);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /reviews/:id/approve (Admin only - approvals)
router.post(
  "/:id/approve",
  authenticateToken,
  requireAdmin,
  requireMutableTask,
  async (req, res) => {
    try {
      const task = await Task.findById(req.params.id);
      if (!task) return res.status(404).json({ error: "Task not found" });

      task.status = "done";
      task.auditHistory.push({
        action: "APPROVED",
        performedBy: req.user.id,
        details: "Task approved and moved to Done.",
      });
      await task.save();

      const updated = await Task.findById(task._id)
        .populate("assigneeId", "name email avatar designation")
        .populate("projectId")
        .populate("sprintId");
      SocketService.emitTaskChange("task_updated", updated, task.assigneeId);

      if (task.assigneeId) {
        await sendNotification(
          task.assigneeId,
          "Task Approved! ðŸŽ‰",
          `Your task ${task.taskId} ("${task.title}") was approved.`,
          "task_approved",
          req.io,
        );
      }

      res.json(updated);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  },
);

// POST /reviews/:id/request-changes (Admin only - approvals)
router.post(
  "/:id/request-changes",
  authenticateToken,
  requireAdmin,
  requireMutableTask,
  async (req, res) => {
    try {
      const task = await Task.findById(req.params.id);
      if (!task) return res.status(404).json({ error: "Task not found" });

      task.status = "in_progress";
      const feedback = req.body.feedback || "Please address review feedback.";
      task.comments.push({
        author: req.user.id,
        text: `[Review Feedback]: ${feedback}`,
      });
      task.auditHistory.push({
        action: "REQUESTED_CHANGES",
        performedBy: req.user.id,
        details: feedback,
      });
      task.emailNotificationVersion = (task.emailNotificationVersion || 0) + 1;
      await task.save();

      const updated = await Task.findById(task._id)
        .populate("assigneeId", "name email avatar designation")
        .populate("projectId")
        .populate("sprintId");
      SocketService.emitTaskChange("task_updated", updated, task.assigneeId);

      if (task.assigneeId) {
        await sendNotification(
          task.assigneeId,
          "Changes Requested on Task",
          `Reviewer requested changes on ${task.taskId}: ${feedback}`,
          "changes_requested",
          req.io,
        );
        await queueAssignmentEmail({
          eventType: "task_changes_requested",
          sourceType: "task",
          sourceId: task._id,
          recipientIds: [task.assigneeId],
          actorId: req.user.id,
          details: { feedback: String(feedback).trim() },
          eventVersion: task.emailNotificationVersion,
        });
      }

      res.json(updated);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  },
);

module.exports = router;
