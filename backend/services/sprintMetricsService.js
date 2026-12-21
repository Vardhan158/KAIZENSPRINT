const mongoose = require("mongoose");
const Sprint = require("../models/Sprint");
const Task = require("../models/Task");
const User = require("../models/User");
const Setting = require("../models/Setting");
const {
  getLeafWorkItems,
  sumEstimatedHours,
} = require("../utils/workItemEffort");

const toDateOnly = (value) => {
  if (!value) return null;
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return new Date(
      Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate()),
    );
  }
  const raw = String(value).trim();
  const iso = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) {
    const [year, month, day] = iso.slice(1).map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));
    return date.getUTCFullYear() === year &&
      date.getUTCMonth() === month - 1 &&
      date.getUTCDate() === day
      ? date
      : null;
  }
  const dmy = raw.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (dmy) {
    const [day, month, year] = dmy.slice(1).map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));
    return date.getUTCFullYear() === year &&
      date.getUTCMonth() === month - 1 &&
      date.getUTCDate() === day
      ? date
      : null;
  }
  return null;
};

const configuredWorkingDaysInRange = (startValue, endValue, configuredDays) => {
  const start = toDateOnly(startValue);
  const end = toDateOnly(endValue);
  if (!start || !end || end < start) return null;
  const activeDays = new Set(configuredDays);
  const weekdayNames = [
    "sunday",
    "monday",
    "tuesday",
    "wednesday",
    "thursday",
    "friday",
    "saturday",
  ];
  let count = 0;
  for (let date = start; date <= end; date.setUTCDate(date.getUTCDate() + 1)) {
    if (activeDays.has(weekdayNames[date.getUTCDay()])) count += 1;
  }
  return count;
};

