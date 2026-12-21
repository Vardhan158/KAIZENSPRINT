const express = require("express");
const router = express.Router();

const Task = require("../../../models/Task");
const Project = require("../../../models/Project");
const { authenticateToken } = require("../../../middleware/auth");
const {
  authorizeIssueModification,
} = require("../../../middleware/authorization");
const { getPaginationAndFilters } = require("../../middleware/pagination");
const { sendNotification, logAudit } = require("../../../utils/notifier");
const {
  queueAssignmentEmail,
} = require("../../../services/EmailNotificationService");
const {
  requireMutableTask,
  requireOpenSprintForTask,
} = require("../../../middleware/taskSprintProtection");
const {
  validateTaskAssignment,
} = require("../../../middleware/taskAssignmentValidation");
const SocketService = require("../../../infrastructure/sockets/SocketService");
const {
  withAssigneeFilter,
  getTaskAssigneeIds,
  serializeTaskAssignees,
} = require("../../../utils/taskAssigneeQuery");
const {
  getTaskCompletionSummary,
  getStatusFromTaskCompletions,
} = require("../../../utils/taskCompletion");

const requireAdmin = (req, res, next) => {
  if (String(req.user?.role || "").toLowerCase() !== "admin") {
    return res
      .status(403)
      .json({ error: "Access denied. Admin privileges required." });
  }
  next();
};

