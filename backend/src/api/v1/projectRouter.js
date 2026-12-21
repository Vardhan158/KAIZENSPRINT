const express = require("express");
const router = express.Router();

const Project = require("../../../models/Project");
const Sprint = require("../../../models/Sprint");
const mongoose = require("mongoose");
const Task = require("../../../models/Task");
const User = require("../../../models/User");
const { authenticateToken } = require("../../../middleware/auth");
const {
  authorizeProjectAccess,
  requireAdmin,
  authorizeProjectMembers,
} = require("../../../middleware/authorization");
const { getPaginationAndFilters } = require("../../middleware/pagination");
const {
  queueAssignmentEmail,
} = require("../../../services/EmailNotificationService");
const { getProjectMetrics } = require("../../../services/projectMetrics");
const {
  getTaskAssigneeIds,
  assigneeFilter,
} = require("../../../utils/taskAssigneeQuery");
const AuditLog = require("../../../models/AuditLog");
const { logAudit } = require("../../../utils/notifier");

// GET /projects
router.get("/", authenticateToken, async (req, res) => {
  try {
    const { page, limit, skip, search } = getPaginationAndFilters(req);
    const filters = [];
    if (search) {
      filters.push({
        $or: [
          { name: { $regex: search, $options: "i" } },
          { key: { $regex: search, $options: "i" } },
        ],
      });
    }
    if (String(req.user?.role || "").toLowerCase() !== "admin") {
      filters.push({ $or: [{ lead: req.user.id }, { members: req.user.id }] });
    }
    const filter = filters.length ? { $and: filters } : {};
    const projects = await Project.find(filter)
      .populate("lead", "name email avatar designation employeeId role")
      .populate("members", "name email avatar designation employeeId role")
      .skip(skip)
      .limit(limit)
      .lean();

    const metrics = await getProjectMetrics(
      projects.map((project) => project._id),
    );
    res.json(
      projects.map((project) => ({
        ...project,
        ...(metrics.get(String(project._id)) || {}),
      })),
    );
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /projects (Admin only)
router.post(
  "/",
  authenticateToken,
  requireAdmin,
  authorizeProjectMembers,
  async (req, res) => {
    try {
      const { sprintIds, name, key, lead, description, startDate, endDate } =
        req.body;
      if (!String(name || "").trim() || !String(key || "").trim() || !lead) {
        return res
          .status(400)
          .json({
            error: "Complete all required fields (Name, Key, Project Lead).",
          });
      }
      if (
        !Array.isArray(sprintIds) ||
        sprintIds.some((id) => !mongoose.Types.ObjectId.isValid(String(id)))
      ) {
        return res
          .status(400)
          .json({
            error:
              "Project sprint associations must be a list of valid sprint IDs.",
          });
      }
      const normalizedSprintIds = sprintIds.map(String);
      if (new Set(normalizedSprintIds).size !== normalizedSprintIds.length) {
        return res
          .status(400)
          .json({ error: "Sprint associations must not contain duplicates." });
      }
      const existingSprints = await Sprint.find({
        _id: { $in: normalizedSprintIds },
      })
        .select("_id")
        .lean();
      if (existingSprints.length !== normalizedSprintIds.length) {
        return res
          .status(400)
          .json({ error: "One or more associated sprints do not exist." });
      }
      if (
        (startDate && Number.isNaN(Date.parse(String(startDate)))) ||
        (endDate && Number.isNaN(Date.parse(String(endDate))))
      ) {
        return res
          .status(400)
          .json({ error: "Project dates must be valid dates." });
      }
      if (startDate && endDate && new Date(startDate) > new Date(endDate)) {
        return res
          .status(400)
          .json({
            error: "Start Date cannot be later than Expected End Date.",
          });
      }
      const normalizedKey = String(key).trim().toUpperCase();
      if (await Project.exists({ key: normalizedKey })) {
        return res
          .status(400)
          .json({
            error: `Project key "${normalizedKey}" already exists. Please choose a unique key.`,
          });
      }
      const created = await Project.create({
        ...req.body,
        completionReview: undefined,
        name: String(name).trim(),
        key: normalizedKey,
        description: String(description || "").trim(),
        sprintIds: normalizedSprintIds,
        startDate: startDate ? String(startDate).trim() : "",
        endDate: endDate ? String(endDate).trim() : "",
        members: [
          ...new Set([
            ...(Array.isArray(req.body.members) ? req.body.members : []),
            lead,
          ]),
        ],
        emailNotificationVersion: 1,
      });
      await logAudit(
        req.user.id,
        req.user.name || "Admin",
        "PROJECT_CREATED",
        "Projects",
        `Created project ${created.name} [${created.key}].`,
        {
          affectedType: "Project",
          affectedId: created._id,
          newValue: {
            name: created.name,
            key: created.key,
            lead: created.lead,
            members: created.members,
            status: created.status,
          },
        },
      );
      const leadId = String(created.lead || "");
      const memberIds = [
        ...new Set(
          (created.members || []).map(String).filter((id) => id !== leadId),
        ),
      ];
      if (leadId)
        await queueAssignmentEmail({
          eventType: "project_lead_assigned",
          sourceType: "project",
          sourceId: created._id,
          recipientIds: [leadId],
          actorId: req.user.id,
          eventVersion: created.emailNotificationVersion,
        });
      if (memberIds.length)
        await queueAssignmentEmail({
          eventType: "project_assigned",
          sourceType: "project",
          sourceId: created._id,
          recipientIds: memberIds,
          actorId: req.user.id,
          eventVersion: created.emailNotificationVersion,
        });
      if (req.io) req.io.emit("project_created", created);
      res.json(created);
    } catch (err) {
      if (err.name === "ValidationError" || err.name === "CastError") {
        return res.status(400).json({ error: err.message });
      }
      res.status(500).json({ error: err.message });
    }
  },
);

// GET /projects/:id
router.get(
  "/:id",
  authenticateToken,
  authorizeProjectAccess,
  async (req, res) => {
    try {
      const project = await Project.findById(req.params.id)
        .populate("lead", "name email avatar designation employeeId role")
        .populate("members", "name email avatar designation employeeId role");
      if (!project) return res.status(404).json({ error: "Project not found" });
      res.json(project);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  },
);

// GET /projects/:id/activity - project and related work audit history
router.get(
  "/:id/activity",
  authenticateToken,
  authorizeProjectAccess,
  async (req, res) => {
    try {
      const project = await Project.findById(req.params.id)
        .select("name key")
        .lean();
      if (!project)
        return res.status(404).json({ error: "Project not found." });
      const search = new RegExp(
        [project.name, project.key]
          .filter(Boolean)
          .map((value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
          .join("|"),
        "i",
      );
      const logs = await AuditLog.find({ details: search })
        .sort({ createdAt: -1 })
        .limit(100)
        .lean();
      res.json(logs);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  },
);

// PATCH /projects/:id (Admin only)
router.patch(
  "/:id",
  authenticateToken,
  requireAdmin,
  authorizeProjectAccess,
  async (req, res) => {
    try {
      const before = await Project.findById(req.params.id);
      if (!before) return res.status(404).json({ error: "Project not found" });
      const update = { ...req.body };
      delete update.emailNotificationVersion;
      delete update.completionReview;
      const allowedStatuses = [
        "Planning",
        "Planned",
        "Active",
        "On Hold",
        "In Review",
        "Completed",
        "Archived",
        "Cancelled",
      ];
      if (update.status && !allowedStatuses.includes(update.status))
        return res.status(400).json({ error: "Unsupported project status." });
      if (["Completed", "Archived"].includes(String(update.status || "")))
        return res
          .status(409)
          .json({
            error: "Use the project completion review and archive workflow.",
          });
      const leadChanged =
        update.lead && String(update.lead) !== String(before.lead);
      const newMembers = Array.isArray(update.members)
        ? update.members.filter(
            (id) =>
              !(before.members || []).some(
                (existing) => String(existing) === String(id),
              ),
          )
        : [];
      const assignmentIds = [
        ...new Set([
          ...newMembers.map(String),
          ...(leadChanged ? [String(update.lead)] : []),
        ]),
      ];
      if (assignmentIds.length) {
        const employees = await User.find({ _id: { $in: assignmentIds } })
          .select("_id role accountStatus status deletedAt")
          .lean();
        if (
          employees.length !== assignmentIds.length ||
          employees.some(
            (employee) =>
              String(employee.role || "").toLowerCase() !== "employee" ||
              employee.deletedAt ||
              ["inactive", "archived"].includes(
                String(employee.accountStatus || "").toLowerCase(),
              ) ||
              ["inactive", "archived"].includes(
                String(employee.status || "").toLowerCase(),
              ),
          )
        )
          return res
            .status(400)
            .json({
              error:
                "New project members and project lead must be active employees.",
            });
      }
      const deadlineChanged =
        update.endDate && String(update.endDate) !== String(before.endDate);
      if (leadChanged || newMembers.length || deadlineChanged)
        update.emailNotificationVersion =
          (before.emailNotificationVersion || 0) + 1;
      const updated = await Project.findByIdAndUpdate(req.params.id, update, {
        new: true,
      });
      const changedFields = Object.keys(update).filter(
        (key) => key !== "emailNotificationVersion",
      );
      await logAudit(
        req.user.id,
        req.user.name || "Admin",
        "PROJECT_UPDATED",
        "Projects",
        `Updated project ${updated.name} [${updated.key}].`,
        {
          affectedType: "Project",
          affectedId: updated._id,
          previousValue: Object.fromEntries(
            changedFields.map((key) => [key, before[key]]),
          ),
          newValue: Object.fromEntries(
            changedFields.map((key) => [key, updated[key]]),
          ),
        },
      );
      const leadId = leadChanged ? String(updated.lead || "") : "";
      if (leadId)
        await queueAssignmentEmail({
          eventType: "project_lead_assigned",
          sourceType: "project",
          sourceId: updated._id,
          recipientIds: [leadId],
          actorId: req.user.id,
          eventVersion: updated.emailNotificationVersion,
        });
      const memberIds = [
        ...new Set([...newMembers.map(String), ...(leadId ? [leadId] : [])]),
      ].filter((id) => id !== leadId);
      if (memberIds.length)
        await queueAssignmentEmail({
          eventType: "project_assigned",
          sourceType: "project",
          sourceId: updated._id,
          recipientIds: memberIds,
          actorId: req.user.id,
          eventVersion: updated.emailNotificationVersion,
        });
      if (deadlineChanged)
        await queueAssignmentEmail({
          eventType: "project_deadline_changed",
          sourceType: "project",
          sourceId: updated._id,
          recipientIds: [updated.lead, ...updated.members],
          actorId: req.user.id,
          details: { endDate: updated.endDate },
          eventVersion: updated.emailNotificationVersion,
        });
      if (req.io) req.io.emit("project_updated", updated);
      res.json(updated);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  },
);

// PATCH /projects/:id/status (Admin only)
router.patch(
  "/:id/status",
  authenticateToken,
  requireAdmin,
  authorizeProjectAccess,
  async (req, res) => {
    try {
      if (["Completed", "Archived"].includes(String(req.body.status || "")))
        return res
          .status(409)
          .json({
            error: "Use the project completion review and archive workflow.",
          });
      const before = await Project.findById(req.params.id).select(
        "status name key",
      );
      const updated = await Project.findByIdAndUpdate(
        req.params.id,
        { status: req.body.status },
        { new: true },
      );
      if (before && updated)
        await logAudit(
          req.user.id,
          req.user.name || "Admin",
          "PROJECT_STATUS_CHANGED",
          "Projects",
          `Changed project ${updated.name} status from ${before.status} to ${updated.status}.`,
          {
            affectedType: "Project",
            affectedId: updated._id,
            previousValue: { status: before.status },
            newValue: { status: updated.status },
          },
        );
      if (req.io) req.io.emit("project_updated", updated);
      res.json(updated);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  },
);

// POST /projects/:id/members (Admin only)
router.post(
  "/:id/members",
  authenticateToken,
  requireAdmin,
  authorizeProjectAccess,
  async (req, res) => {
    try {
      const project = await Project.findById(req.params.id);
      if (!project) return res.status(404).json({ error: "Project not found" });
      if (req.body.employeeId) {
        if (!mongoose.isValidObjectId(req.body.employeeId))
          return res.status(400).json({ error: "Employee ID is invalid." });
        const employee = await User.findById(req.body.employeeId)
          .select("role accountStatus status deletedAt")
          .lean();
        if (
          !employee ||
          String(employee.role || "").toLowerCase() !== "employee" ||
          employee.deletedAt ||
          ["inactive", "archived"].includes(
            String(employee.accountStatus || "").toLowerCase(),
          ) ||
          ["inactive", "archived"].includes(
            String(employee.status || "").toLowerCase(),
          )
        )
          return res
            .status(400)
            .json({
              error: "Only active employees can be added to a project.",
            });
      }
      if (
        req.body.employeeId &&
        !project.members.some(
          (memberId) => String(memberId) === String(req.body.employeeId),
        )
      ) {
        project.members.push(req.body.employeeId);
        project.emailNotificationVersion =
          (project.emailNotificationVersion || 0) + 1;
        await project.save();
        await logAudit(
          req.user.id,
          req.user.name || "Admin",
          "PROJECT_MEMBER_ADDED",
          "Projects",
          `Added employee ${req.body.employeeId} to project ${project.name}.`,
          {
            affectedType: "Project",
            affectedId: project._id,
            previousValue: {
              members: project.members.filter(
                (member) => String(member) !== String(req.body.employeeId),
              ),
            },
            newValue: { members: project.members },
          },
        );
        await queueAssignmentEmail({
          eventType: "project_assigned",
          sourceType: "project",
          sourceId: project._id,
          recipientIds: [req.body.employeeId],
          actorId: req.user.id,
          eventVersion: project.emailNotificationVersion,
        });
        if (req.io) req.io.emit("project_updated", project);
      }
      res.json(project);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  },
);

// GET /projects/:id/members
router.get(
  "/:id/members",
  authenticateToken,
  authorizeProjectAccess,
  async (req, res) => {
    try {
      const project = await Project.findById(req.params.id).populate(
        "members",
        "name email avatar designation employeeId role",
      );
      res.json(project ? project.members : []);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  },
);

// DELETE /projects/:id/members/:employeeId (Admin only)
router.delete(
  "/:id/members/:employeeId",
  authenticateToken,
  requireAdmin,
  authorizeProjectAccess,
  async (req, res) => {
    try {
      const { id: projectId, employeeId } = req.params;
      const project = await Project.findById(projectId);
      if (project) {
        const previousMembers = [...project.members];
        project.members = project.members.filter(
          (m) => String(m) !== String(employeeId),
        );
        await project.save();
        await logAudit(
          req.user.id,
          req.user.name || "Admin",
          "PROJECT_MEMBER_REMOVED",
          "Projects",
          `Removed employee ${employeeId} from project ${project.name}.`,
          {
            affectedType: "Project",
            affectedId: project._id,
            previousValue: { members: previousMembers },
            newValue: { members: project.members },
          },
        );

        // Resolve active task assignments before removal
        const affectedTasks = await Task.find({
          projectId,
          ...assigneeFilter(employeeId),
          status: { $ne: "done" },
        }).select("_id assigneeIds assigneeId");
        for (const task of affectedTasks) {
          const assigneeIds = getTaskAssigneeIds(task).filter(
            (id) => id !== String(employeeId),
          );
          await Task.updateOne(
            { _id: task._id },
            { $set: { assigneeIds, assigneeId: assigneeIds[0] || null } },
          );
        }
        if (req.io) req.io.emit("project_updated", project);
      }
      res.json({
        success: true,
        message: "Member removed and active tasks unassigned.",
      });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  },
);

// GET /projects/:id/overview
router.get(
  "/:id/overview",
  authenticateToken,
  authorizeProjectAccess,
  async (req, res) => {
    try {
      const project = await Project.findById(req.params.id)
        .populate("lead")
        .populate("members", "name email avatar designation");
      if (!project) return res.status(404).json({ error: "Project not found" });
      const metrics = await getProjectMetrics([project._id]);
      res.json({ project, ...(metrics.get(String(project._id)) || {}) });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  },
);

// GET /projects/:id/timeline
router.get(
  "/:id/timeline",
  authenticateToken,
  authorizeProjectAccess,
  async (req, res) => {
    try {
      const tasks = await Task.find({ projectId: req.params.id });
      res.json(tasks);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  },
);

module.exports = router;
