const express = require("express");
const router = express.Router();
const Project = require("../models/Project");
const User = require("../models/User");
const mongoose = require("mongoose");
const {
  getProjects,
  createProject,
  updateProject,
  deleteProject,
  getProjectCompletionReview,
  completeProject,
  getFinalProjectReport,
  archiveProject,
} = require("../controllers/projectController");
const {
  requireAdmin,
  authorizeProjectMembers,
  authorizeProjectAccess,
} = require("../middleware/authorization");
const { authenticateToken } = require("../middleware/auth");
const { logAudit } = require("../utils/notifier");

router.get("/", authenticateToken, getProjects);
router.post(
  "/",
  authenticateToken,
  requireAdmin,
  authorizeProjectMembers,
  createProject,
);
router.get(
  "/:id/completion-review",
  authenticateToken,
  authorizeProjectAccess,
  getProjectCompletionReview,
);
router.get(
  "/:id/final-report",
  authenticateToken,
  authorizeProjectAccess,
  getFinalProjectReport,
);
router.post("/:id/complete", authenticateToken, requireAdmin, completeProject);
router.post("/:id/archive", authenticateToken, requireAdmin, archiveProject);
router.patch("/:id", authenticateToken, updateProject);
router.put("/:id", authenticateToken, requireAdmin, updateProject);
router.delete("/:id", authenticateToken, deleteProject);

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
          !["employee", "admin"].includes(
            String(employee.role || "").toLowerCase(),
          ) ||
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
        if (req.io) req.io.emit("project_updated", project);
      }
      res.json(project);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  },
);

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
        if (req.io) req.io.emit("project_updated", project);
      }
      res.json(project || { success: true });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  },
);

router.get(
  "/:id",
  authenticateToken,
  authorizeProjectAccess,
  async (req, res) => {
    try {
      const p = await Project.findById(req.params.id)
        .populate("lead", "name email avatar designation employeeId role")
        .populate("members", "name email avatar designation employeeId role")
        .populate("sprintIds", "_id name status startDate endDate");
      if (!p) return res.status(404).json({ error: "Project not found" });
      res.json(p);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  },
);

module.exports = router;
