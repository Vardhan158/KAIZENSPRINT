const Sprint = require("../models/Sprint");
const Project = require("../models/Project");
const User = require("../models/User");
const Task = require("../models/Task");
const Issue = require("../src/database/models/Issue");
const DailyStandup = require("../src/database/models/DailyStandup");
const { getSprintMetrics } = require("../services/sprintMetricsService");
const { sendNotification, logAudit } = require("../utils/notifier");
const {
  queueAssignmentEmail,
} = require("../services/EmailNotificationService");
const SprintService = require("../src/modules/sprints/sprint.service");

const parseDate = (value) => {
  if (!value) return null;
  const raw = String(value).trim();
  const match = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (match)
    return new Date(
      Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])),
    );
  const dmy = raw.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (dmy)
    return new Date(
      Date.UTC(Number(dmy[3]), Number(dmy[2]) - 1, Number(dmy[1])),
    );
  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime())
    ? null
    : new Date(
        Date.UTC(
          parsed.getUTCFullYear(),
          parsed.getUTCMonth(),
          parsed.getUTCDate(),
        ),
      );
};

const isActiveEmployee = (user) =>
  user &&
  ["employee", "admin"].includes(String(user.role || "").toLowerCase()) &&
  !user.deletedAt &&
  String(user.accountStatus || "active").toLowerCase() === "active" &&
  String(user.status || "active").toLowerCase() === "active";

const sprintNameKey = (value) =>
  String(value || "")
    .normalize("NFKC")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();
const DUPLICATE_SPRINT_MESSAGE = "A sprint with this name already exists.";

async function sprintNameExists(name, excludeId) {
  const existing = await Sprint.find({
    ...(excludeId ? { _id: { $ne: excludeId } } : {}),
  })
    .select("name")
    .lean();
  const key = sprintNameKey(name);
  return existing.some((sprint) => sprintNameKey(sprint.name) === key);
}

async function ensureSprintNameIndex() {
  await Sprint.collection.createIndex(
    { sprintNameKey: 1 },
    {
      unique: true,
      name: "uniq_sprint_name_key",
      partialFilterExpression: { sprintNameKey: { $type: "string" } },
    },
  );
}

async function generateSprintId() {
  const year = new Date().getFullYear();
  const regex = new RegExp(`^SPRINT-${year}-\\d+$`);
  const existingCount = await Sprint.countDocuments({ sprintId: regex });

  let seq = existingCount + 1;
  let candidateId = `SPRINT-${year}-${String(seq).padStart(3, "0")}`;

  let attempt = 0;
  while ((await Sprint.exists({ sprintId: candidateId })) && attempt < 20) {
    attempt++;
    seq++;
    candidateId = `SPRINT-${year}-${String(seq).padStart(3, "0")}`;
  }
  return candidateId;
}

