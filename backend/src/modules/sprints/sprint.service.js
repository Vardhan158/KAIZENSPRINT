const SprintRepository = require("./sprint.repository");
const Sprint = require("../../../models/Sprint");
const Project = require("../../../models/Project");
const User = require("../../../models/User");
const Task = require("../../../models/Task");
const Bug = require("../../../models/Bug");
const mongoose = require("mongoose");
const { getSprintMetrics } = require("../../../services/sprintMetricsService");
const { sumEstimatedHours } = require("../../../utils/workItemEffort");
const { sendNotification, logAudit } = require("../../../utils/notifier");
const SocketService = require("../../../infrastructure/sockets/SocketService");
const {
  queueAssignmentEmail,
} = require("../../../services/EmailNotificationService");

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
  String(user.role || "").toLowerCase() === "employee" &&
  !user.deletedAt &&
  String(user.accountStatus || "active").toLowerCase() === "active" &&
  String(user.status || "active").toLowerCase() === "active";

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

class SprintService {
  static async getAllSprints() {
    const sprints = await SprintRepository.findAll();
    const year = new Date().getFullYear();
    let seq = 1;

    for (const s of sprints) {
      if (!s.sprintId || !s.sprintId.startsWith(`SPRINT-${year}-`)) {
        let newId = `SPRINT-${year}-${String(seq).padStart(3, "0")}`;
        while (await Sprint.exists({ sprintId: newId })) {
          seq++;
          newId = `SPRINT-${year}-${String(seq).padStart(3, "0")}`;
        }
        s.sprintId = newId;
        await Sprint.updateOne({ _id: s._id }, { sprintId: newId });
      }
      seq++;
    }

    return sprints;
  }

  static async createSprint(data, user, io) {
    if (
      !String(data.name || "").trim() ||
      !String(data.goal || "").trim() ||
      !data.projectId
    ) {
      const error = new Error("Sprint name, goal and project are required.");
      error.status = 400;
      throw error;
    }
    const start = parseDate(data.startDate);
    const end = parseDate(data.endDate);
    if (!start || !end || end <= start) {
      const error = new Error(
        "Sprint dates are invalid; end date must be after start date.",
      );
      error.status = 400;
      throw error;
    }
    const project = await Project.findById(data.projectId).select(
      "_id lead members startDate endDate",
    );
    if (!project) {
      const error = new Error("Project not found.");
      error.status = 404;
      throw error;
    }
    const existingNames = await Sprint.find({ projectId: project._id })
      .select("name")
      .lean();
    const nameKey = String(data.name)
      .normalize("NFKC")
      .trim()
      .replace(/\s+/g, " ")
      .toLowerCase();
    if (
      existingNames.some(
        (sprint) =>
          String(sprint.name || "")
            .normalize("NFKC")
            .trim()
            .replace(/\s+/g, " ")
            .toLowerCase() === nameKey,
      )
    ) {
      const error = new Error(
        "A sprint with this name already exists in this project.",
      );
      error.status = 409;
      throw error;
    }
    await Sprint.collection.createIndex(
      { projectId: 1, sprintNameKey: 1 },
      {
        unique: true,
        name: "uniq_sprint_project_name_key",
        partialFilterExpression: { sprintNameKey: { $type: "string" } },
      },
    );
    const projectStart = parseDate(project.startDate);
    const projectEnd = parseDate(project.endDate);
    if (
      (projectStart && start < projectStart) ||
      (projectEnd && end > projectEnd)
    ) {
      const error = new Error(
        "Sprint dates must fall within the project timeline.",
      );
      error.status = 400;
      throw error;
    }
    const projectMemberIds = new Set([
      ...(project.members || []).map((id) => String(id)),
      String(project.lead),
    ]);
    const requestedIds = [
      ...new Set(
        (Array.isArray(data.members) ? data.members : [])
          .map((id) => String(id?._id || id))
          .filter(Boolean),
      ),
    ];
    if (requestedIds.some((id) => !projectMemberIds.has(id))) {
      const error = new Error(
        "Sprint members must be assigned to the selected project.",
      );
      error.status = 400;
      throw error;
    }
    const recipientIds = [...new Set([...requestedIds, String(project.lead)])];
    const recipients = await User.find({ _id: { $in: recipientIds } }).select(
      "_id role accountStatus status deletedAt",
    );
    const activeIds = new Set(
      recipients.filter(isActiveEmployee).map((member) => String(member._id)),
    );
    if (recipientIds.some((id) => !activeIds.has(id))) {
      const error = new Error(
        "Sprint members and project lead must be active employees.",
      );
      error.status = 400;
      throw error;
    }
    const sprintId = await generateSprintId();

    const sprintData = {
      ...data,
      name: String(data.name).trim(),
      members: recipientIds,
      sprintId,
      status: "planned",
    };

    const created = await SprintRepository.create(sprintData);
    const populated = await SprintRepository.findById(created._id);
    await queueAssignmentEmail({
      eventType: "sprint_assigned",
      sourceType: "sprint",
      sourceId: created._id,
      recipientIds: created.members,
      actorId: user.id,
      eventVersion: created.emailNotificationVersion,
    });

    await logAudit(
      user.id,
      user.name || "Admin",
      "SPRINT_PLANNED",
      "Sprints",
      `Planned new sprint: ${sprintId} ("${data.name}")`,
      {
        affectedType: "Sprint",
        affectedId: created._id,
        newValue: {
          sprintId,
          name: created.name,
          goal: created.goal,
          startDate: created.startDate,
          endDate: created.endDate,
          plannedTaskIds: created.plannedScope?.taskIds || [],
        },
      },
    );

    if (io) io.emit("sprint_created", populated);
    return populated;
  }

