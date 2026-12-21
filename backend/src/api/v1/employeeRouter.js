const express = require("express");
const router = express.Router();

const User = require("../../../models/User");
const Task = require("../../../models/Task");
const { authenticateToken } = require("../../../middleware/auth");
const { getPaginationAndFilters } = require("../../middleware/pagination");
const {
  getEmployeeFormOptions,
  createUser,
  updateUser,
  updateEmployeeStatus,
  deleteEmployee,
} = require("../../../controllers/userController");
const EmployeeService = require("../../../services/EmployeeService");
const upload = require("../../../middleware/upload");
const {
  withAssigneeFilter,
  serializeTaskAssignees,
} = require("../../../utils/taskAssigneeQuery");

const {
  requireAdmin,
  authorizeEmployeeAccess,
} = require("../../../middleware/authorization");

// GET /employees/form-options
router.get(
  "/form-options",
  authenticateToken,
  requireAdmin,
  getEmployeeFormOptions,
);

// GET /employees/directory - unpaginated employee directory & status summary
router.get("/directory", authenticateToken, requireAdmin, async (req, res) => {
  try {
    const result = await EmployeeService.getDirectory({
      ...req.query,
      currentUserRole: req.user?.role,
      currentUserId: req.user?.id,
    });
    res.json(result);
  } catch (err) {
    console.error("Error in /employees/directory:", err);
    res.status(500).json({ error: err.message });
  }
});

// GET /employees/:id/workload
router.get(
  "/:id/workload",
  authenticateToken,
  authorizeEmployeeAccess,
  async (req, res) => {
    try {
      const workload = await EmployeeService.getEmployeeWorkload(req.params.id);
      res.json(workload);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  },
);

// GET /employees/:id/tasks
router.get(
  "/:id/tasks",
  authenticateToken,
  authorizeEmployeeAccess,
  async (req, res) => {
    try {
      const tasks = await Task.find(withAssigneeFilter(req.params.id))
        .populate("assigneeIds", "name email avatar designation")
        .populate("assigneeId", "name email avatar designation")
        .populate("projectId");
      res.json(tasks.map(serializeTaskAssignees));
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  },
);

// GET /employees/:id/projects
router.get(
  "/:id/projects",
  authenticateToken,
  authorizeEmployeeAccess,
  async (req, res) => {
    try {
      const employeeId = req.params.id;
      const Project = require("../../../models/Project");
      const taskProjectIds = await Task.distinct(
        "projectId",
        withAssigneeFilter(employeeId),
      );
      const projects = await Project.find({
        $or: [
          { members: employeeId },
          { lead: employeeId },
          { _id: { $in: taskProjectIds } },
        ],
      }).populate("lead members", "name email avatar designation");
      res.json(projects);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  },
);

// GET /employees/:id/work-logs - historical logs remain available after deactivation
router.get(
  "/:id/work-logs",
  authenticateToken,
  authorizeEmployeeAccess,
  async (req, res) => {
    try {
      const tasks = await Task.find({ "workLogs.author": req.params.id })
        .select("taskId title projectId workLogs")
        .populate("projectId", "name key")
        .populate("workLogs.author", "name employeeId")
        .lean();
      const logs = tasks.flatMap((task) =>
        (task.workLogs || [])
          .filter(
            (log) =>
              String(log.author?._id || log.author) === String(req.params.id),
          )
          .map((log) => ({
            _id: log._id,
            taskId: task.taskId,
            taskTitle: task.title,
            project: task.projectId,
            hours: log.hours,
            note: log.note || log.description || "",
            createdAt: log.createdAt,
            author: log.author,
          })),
      );
      res.json(
        logs.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)),
      );
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  },
);

// GET /employees/:id
router.get(
  "/:id",
  authenticateToken,
  authorizeEmployeeAccess,
  async (req, res) => {
    try {
      const mongoose = require("mongoose");
      const paramId = req.params.id;
      const query = mongoose.isValidObjectId(paramId)
        ? { $or: [{ _id: paramId }, { employeeId: paramId }] }
        : { employeeId: paramId };
      const emp = await User.findOne(query)
        .select("-password -passwordHash")
        .populate("reportingManager", "name employeeId designation");
      if (!emp) return res.status(404).json({ error: "Employee not found" });
      res.json(emp);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  },
);

// PATCH /employees/:id
router.patch(
  "/:id",
  authenticateToken,
  requireAdmin,
  authorizeEmployeeAccess,
  upload.single("profilePhoto"),
  updateUser,
);

// PATCH /employees/:id/status
router.patch(
  "/:id/status",
  authenticateToken,
  requireAdmin,
  authorizeEmployeeAccess,
  updateEmployeeStatus,
);

// DELETE /employees/:id
router.delete(
  "/:id",
  authenticateToken,
  requireAdmin,
  authorizeEmployeeAccess,
  deleteEmployee,
);

// GET /employees
router.get("/", authenticateToken, requireAdmin, async (req, res) => {
  try {
    const { page, limit, skip, search } = getPaginationAndFilters(req);
    const filter = {
      role: { $in: ["employee", "EMPLOYEE"] },
      accountStatus: { $nin: ["Archived", "ARCHIVED"] },
      status: { $nin: ["ARCHIVED", "Archived"] },
      deletedAt: null,
    };
    if (search) {
      filter.$or = [
        { name: { $regex: search, $options: "i" } },
        { email: { $regex: search, $options: "i" } },
        { designation: { $regex: search, $options: "i" } },
      ];
    }

    const employees = await User.find(filter)
      .select("-password -passwordHash")
      .skip(skip)
      .limit(limit);
    res.json(employees);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /employees (Direct Admin Creation)
router.post(
  "/",
  authenticateToken,
  requireAdmin,
  upload.single("profilePhoto"),
  createUser,
);

module.exports = router;
