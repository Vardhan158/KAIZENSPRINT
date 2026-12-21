const express = require("express");
const router = express.Router();

const Task = require("../../../models/Task");
const Bug = require("../../../models/Bug");
const Sprint = require("../../../models/Sprint");
const Project = require("../../../models/Project");
const { requireAdmin } = require("../../../middleware/authorization");
const { authenticateToken } = require("../../../middleware/auth");
const { exportData } = require("../../../controllers/exportController");
const mongoose = require("mongoose");
const {
  withAssigneeFilter,
  serializeTaskAssignees,
} = require("../../../utils/taskAssigneeQuery");
const User = require("../../../models/User");
const Setting = require("../../../models/Setting");
const Leave = require("../../../models/Leave");
const {
  getLeafWorkItems,
  sumEstimatedHours,
} = require("../../../utils/workItemEffort");

// Employee report data is scoped in MongoDB so the client never has to infer
// project access from the application's global datasets.
router.get("/employee", authenticateToken, async (req, res) => {
  try {
    const employeeId = req.user.id;
    const { projectId, sprintId } = req.query;
    const projectFilter = {
      $or: [{ members: employeeId }, { lead: employeeId }],
    };

    const accessibleProjects = await Project.find(projectFilter)
      .select("_id name key")
      .sort({ name: 1 })
      .lean();
    const projectIds = accessibleProjects.map((project) => project._id);
    const requestedProject =
      projectId && mongoose.Types.ObjectId.isValid(projectId)
        ? new mongoose.Types.ObjectId(projectId)
        : null;
    const scopedProjectIds = requestedProject
      ? projectIds.filter((id) => String(id) === String(requestedProject))
      : projectIds;

    const sprintFilter = { projectId: { $in: scopedProjectIds } };
    const accessibleSprints = await Sprint.find(sprintFilter)
      .select("_id name projectId")
      .sort({ startDate: -1, name: 1 })
      .lean();

    const taskFilter = {
      projectId: { $in: scopedProjectIds },
    };
    const scopedTaskFilter = withAssigneeFilter(employeeId, taskFilter);
    if (sprintId && mongoose.Types.ObjectId.isValid(sprintId)) {
      scopedTaskFilter.sprintId = new mongoose.Types.ObjectId(sprintId);
    }
    const tasks = await Task.find(scopedTaskFilter)
      .select(
        "taskId title projectId sprintId parentTaskId type assigneeIds assigneeId status storyPoints estimatedHours workLogs",
      )
      .populate("sprintId", "_id name projectId")
      .lean();

    res.json({
      projects: accessibleProjects,
      sprints: accessibleSprints,
      tasks: tasks.map(serializeTaskAssignees),
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.use(authenticateToken, requireAdmin);

router.get("/capacity", async (req, res) => {
  try {
    const period = req.query.period === "month" ? "month" : "week";
    const now = new Date();
    const start = new Date(now);
    start.setHours(0, 0, 0, 0);
    if (period === "week")
      start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
    else start.setDate(1);
    const end = new Date(start);
    if (period === "week") {
      end.setDate(end.getDate() + 6);
      end.setHours(23, 59, 59, 999);
    } else {
      end.setMonth(end.getMonth() + 1, 0);
      end.setHours(23, 59, 59, 999);
    }
    const [users, projects, tasks, settings, leaves, sprints] =
      await Promise.all([
        User.find({
          role: { $in: ["employee", "EMPLOYEE"] },
          accountStatus: { $nin: ["Archived", "ARCHIVED"] },
          deletedAt: null,
        })
          .select(
            "_id name email designation department workingHoursPerDay availabilityPercentage accountStatus",
          )
          .lean(),
        Project.find({
          status: { $nin: ["Completed", "Archived", "Cancelled", "On Hold"] },
        })
          .select("_id name key status")
          .lean(),
        Task.find()
          .select(
            "_id taskId title type parentTaskId projectId sprintId assigneeIds assigneeId estimatedHours status",
          )
          .populate("projectId", "name key status")
          .populate("sprintId", "name")
          .lean(),
        Setting.findOne().lean(),
        Leave.find({ status: "approved" }).lean(),
        Sprint.find().select("_id name projectId").lean(),
      ]);
    const projectIds = new Set(projects.map((project) => String(project._id)));
    const activeTasks = tasks.filter(
      (task) =>
        task.projectId &&
        projectIds.has(String(task.projectId._id || task.projectId)),
    );
    const workDays = Array.isArray(settings?.workingDays?.workDays)
      ? settings.workingDays.workDays
      : [];
    const dates = [];
    const cursor = new Date(start);
    while (cursor <= end) {
      dates.push(new Date(cursor));
      cursor.setDate(cursor.getDate() + 1);
    }
    const workingDates = dates.filter((date) =>
      workDays.includes(
        new Intl.DateTimeFormat("en-US", { weekday: "long" }).format(date),
      ),
    );
    // Keep assignment compatibility with both the current multi-assignee and legacy single-assignee fields.
    const rows = users.map((user) => {
      const assignedTasks = activeTasks.filter(
        (task) =>
          !["done", "archived"].includes(
            String(task.status || "").toLowerCase(),
          ) &&
          [...(task.assigneeIds || []), task.assigneeId]
            .filter(Boolean)
            .some((id) => String(id._id || id) === String(user._id)),
      );
      const hoursPerDay =
        Number(user.workingHoursPerDay) ||
        Number(settings?.workingDays?.standardHoursPerDay) ||
        0;
      const availability =
        String(user.accountStatus).toLowerCase() === "inactive"
          ? 0
          : Number(user.availabilityPercentage ?? 100);
      const employeeLeaves = leaves.filter(
        (leave) => String(leave.userId) === String(user._id),
      );
      const leaveDates = workingDates.filter((date) =>
        employeeLeaves.some(
          (leave) =>
            date >= new Date(leave.startDate) &&
            date <= new Date(leave.endDate),
        ),
      );
      const capacity = Math.max(
        0,
        (hoursPerDay *
          (workingDates.length - leaveDates.length) *
          availability) /
          100,
      );
      const assignedLeafTasks = getLeafWorkItems(tasks).filter(
        (task) =>
          !["done", "archived"].includes(
            String(task.status || "").toLowerCase(),
          ) &&
          task.projectId &&
          projectIds.has(String(task.projectId._id || task.projectId)) &&
          [...(task.assigneeIds || []), task.assigneeId]
            .filter(Boolean)
            .some((id) => String(id._id || id) === String(user._id)),
      );
      const allocated = sumEstimatedHours(assignedLeafTasks);
      return {
        user,
        capacity: Number(capacity.toFixed(2)),
        allocated: Number(allocated.toFixed(2)),
        remaining: Number((capacity - allocated).toFixed(2)),
        utilization: capacity
          ? Number(((allocated / capacity) * 100).toFixed(1))
          : null,
        overallocation: allocated > capacity,
        tasks: assignedTasks.map((task) => ({
          _id: task._id,
          taskId: task.taskId,
          title: task.title,
          assigneeIds: (task.assigneeIds || []).map((id) => id._id || id),
          assigneeId: task.assigneeId?._id || task.assigneeId || null,
          projectId: task.projectId?._id || task.projectId,
          projectName: task.projectId?.name || "",
          sprintId: task.sprintId?._id || task.sprintId || null,
          sprintName: task.sprintId?.name || "",
          estimatedHours: task.estimatedHours ?? null,
          status: task.status,
        })),
        unestimatedCount: assignedTasks.filter(
          (task) => task.estimatedHours == null,
        ).length,
        unestimatedTasks: assignedTasks
          .filter((task) => task.estimatedHours == null)
          .map((task) => ({
            _id: task._id,
            taskId: task.taskId,
            title: task.title,
          })),
      };
    });
    res.json({
      period,
      startDate: start.toISOString(),
      endDate: end.toISOString(),
      workingDays: workingDates.length,
      configurationAvailable: workDays.length > 0,
      projects,
      sprints,
      employees: rows,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Burndown summary uses saved sprint commitments and live remaining scope.
// Daily history is intentionally omitted until status snapshots are recorded.
router.get("/burndown", async (req, res) => {
  try {
    const sprintFilter =
      req.query.sprintId && mongoose.isValidObjectId(req.query.sprintId)
        ? { _id: req.query.sprintId }
        : {};
    const projectFilter =
      req.query.projectId && mongoose.isValidObjectId(req.query.projectId)
        ? { projectId: req.query.projectId }
        : {};
    const sprints = await Sprint.find({
      ...sprintFilter,
      ...projectFilter,
    }).lean();
    const rows = await Promise.all(
      sprints.map(async (sprint) => {
        const tasks = await Task.find({ sprintId: sprint._id })
          .select("storyPoints status")
          .lean();
        const snapshot = sprint.closureSnapshot;
        const leafTasks = getLeafWorkItems(tasks);
        const planned =
          snapshot?.plannedStoryPoints ??
          ((sprint.plannedScope || []).length
            ? sprint.plannedScope.reduce(
                (sum, task) => sum + (Number(task.storyPoints) || 0),
                0,
              )
            : leafTasks.reduce(
                (sum, task) => sum + (Number(task.storyPoints) || 0),
                0,
              ));
        const completed =
          snapshot?.completedStoryPoints ??
          getLeafWorkItems(tasks)
            .filter((task) => String(task.status).toLowerCase() === "done")
            .reduce((sum, task) => sum + (Number(task.storyPoints) || 0), 0);
        return {
          sprintId: sprint._id,
          name: sprint.name,
          status: sprint.status,
          plannedStoryPoints: planned,
          completedStoryPoints: completed,
          remainingStoryPoints: Math.max(0, planned - completed),
          closedAt: snapshot?.closedAt || null,
          trendAvailable: false,
        };
      }),
    );
    res.json({
      sprints: rows,
      trendAvailable: false,
      message:
        "Daily burndown history is unavailable because dated status snapshots are not stored.",
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get("/burnup", async (req, res) => {
  try {
    const sprintId = req.query.sprintId;
    if (sprintId && !mongoose.isValidObjectId(sprintId))
      return res.status(400).json({ error: "Invalid sprintId." });
    const sprints = await Sprint.find(sprintId ? { _id: sprintId } : {}).lean();
    res.json(
      sprints.map((sprint) => ({
        sprintId: sprint._id,
        name: sprint.name,
        originalScope: (sprint.plannedScope || []).length,
        added: (sprint.scopeChanges || []).filter(
          (change) => change.changeType === "added",
        ).length,
        removed: (sprint.scopeChanges || []).filter(
          (change) => change.changeType === "removed",
        ).length,
        currentScope:
          sprint.closureSnapshot?.committedTaskCount ??
          (sprint.plannedScope || []).length,
        completed: sprint.closureSnapshot?.completedTaskCount ?? null,
        scopeChanges: sprint.scopeChanges || [],
      })),
    );
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Dynamic Velocity Report from database sprints
router.get("/velocity", async (req, res) => {
  try {
    const [sprints, tasks] = await Promise.all([
      Sprint.find().lean(),
      Task.find()
        .select("sprintId parentTaskId type storyPoints status")
        .lean(),
    ]);
    const leafTasks = getLeafWorkItems(tasks);
    const sprintNames = sprints.map((s) => s.name);
    const commitment = sprints.map((sprint) => {
      if (String(sprint.status || "").toLowerCase() === "completed")
        return sprint.closureSnapshot
          ? Number(sprint.closureSnapshot.plannedStoryPoints) || 0
          : null;
      return leafTasks
        .filter((task) => String(task.sprintId || "") === String(sprint._id))
        .reduce((sum, task) => sum + (Number(task.storyPoints) || 0), 0);
    });
    const completed = sprints.map((sprint) => {
      if (String(sprint.status || "").toLowerCase() === "completed")
        return sprint.closureSnapshot
          ? Number(sprint.closureSnapshot.completedStoryPoints) || 0
          : null;
      return leafTasks
        .filter(
          (task) =>
            String(task.sprintId || "") === String(sprint._id) &&
            String(task.status || "").toLowerCase() === "done",
        )
        .reduce((sum, task) => sum + (Number(task.storyPoints) || 0), 0);
    });

    res.json({
      sprints: sprintNames,
      commitment,
      completed,
      historicalSnapshotUnavailable: sprints
        .filter(
          (sprint) =>
            String(sprint.status || "").toLowerCase() === "completed" &&
            !sprint.closureSnapshot,
        )
        .map((sprint) => ({ _id: sprint._id, name: sprint.name })),
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Dynamic Workload Analytics
router.get("/workload", async (req, res) => {
  try {
    const tasks = await Task.find()
      .populate("assigneeIds", "name email avatar designation workloadCapacity")
      .populate("assigneeId", "name email avatar designation workloadCapacity");
    res.json(tasks.map(serializeTaskAssignees));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Dynamic Project Progress
router.get("/project-progress", async (req, res) => {
  try {
    const projects = await Project.find();
    const tasks = await Task.find();
    const progressList = projects.map((p) => {
      const projTasks = tasks.filter(
        (t) => t.projectId && t.projectId.toString() === p._id.toString(),
      );
      const completed = projTasks.filter((t) => t.status === "done").length;
      const progress =
        projTasks.length > 0
          ? Math.round((completed / projTasks.length) * 100)
          : 0;
      return {
        projectId: p._id,
        name: p.name,
        key: p.key,
        progress,
        totalTasks: projTasks.length,
        completedTasks: completed,
      };
    });
    res.json(progressList);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Dynamic Overdue Tasks
router.get("/overdue", async (req, res) => {
  try {
    const tasks = await Task.find({ status: { $ne: "done" } })
      .populate("assigneeIds", "name email avatar designation")
      .populate("assigneeId", "name email avatar designation");
    res.json(
      tasks
        .filter((t) => new Date(t.dueDate) < new Date())
        .map(serializeTaskAssignees),
    );
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Dynamic Bugs
router.get("/bugs", async (req, res) => {
  try {
    const bugs = await Bug.find()
      .populate("assignedTo", "name email avatar designation")
      .populate("reportedBy", "name email avatar designation");
    res.json(bugs);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Time tracking totals come from task work logs only. Daily Standup hours are
// reported separately and must not be added to this total.
router.get("/time-tracking", async (req, res) => {
  try {
    const tasks = await Task.find();
    let totalLoggedHours = 0;

    tasks.forEach((t) => {
      if (t.workLogs) {
        t.workLogs.forEach((w) => {
          totalLoggedHours += w.hours || 0;
        });
      }
    });

    const totalEstimatedHours = sumEstimatedHours(tasks);
    res.json({ totalLoggedHours, estimatedHours: totalEstimatedHours });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Dynamic Cycle Time Report
router.get("/cycle-time", async (req, res) => {
  try {
    const tasks = await Task.find({ status: "done" })
      .select("createdAt auditHistory")
      .lean();
    const cycleDays = tasks.flatMap((task) => {
      const completedEvent = (task.auditHistory || [])
        .filter(
          (event) =>
            event.action === "STATUS_CHANGED" &&
            /completed|done/i.test(event.details || ""),
        )
        .sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp))[0];
      if (!completedEvent || !task.createdAt) return [];
      return [
        Math.max(
          0,
          (new Date(completedEvent.timestamp) - new Date(task.createdAt)) /
            86400000,
        ),
      ];
    });
    res.json({
      averageCycleTimeDays: cycleDays.length
        ? Number(
            (
              cycleDays.reduce((sum, days) => sum + days, 0) / cycleDays.length
            ).toFixed(2),
          )
        : null,
      leadTimeDays: null,
      completedCount: tasks.length,
      measuredCount: cycleDays.length,
      message: cycleDays.length
        ? "Cycle time uses recorded task creation and completion audit timestamps."
        : "Cycle time history is unavailable because completed status timestamps were not recorded.",
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get("/export", exportData);

module.exports = router;
