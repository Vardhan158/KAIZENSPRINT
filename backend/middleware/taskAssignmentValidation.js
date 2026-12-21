const { isPendingInvitation } = require("../utils/accountStatus");
const mongoose = require("mongoose");
const Task = require("../models/Task");
const Project = require("../models/Project");
const Sprint = require("../models/Sprint");
const User = require("../models/User");
const { getTaskAssigneeIds } = require("../utils/taskAssigneeQuery");

const isActiveEmployee = (user) =>
  user &&
  !isPendingInvitation(user) &&
  !user.deletedAt &&
  user.isActive !== false &&
  ![user.accountStatus, user.status]
    .filter(Boolean)
    .some((value) =>
      ["inactive", "archived"].includes(String(value).toLowerCase()),
    );

const normalizeTaskDate = (value) => {
  const raw = String(value || "").trim();
  const iso = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const dmy = raw.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  const parts = iso
    ? [Number(iso[1]), Number(iso[2]), Number(iso[3])]
    : dmy
      ? [Number(dmy[3]), Number(dmy[2]), Number(dmy[1])]
      : null;
  if (!parts) return null;
  const date = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
  return date.getUTCFullYear() === parts[0] &&
    date.getUTCMonth() === parts[1] - 1 &&
    date.getUTCDate() === parts[2]
    ? `${String(parts[0]).padStart(4, "0")}-${String(parts[1]).padStart(2, "0")}-${String(parts[2]).padStart(2, "0")}`
    : null;
};