async function getSprintMetrics(sprintId, options = {}) {
  if (!mongoose.isValidObjectId(sprintId)) return null;
  const sprint =
    options.sprint ||
    (await Sprint.findById(sprintId)
      .select("members startDate endDate status closureSnapshot")
      .session(options.session || null));
  if (!sprint) return null;
  const snapshot = sprint.closureSnapshot;
  if (String(sprint.status || "").toLowerCase() === "completed") {
    if (!snapshot) {
      const historicalTasks = options.tasks
        ? options.tasks
        : await Task.find({ sprintId: sprint._id })
            .select(
              "taskId title description type parentTaskId status priority storyPoints estimatedHours assigneeId dueDate",
            )
            .session(options.session || null)
            .lean();
      const completedTasks = historicalTasks.filter((task) =>
        ["done", "completed"].includes(String(task.status || "").toLowerCase()),
      );
      const leafTasks = getLeafWorkItems(historicalTasks);
      const plannedStoryPoints = leafTasks.reduce(
        (sum, task) => sum + (Number(task.storyPoints) || 0),
        0,
      );
      const completedIds = new Set(
        completedTasks.map((task) => String(task._id)),
      );
      const completedPoints = leafTasks
        .filter((task) => completedIds.has(String(task._id)))
        .reduce((sum, task) => sum + (Number(task.storyPoints) || 0), 0);
      const allocatedHours = sumEstimatedHours(historicalTasks);
      return {
        sprintId: String(sprint._id),
        memberCount: new Set(
          (sprint.members || []).map((member) => String(member?._id || member)),
        ).size,
        historicalSnapshotAvailable: false,
        historicalTaskDataAvailable: historicalTasks.length > 0,
        historicalDataSource: historicalTasks.length ? "task_records" : null,
        capacityHours: null,
        allocatedHours,
        plannedStoryPoints,
        taskCount: historicalTasks.length,
        completedTaskCount: completedTasks.length,
        completedPoints,
        completionPercentage: historicalTasks.length
          ? Math.round((completedTasks.length / historicalTasks.length) * 100)
          : 0,
        capacityUtilization: null,
        capacityConfigurationWarning: historicalTasks.length
          ? "Historical task values were recovered from MongoDB task records. Original sprint capacity and carryover details were not stored."
          : "Historical closure data and task records are unavailable for this completed sprint.",
      };
    }
    const capacity = snapshot.sprintCapacityHours;
    const allocatedHours = Number(snapshot.originalAllocatedHours) || 0;
    return {
      sprintId: String(sprint._id),
      memberCount: new Set(
        (sprint.members || []).map((member) => String(member?._id || member)),
      ).size,
      historicalSnapshotAvailable: true,
      capacityHours:
        capacity === null || capacity === undefined ? null : Number(capacity),
      allocatedHours,
      capacityPercentage:
        capacity > 0 ? Math.round((allocatedHours / capacity) * 100) : 0,
      capacityUtilization:
        capacity === null || capacity === undefined
          ? null
          : capacity > 0
            ? Number(((allocatedHours / capacity) * 100).toFixed(2))
            : null,
      isExceeded:
        capacity !== null &&
        capacity !== undefined &&
        allocatedHours > Number(capacity),
      plannedStoryPoints: Number(snapshot.plannedStoryPoints) || 0,
      taskCount: Number(snapshot.committedTaskCount) || 0,
      completedTaskCount: Number(snapshot.completedTaskCount) || 0,
      carriedOverTaskCount: Number(snapshot.carriedOverTaskCount) || 0,
      completedPoints: Number(snapshot.completedStoryPoints) || 0,
      completionPercentage: Number(snapshot.completionPercentage) || 0,
      committedTasks: snapshot.committedTasks || [],
      completedTasks: snapshot.completedTasks || [],
      carriedOverTasks: snapshot.carriedOverTasks || [],
      closedAt: snapshot.closedAt,
      carryoverDestination: snapshot.carryoverDestination || null,
      capacityConfigurationWarning:
        capacity === null || capacity === undefined
          ? snapshot.capacityConfigurationWarning ||
            "Sprint capacity was not configured when this sprint closed."
          : "",
    };
  }

  const session = options.session || null;
  const settingsQuery = Setting.findOne().lean();
  const tasksQuery = options.tasks
    ? Promise.resolve(options.tasks)
    : Task.find({ sprintId: sprint._id })
        .select(
          "parentTaskId type storyPoints estimatedHours status assigneeIds assigneeId",
        )
        .session(session)
        .lean();
  if (session) settingsQuery.session(session);
  const [settings, tasks] = await Promise.all([settingsQuery, tasksQuery]);
  const configuredDays = Array.isArray(settings?.workingDays?.workDays)
    ? [
        ...new Set(
          settings.workingDays.workDays
            .map((day) => String(day).trim().toLowerCase())
            .filter(Boolean),
        ),
      ]
    : [];
  const hoursPerDay = Number(settings?.workingDays?.standardHoursPerDay);
  const configuredHoursPerDay =
    Number.isFinite(hoursPerDay) && hoursPerDay > 0 ? hoursPerDay : null;
  const workingDays = configuredWorkingDaysInRange(
    sprint.startDate,
    sprint.endDate,
    configuredDays,
  );
  const configurationWarnings = [];
  if (!settings || configuredDays.length === 0)
    configurationWarnings.push(
      "Organization working days are not configured. Update Administration Settings to calculate sprint capacity.",
    );
  if (configuredHoursPerDay === null)
    configurationWarnings.push(
      "Organization working hours are not configured. Update Administration Settings to calculate sprint capacity.",
    );
  if (workingDays === null)
    configurationWarnings.push(
      "Sprint dates are not valid, so capacity cannot be calculated.",
    );
  const memberCount = new Set(
    (sprint.members || []).map((member) => String(member?._id || member)),
  ).size;
  let memberCapacity = [];
  let existingAllocations = new Map();
  if (!configurationWarnings.length) {
    const memberIds = (sprint.members || [])
      .map((member) => member?._id || member)
      .filter(Boolean);
    const members = await User.find({ _id: { $in: memberIds } })
      .select("name workingHoursPerDay availabilityPercentage")
      .session(session)
      .lean();
    const overlappingSprints = await Sprint.find({
      _id: { $ne: sprint._id },
      status: { $in: ["planned", "planning", "active"] },
      startDate: { $lte: sprint.endDate },
      endDate: { $gte: sprint.startDate },
    })
      .select("_id name")
      .session(session)
      .lean();
    const otherTasks = overlappingSprints.length
      ? await Task.find({
          sprintId: { $in: overlappingSprints.map((item) => item._id) },
        })
          .select(
            "assigneeIds assigneeId estimatedHours sprintId parentTaskId type status",
          )
          .session(session)
          .lean()
      : [];
    const leafOtherTasks = getLeafWorkItems(otherTasks).filter(
      (task) => String(task.status || "").toLowerCase() !== "done",
    );
    for (const task of leafOtherTasks) {
      const assignees = (task.assigneeIds || []).length
        ? task.assigneeIds
        : task.assigneeId
          ? [task.assigneeId]
          : [];
      for (const memberId of assignees)
        existingAllocations.set(
          String(memberId),
          (existingAllocations.get(String(memberId)) || 0) +
            (Number(task.estimatedHours) || 0) / Math.max(assignees.length, 1),
        );
    }
    memberCapacity = members.map((member) => {
      const dailyHours =
        Number(member.workingHoursPerDay) > 0
          ? Number(member.workingHoursPerDay)
          : configuredHoursPerDay;
      const availability = Number.isFinite(
        Number(member.availabilityPercentage),
      )
        ? Number(member.availabilityPercentage)
        : 100;
      const capacityHours =
        (workingDays * dailyHours * Math.max(0, Math.min(100, availability))) /
        100;
      const plannedHours = getLeafWorkItems(tasks).reduce((sum, task) => {
        const assignees = (task.assigneeIds || []).length
          ? task.assigneeIds
          : task.assigneeId
            ? [task.assigneeId]
            : [];
        return assignees.some(
          (id) => String(id?._id || id) === String(member._id),
        )
          ? sum +
              (Number(task.estimatedHours) || 0) / Math.max(assignees.length, 1)
          : sum;
      }, 0);
      const existingHours = existingAllocations.get(String(member._id)) || 0;
      return {
        memberId: String(member._id),
        name: member.name,
        capacityHours,
        plannedHours,
        existingHours,
        totalAllocatedHours: plannedHours + existingHours,
        isOverallocated: plannedHours + existingHours > capacityHours,
      };
    });
  }
  const capacityHours = configurationWarnings.length
    ? null
    : memberCapacity.reduce((sum, member) => sum + member.capacityHours, 0);
  const leafTasks = getLeafWorkItems(tasks);
  const allocatedHours = sumEstimatedHours(tasks);
  const plannedStoryPoints = leafTasks.reduce(
    (total, task) => total + (Number(task.storyPoints) || 0),
    0,
  );
  const completedPoints = leafTasks
    .filter((task) => String(task.status || "").toLowerCase() === "done")
    .reduce((total, task) => total + (Number(task.storyPoints) || 0), 0);
  const capacityPercentage =
    capacityHours > 0 ? Math.round((allocatedHours / capacityHours) * 100) : 0;
  const capacityUtilization =
    capacityHours === null
      ? null
      : capacityHours > 0
        ? Number(((allocatedHours / capacityHours) * 100).toFixed(2))
        : allocatedHours > 0
          ? null
          : 0;
  const completionPercentage =
    plannedStoryPoints > 0
      ? Math.round((completedPoints / plannedStoryPoints) * 100)
      : 0;

  return {
    sprintId: String(sprint._id),
    memberCount,
    workingDays,
    hoursPerDay: configuredHoursPerDay,
    capacityHours,
    capacityConfigurationWarning: configurationWarnings.join(" "),
    memberCapacity,
    overallocationWarnings: memberCapacity.filter(
      (member) => member.isOverallocated,
    ),
    existingAllocatedHours: memberCapacity.reduce(
      (sum, member) => sum + member.existingHours,
      0,
    ),
    allocatedHours,
    capacityPercentage,
    capacityUtilization,
    isExceeded: capacityHours !== null && allocatedHours > capacityHours,
    plannedStoryPoints,
    taskCount: tasks.length,
    completedPoints,
    completionPercentage,
  };
}

module.exports = { getSprintMetrics };