  static async updateSprintStatus(
    id,
    status,
    user,
    io,
    carryoverSprintId,
    review = {},
  ) {
    const validStatuses = [
      "planned",
      "active",
      "completed",
      "archived",
      "planning",
    ];
    if (!status || !validStatuses.includes(String(status).toLowerCase())) {
      const error = new Error("Invalid sprint status.");
      error.status = 400;
      throw error;
    }
    let targetSprint = await SprintRepository.findById(id);
    if (!targetSprint) throw new Error("Sprint not found");

    // Rule: Completed sprint cannot be modified
    if (targetSprint.status === "completed" && status !== "completed") {
      const error = new Error(
        "Unauthorized modification: Completed sprints cannot be reopened or modified.",
      );
      error.status = 409;
      throw error;
    }

    let plannedScopeSnapshot;
    if (status === "active") {
      const [hasProject, hasTask] = await Promise.all([
        Project.exists({ sprintIds: targetSprint._id }),
        Task.exists({ sprintId: targetSprint._id }),
      ]);
      if (!hasProject || !hasTask) {
        const error = new Error(
          "A sprint cannot be started until it has at least one associated project and at least one assigned task.",
        );
        error.status = 400;
        throw error;
      }

      const activeSprints = await Sprint.find({
        status: "active",
        _id: { $ne: id },
      })
        .select("_id name")
        .lean();
      for (const activeSprint of activeSprints) {
        const pendingCount = await Task.countDocuments({
          sprintId: activeSprint._id,
          status: { $ne: "done" },
        });
        if (pendingCount) {
          const error = new Error(
            `Complete active sprint "${activeSprint.name}" and move its ${pendingCount} pending task${pendingCount === 1 ? "" : "s"} before starting another sprint.`,
          );
          error.status = 409;
          throw error;
        }
      }
      if (activeSprints.length) {
        for (const activeSprint of activeSprints) {
          await this.updateSprintStatus(
            activeSprint._id,
            "completed",
            user,
            io,
            null,
          );
        }
      }
      if (String(targetSprint.status || "").toLowerCase() !== "active") {
        const plannedTasks = await Task.find({
          sprintId: targetSprint._id,
        }).lean();
        plannedScopeSnapshot = plannedTasks.map((task) => ({
          taskMongoId: task._id,
          taskId: task.taskId || "",
          title: task.title || "",
          description: task.description || "",
          status: task.status || "",
          priority: task.priority || "",
          storyPoints: Number(task.storyPoints) || 0,
          estimatedHours:
            task.estimatedHours === undefined || task.estimatedHours === null
              ? null
              : Number(task.estimatedHours),
          assigneeId: task.assigneeId || null,
          assigneeIds: (task.assigneeIds || [])
            .map((member) => member?._id || member)
            .filter(Boolean),
          dueDate: task.dueDate || "",
        }));
      }
    }

    // Move unfinished tasks first, then complete the sprint in the same transaction.
    if (status === "completed") {
      const session = await mongoose.startSession();
      let pendingCount = 0;
      let movedTaskIds = [];
      try {
        await session.withTransaction(async () => {
          const sprint = await Sprint.findById(id).session(session);
          if (!sprint) {
            const error = new Error("Sprint not found");
            error.status = 404;
            throw error;
          }
          if (String(sprint.status || "").toLowerCase() === "completed") {
            targetSprint = await SprintRepository.findById(id);
            return;
          }

          const committedTasks = await Task.find({ sprintId: id })
            .populate("assigneeId", "name")
            .populate("assigneeIds", "name")
            .session(session)
            .lean();
          const unresolvedBugs = await Bug.find({
            $or: [
              { sprintId: id },
              ...(committedTasks.length
                ? [{ taskId: { $in: committedTasks.map((task) => task._id) } }]
                : []),
            ],
            workflowStatus: {
              $nin: ["Verified", "Closed", "Rejected", "Duplicate"],
            },
          })
            .select("_id bugId title workflowStatus severity priority")
            .session(session)
            .lean();
          const unfinishedTasks = committedTasks.filter(
            (task) => String(task.status || "").toLowerCase() !== "done",
          );
          const completedTasks = committedTasks.filter(
            (task) => String(task.status || "").toLowerCase() === "done",
          );
          pendingCount = unfinishedTasks.length;
          movedTaskIds = unfinishedTasks.map((task) => task._id);
          if (pendingCount && carryoverSprintId === undefined) {
            const error = new Error(
              "Move pending tasks to the project backlog or a planned sprint before completing this sprint.",
            );
            error.status = 409;
            error.pendingTaskCount = pendingCount;
            throw error;
          }

          let destinationId = null;
          let carryoverDestination = {
            type: "none",
            sprintId: null,
            sprintName: "",
          };
          if (pendingCount && carryoverSprintId) {
            const destination = await Sprint.findById(carryoverSprintId)
              .select("_id projectId status")
              .session(session)
              .lean();
            if (
              !destination ||
              String(destination.projectId) !== String(sprint.projectId)
            ) {
              const error = new Error(
                "Choose a planned sprint in the same project, or move tasks to the project backlog.",
              );
              error.status = 400;
              throw error;
            }
            if (
              !["planned", "planning"].includes(
                String(destination.status || "").toLowerCase(),
              )
            ) {
              const error = new Error(
                "Pending tasks can only be moved to a planned sprint or the project backlog.",
              );
              error.status = 400;
              throw error;
            }
            destinationId = destination._id;
            carryoverDestination = {
              type: "sprint",
              sprintId: destination._id,
              sprintName: destination.name || "",
            };
          } else if (pendingCount && carryoverSprintId !== null) {
            const error = new Error(
              "Choose a planned sprint in the same project, or move tasks to the project backlog.",
            );
            error.status = 400;
            throw error;
          }
          if (pendingCount && destinationId === null)
            carryoverDestination = {
              type: "backlog",
              sprintId: null,
              sprintName: "",
            };

          const closureMetrics = await getSprintMetrics(id, {
            session,
            sprint,
            tasks: committedTasks,
          });
          const toClosureTask = (task) => ({
            taskMongoId: task._id,
            taskId: task.taskId || "",
            title: task.title || "",
            description: task.description || "",
            status: task.status || "",
            priority: task.priority || "",
            storyPoints: Number(task.storyPoints) || 0,
            estimatedHours: Number(task.estimatedHours) || 0,
            actualHours: (task.workLogs || []).reduce(
              (sum, log) => sum + (Number(log.hours) || 0),
              0,
            ),
            assigneeId: task.assigneeId?._id || task.assigneeId || null,
            assigneeIds: (Array.isArray(task.assigneeIds) &&
            task.assigneeIds.length
              ? task.assigneeIds
              : task.assigneeId
                ? [task.assigneeId]
                : []
            )
              .map((assignee) => assignee?._id || assignee)
              .filter(Boolean),
            assigneeCompletions: (task.assigneeCompletions || []).map(
              (completion) => ({
                user: completion.user?._id || completion.user,
                completed: Boolean(completion.completed),
                completedAt: completion.completedAt || null,
              }),
            ),
            assigneeName: task.assigneeId?.name || "",
            dueDate: task.dueDate || "",
          });
          const completionPercentage = committedTasks.length
            ? Math.round((completedTasks.length / committedTasks.length) * 100)
            : 0;
          const reviewNotes = String(review.notes || "").trim();
          const goalAchievement = [
            "achieved",
            "partially_achieved",
            "not_achieved",
          ].includes(review.goalAchievement)
            ? review.goalAchievement
            : "not_recorded";
          const splitLines = (value) =>
            String(value || "")
              .split(/\r?\n/)
              .map((item) => item.trim())
              .filter(Boolean);
          const retrospective = {
            wentWell: splitLines(review.wentWell),
            needsImprovement: splitLines(review.needsImprovement),
            actionItems: splitLines(review.actionItems).map((text) => ({
              text,
              status: "Open",
            })),
            updatedAt: new Date(),
          };
          const estimatedHours = sumEstimatedHours(committedTasks);
          const actualHours = committedTasks.reduce(
            (sum, task) =>
              sum +
              (task.workLogs || []).reduce(
                (taskSum, log) => taskSum + (Number(log.hours) || 0),
                0,
              ),
            0,
          );
          const closureSnapshot = {
            committedTaskCount: committedTasks.length,
            completedTaskCount: completedTasks.length,
            carriedOverTaskCount: unfinishedTasks.length,
            committedTasks: committedTasks.map(toClosureTask),
            originalPlannedTasks: (sprint.plannedScope || []).map((item) =>
              item.toObject ? item.toObject() : item,
            ),
            completedTasks: completedTasks.map(toClosureTask),
            carriedOverTasks: unfinishedTasks.map(toClosureTask),
            unresolvedBugs: unresolvedBugs.map((bug) => ({
              bugMongoId: bug._id,
              bugId: bug.bugId,
              title: bug.title,
              status: bug.workflowStatus,
              severity: bug.severity,
              priority: bug.priority,
            })),
            reviewNotes,
            goalAchievement,
            estimatedHours,
            actualHours,
            plannedStoryPoints: Number(closureMetrics?.plannedStoryPoints) || 0,
            completedStoryPoints: Number(closureMetrics?.completedPoints) || 0,
            originalAllocatedHours: sumEstimatedHours(committedTasks),
            sprintCapacityHours: closureMetrics?.capacityHours ?? null,
            capacityConfigurationWarning:
              closureMetrics?.capacityConfigurationWarning || "",
            completionPercentage,
            closedAt: new Date(),
            carryoverDestination,
          };

          const snapshotUpdate = await Sprint.updateOne(
            { _id: id, status: { $ne: "completed" } },
            {
              $set: {
                closureSnapshot,
                retrospective,
                emailNotificationVersion:
                  (sprint.emailNotificationVersion || 0) + 1,
              },
            },
            { session },
          );
          if (snapshotUpdate.matchedCount !== 1) {
            const error = new Error(
              "The sprint status changed before its historical snapshot could be saved. Refresh and try again.",
            );
            error.status = 409;
            throw error;
          }

          if (pendingCount) {
            const moveResult = await Task.updateMany(
              { sprintId: id, status: { $ne: "done" } },
              { $set: { sprintId: destinationId } },
              { session },
            );
            if (moveResult.matchedCount !== pendingCount) {
              const error = new Error(
                "The sprint task list changed during completion. Refresh and try again.",
              );
              error.status = 409;
              throw error;
            }
          }

          const sprintUpdate = await Sprint.updateOne(
            { _id: id, status: { $ne: "completed" } },
            { $set: { status: "completed" } },
            { session },
          );
          if (sprintUpdate.modifiedCount !== 1) {
            const error = new Error(
              "The sprint status changed during completion. Refresh and try again.",
            );
            error.status = 409;
            throw error;
          }
        });
      } finally {
        await session.endSession();
      }
      targetSprint = await SprintRepository.findById(id);
      if (pendingCount && io) {
        const movedTasks = await Task.find({ _id: { $in: movedTaskIds } })
          .populate("assigneeId", "name email avatar designation")
          .populate("projectId")
          .populate("sprintId");
        movedTasks.forEach((task) =>
          SocketService.emitTaskChange("task_updated", task),
        );
      }
    }

    const statusChanged = targetSprint.status !== status;
    const updated =
      status === "completed"
        ? targetSprint
        : await SprintRepository.updateById(id, {
            status,
            ...(plannedScopeSnapshot
              ? { plannedScope: plannedScopeSnapshot, scopeChanges: [] }
              : {}),
            ...(statusChanged
              ? {
                  emailNotificationVersion:
                    (targetSprint.emailNotificationVersion || 0) + 1,
                }
              : {}),
          });

    if (updated.members && updated.members.length > 0) {
      for (const member of updated.members) {
        if (status === "active") {
          await sendNotification(
            member._id,
            "Sprint Launched! 🚀",
            `Sprint "${updated.name}" (${updated.sprintId}) has started.`,
            "sprint_started",
            io,
            {
              relatedType: "sprint",
              relatedId: updated._id,
              href: `/employee/sprints/${updated._id}`,
              dedupeKey: `started:${updated.emailNotificationVersion}`,
            },
          );
        } else if (status === "completed") {
          await sendNotification(
            member._id,
            "Sprint Completed 🏆",
            `Sprint "${updated.name}" (${updated.sprintId}) completed.`,
            "sprint_completed",
            io,
            {
              relatedType: "sprint",
              relatedId: updated._id,
              href: `/employee/sprints/${updated._id}`,
              dedupeKey: `completed:${updated.closureSnapshot?.closedAt?.getTime?.() || updated.closureSnapshot?.closedAt || updated.emailNotificationVersion}`,
            },
          );
        }
      }
    }
    if (status === "active" && statusChanged)
      await queueAssignmentEmail({
        eventType: "sprint_started",
        sourceType: "sprint",
        sourceId: id,
        recipientIds: updated.members.map((member) => member._id || member),
        actorId: user.id,
        eventVersion: updated.emailNotificationVersion,
      });

    await logAudit(
      user.id,
      user.name || "Admin",
      `SPRINT_${status.toUpperCase()}`,
      "Sprints",
      `Sprint ${updated.sprintId} status updated to: ${status}`,
      {
        affectedType: "Sprint",
        affectedId: updated._id,
        previousValue: {
          status: targetSprint.status,
          plannedScope: statusChanged && status === "active" ? null : undefined,
        },
        newValue: {
          status: updated.status,
          closureSnapshot:
            status === "completed" ? updated.closureSnapshot : undefined,
        },
      },
    );

    if (io) io.emit("sprint_updated", updated);
    return updated;
  }
}

module.exports = SprintService;