const getSprints = async (req, res) => {
  try {
    const isAdmin = String(req.user?.role || "").toLowerCase() === "admin";
    const sprints = await Sprint.find(isAdmin ? {} : { members: req.user.id })
      .populate("members", "name email avatar designation")
      .populate("managerId", "name email avatar designation")
      .lean();

    res.json(sprints);
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
};

const getSprintMetricsController = async (req, res) => {
  try {
    const sprint = await Sprint.findById(req.params.id).select("members");
    if (!sprint) return res.status(404).json({ error: "Sprint not found." });
    const isAdmin = String(req.user?.role || "").toLowerCase() === "admin";
    const isAssigned = (sprint.members || []).some(
      (member) => String(member) === String(req.user?.id),
    );
    if (!isAdmin && !isAssigned)
      return res
        .status(403)
        .json({ error: "Access denied. You are not assigned to this sprint." });
    const metrics = await getSprintMetrics(req.params.id);
    if (!metrics) return res.status(404).json({ error: "Sprint not found." });
    return res.json(metrics);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};

const createSprint = async (req, res) => {
  try {
    if (req.user.role !== "admin")
      return res.status(403).json({ error: "Admin access required" });
    const {
      name,
      goal,
      startDate,
      endDate,
      durationWeeks,
      members,
      capacityHours,
      plannedStoryPoints,
      description,
      projectId,
      managerId,
      taskIds,
    } = req.body;

    if (
      !String(name || "").trim() ||
      !String(goal || "").trim() ||
      !startDate ||
      !endDate
    ) {
      return res
        .status(400)
        .json({
          error: "Sprint name, goal, start date and end date are required.",
        });
    }
    const start = parseDate(startDate);
    const end = parseDate(endDate);
    if (!start || !end || end <= start)
      return res
        .status(400)
        .json({
          error: "Sprint dates are invalid; end date must be after start date.",
        });

    await ensureSprintNameIndex();
    if (await sprintNameExists(name))
      return res.status(409).json({ error: DUPLICATE_SPRINT_MESSAGE });

    const requestedIds = [
      ...new Set(
        (Array.isArray(members) ? members : [])
          .map((id) => String(id?._id || id))
          .filter(Boolean),
      ),
    ];
    const recipients = await User.find({ _id: { $in: requestedIds } }).select(
      "_id role accountStatus status deletedAt",
    );
    const activeIds = new Set(
      recipients.filter(isActiveEmployee).map((user) => String(user._id)),
    );
    if (requestedIds.some((id) => !activeIds.has(id))) {
      return res
        .status(400)
        .json({ error: "Sprint members must be active employees." });
    }

    const targetProjectIds = [
      ...new Set(
        (Array.isArray(req.body.projectIds) && req.body.projectIds.length
          ? req.body.projectIds
          : req.body.projectId
            ? [req.body.projectId]
            : []
        ).map(String).filter(Boolean)
      ),
    ];

    let projectsList = [];
    let plannedTasks = [];
    if (targetProjectIds.length) {
      projectsList = await Project.find({ _id: { $in: targetProjectIds } }).select(
        "_id sprintIds members lead startDate endDate",
      );
      if (projectsList.length === 0)
        return res
          .status(404)
          .json({ error: "Selected project(s) were not found." });
      const projectMemberIds = new Set(
        projectsList.flatMap((p) => [
          ...(p.members || []).map(String),
          ...(p.lead ? [String(p.lead)] : []),
        ])
      );
      if (requestedIds.some((id) => !projectMemberIds.has(id)))
        return res
          .status(400)
          .json({
            error: "Sprint members must belong to the selected project team(s).",
          });
      const requestedTaskIds = [
        ...new Set((Array.isArray(taskIds) ? taskIds : []).map(String)),
      ];
      if (requestedTaskIds.length) {
        plannedTasks = await Task.find({
          _id: { $in: requestedTaskIds },
          projectId: { $in: targetProjectIds },
          sprintId: null,
        });
        if (plannedTasks.length !== requestedTaskIds.length)
          return res
            .status(400)
            .json({
              error:
                "Planned work must be unscheduled backlog items from the selected project(s).",
            });
        if (
          plannedTasks.some((task) =>
            ((task.assigneeIds || []).length
              ? task.assigneeIds
              : task.assigneeId
                ? [task.assigneeId]
                : []
            ).some((id) => !requestedIds.includes(String(id))),
          )
        )
          return res
            .status(400)
            .json({
              error:
                "Add each planned task assignee to the sprint team before planning.",
            });
      }
    } else if (Array.isArray(taskIds) && taskIds.length) {
      return res
        .status(400)
        .json({ error: "Select a project before adding planned work." });
    }
    let sprintManagerId = null;
    if (!managerId)
      return res.status(400).json({ error: "Select a sprint manager." });
    if (managerId) {
      const manager = await User.findById(managerId).select(
        "_id role accountStatus status deletedAt",
      );
      if (!isActiveEmployee(manager))
        return res
          .status(400)
          .json({ error: "Sprint manager must be an active employee." });
      if (!requestedIds.includes(String(manager._id)))
        return res
          .status(400)
          .json({ error: "Sprint manager must be a sprint member." });
      sprintManagerId = manager._id;
    }

    const sprintId = await generateSprintId();
    const primaryProjectId = targetProjectIds[0] || null;

    const newSprint = {
      sprintId,
      name: String(name).trim(),
      goal,
      startDate,
      endDate,
      durationWeeks: durationWeeks || 2,
      members: requestedIds,
      managerId: sprintManagerId,
      ...(primaryProjectId
        ? { projectId: primaryProjectId, projectIds: targetProjectIds }
        : {}),
      capacityHours:
        capacityHours === undefined || capacityHours === null
          ? null
          : Number(capacityHours),
      plannedStoryPoints: Number(plannedStoryPoints) || 0,
      description: description || "",
      status: "planned",
    };

    const created = await Sprint.create(newSprint);
    if (targetProjectIds.length) {
      await Project.updateMany(
        { _id: { $in: targetProjectIds } },
        { $addToSet: { sprintIds: created._id } }
      );
      if (plannedTasks.length) {
        await Task.updateMany(
          {
            _id: { $in: plannedTasks.map((task) => task._id) },
            sprintId: null,
          },
          { $set: { sprintId: created._id } },
        );
      }
    }
    const populated = await Sprint.findById(created._id).populate(
      "members",
      "name email avatar designation",
    );
    if (populated.members && populated.members.length > 0) {
      await queueAssignmentEmail({
        eventType: "sprint_assigned",
        sourceType: "sprint",
        sourceId: created._id,
        recipientIds: created.members,
        actorId: req.user.id,
        eventVersion: created.emailNotificationVersion,
      });
    }

    await logAudit(
      req.user.id,
      req.user.name || "Admin",
      "SPRINT_PLANNED",
      "Sprints",
      `Planned new sprint: ${sprintId} ("${name}")`,
      {
        affectedType: "Sprint",
        affectedId: created._id,
        newValue: {
          sprintId,
          name: created.name,
          goal: created.goal,
          startDate: created.startDate,
          endDate: created.endDate,
          status: created.status,
        },
      },
    );

    if (req.io) {
      req.io.emit("sprint_created", populated);
    }
    res.json(populated);
  } catch (err) {
    if (err?.code === 11000 && err?.keyPattern?.sprintNameKey)
      return res.status(409).json({ error: DUPLICATE_SPRINT_MESSAGE });
    res.status(err.status || 500).json({ error: err.message });
  }
};

const updateSprint = async (req, res) => {
  try {
    if (String(req.user?.role || "").toLowerCase() !== "admin")
      return res.status(403).json({ error: "Admin access required" });
    const sprint = await Sprint.findById(req.params.id);
    if (!sprint) return res.status(404).json({ error: "Sprint not found." });
    const isReviewOnly = req.body.review !== undefined || req.body.reviewNotes !== undefined;
    if (
      !isReviewOnly &&
      !["planned", "planning"].includes(
        String(sprint.status || "").toLowerCase(),
      )
    )
      return res
        .status(400)
        .json({ error: "Only planned sprints can be edited." });
    if (isReviewOnly && req.body.review !== undefined) {
      sprint.reviewNotes = String(req.body.review.notes || req.body.review || '').trim();
      if (req.body.review.outcomes) sprint.reviewOutcomes = String(req.body.review.outcomes).trim();
      await sprint.save();
      return res.json(sprint);
    }
    const {
      name,
      goal,
      startDate,
      endDate,
      members,
      managerId,
      taskIds,
      description,
    } = req.body;
    if (!String(name || "").trim() || !String(goal || "").trim())
      return res
        .status(400)
        .json({ error: "Sprint name and goal are required." });
    const start = parseDate(startDate);
    const end = parseDate(endDate);
    if (!start || !end || end <= start)
      return res
        .status(400)
        .json({
          error: "Sprint dates are invalid; end date must be after start date.",
        });
    if (await sprintNameExists(name, sprint._id))
      return res.status(409).json({ error: DUPLICATE_SPRINT_MESSAGE });
    await ensureSprintNameIndex();

    const memberIds = Array.isArray(members)
      ? [...new Set(members.map((id) => String(id?._id || id)))]
      : sprint.members.map(String);
    const activeMembers = await User.find({ _id: { $in: memberIds } }).select(
      "_id role accountStatus status deletedAt",
    );
    if (
      activeMembers.length !== memberIds.length ||
      activeMembers.some((member) => !isActiveEmployee(member))
    )
      return res
        .status(400)
        .json({ error: "Sprint members must be active employees." });
    const nextManagerId =
      managerId === undefined ? sprint.managerId : managerId || null;
    if (!nextManagerId)
      return res.status(400).json({ error: "Select a sprint manager." });
    if (nextManagerId && !memberIds.includes(String(nextManagerId)))
      return res
        .status(400)
        .json({ error: "Sprint manager must be a sprint member." });
    const linkedProjectIds = new Set([
      ...(sprint.projectIds || []).map(String),
      ...(sprint.projectId ? [String(sprint.projectId)] : []),
    ]);
    const currentTasks = await Task.find({ sprintId: sprint._id })
      .select("_id projectId")
      .lean();
    const requestedTaskIds = Array.isArray(taskIds)
      ? [...new Set(taskIds.map(String))]
      : currentTasks.map((task) => String(task._id));
    const nextTasks = requestedTaskIds.length
      ? await Task.find({ _id: { $in: requestedTaskIds } })
          .select("_id projectId sprintId assigneeIds assigneeId")
          .lean()
      : [];
    if (nextTasks.length !== requestedTaskIds.length)
      return res
        .status(400)
        .json({ error: "One or more planned work items were not found." });
    if (nextTasks.some((task) => !linkedProjectIds.has(String(task.projectId))))
      return res
        .status(400)
        .json({
          error:
            "Planned work must belong to a project associated with this sprint.",
        });
    if (
      nextTasks.some(
        (task) => task.sprintId && String(task.sprintId) !== String(sprint._id),
      )
    )
      return res
        .status(409)
        .json({
          error: "A planned work item is already assigned to another sprint.",
        });
    if (
      nextTasks.some((task) =>
        (task.assigneeIds || (task.assigneeId ? [task.assigneeId] : [])).some(
          (id) => !memberIds.includes(String(id)),
        ),
      )
    )
      return res
        .status(400)
        .json({
          error:
            "Add each planned task assignee to the sprint team before planning.",
        });

    const updated = await Sprint.findByIdAndUpdate(
      sprint._id,
      {
        name: String(name).trim(),
        sprintNameKey: sprintNameKey(name),
        goal: String(goal).trim(),
        startDate,
        endDate,
        ...(Array.isArray(members) ? { members: memberIds } : {}),
        managerId: nextManagerId,
        ...(description !== undefined ? { description } : {}),
      },
      { new: true, runValidators: true },
    )
      .populate("members", "name email avatar designation")
      .populate("managerId", "name email avatar designation");
    const nextTaskSet = new Set(requestedTaskIds);
    const removedIds = currentTasks
      .map((task) => String(task._id))
      .filter((id) => !nextTaskSet.has(id));
    if (removedIds.length)
      await Task.updateMany(
        { _id: { $in: removedIds }, sprintId: sprint._id },
        { $set: { sprintId: null } },
      );
    const newIds = nextTasks
      .filter((task) => String(task.sprintId || "") !== String(sprint._id))
      .map((task) => task._id);
    if (newIds.length)
      await Task.updateMany(
        { _id: { $in: newIds }, sprintId: null },
        { $set: { sprintId: sprint._id } },
      );
    if (req.io) req.io.emit("sprint_updated", updated);
    return res.json(updated);
  } catch (err) {
    if (err?.code === 11000 && err?.keyPattern?.sprintNameKey)
      return res.status(409).json({ error: DUPLICATE_SPRINT_MESSAGE });
    return res.status(err.status || 500).json({ error: err.message });
  }
};

const deleteSprint = async (req, res) => {
  try {
    if (String(req.user?.role || "").toLowerCase() !== "admin")
      return res.status(403).json({ error: "Admin access required" });
    const sprint = await Sprint.findById(req.params.id);
    if (!sprint) return res.status(404).json({ error: "Sprint not found." });
    if (
      !["planned", "planning"].includes(
        String(sprint.status || "").toLowerCase(),
      )
    )
      return res
        .status(400)
        .json({ error: "Only planned sprints can be deleted." });
    const [taskCount, issueCount, standupCount] = await Promise.all([
      Task.countDocuments({ sprintId: sprint._id }),
      Issue.countDocuments({ sprintId: sprint._id }),
      DailyStandup.countDocuments({ sprintId: sprint._id }),
    ]);
    if (taskCount || issueCount || standupCount)
      return res
        .status(409)
        .json({
          error:
            "This sprint has linked tasks, issues or standup history and cannot be deleted.",
        });
    await Sprint.deleteOne({ _id: sprint._id });
    if (req.io) req.io.emit("sprint_deleted", { _id: String(sprint._id) });
    return res.json({ success: true, _id: String(sprint._id) });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};

const updateSprintStatus = async (req, res) => {
  try {
    if (String(req.user?.role || "").toLowerCase() !== "admin")
      return res.status(403).json({ error: "Admin access required" });
    const updated = await SprintService.updateSprintStatus(
      req.params.id,
      req.body.status,
      req.user,
      req.io,
      req.body.carryoverSprintId,
      req.body.review || {},
    );
    if (req.io) req.io.emit("sprint_status_updated", updated);
    return res.json(updated);
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

const saveRetrospective = async (req, res) => {
  try {
    const updated = await SprintService.saveRetrospective(
      req.params.id,
      req.body,
      req.user.id,
    );
    if (req.io) req.io.emit("sprint_retrospective_updated", updated);
    return res.json(updated);
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

const addRetrospectiveActionItem = async (req, res) => {
  try {
    const updated = await SprintService.addActionItem(
      req.params.id,
      req.body,
      req.user.id,
    );
    if (req.io) req.io.emit("sprint_retrospective_updated", updated);
    return res.json(updated);
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

const updateRetrospectiveActionItem = async (req, res) => {
  try {
    const updated = await SprintService.updateActionItem(
      req.params.id,
      req.params.actionItemId,
      req.body,
      req.user.id,
    );
    if (req.io) req.io.emit("sprint_retrospective_updated", updated);
    return res.json(updated);
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

const addTeamFeedback = async (req, res) => {
  try {
    const updated = await SprintService.addTeamFeedback(
      req.params.id,
      req.body,
      req.user.id,
    );
    if (req.io) req.io.emit("sprint_retrospective_updated", updated);
    return res.json(updated);
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

module.exports = {
  getSprints,
  getSprintMetricsController,
  createSprint,
  updateSprint,
  deleteSprint,
  updateSprintStatus,
  saveRetrospective,
  addRetrospectiveActionItem,
  updateRetrospectiveActionItem,
  addTeamFeedback,
};
