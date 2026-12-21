const express = require("express");
const router = express.Router();
const { logAudit } = require("../../../utils/notifier");

const Task = require("../../../models/Task");
const Bug = require("../../../models/Bug");
const Sprint = require("../../../models/Sprint");
const mongoose = require("mongoose");
const { authenticateToken } = require("../../../middleware/auth");
const { withAssigneeFilter } = require("../../../utils/taskAssigneeQuery");

const requireEmployee = (req, res, next) => {
  if (String(req.user?.role).toLowerCase() !== "employee")
    return res.status(403).json({ error: "Employee access required" });
  next();
};

router.get("/my", authenticateToken, requireEmployee, async (req, res) => {
  try {
    const activeSprints = await Sprint.find({ status: /^active$/i })
      .select("_id")
      .lean();
    const [tasks, historyTasks] = await Promise.all([
      Task.find(
        withAssigneeFilter(req.user.id, {
          sprintId: { $in: activeSprints.map((sprint) => sprint._id) },
        }),
      )
        .select("_id taskId title projectId sprintId")
        .populate("projectId", "_id name key")
        .populate("sprintId", "_id name status")
        .sort({ createdAt: -1 })
        .lean(),
      Task.find({ "workLogs.author": req.user.id })
        .select("_id taskId title workLogs")
        .populate("workLogs.author", "_id name email avatar")
        .lean(),
    ]);
    const logs = historyTasks
      .flatMap((task) =>
        (task.workLogs || [])
          .filter(
            (log) =>
              String(log.author?._id || log.author) === String(req.user.id),
          )
          .map((log) => ({
            ...log,
            taskMongoId: task._id,
            taskId: task.taskId,
            taskTitle: task.title,
          })),
      )
      .sort(
        (a, b) =>
          new Date(b.loggedAt || b.createdAt) -
          new Date(a.loggedAt || a.createdAt),
      );
    res.json({ tasks, logs });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post("/my", authenticateToken, requireEmployee, async (req, res) => {
  try {
    const { taskId, hours, note, workDate, startedAt, endedAt } = req.body;
    const parsedHours = Number(hours);
    if (
      !taskId ||
      !/^[a-f\d]{24}$/i.test(String(taskId)) ||
      !Number.isFinite(parsedHours) ||
      parsedHours < 0.5 ||
      parsedHours > 24
    )
      return res
        .status(400)
        .json({
          error:
            "Select an assigned task and enter between 0.5 and 24 working hours.",
        });
    const task = await Task.findOne(
      withAssigneeFilter(req.user.id, { _id: taskId }),
    );
    if (!task)
      return res
        .status(403)
        .json({
          error: "You can only log hours against your own assigned tasks.",
        });
    const sprint = await Sprint.findById(task.sprintId).select("status").lean();
    if (String(sprint?.status || "").toLowerCase() !== "active") {
      return res
        .status(409)
        .json({
          error: "You can only log hours against tasks in an active sprint.",
        });
    }
    if (
      Boolean(startedAt) !== Boolean(endedAt) ||
      (startedAt &&
        (Number.isNaN(new Date(startedAt).getTime()) ||
          Number.isNaN(new Date(endedAt).getTime()) ||
          new Date(endedAt) <= new Date(startedAt)))
    )
      return res
        .status(400)
        .json({ error: "Provide a valid start and end time." });
    if (startedAt && endedAt) {
      const existing = await Task.find({
        "workLogs.author": req.user.id,
        "workLogs.startedAt": { $lt: new Date(endedAt) },
        "workLogs.endedAt": { $gt: new Date(startedAt) },
      })
        .select("workLogs")
        .lean();
      const overlap = existing.some((item) =>
        (item.workLogs || []).some(
          (log) =>
            String(log.author) === String(req.user.id) &&
            log.startedAt &&
            log.endedAt &&
            new Date(log.startedAt) < new Date(endedAt) &&
            new Date(log.endedAt) > new Date(startedAt),
        ),
      );
      if (overlap)
        return res
          .status(409)
          .json({
            error:
              "This time overlaps another entry. Adjust the time range before saving.",
          });
    }
    const description = String(note || "").trim();
    task.workLogs.push({
      author: req.user.id,
      hours: parsedHours,
      note: description,
      description,
      workDate: workDate || new Date(),
      startedAt: startedAt || null,
      endedAt: endedAt || null,
      loggedAt: new Date(),
    });
    await task.save();
    const response = await Task.findById(task._id)
      .populate("workLogs.author", "_id name email avatar")
      .lean();
    const createdLog = response.workLogs[response.workLogs.length - 1];
    if (req.io)
      req.io.emit("work_log_logged", { taskId: task._id, log: createdLog });
    res
      .status(201)
      .json({
        task: response,
        log: {
          ...createdLog,
          taskMongoId: task._id,
          taskId: task.taskId,
          taskTitle: task.title,
        },
      });
  } catch (err) {
    if (err.code === "TASK_SPRINT_COMPLETED")
      return res.status(409).json({ error: err.message });
    res.status(500).json({ error: err.message });
  }
});

// GET /work-logs — admin report with date and dimension filters.
router.get("/", authenticateToken, async (req, res) => {
  try {
    const isAdmin = String(req.user?.role || "").toLowerCase() === "admin";
    if (!isAdmin)
      return res.status(403).json({ error: "Admin access required." });
    const { employeeId, projectId, sprintId, from, to } = req.query;
    const filter = { "workLogs.0": { $exists: true } };
    if (projectId && mongoose.isValidObjectId(projectId))
      filter.projectId = projectId;
    if (sprintId && mongoose.isValidObjectId(sprintId))
      filter.sprintId = sprintId;
    if (employeeId && mongoose.isValidObjectId(employeeId))
      filter["workLogs.author"] = employeeId;
    const tasks = await Task.find(filter)
      .select("taskId title projectId sprintId estimatedHours workLogs")
      .populate("workLogs.author", "name email avatar employeeId")
      .populate("projectId", "name key")
      .populate("sprintId", "name")
      .lean();
    const logs = [];
    tasks.forEach((t) => {
      t.workLogs.forEach((w) => {
        const date = w.workDate || w.loggedAt || w.createdAt;
        if (
          employeeId &&
          String(w.author?._id || w.author) !== String(employeeId)
        )
          return;
        if (from && date && new Date(date) < new Date(`${from}T00:00:00`))
          return;
        if (to && date && new Date(date) > new Date(`${to}T23:59:59.999`))
          return;
        logs.push({
          _id: w._id,
          taskMongoId: t._id,
          taskId: t.taskId,
          taskTitle: t.title,
          project: t.projectId,
          sprint: t.sprintId,
          estimatedHours: t.estimatedHours,
          author: w.author,
          hours: w.hours,
          note: w.note || w.description,
          workDate: date,
          startedAt: w.startedAt,
          endedAt: w.endedAt,
          auditHistory: w.auditHistory || [],
          createdAt: w.createdAt,
        });
      });
    });
    const bugFilter = { "timeLogs.0": { $exists: true } };
    if (projectId && mongoose.isValidObjectId(projectId))
      bugFilter.projectId = projectId;
    if (sprintId && mongoose.isValidObjectId(sprintId))
      bugFilter.sprintId = sprintId;
    if (employeeId && mongoose.isValidObjectId(employeeId))
      bugFilter["timeLogs.author"] = employeeId;
    const bugs = await Bug.find(bugFilter)
      .select("bugId title projectId sprintId taskId timeLogs")
      .populate("timeLogs.author", "name email avatar employeeId")
      .populate("projectId", "name key")
      .populate("sprintId", "name")
      .populate("taskId", "estimatedHours")
      .lean();
    bugs.forEach((bug) =>
      (bug.timeLogs || []).forEach((log) => {
        if (
          employeeId &&
          String(log.author?._id || log.author) !== String(employeeId)
        )
          return;
        const date = log.loggedAt || log.createdAt;
        if (from && date && new Date(date) < new Date(`${from}T00:00:00`))
          return;
        if (to && date && new Date(date) > new Date(`${to}T23:59:59.999`))
          return;
        logs.push({
          _id: log._id,
          itemType: "Bug",
          taskMongoId: bug._id,
          taskId: bug.bugId,
          taskTitle: bug.title,
          project: bug.projectId,
          sprint: bug.sprintId,
          estimatedHours: bug.taskId?.estimatedHours,
          author: log.author,
          hours: log.hours,
          note: log.note,
          workDate: date,
          createdAt: date,
          auditHistory: log.auditHistory || [],
        });
      }),
    );
    logs.sort(
      (a, b) =>
        new Date(b.workDate || b.createdAt) -
        new Date(a.workDate || a.createdAt),
    );
    const timed = logs.filter(
      (log) => log.startedAt && log.endedAt && log.author?._id,
    );
    timed.forEach((log) => {
      log.overlap = timed.some(
        (other) =>
          String(other._id) !== String(log._id) &&
          String(other.author?._id) === String(log.author?._id) &&
          new Date(other.startedAt) < new Date(log.endedAt) &&
          new Date(other.endedAt) > new Date(log.startedAt),
      );
    });
    res.json(logs);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /work-logs
router.post("/", authenticateToken, async (req, res) => {
  try {
    const { issueId, hours, description } = req.body;
    const parsedHours = Number(hours);
    if (
      !mongoose.isValidObjectId(issueId) ||
      !Number.isFinite(parsedHours) ||
      parsedHours < 0.5 ||
      parsedHours > 24
    ) {
      return res
        .status(400)
        .json({
          error:
            "Select an assigned task and enter between 0.5 and 24 working hours.",
        });
    }
    const isEmployee =
      String(req.user?.role || "").toLowerCase() === "employee";
    const task = isEmployee
      ? await Task.findOne(withAssigneeFilter(req.user.id, { _id: issueId }))
      : await Task.findById(issueId);
    if (!task)
      return res
        .status(isEmployee ? 403 : 404)
        .json({
          error: isEmployee
            ? "You can only log hours against your own assigned tasks."
            : "Issue not found",
        });
    if (isEmployee) {
      const sprint = await Sprint.findById(task.sprintId)
        .select("status")
        .lean();
      if (String(sprint?.status || "").toLowerCase() !== "active") {
        return res
          .status(409)
          .json({
            error: "You can only log hours against tasks in an active sprint.",
          });
      }
    } else {
      const sprint = await Sprint.findById(task.sprintId)
        .select("status")
        .lean();
      if (String(sprint?.status || "").toLowerCase() === "completed") {
        return res
          .status(409)
          .json({
            error: "Time logs cannot be added to completed sprint tasks.",
          });
      }
    }

    task.workLogs.push({
      author: req.user.id,
      hours: parsedHours,
      note: description,
    });
    await task.save();
    res.json(task);
  } catch (err) {
    if (err.code === "TASK_SPRINT_COMPLETED")
      return res.status(409).json({ error: err.message });
    res.status(500).json({ error: err.message });
  }
});

// PATCH /work-logs/:id
router.patch("/:id", authenticateToken, async (req, res) => {
  try {
    if (String(req.user?.role || "").toLowerCase() !== "admin")
      return res.status(403).json({ error: "Admin access required." });
    const { hours, description, workDate } = req.body;
    const tasks = await Task.find({ "workLogs._id": req.params.id });
    const task = tasks[0];
    if (!task) {
      const bug = await Bug.findOne({ "timeLogs._id": req.params.id });
      if (!bug) return res.status(404).json({ error: "Time log not found." });
      const log = bug.timeLogs.id(req.params.id);
      const updates = [];
      const previousValue = {
        hours: log.hours,
        description: log.note,
        workDate: log.workDate,
      };
      if (
        hours !== undefined &&
        Number.isFinite(Number(hours)) &&
        Number(hours) > 0 &&
        Number(hours) <= 24
      ) {
        updates.push(`hours ${log.hours} → ${Number(hours)}`);
        log.hours = Number(hours);
      }
      if (description !== undefined) {
        updates.push("description corrected");
        log.note = String(description).trim();
      }
      if (!updates.length)
        return res
          .status(400)
          .json({ error: "Provide a valid duration or description." });
      bug.history.push({
        action: "Time log corrected",
        performedBy: req.user.id,
        details: `${bug.bugId}: ${updates.join("; ")}`,
      });
      await bug.save();
      await logAudit(
        req.user.id,
        req.user.name || "Admin",
        "TIME_LOG_CORRECTED",
        "Time Logs",
        `${bug.bugId}: ${updates.join("; ")}`,
        {
          affectedType: "BugTimeLog",
          affectedId: log._id,
          previousValue,
          newValue: {
            hours: log.hours,
            description: log.note,
            workDate: log.workDate,
          },
          metadata: { bugId: bug._id },
        },
      );
      return res.json({ ok: true, log });
    }
    const log = task.workLogs.id(req.params.id);
    const previousValue = {
      hours: log.hours,
      description: log.note || log.description,
      workDate: log.workDate,
    };
    const updates = [];
    if (
      hours !== undefined &&
      Number.isFinite(Number(hours)) &&
      Number(hours) > 0 &&
      Number(hours) <= 24
    ) {
      updates.push(`hours ${log.hours} → ${Number(hours)}`);
      log.hours = Number(hours);
    }
    if (description !== undefined) {
      updates.push("description corrected");
      log.note = String(description).trim();
      log.description = log.note;
    }
    if (workDate !== undefined && !Number.isNaN(new Date(workDate).getTime())) {
      updates.push("work date corrected");
      log.workDate = new Date(workDate);
    }
    if (!updates.length)
      return res
        .status(400)
        .json({
          error: "Provide a valid duration, description, or work date.",
        });
    log.auditHistory.push({
      action: "corrected",
      performedBy: req.user.id,
      details: updates.join("; "),
    });
    await task.save();
    await logAudit(
      req.user.id,
      req.user.name || "Admin",
      "TIME_LOG_CORRECTED",
      "Time Logs",
      `${task.taskId}: ${updates.join("; ")}`,
      {
        affectedType: "TaskTimeLog",
        affectedId: log._id,
        previousValue,
        newValue: {
          hours: log.hours,
          description: log.note || log.description,
          workDate: log.workDate,
        },
        metadata: { taskId: task._id },
      },
    );
    res.json({ ok: true, log });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// DELETE /work-logs/:id
router.delete("/:id", authenticateToken, async (req, res) => {
  res.status(405).json({ error: "Time logs are read-only." });
});

module.exports = router;
