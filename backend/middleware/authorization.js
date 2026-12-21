const mongoose = require("mongoose");
const User = require("../models/User");
const Project = require("../models/Project");
const Task = require("../models/Task");
const { getTaskAssigneeIds } = require("../utils/taskAssigneeQuery");

const requireRole = (role) => (req, res, next) => {
  if (!req.user)
    return res.status(401).json({ error: "Authentication required" });
  const userRole = req.user.role ? req.user.role.toUpperCase() : "";
  const expectedRole = role.toUpperCase();
  if (userRole !== expectedRole && userRole !== "ADMIN") {
    return res
      .status(403)
      .json({ error: `Access denied. Requires ${expectedRole} privileges.` });
  }
  next();
};

const requireAdmin = requireRole("admin");

const authorizeEmployeeAccess = async (req, res, next) => {
  if (String(req.user.id) === req.params.id) {
    const isSelfAdminMutation =
      req.method === "DELETE" ||
      (req.method === "PATCH" &&
        (req.body.role ||
          req.body.accountStatus ||
          req.body.isInactive ||
          req.body.role === "employee"));
    if (
      String(req.user.role || "").toLowerCase() === "admin" &&
      isSelfAdminMutation
    ) {
      return res
        .status(400)
        .json({
          error:
            "Administrators cannot change their own role, deactivate, archive or delete their own account.",
        });
    }
    return next();
  }
  if (String(req.user.role || "").toLowerCase() !== "admin")
    return res.status(403).json({ error: "Access denied" });
  try {
    if (
      !mongoose.isObjectIdOrHexString(req.params.id) ||
      !(await User.exists({ _id: req.params.id }))
    ) {
      return res.status(404).json({ error: "Employee not found" });
    }
    next();
  } catch (error) {
    next(error);
  }
};

// Project creation can send notifications. Check every recipient before writing.
const authorizeProjectMembers = async (req, res, next) => {
  const { lead, members } = req.body;
  const ids = [
    ...new Set(
      [lead, ...(Array.isArray(members) ? members : [])].filter(Boolean),
    ),
  ];
  if (!ids.length) return next();
  try {
    if (!ids.every((id) => mongoose.isObjectIdOrHexString(id))) {
      return res.status(404).json({ error: "Project member not found" });
    }
    const query = { _id: { $in: ids } };
    if (req.user.organizationId) query.organizationId = req.user.organizationId;
    const users = await User.find(query)
      .select("_id role accountStatus status deletedAt")
      .lean();
    if (users.length !== ids.length)
      return res.status(404).json({ error: "Project member not found" });
    if (
      users.some(
        (user) =>
          !["employee", "admin"].includes(
            String(user.role || "").toLowerCase(),
          ) ||
          user.deletedAt ||
          ["inactive", "archived"].includes(
            String(user.accountStatus || "").toLowerCase(),
          ) ||
          ["inactive", "archived"].includes(
            String(user.status || "").toLowerCase(),
          ),
      )
    ) {
      return res
        .status(400)
        .json({
          error:
            "Project members and the project lead must be active employees or administrators.",
        });
    }
    next();
  } catch (error) {
    next(error);
  }
};

const authorizeProjectAccess = async (req, res, next) => {
  try {
    if (!req.user)
      return res.status(401).json({ error: "Authentication required" });
    const userRole = req.user.role ? req.user.role.toUpperCase() : "";
    if (userRole === "ADMIN") return next();

    const projectId =
      req.params.id || req.body.projectId || req.query.projectId;
    if (!projectId) return next();

    const project = await Project.findById(projectId);
    if (!project) return res.status(404).json({ error: "Project not found" });

    const isLead = project.lead && String(project.lead) === String(req.user.id);
    const isMember =
      project.members &&
      project.members.some((m) => String(m) === String(req.user.id));

    if (!isLead && !isMember) {
      return res
        .status(403)
        .json({
          error: "Forbidden: You are not an assigned member of this project.",
        });
    }
    next();
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};

const authorizeIssueModification = async (req, res, next) => {
  try {
    if (!req.user)
      return res.status(401).json({ error: "Authentication required" });
    const userRole = req.user.role ? req.user.role.toUpperCase() : "";
    if (userRole === "ADMIN") return next();

    const issueId = req.params.id || req.params.issueId;
    if (!issueId) return next();

    const task = await Task.findById(issueId);
    if (!task) return res.status(404).json({ error: "Task not found" });

    if (String(task.type || "").toLowerCase() === "epic") {
      return res.status(403).json({ error: "Employees cannot modify epics." });
    }

    const isAssignee = getTaskAssigneeIds(task).includes(String(req.user.id));
    if (!isAssignee) {
      return res
        .status(403)
        .json({
          error: "Employees can only modify work items assigned to them.",
        });
    }
    next();
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};

module.exports = {
  requireRole,
  requireAdmin,
  authorizeEmployeeAccess,
  authorizeProjectMembers,
  authorizeProjectAccess,
  authorizeIssueModification,
};
