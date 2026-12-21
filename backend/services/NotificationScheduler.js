const Task = require("../models/Task");
const Project = require("../models/Project");
const Sprint = require("../models/Sprint");
const User = require("../models/User");
const Setting = require("../models/Setting");
const Leave = require("../models/Leave");
const { sendNotification } = require("../utils/notifier");

const dateKey = (date) => date.toISOString().slice(0, 10);
const idsOf = (task) => [
  ...new Set(
    [...(task.assigneeIds || []), task.assigneeId]
      .filter(Boolean)
      .map((value) => String(value._id || value)),
  ),
];
const isOpen = (status) =>
  !["done", "archived"].includes(String(status || "").toLowerCase());

async function sweepNotifications(io) {
  const now = new Date();
  const today = dateKey(now);
  const tomorrowDate = new Date(now);
  tomorrowDate.setDate(tomorrowDate.getDate() + 1);
  const tomorrow = dateKey(tomorrowDate);
  const [tasks, sprints, admins, projects, users, settings, leaves] =
    await Promise.all([
      Task.find({ status: { $nin: ["done", "archived"] } })
        .select(
          "taskId title dueDate isBlocked blockReason projectId assigneeIds assigneeId reviewerId estimatedHours sprintId emailNotificationVersion",
        )
        .lean(),
      Sprint.find({ status: /^active$/i })
        .select("_id name sprintId endDate members managerId")
        .lean(),
      User.find({
        role: { $in: ["admin", "ADMIN"] },
        accountStatus: { $nin: ["Inactive", "Archived"] },
        deletedAt: null,
      })
        .select("_id")
        .lean(),
      Project.find({
        status: { $nin: ["Completed", "Archived", "Cancelled", "On Hold"] },
      })
        .select("_id name lead members")
        .lean(),
      User.find({
        role: { $in: ["employee", "EMPLOYEE"] },
        accountStatus: { $nin: ["Archived", "ARCHIVED"] },
        deletedAt: null,
      })
        .select(
          "_id name department workingHoursPerDay availabilityPercentage accountStatus",
        )
        .lean(),
      Setting.findOne().lean(),
      Leave.find({ status: "approved" }).lean(),
    ]);
  const projectMap = new Map(
    projects.map((project) => [String(project._id), project]),
  );
  const usersById = new Map(users.map((user) => [String(user._id), user]));
  for (const task of tasks) {
    const assignees = idsOf(task);
    const due = String(task.dueDate || "").slice(0, 10);
    const project = projectMap.get(String(task.projectId));
    if (due && (due === today || due === tomorrow))
      for (const userId of assignees)
        await sendNotification(
          userId,
          "Task deadline approaching",
          `${task.taskId}: “${task.title}” is due ${due === today ? "today" : "tomorrow"}.`,
          "deadline_approaching",
          io,
          {
            relatedType: "task",
            relatedId: task._id,
            href: `/admin/tasks/${task._id}`,
            dedupeKey: `deadline:${task._id}:${due}`,
          },
        );
    if (due && due < today) {
      for (const recipient of [
        ...admins.map((admin) => admin._id),
        ...assignees,
      ])
        await sendNotification(
          recipient,
          "Task overdue",
          `${task.taskId}: “${task.title}” is overdue since ${due}.`,
          "task_overdue",
          io,
          {
            relatedType: "task",
            relatedId: task._id,
            href:
              String(recipient) ===
              String(usersById.get(String(recipient))?._id)
                ? `/employee/tasks/${task._id}`
                : `/admin/tasks/${task._id}`,
            dedupeKey: `overdue:${task._id}:${due}`,
          },
        );
    }
    if (task.isBlocked && project?.lead)
      await sendNotification(
        project.lead,
        "Task blocked",
        `${task.taskId}: “${task.title}” is blocked${task.blockReason ? `: ${task.blockReason}` : "."}`,
        "blocker_reported",
        io,
        {
          relatedType: "task",
          relatedId: task._id,
          href: `/admin/tasks/${task._id}`,
          dedupeKey: `blocked:${task._id}:${task.emailNotificationVersion || 0}`,
        },
      );
  }
  const sprintDates = [...admins.map((admin) => admin._id)];
  for (const sprint of sprints)
    if (
      String(sprint.endDate || "").slice(0, 10) === today ||
      String(sprint.endDate || "").slice(0, 10) === tomorrow
    ) {
      const recipients = [
        ...new Set([
          ...sprintDates.map(String),
          ...(sprint.members || []).map((value) => String(value._id || value)),
          ...(sprint.managerId ? [String(sprint.managerId)] : []),
        ]),
      ];
      for (const userId of recipients)
        await sendNotification(
          userId,
          "Sprint deadline approaching",
          `${sprint.name} ends ${String(sprint.endDate).slice(0, 10)}.`,
          "sprint_deadline",
          io,
          {
            relatedType: "sprint",
            relatedId: sprint._id,
            href: `/admin/sprints/${sprint._id}`,
            dedupeKey: `sprint-deadline:${sprint._id}:${String(sprint.endDate).slice(0, 10)}`,
          },
        );
    }
  const workingDays = Array.isArray(settings?.workingDays?.workDays)
    ? settings.workingDays.workDays
    : [];
  const weekStart = new Date(now);
  weekStart.setHours(0, 0, 0, 0);
  weekStart.setDate(weekStart.getDate() - ((weekStart.getDay() + 6) % 7));
  let workingDayCount = 0;
  for (let offset = 0; offset < 7; offset += 1) {
    const date = new Date(weekStart);
    date.setDate(date.getDate() + offset);
    if (
      workingDays.includes(
        new Intl.DateTimeFormat("en-US", { weekday: "long" }).format(date),
      )
    )
      workingDayCount += 1;
  }
  const activeProjectIds = new Set(
    projects.map((project) => String(project._id)),
  );
  const allocatedByEmployee = new Map();
  for (const task of tasks)
    if (
      activeProjectIds.has(String(task.projectId)) &&
      task.estimatedHours != null
    )
      for (const userId of idsOf(task))
        allocatedByEmployee.set(
          userId,
          (allocatedByEmployee.get(userId) || 0) +
            Number(task.estimatedHours || 0),
        );
  const adminsRecipients = admins.map((admin) => admin._id);
  for (const user of users) {
    const capacity =
      (Number(user.workingHoursPerDay) ||
        Number(settings?.workingDays?.standardHoursPerDay) ||
        0) *
      workingDayCount *
      (String(user.accountStatus).toLowerCase() === "inactive"
        ? 0
        : Number(user.availabilityPercentage ?? 100) / 100);
    const leaveDays = leaves.filter(
      (leave) =>
        String(leave.userId) === String(user._id) &&
        new Date(leave.startDate) <= now &&
        new Date(leave.endDate) >= weekStart,
    ).length;
    const available = Math.max(
      0,
      capacity - leaveDays * (Number(user.workingHoursPerDay) || 0),
    );
    const allocated = allocatedByEmployee.get(String(user._id)) || 0;
    if (available > 0 && allocated > available)
      for (const adminId of adminsRecipients)
        await sendNotification(
          adminId,
          "Employee overallocated",
          `${user.name} has ${allocated.toFixed(1)}h allocated against ${available.toFixed(1)}h available this week.`,
          "employee_overallocated",
          io,
          {
            relatedType: "employee",
            relatedId: user._id,
            href: `/admin/workload/${user._id}`,
            dedupeKey: `overallocation:${user._id}:${today}`,
          },
        );
  }
}

function startNotificationScheduler(io) {
  const sweep = () =>
    sweepNotifications(io).catch((error) =>
      console.error("[Notification scheduler]", error.message),
    );
  sweep();
  return setInterval(sweep, 15 * 60 * 1000);
}

module.exports = { sweepNotifications, startNotificationScheduler };