// GET /issues (Record-level authorization: employees see ONLY assigned tasks - no reporter-based bypass)
router.get("/", authenticateToken, async (req, res) => {
  try {
    const { page, limit, skip, search } = getPaginationAndFilters(req);
    const filter = {};
    const userRole = String(req.user?.role || "").toLowerCase();

    if (userRole !== "admin")
      Object.assign(filter, withAssigneeFilter(req.user.id));

    if (req.query.status) filter.status = req.query.status;
    if (req.query.assigneeId) {
      if (
        userRole !== "admin" &&
        String(req.query.assigneeId) !== String(req.user.id)
      ) {
        return res
          .status(403)
          .json({
            error: "Access denied. You can only view your own assigned tasks.",
          });
      }
      if (userRole === "admin")
        Object.assign(filter, withAssigneeFilter(req.query.assigneeId));
    }
    if (req.query.projectId) {
      if (userRole !== "admin") {
        const project = await Project.findById(req.query.projectId);
        const isMember =
          project &&
          (String(project.lead) === String(req.user.id) ||
            (project.members &&
              project.members.some((m) => String(m) === String(req.user.id))));
        if (!isMember) {
          return res
            .status(403)
            .json({
              error: "Access denied. You are not a member of this project.",
            });
        }
      }
      filter.projectId = req.query.projectId;
    }
    if (req.query.sprintId)
      filter.sprintId =
        req.query.sprintId === "null" ? null : req.query.sprintId;
    if (search) {
      filter.$and = [
        ...(filter.$and || []),
        {
          $or: [
            { title: { $regex: search, $options: "i" } },
            { taskId: { $regex: search, $options: "i" } },
            { description: { $regex: search, $options: "i" } },
          ],
        },
      ];
      delete filter.$or;
    }

    const tasks = await Task.find(filter)
      .populate("assigneeIds", "name email avatar designation")
      .populate("assigneeId", "name email avatar designation")
      .populate("reporterId", "name email avatar")
      .populate("reviewerId", "name email avatar designation")
      .populate("projectId")
      .populate("sprintId")
      .skip(skip)
      .limit(limit)
      .sort({ orderIndex: 1, createdAt: -1 });

    res.json(tasks.map(serializeTaskAssignees));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /issues (Admin only - task creation & initial assignment)
router.post(
  "/",
  authenticateToken,
  requireAdmin,
  validateTaskAssignment,
  requireOpenSprintForTask,
  async (req, res) => {
    try {
      const { projectId, assigneeId } = req.body;
      if (projectId && assigneeId) {
        const project = await Project.findById(projectId);
        if (project) {
          const isLead =
            project.lead && String(project.lead) === String(assigneeId);
          const isMember =
            project.members &&
            project.members.some((m) => String(m) === String(assigneeId));
          if (!isLead && !isMember) {
            return res
              .status(400)
              .json({
                error:
                  "Assignment rejected: Task cannot be assigned to an employee who is not a member of this project.",
              });
          }
        }
      }

      const count = await Task.countDocuments();
      const taskId = `KGS-${101 + count}`;
      const taskData = {
        ...req.body,
        taskId,
        reporterId: req.user.id,
        emailNotificationVersion: 1,
      };

      const created = await Task.create(taskData);
      const populated = await Task.findById(created._id)
        .populate("assigneeId", "name email avatar designation")
        .populate("projectId");
      SocketService.emitTaskChange("task_created", populated);

      if (created.assigneeId)
        await queueAssignmentEmail({
          eventType: "task_assigned",
          sourceType: "task",
          sourceId: created._id,
          recipientIds: [created.assigneeId],
          actorId: req.user.id,
          eventVersion: created.emailNotificationVersion,
        });

      if (populated.assigneeId) {
        await sendNotification(
          populated.assigneeId._id,
          "New Task Assigned",
          `You have been assigned to task ${populated.taskId}: "${populated.title}".`,
          "task_assigned",
          req.io,
        );
      }

      res.json(populated);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  },
);

// GET /issues/:id (Record-level authorization: assignee only for employees)
router.get("/:id", authenticateToken, async (req, res) => {
  try {
    const task = await Task.findById(req.params.id)
      .populate("assigneeIds", "name email avatar designation")
      .populate("assigneeId", "name email avatar designation")
      .populate("reporterId", "name email avatar")
      .populate("reviewerId", "name email avatar designation")
      .populate("projectId")
      .populate("sprintId")
      .populate("comments.author", "name email avatar")
      .populate("workLogs.author", "name email avatar");

    if (!task) return res.status(404).json({ error: "Issue not found" });

    const userRole = String(req.user?.role || "").toLowerCase();
    if (userRole !== "admin") {
      const isAssignee = getTaskAssigneeIds(task).includes(String(req.user.id));
      if (!isAssignee) {
        return res
          .status(403)
          .json({
            error:
              "Access denied. You do not have permission to view this task.",
          });
      }
    }

    res.json(serializeTaskAssignees(task));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PATCH /issues/:id (With Optimistic Concurrency Control & Assignment Checks)
router.patch(
  "/:id",
  authenticateToken,
  authorizeIssueModification,
  requireMutableTask,
  validateTaskAssignment,
  requireOpenSprintForTask,
  async (req, res) => {
    try {
      const task = await Task.findById(req.params.id);
      if (!task) return res.status(404).json({ error: "Task not found" });

      // Optimistic Concurrency Control Check
      if (req.body.version !== undefined && req.body.version !== task.version) {
        return res
          .status(409)
          .json({
            error:
              "Conflict: This task was modified by another user. Please refresh and try again.",
          });
      }

      const isAdmin = String(req.user?.role || "").toLowerCase() === "admin";
      const employeeRestrictedFields = [
        "projectId",
        "sprintId",
        "parentTaskId",
        "parentIssueId",
        "type",
        "organizationId",
      ];
      if (
        !isAdmin &&
        employeeRestrictedFields.some((field) => Object.hasOwn(req.body, field))
      ) {
        return res
          .status(403)
          .json({
            error:
              "Employees cannot change project, work item type, parent, or Sprint assignment.",
          });
      }

      // Only Admin can modify task assignments
      if (
        (req.body.assigneeId || Array.isArray(req.body.assigneeIds)) &&
        String(req.user?.role || "").toLowerCase() !== "admin"
      ) {
        return res
          .status(403)
          .json({ error: "Access denied. Only admins can assign tasks." });
      }

      if (req.body.assigneeId) {
        const project = await Project.findById(task.projectId);
        if (project) {
          const isLead =
            project.lead &&
            String(project.lead) === String(req.body.assigneeId);
          const isMember =
            project.members &&
            project.members.some(
              (m) => String(m) === String(req.body.assigneeId),
            );
          if (!isLead && !isMember) {
            return res
              .status(400)
              .json({
                error:
                  "Assignment rejected: Employee is not assigned to this project.",
              });
          }
        }
      }

      const previousAssigneeIds = getTaskAssigneeIds(task);
      const oldAssigneeId = previousAssigneeIds[0] || "";
      const requestedAssigneeIds = Array.isArray(req.body.assigneeIds)
        ? req.body.assigneeIds.map(String)
        : Object.hasOwn(req.body, "assigneeId")
          ? req.body.assigneeId
            ? [String(req.body.assigneeId)]
            : []
          : previousAssigneeIds;
      const assignmentChanged =
        requestedAssigneeIds.length !== previousAssigneeIds.length ||
        requestedAssigneeIds.some((id) => !previousAssigneeIds.includes(id));
      const newlyAssignedIds = requestedAssigneeIds.filter(
        (id) => !previousAssigneeIds.includes(id),
      );
      const reopened =
        String(req.user?.role || "").toLowerCase() === "admin" &&
        String(task.status || "").toLowerCase() === "done" &&
        req.body.status &&
        String(req.body.status).toLowerCase() !== "done";
      const previousStatus = String(task.status || "").toLowerCase();
      const deadlineChanged = Boolean(
        String(req.user?.role || "").toLowerCase() === "admin" &&
        req.body.dueDate &&
        String(req.body.dueDate) !== String(task.dueDate || ""),
      );
      const nextNotificationVersion =
        (task.emailNotificationVersion || 0) +
        (assignmentChanged || deadlineChanged ? 1 : 0);
      const editableFields = [
        "title",
        "description",
        "priority",
        "storyPoints",
        "dueDate",
        "startDate",
        "estimatedHours",
        "status",
        "dependencies",
        "labels",
        "acceptanceCriteria",
        "isBlocked",
        "blockReason",
        "type",
        "sprintId",
        "parentTaskId",
      ];
      const safeUpdates = Object.fromEntries(
        editableFields
          .filter((field) => Object.hasOwn(req.body, field))
          .map((field) => [field, req.body[field]]),
      );
      if (
        safeUpdates.isBlocked &&
        !String(safeUpdates.blockReason ?? task.blockReason ?? "").trim()
      )
        return res
          .status(400)
          .json({
            error: "Enter a blocker reason before marking this task blocked.",
          });
      if (safeUpdates.parentTaskId) {
        if (!mongoose.isValidObjectId(safeUpdates.parentTaskId))
          return res
            .status(400)
            .json({ error: "Parent work item ID is invalid." });
        const parent = await Task.findById(safeUpdates.parentTaskId)
          .select("projectId")
          .lean();
        if (!parent || String(parent.projectId) !== String(task.projectId))
          return res
            .status(400)
            .json({
              error:
                "Parent and child work items must belong to the same project.",
            });
      }
      if (assignmentChanged) task.assigneeIds = requestedAssigneeIds;
      const completionSummary = getTaskCompletionSummary(
        task,
        requestedAssigneeIds,
      );
      const legacyCompletedTaskWithoutCompletionRecords =
        String(task.status || "").toLowerCase() === "done" &&
        completionSummary.recordedAssigneeCount === 0;
      if (
        String(safeUpdates.status || "").toLowerCase() === "done" &&
        !completionSummary.allCompleted &&
        !legacyCompletedTaskWithoutCompletionRecords
      ) {
        return res
          .status(400)
          .json({
            error:
              "A task can be completed only after every assigned employee marks it complete.",
          });
      }
      const previousValues = Object.fromEntries(
        Object.keys(safeUpdates).map((key) => [key, task[key]]),
      );
      Object.assign(task, safeUpdates);
      if (
        safeUpdates.status !== undefined &&
        String(safeUpdates.status).toLowerCase() !== previousStatus
      )
        task.auditHistory.push({
          action: "STATUS_CHANGED",
          performedBy: req.user.id,
          details: `Status changed from ${previousStatus} to ${String(safeUpdates.status).toLowerCase()}`,
          timestamp: new Date(),
        });
      if (
        completionSummary.allCompleted ||
        completionSummary.hasCompletedAssignees ||
        task.status === "done"
      ) {
        task.status = getStatusFromTaskCompletions(task, requestedAssigneeIds);
      }
      task.emailNotificationVersion = nextNotificationVersion;
      task.version = (task.version || 0) + 1;
      await task.save();
      if (Object.keys(safeUpdates).length)
        await logAudit(
          req.user.id,
          req.user.name || "User",
          "WORK_ITEM_UPDATED",
          "Tasks",
          `Updated work item ${task.taskId}: ${task.title}`,
          {
            affectedType: "Task",
            affectedId: task._id,
            previousValue: previousValues,
            newValue: safeUpdates,
          },
        );

      const updated = await Task.findById(task._id)
        .populate("assigneeIds", "name email avatar designation")
        .populate("assigneeId", "name email avatar designation")
        .populate("reporterId", "name email avatar")
        .populate("reviewerId", "name email avatar designation")
        .populate("projectId")
        .populate("sprintId");

      SocketService.emitTaskChange(
        "task_updated",
        updated,
        previousAssigneeIds,
      );
      if (newlyAssignedIds.length)
        await queueAssignmentEmail({
          eventType: oldAssigneeId ? "task_reassigned" : "task_assigned",
          sourceType: "task",
          sourceId: task._id,
          recipientIds: newlyAssignedIds,
          actorId: req.user.id,
          eventVersion: task.emailNotificationVersion,
        });
      if (deadlineChanged && requestedAssigneeIds.length)
        await queueAssignmentEmail({
          eventType: "task_deadline_changed",
          sourceType: "task",
          sourceId: task._id,
          recipientIds: requestedAssigneeIds,
          actorId: req.user.id,
          details: { dueDate: task.dueDate },
          eventVersion: task.emailNotificationVersion,
        });
      if (newlyAssignedIds.length) {
        for (const assigneeId of newlyAssignedIds) {
          await sendNotification(
            assigneeId,
            oldAssigneeId ? "Task Reassigned" : "Task Assigned",
            `Task ${updated.taskId}: "${updated.title}" is assigned to you.`,
            oldAssigneeId ? "task_reassigned" : "task_assigned",
            req.io,
            {
              relatedType: "task",
              relatedId: updated._id,
              href: `/employee/tasks/${updated._id}`,
              dedupeKey: `assigned:${updated.emailNotificationVersion}`,
            },
          );
        }
      }
      for (const removedId of previousAssigneeIds.filter(
        (id) => !requestedAssigneeIds.includes(id),
      ))
        await sendNotification(
          removedId,
          "Task assignment changed",
          `You are no longer assigned to ${updated.taskId}: "${updated.title}".`,
          "task_reassigned",
          req.io,
          {
            relatedType: "task",
            relatedId: updated._id,
            href: "/employee/tasks",
            dedupeKey: `removed:${updated.emailNotificationVersion}`,
          },
        );
      if (
        String(updated.status).toLowerCase() === "review" &&
        previousStatus !== "review" &&
        updated.reviewerId
      )
        await sendNotification(
          updated.reviewerId._id || updated.reviewerId,
          "Task ready for review",
          `${updated.taskId}: "${updated.title}" is ready for review.`,
          "ready_for_review",
          req.io,
          {
            relatedType: "task",
            relatedId: updated._id,
            href: `/admin/tasks/${updated._id}`,
            dedupeKey: `review:${updated.emailNotificationVersion}:${updated.version}`,
          },
        );
      if (reopened) {
        for (const assigneeId of requestedAssigneeIds) {
          await sendNotification(
            assigneeId,
            "Task Reopened",
            `Task ${updated.taskId}: "${updated.title}" was reopened.`,
            "task_reopened",
            req.io,
          );
        }
      }
      res.json(updated);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  },
);

// PATCH /issues/:id/status
router.patch(
  "/:id/status",
  authenticateToken,
  authorizeIssueModification,
  requireMutableTask,
  async (req, res) => {
    try {
      const task = await Task.findById(req.params.id);
      if (!task) return res.status(404).json({ error: "Task not found" });

      const wasCompleted = String(task.status || "").toLowerCase() === "done";
      const previousStatus = task.status;
      const assignedIds = getTaskAssigneeIds(task);
      const proposedStatus = String(req.body.status || "").toLowerCase();
      const completionSummary = getTaskCompletionSummary(task, assignedIds);
      const legacyCompletedTaskWithoutCompletionRecords =
        wasCompleted && completionSummary.recordedAssigneeCount === 0;
      if (
        proposedStatus === "done" &&
        !completionSummary.allCompleted &&
        !legacyCompletedTaskWithoutCompletionRecords
      ) {
        return res
          .status(400)
          .json({
            error:
              "A task can be completed only after every assigned employee marks it complete.",
          });
      }
      task.status =
        completionSummary.allCompleted ||
        completionSummary.hasCompletedAssignees ||
        wasCompleted
          ? getStatusFromTaskCompletions(task, assignedIds)
          : req.body.status;
      task.version = (task.version || 0) + 1;
      await task.save();
      if (previousStatus !== task.status)
        await logAudit(
          req.user.id,
          req.user.name || "User",
          "TASK_STATUS_CHANGED",
          "Tasks",
          `Changed work item ${task.taskId} from ${previousStatus} to ${task.status}.`,
          {
            affectedType: "Task",
            affectedId: task._id,
            previousValue: { status: previousStatus },
            newValue: { status: task.status, completedAt: task.completedAt },
          },
        );

      const updated = await Task.findById(task._id)
        .populate("assigneeIds", "name email avatar designation")
        .populate("assigneeId", "name email avatar designation")
        .populate("projectId");

      SocketService.emitTaskChange("task_updated", updated, assignedIds);
      if (
        String(req.user?.role || "").toLowerCase() === "admin" &&
        wasCompleted &&
        String(updated.status || "").toLowerCase() !== "done" &&
        updated.assigneeId
      ) {
        await sendNotification(
          updated.assigneeId._id || updated.assigneeId,
          "Task Reopened",
          `Task ${updated.taskId}: "${updated.title}" was reopened.`,
          "task_reopened",
          req.io,
        );
      }
      res.json(updated);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  },
);

// PATCH /issues/:id/assign (Admin only)
router.patch(
  "/:id/assign",
  authenticateToken,
  requireAdmin,
  requireMutableTask,
  validateTaskAssignment,
  async (req, res) => {
    try {
      const requestedAssigneeIds = Array.isArray(req.body.assigneeIds)
        ? req.body.assigneeIds.map(String)
        : req.body.assigneeId
          ? [String(req.body.assigneeId)]
          : [];
      const task = await Task.findById(req.params.id);
      if (!task) return res.status(404).json({ error: "Task not found" });

      const oldAssigneeIds = getTaskAssigneeIds(task);
      const assignmentChanged =
        requestedAssigneeIds.length !== oldAssigneeIds.length ||
        requestedAssigneeIds.some((id) => !oldAssigneeIds.includes(id));
      task.assigneeIds = requestedAssigneeIds;
      if (assignmentChanged)
        task.emailNotificationVersion =
          (task.emailNotificationVersion || 0) + 1;
      task.version = (task.version || 0) + 1;
      await task.save();
      if (assignmentChanged)
        await logAudit(
          req.user.id,
          req.user.name || "Admin",
          "TASK_ASSIGNED",
          "Tasks",
          `Updated assignment for ${task.taskId}: ${task.title}.`,
          {
            affectedType: "Task",
            affectedId: task._id,
            previousValue: { assigneeIds: oldAssigneeIds },
            newValue: { assigneeIds: requestedAssigneeIds },
          },
        );

      const updated = await Task.findById(task._id)
        .populate("assigneeIds", "name email avatar designation")
        .populate("assigneeId", "name email avatar designation")
        .populate("projectId");
      SocketService.emitTaskChange("task_assigned", updated, oldAssigneeIds);

      if (assignmentChanged && requestedAssigneeIds.length) {
        for (const assigneeId of requestedAssigneeIds) {
          await sendNotification(
            assigneeId,
            "Task Assigned",
            `You have been assigned to task ${updated.taskId}: "${updated.title}".`,
            "task_assigned",
            req.io,
          );
        }
        await queueAssignmentEmail({
          eventType: oldAssigneeIds.length
            ? "task_reassigned"
            : "task_assigned",
          sourceType: "task",
          sourceId: task._id,
          recipientIds: requestedAssigneeIds,
          actorId: req.user.id,
          eventVersion: task.emailNotificationVersion,
        });
      }

      res.json(updated);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  },
);

// PATCH /issues/:id/rank
router.patch(
  "/:id/rank",
  authenticateToken,
  requireAdmin,
  requireMutableTask,
  async (req, res) => {
    try {
      const { orderIndex } = req.body;
      const task = await Task.findByIdAndUpdate(
        req.params.id,
        { orderIndex: Number(orderIndex) || 0 },
        { new: true },
      );
      SocketService.emitTaskChange("task_updated", task);
      res.json(task);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  },
);

// POST /issues/:id/subtasks
router.post(
  "/:id/subtasks",
  authenticateToken,
  authorizeIssueModification,
  requireMutableTask,
  async (req, res) => {
    try {
      const task = await Task.findById(req.params.id);
      if (!task) return res.status(404).json({ error: "Task not found" });

      task.subtasks.push({ title: req.body.title, completed: false });
      await task.save();
      res.json(task);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  },
);

// POST /issues/:id/dependencies
router.post(
  "/:id/dependencies",
  authenticateToken,
  authorizeIssueModification,
  requireMutableTask,
  async (req, res) => {
    try {
      const task = await Task.findById(req.params.id);
      if (!task) return res.status(404).json({ error: "Task not found" });

      if (
        req.body.dependencyId &&
        !task.dependencies.includes(req.body.dependencyId)
      ) {
        task.dependencies.push(req.body.dependencyId);
        await task.save();
      }
      res.json(task);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  },
);

// POST /issues/:id/comments
router.post(
  "/:id/comments",
  authenticateToken,
  authorizeIssueModification,
  requireMutableTask,
  async (req, res) => {
    try {
      const task = await Task.findById(req.params.id);
      if (!task) return res.status(404).json({ error: "Task not found" });

      task.comments.push({ author: req.user.id, text: req.body.text });
      await task.save();

      const populated = await Task.findById(task._id).populate(
        "comments.author",
        "name email avatar",
      );
      res.json(populated.comments);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  },
);

// GET /issues/:id/comments
router.get(
  "/:id/comments",
  authenticateToken,
  authorizeIssueModification,
  async (req, res) => {
    try {
      const task = await Task.findById(req.params.id).populate(
        "comments.author",
        "name email avatar",
      );
      if (!task) return res.status(404).json({ error: "Issue not found" });
      res.json(task.comments);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  },
);

// POST /issues/:id/attachments
router.post(
  "/:id/attachments",
  authenticateToken,
  authorizeIssueModification,
  requireMutableTask,
  async (req, res) => {
    try {
      const task = await Task.findById(req.params.id);
      if (!task) return res.status(404).json({ error: "Task not found" });

      task.attachments.push({
        name: req.body.name,
        url: req.body.url,
        uploadedBy: req.user.id,
      });
      await task.save();
      res.json(task);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  },
);

// GET /issues/:id/activity
router.get(
  "/:id/activity",
  authenticateToken,
  authorizeIssueModification,
  async (req, res) => {
    try {
      const task = await Task.findById(req.params.id);
      if (!task) return res.status(404).json({ error: "Issue not found" });
      res.json(task.auditHistory || []);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  },
);

module.exports = router;