const validateTaskAssignment = async (req, res, next) => {
  try {
    const body = req.body || {};
    const isEpic = String(body.type || "").toLowerCase() === "epic";
    const hasSprintField = Object.hasOwn(body, "sprintId");
    const hasProjectField = Object.hasOwn(body, "projectId");
    const hasAssigneeField =
      Object.hasOwn(body, "assigneeIds") || Object.hasOwn(body, "assigneeId");

    const role = String(req.user?.role || "").toLowerCase();
    if ((hasSprintField || hasProjectField) && role !== "admin") {
      return res
        .status(403)
        .json({ error: "Only Admins can change a task project or sprint." });
    }

    const existingTask = req.params.id
      ? await Task.findById(req.params.id).select(
          "projectId sprintId assigneeIds assigneeId startDate dueDate type",
        )
      : null;
    if (req.params.id && !existingTask)
      return res.status(404).json({ error: "Task not found." });

    const effectiveIsEpic =
      isEpic || String(existingTask?.type || "").toLowerCase() === "epic";

    const projectId = hasProjectField
      ? body.projectId
      : existingTask?.projectId;
    const sprintId = hasSprintField ? body.sprintId : existingTask?.sprintId;
    const hasSprint = Boolean(
      sprintId && mongoose.Types.ObjectId.isValid(sprintId),
    );
    const assigneeIds = hasAssigneeField
      ? Array.isArray(body.assigneeIds)
        ? body.assigneeIds
        : body.assigneeId
          ? [body.assigneeId]
          : []
      : getTaskAssigneeIds(existingTask);

    if (!projectId || !mongoose.Types.ObjectId.isValid(projectId)) {
      return res
        .status(400)
        .json({ error: "A valid project is required for task assignment." });
    }
    const project = await Project.findById(projectId).select(
      "_id lead members sprintIds",
    );
    if (!project)
      return res.status(404).json({ error: "Selected project was not found." });

    let sprint = null;
    if (!effectiveIsEpic) {
      if (hasSprint) {
        const validSprintIds = (project.sprintIds || []).map((id) =>
          String(id),
        );
        if (!validSprintIds.includes(String(sprintId))) {
          return res
            .status(400)
            .json({
              error: "Selected sprint does not belong to the selected project.",
            });
        }

        sprint = await Sprint.findById(sprintId).select(
          "_id status members startDate endDate",
        );
        if (!sprint)
          return res
            .status(404)
            .json({ error: "Selected sprint was not found." });
        if (
          !["planned", "active"].includes(
            String(sprint.status || "").toLowerCase(),
          )
        ) {
          return res
            .status(400)
            .json({
              error: "Tasks can only be assigned to planned or active sprints.",
            });
        }
      }
    } else {
      if (hasSprint) {
        const validSprintIds = (project.sprintIds || []).map((id) =>
          String(id),
        );
        if (validSprintIds.includes(String(sprintId))) {
          sprint = await Sprint.findById(sprintId).select(
            "_id status members startDate endDate",
          );
        }
      }
    }

    if (new Set(assigneeIds.map(String)).size !== assigneeIds.length) {
      return res
        .status(400)
        .json({ error: "Task assignees must not contain duplicates." });
    }

    const projectMemberIds = new Set([
      ...(project.members || []).map(String),
      String(project.lead),
    ]);
    const sprintMemberIds = sprint
      ? new Set((sprint.members || []).map(String))
      : projectMemberIds;

    for (const empId of assigneeIds) {
      if (!mongoose.Types.ObjectId.isValid(empId)) {
        return res
          .status(400)
          .json({ error: `Selected assignee ID is invalid: ${empId}` });
      }
      if (!projectMemberIds.has(String(empId))) {
        return res
          .status(400)
          .json({
            error:
              "All assignees must be employees assigned to the selected project.",
          });
      }
      if (sprint && !sprintMemberIds.has(String(empId))) {
        return res
          .status(400)
          .json({
            error: "All assignees must belong to the selected sprint team.",
          });
      }
      const employee = await User.findById(empId).select(
        "role accountStatus status deletedAt",
      );
      if (!isActiveEmployee(employee)) {
        return res
          .status(400)
          .json({ error: "All assignees must be active employees." });
      }
    }

    const taskType = String(body.type || existingTask?.type || "").toLowerCase();
    const parentTaskId = body.parentTaskId || existingTask?.parentTaskId;
    if (taskType === "subtask") {
      if (!parentTaskId || !mongoose.Types.ObjectId.isValid(parentTaskId)) {
        return res
          .status(400)
          .json({ error: "A valid parent task is required for subtasks." });
      }
      const parentTask = await Task.findById(parentTaskId)
        .select("projectId type")
        .lean();
      if (!parentTask) {
        return res.status(400).json({ error: "Parent task not found." });
      }
      if (String(parentTask.projectId) !== String(projectId)) {
        return res
          .status(400)
          .json({ error: "Subtask and parent task must belong to the same project." });
      }
      if (String(parentTask.type || "").toLowerCase() !== "task") {
        return res
          .status(400)
          .json({ error: "A subtask's parent must be a Task." });
      }
    } else if (parentTaskId && mongoose.Types.ObjectId.isValid(parentTaskId)) {
      const parentTask = await Task.findById(parentTaskId)
        .select("projectId")
        .lean();
      if (parentTask && String(parentTask.projectId) !== String(projectId)) {
        return res
          .status(400)
          .json({
            error:
              "Child issue and parent item must belong to the same project.",
          });
      }
    }

    const dueDate = body.dueDate || existingTask?.dueDate;
    const startDate = body.startDate || existingTask?.startDate;
    const normalizedDueDate = dueDate ? normalizeTaskDate(dueDate) : "";
    const normalizedStartDate = startDate ? normalizeTaskDate(startDate) : null;

    if (!effectiveIsEpic && hasSprint) {
      if (!normalizedDueDate) {
        return res
          .status(400)
          .json({
            error: "A valid due date is required for tasks in a sprint.",
          });
      }
      if (normalizedStartDate && normalizedDueDate < normalizedStartDate) {
        return res
          .status(400)
          .json({ error: "Due date must be on or after the start date." });
      }

      if (sprint) {
        const sprintStart = normalizeTaskDate(sprint.startDate);
        const sprintEnd = normalizeTaskDate(sprint.endDate);
        if (sprintStart && sprintEnd) {
          if (
            (normalizedStartDate &&
              (normalizedStartDate < sprintStart ||
                normalizedStartDate > sprintEnd)) ||
            normalizedDueDate < sprintStart ||
            normalizedDueDate > sprintEnd
          ) {
            return res
              .status(400)
              .json({
                error:
                  "Task dates must fall within the selected sprint timeline.",
              });
          }
        }
      }
    }

    next();
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};

module.exports = {
  validateTaskAssignment,
  validateTaskSprintMove: validateTaskAssignment,
};
