const Task = require("../models/Task");
const Project = require("../models/Project");
const Sprint = require("../models/Sprint");
const User = require("../models/User");
const Bug = require("../models/Bug");
const mongoose = require("mongoose");
const {
  queueAssignmentEmail,
} = require("../services/EmailNotificationService");
const { sendNotification, logAudit } = require("../utils/notifier");
const SocketService = require("../infrastructure/sockets/SocketService");
const {
  getTaskAssigneeIds,
  serializeTaskAssignees,
} = require("../utils/taskAssigneeQuery");

const activeEmployee = (user) =>
  String(user?.role || "").toLowerCase() === "employee" &&
  !user?.deletedAt &&
  user?.isActive !== false &&
  ![user?.accountStatus, user?.status]
    .filter(Boolean)
    .some((value) =>
      ["inactive", "archived"].includes(String(value).toLowerCase()),
    );

const isActiveEmployee = (user) =>
  user &&
  !user.deletedAt &&
  !String(user.accountStatus || user.status || "")
    .toLowerCase()
    .includes("inactive");

const normalizeTaskDate = (dateStr) => {
  if (!dateStr) return "";
  const iso = String(dateStr).match(/^(\d{4}-\d{2}-\d{2})/);
  if (iso) return iso[1];
  const dmy = String(dateStr).match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  return dmy ? `${dmy[3]}-${dmy[2]}-${dmy[1]}` : "";
};

const getNextTaskId = async (projectId) => {
  const project = await Project.findById(projectId).select("key");
  const prefix = project?.key ? project.key.toUpperCase() : "PRJ";
  const count = await Task.countDocuments({ projectId });
  return `${prefix}-${count + 1}`;
};

const recordSprintScopeChange = async (
  sprintId,
  task,
  changeType,
  changedBy,
  fromSprintId = null,
  toSprintId = null,
) => {
  if (!sprintId || !task) return;
  const sprint = await Sprint.findById(sprintId).select("status").lean();
  if (String(sprint?.status || "").toLowerCase() !== "active") return;
  await Sprint.updateOne(
    { _id: sprintId },
    {
      $push: {
        scopeChanges: {
          taskMongoId: task._id,
          taskId: task.taskId || "",
          title: task.title || "",
          changeType,
          fromSprintId: fromSprintId || null,
          toSprintId: toSprintId || null,
          changedBy,
          changedAt: new Date(),
        },
      },
    },
  );
};

const getTasks = async (req, res) => {
  try {
    const isEmp = String(req.user?.role || "").toLowerCase() === "employee";
    const filter = isEmp
      ? { $or: [{ assigneeIds: req.user.id }, { assigneeId: req.user.id }] }
      : {};
    const tasks = await Task.find(filter)
      .sort({ orderIndex: 1, createdAt: -1 })
      .populate("assigneeIds", "name email avatar designation")
      .populate("assigneeId", "name email avatar designation")
      .populate("projectId")
      .populate("comments.author", "name avatar")
      .populate("workLogs.author", "name avatar")
      .lean();
    res.json(tasks.map(serializeTaskAssignees));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

const getTaskById = async (req, res) => {
  try {
    const task = await Task.findById(req.params.id)
      .populate("assigneeIds", "name email avatar designation")
      .populate("assigneeId", "name email avatar designation")
      .populate("projectId")
      .populate("comments.author", "name avatar")
      .populate("workLogs.author", "name avatar")
      .populate("attachments.uploadedBy", "name");
    if (!task) return res.status(404).json({ error: "Task not found" });
    if (String(req.user?.role || "").toLowerCase() === "employee") {
      const isAssignee = getTaskAssigneeIds(task).includes(String(req.user.id));
      const projId = task.projectId?._id || task.projectId;
      const isProjectMember = projId
        ? await Project.exists({
            _id: projId,
            $or: [{ lead: req.user.id }, { members: req.user.id }],
          })
        : false;
      if (!isAssignee && !isProjectMember) {
        return res
          .status(403)
          .json({ error: "You are not authorized to view this work item." });
      }
    }
    res.json(serializeTaskAssignees(task));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

const createTask = async (req, res) => {
  try {
    const {
      title,
      description,
      projectId,
      sprintId,
      assigneeIds,
      assigneeId,
      priority,
      storyPoints,
      type,
      dueDate,
      startDate,
      estimatedHours,
      dependencies,
      labels,
      acceptanceCriteria,
      parentTaskId,
      status,
      isBlocked,
      blockReason,
    } = req.body;
    const cleanTitle = String(title || "").trim();
    const isEpic = String(type || "").toLowerCase() === "epic";
    const isStory = String(type || "").toLowerCase() === "story";
    console.log("createTask req.body:", req.body, "isEpic:", isEpic);
    const normalizedDueDate = dueDate ? normalizeTaskDate(dueDate) : "";
    const normalizedStartDate = startDate ? normalizeTaskDate(startDate) : null;
    const hours = Number(estimatedHours) || 0;
    const normalizedPriority = String(priority || "medium").toLowerCase();
    if (
      !["low", "medium", "high", "urgent", "critical"].includes(
        normalizedPriority,
      )
    ) {
      return res.status(400).json({ error: "Invalid task priority value." });
    }

    const hasSprint = Boolean(
      sprintId && mongoose.Types.ObjectId.isValid(sprintId),
    );
    if (
      !cleanTitle ||
      !mongoose.Types.ObjectId.isValid(projectId) ||
      (!isEpic &&
        hasSprint &&
        (!normalizedDueDate || !String(acceptanceCriteria || "").trim())) ||
      (isBlocked && !String(blockReason || "").trim())
    ) {
      return res
        .status(400)
        .json({
          error:
            "Task title, valid project, acceptance criteria and due date are required when assigned to a sprint.",
        });
    }
    if (
      normalizedStartDate &&
      normalizedDueDate &&
      normalizedDueDate < normalizedStartDate
    ) {
      return res
        .status(400)
        .json({ error: "Due date must be on or after the start date." });
    }

    const project = await Project.findById(projectId).select(
      "_id key lead members sprintIds startDate endDate",
    );
    if (!project)
      return res.status(404).json({ error: "Selected project was not found." });
    if (
      dependencies &&
      !(await Task.exists({
        taskId: String(dependencies).trim(),
        projectId: project._id,
      }))
    )
      return res
        .status(400)
        .json({
          error: "Dependency must be another work item in this project.",
        });

    if (parentTaskId && mongoose.Types.ObjectId.isValid(parentTaskId)) {
      const parentTask = await Task.findById(parentTaskId)
        .select("type projectId")
        .lean();
      if (!parentTask)
        return res.status(404).json({ error: "Parent task not found." });
      if (
        parentTask &&
        String(parentTask.type || "").toLowerCase() === "epic" &&
        isEpic
      ) {
        return res
          .status(400)
          .json({ error: "Epics cannot be parented to other Epics." });
      }
      if (String(parentTask.projectId) !== String(project._id)) {
        return res
          .status(400)
          .json({
            error:
              "Child issue and parent Epic must belong to the same project.",
          });
      }
    }
    if (parentTaskId && !mongoose.Types.ObjectId.isValid(parentTaskId))
      return res.status(400).json({ error: "Parent work item ID is invalid." });
    if (isBlocked && !String(blockReason || "").trim())
      return res
        .status(400)
        .json({
          error: "Enter a blocker reason before marking this task blocked.",
        });

    let sprint = null;
    if (sprintId && mongoose.Types.ObjectId.isValid(sprintId)) {
      const validSprintIds = (project.sprintIds || []).map((id) => String(id));
      if (!validSprintIds.includes(String(sprintId))) {
        return res
          .status(400)
          .json({
            error:
              "Tasks cannot exist without a valid sprint-project association. Selected sprint does not belong to the selected project.",
          });
      }
      sprint = await Sprint.findById(sprintId).select(
        "_id projectId status startDate endDate members",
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
      const sprintStart = normalizeTaskDate(sprint.startDate);
      const sprintEnd = normalizeTaskDate(sprint.endDate);
      if (sprintStart && sprintEnd) {
        if (
          (normalizedStartDate &&
            (normalizedStartDate < sprintStart ||
              normalizedStartDate > sprintEnd)) ||
          (normalizedDueDate &&
            (normalizedDueDate < sprintStart || normalizedDueDate > sprintEnd))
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

    const resolvedAssigneeIds = Array.isArray(assigneeIds)
      ? assigneeIds
      : assigneeId
        ? [assigneeId]
        : [];
    if (!isEpic && hasSprint && !resolvedAssigneeIds.length)
      return res
        .status(400)
        .json({ error: "Assign at least one eligible employee to the task." });
    const projectMemberIds = new Set([
      ...(project.members || []).map(String),
      String(project.lead),
    ]);
    const sprintMemberIds = sprint
      ? new Set((sprint.members || []).map(String))
      : projectMemberIds;

    for (const empId of resolvedAssigneeIds) {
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

    const assigneeCompletions = resolvedAssigneeIds.map((empId) => ({
      user: empId,
      completed: false,
      completedAt: null,
    }));

    let taskId = await getNextTaskId(project._id);
    let epicCode;
    if (isEpic) {
      const projectEpics = await Task.find({
        projectId: project._id,
        type: "epic",
      })
        .select("epicCode")
        .lean();
      const nextEpicNumber =
        projectEpics.reduce(
          (max, epic) =>
            Math.max(
              max,
              Number(String(epic.epicCode || "").match(/-EP(\d+)$/i)?.[1]) || 0,
            ),
          0,
        ) + 1;
      epicCode = `${String(project.key || "PRJ").toUpperCase()}-EP${String(nextEpicNumber).padStart(2, "0")}`;
    }
    let newTask;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        newTask = await Task.create({
          taskId,
          ...(epicCode ? { epicCode } : {}),
          title: cleanTitle,
          description: String(description || "").trim(),
          projectId: project._id,
          sprintId: sprint ? sprint._id : null,
          assigneeIds: resolvedAssigneeIds,
          assigneeCompletions,
          reporterId: req.user.id,
          priority: priority || "medium",
          storyPoints: isEpic
            ? 0
            : storyPoints === "" ||
                storyPoints === undefined ||
                storyPoints === null
              ? null
              : Number(storyPoints),
          estimatedHours:
            isEpic ||
            estimatedHours === "" ||
            estimatedHours === undefined ||
            estimatedHours === null
              ? null
              : Number(estimatedHours),
          startDate: normalizedStartDate || "",
          dueDate: normalizedDueDate || "",
          dependencies: String(dependencies || "").trim(),
          labels: Array.isArray(labels)
            ? labels.map((label) => String(label).trim()).filter(Boolean)
            : [],
          type: type || "task",
          acceptanceCriteria: acceptanceCriteria || "",
          parentTaskId: parentTaskId || null,
          status:
            isEpic &&
            ["todo", "in_progress", "done"].includes(
              String(status || "").toLowerCase(),
            )
              ? String(status).toLowerCase()
              : "todo",
          isBlocked: Boolean(isBlocked),
          blockReason: Boolean(isBlocked)
            ? String(blockReason || "").trim()
            : "",
          auditHistory: [
            {
              action: "TASK_CREATED",
              performedBy: req.user.id,
              details: `Created task ${taskId}: ${cleanTitle}`,
              timestamp: new Date(),
            },
          ],
        });
        break;
      } catch (createError) {
        if (createError.code !== 11000 || attempt === 2) throw createError;
        taskId = await getNextTaskId(project._id);
      }
    }

    SocketService.emitTaskChange("task_created", newTask);
    if (sprint)
      await recordSprintScopeChange(
        sprint._id,
        newTask,
        "added",
        req.user.id,
        null,
        sprint._id,
      );
    if (resolvedAssigneeIds.length > 0) {
      await queueAssignmentEmail({
        eventType: "task_assigned",
        sourceType: "task",
        sourceId: newTask._id,
        recipientIds: resolvedAssigneeIds,
        actorId: req.user.id,
        eventVersion: newTask.emailNotificationVersion,
      });
      for (const empId of resolvedAssigneeIds) {
        await sendNotification(
          empId,
          "New Task Assigned",
          `You have been assigned to task ${newTask.taskId}: "${newTask.title}".`,
          "task_assigned",
          req.io,
          {
            relatedType: "task",
            relatedId: newTask._id,
            href: `/employee/tasks/${newTask._id}`,
            dedupeKey: `assigned:${newTask.emailNotificationVersion || 1}`,
          },
        );
      }
    }

    await logAudit(
      req.user.id,
      req.user.name || "Admin",
      "TASK_CREATED",
      "Tasks",
      `Created task ${taskId}: ${title}`,
      {
        affectedType: "Task",
        affectedId: newTask._id,
        newValue: {
          taskId,
          title,
          status: newTask.status,
          assigneeIds: newTask.assigneeIds,
          estimatedHours: newTask.estimatedHours,
          sprintId: newTask.sprintId,
        },
      },
    );

    const responseTask = await Task.findById(newTask._id)
      .populate("assigneeIds", "name email avatar designation")
      .populate("assigneeId", "name email avatar designation");
    res.json(serializeTaskAssignees(responseTask));
  } catch (err) {
    if (err.name === "ValidationError" || err.name === "CastError") {
      return res.status(400).json({ error: err.message });
    }
    res.status(500).json({ error: err.message });
  }
};

const updateTask = async (req, res) => {
  try {
    const task = await Task.findById(req.params.id);
    if (!task) return res.status(404).json({ error: "Task not found" });
    const isEmp = String(req.user?.role || "").toLowerCase() === "employee";
    const isAssignee = getTaskAssigneeIds(task).includes(String(req.user.id));
    if (isEmp && !isAssignee) {
      return res
        .status(403)
        .json({
          error: "You are only authorized to update tasks assigned to you.",
        });
    }

    const {
      title,
      description,
      priority,
      storyPoints,
      type,
      dueDate,
      startDate,
      estimatedHours,
      status,
      dependencies,
      labels,
      acceptanceCriteria,
      assigneeIds,
      assigneeId,
      parentTaskId,
      sprintId,
      isBlocked,
      blockReason,
    } = req.body;
    if (
      isEmp &&
      (sprintId !== undefined ||
        parentTaskId !== undefined ||
        estimatedHours !== undefined ||
        storyPoints !== undefined ||
        assigneeIds !== undefined ||
        assigneeId !== undefined ||
        (type !== undefined &&
          String(type).toLowerCase() !== String(task.type || "").toLowerCase()))
    ) {
      return res
        .status(403)
        .json({
          error:
            "Employees cannot modify restricted assignment or estimation fields.",
        });
    }
    const updates = {};
    if (title !== undefined) updates.title = String(title).trim();
    if (description !== undefined)
      updates.description = String(description).trim();
    if (priority !== undefined) {
      const p = String(priority).toLowerCase();
      if (!["low", "medium", "high", "urgent", "critical"].includes(p)) {
        return res.status(400).json({ error: "Invalid task priority value." });
      }
      updates.priority = p;
    }
    if (storyPoints !== undefined)
      updates.storyPoints =
        storyPoints === "" || storyPoints === null ? null : Number(storyPoints);
    if (type !== undefined) updates.type = type;
    if (status !== undefined) {
      const s = String(status).toLowerCase();
      if (
        ![
          "backlog",
          "todo",
          "in_progress",
          "review",
          "testing",
          "done",
        ].includes(s)
      ) {
        return res.status(400).json({ error: "Unsupported task status." });
      }
      updates.status = s;
    }
    if (sprintId !== undefined) {
      const effectiveType = String(
        type !== undefined ? type : task.type,
      ).toLowerCase();
      if (effectiveType === "epic" && sprintId)
        return res
          .status(400)
          .json({
            error:
              "Epics span sprints and cannot be assigned to a single sprint.",
          });
      if (sprintId) {
        const sprint = await Sprint.findById(sprintId)
          .select("projectId status startDate endDate members")
          .lean();
        if (!sprint || String(sprint.projectId) !== String(task.projectId))
          return res
            .status(400)
            .json({
              error: "Selected sprint does not belong to this project.",
            });
        if (
          !["planned", "active"].includes(
            String(sprint.status || "").toLowerCase(),
          )
        )
          return res
            .status(400)
            .json({
              error: "Only planned or active sprints accept backlog items.",
            });
      }
      updates.sprintId = sprintId || null;
    }
    if (dueDate !== undefined) updates.dueDate = normalizeTaskDate(dueDate);
    if (startDate !== undefined)
      updates.startDate = normalizeTaskDate(startDate);
    if (estimatedHours !== undefined) {
      const hrs = Number(estimatedHours);
      if (Number.isNaN(hrs) || hrs < 0)
        return res
          .status(400)
          .json({ error: "Estimated hours must be a non-negative number." });
      updates.estimatedHours = hrs === "" || hrs === null ? null : hrs;
    }
    if (isBlocked !== undefined) {
      if (
        Boolean(isBlocked) &&
        !String(blockReason || task.blockReason || "").trim()
      )
        return res
          .status(400)
          .json({
            error: "Enter a blocker reason before marking this task blocked.",
          });
      updates.isBlocked = Boolean(isBlocked);
      updates.blockReason = Boolean(isBlocked)
        ? String(blockReason ?? task.blockReason ?? "").trim()
        : "";
    } else if (blockReason !== undefined)
      updates.blockReason = String(blockReason).trim();
    if (dependencies !== undefined)
      updates.dependencies = String(dependencies).trim();
    if (
      dependencies &&
      !(await Task.exists({
        taskId: String(dependencies).trim(),
        projectId: task.projectId,
        _id: { $ne: task._id },
      }))
    )
      return res
        .status(400)
        .json({
          error: "Dependency must be another work item in this project.",
        });
    if (labels !== undefined)
      updates.labels = Array.isArray(labels)
        ? labels.map((l) => String(l).trim()).filter(Boolean)
        : [];
    if (acceptanceCriteria !== undefined)
      updates.acceptanceCriteria = acceptanceCriteria;
    if (
      String(type || task.type).toLowerCase() === "story" &&
      !String(acceptanceCriteria ?? task.acceptanceCriteria ?? "").trim()
    )
      return res
        .status(400)
        .json({ error: "User Stories require acceptance criteria." });

    if (parentTaskId !== undefined) {
      if (parentTaskId && mongoose.Types.ObjectId.isValid(parentTaskId)) {
        if (String(parentTaskId) === String(task._id)) {
          return res
            .status(400)
            .json({ error: "A work item cannot be its own parent." });
        }
        let currentParentId = parentTaskId;
        while (currentParentId) {
          const p = await Task.findById(currentParentId)
            .select("parentTaskId")
            .lean();
          if (!p) break;
          if (String(p._id) === String(task._id)) {
            return res
              .status(400)
              .json({ error: "Circular parent-child relationship detected." });
          }
          currentParentId = p.parentTaskId;
        }

        const parentTask = await Task.findById(parentTaskId)
          .select("type projectId")
          .lean();
        if (!parentTask)
          return res.status(404).json({ error: "Parent task not found." });
        const effectiveType =
          type !== undefined
            ? String(type).toLowerCase()
            : String(task.type || "").toLowerCase();
        if (
          effectiveType === "epic" &&
          String(parentTask.type || "").toLowerCase() === "epic"
        ) {
          return res
            .status(400)
            .json({ error: "Epics cannot be parented to other Epics." });
        }
        if (String(parentTask.projectId) !== String(task.projectId)) {
          return res
            .status(400)
            .json({
              error:
                "Child issue and parent Epic must belong to the same project.",
            });
        }
        updates.parentTaskId = parentTaskId;
      } else if (parentTaskId) {
        return res
          .status(400)
          .json({ error: "Parent work item ID is invalid." });
      } else {
        updates.parentTaskId = null;
      }
    }

    if (!isEmp && (assigneeIds !== undefined || assigneeId !== undefined)) {
      const newAssignees = Array.isArray(assigneeIds)
        ? assigneeIds
        : assigneeId
          ? [assigneeId]
          : [];
      updates.assigneeIds = newAssignees;
      updates.assigneeCompletions = newAssignees.map((empId) => ({
        user: empId,
        completed:
          task.assigneeCompletions?.find(
            (c) => String(c.user) === String(empId),
          )?.completed || false,
        completedAt:
          task.assigneeCompletions?.find(
            (c) => String(c.user) === String(empId),
          )?.completedAt || null,
      }));
    }

    if (status !== undefined) {
      const nextStatus = String(status).toLowerCase();
      const effectiveType =
        type !== undefined
          ? String(type).toLowerCase()
          : String(task.type || "").toLowerCase();
      if (effectiveType === "epic") {
        if (["todo", "in_progress", "done", "archived"].includes(nextStatus)) {
          if (nextStatus === "done") {
            const childTasks = await Task.find({ parentTaskId: task._id })
              .select("status")
              .lean();
            const hasChildren = childTasks.length > 0;
            const allChildrenDone =
              hasChildren &&
              childTasks.every(
                (c) => String(c.status || "").toLowerCase() === "done",
              );
            if (!hasChildren || !allChildrenDone) {
              return res
                .status(400)
                .json({
                  error:
                    "Epic cannot be marked as Done until at least one child issue exists and all linked child issues are completed.",
                });
            }
          }
          updates.status = nextStatus;
        } else {
          return res.status(400).json({ error: "Invalid status for Epic." });
        }
      } else {
        if (
          [
            "backlog",
            "todo",
            "in_progress",
            "review",
            "testing",
            "done",
          ].includes(nextStatus)
        ) {
          updates.status = nextStatus;
        }
      }
    }

    if (updates.status && updates.status !== task.status) {
      task.auditHistory.push({
        action: "STATUS_CHANGED",
        performedBy: req.user.id,
        details: `Status changed from ${task.status} to ${updates.status}`,
        timestamp: new Date(),
      });
      updates.auditHistory = task.auditHistory;
    }

    updates.emailNotificationVersion = (task.emailNotificationVersion || 0) + 1;
    const previousSprintId = task.sprintId ? String(task.sprintId) : null;
    const updated = await Task.findByIdAndUpdate(req.params.id, updates, {
      new: true,
    })
      .populate("assigneeIds", "name email avatar designation")
      .populate("assigneeId", "name email avatar designation")
      .populate("projectId");

    const nextSprintId = updated.sprintId ? String(updated.sprintId) : null;
    if (previousSprintId !== nextSprintId) {
      if (previousSprintId)
        await recordSprintScopeChange(
          previousSprintId,
          updated,
          "removed",
          req.user.id,
          previousSprintId,
          nextSprintId,
        );
      if (nextSprintId)
        await recordSprintScopeChange(
          nextSprintId,
          updated,
          "added",
          req.user.id,
          previousSprintId,
          nextSprintId,
        );
    }

    const oldAssignees = getTaskAssigneeIds(task);
    const newAssignees = getTaskAssigneeIds(updated);
    const project = updated.projectId?._id
      ? await Project.findById(updated.projectId._id).select("lead").lean()
      : null;
    const taskHref = `/admin/tasks/${updated._id}`;
    for (const removedId of oldAssignees.filter(
      (id) => !newAssignees.includes(id),
    ))
      await sendNotification(
        removedId,
        "Task assignment changed",
        `You are no longer assigned to ${updated.taskId}: "${updated.title}".`,
        "task_reassigned",
        req.io,
        {
          relatedType: "task",
          relatedId: updated._id,
          href: "/employee/tasks",
          dedupeKey: `removed:${updated.emailNotificationVersion}`,
        },
      );
    for (const addedId of newAssignees.filter(
      (id) => !oldAssignees.includes(id),
    ))
      await sendNotification(
        addedId,
        "Task assigned",
        `You have been assigned to ${updated.taskId}: "${updated.title}".`,
        "task_reassigned",
        req.io,
        {
          relatedType: "task",
          relatedId: updated._id,
          href: `/employee/tasks/${updated._id}`,
          dedupeKey: `assigned:${updated.emailNotificationVersion}`,
        },
      );
    if (isBlocked === true && !task.isBlocked) {
      const recipients = [
        ...new Set([
          ...(project?.lead ? [String(project.lead)] : []),
          ...(
            await User.find({ role: { $in: ["admin", "ADMIN"] } }).distinct(
              "_id",
            )
          ).map(String),
        ]),
      ];
      for (const recipient of recipients)
        await sendNotification(
          recipient,
          "Task blocked",
          `${updated.taskId}: "${updated.title}"${updated.blockReason ? ` — ${updated.blockReason}` : ""}`,
          "blocker_reported",
          req.io,
          {
            relatedType: "task",
            relatedId: updated._id,
            href: taskHref,
            dedupeKey: `blocked:${updated._id}:${updated.emailNotificationVersion || 0}`,
          },
        );
    }
    if (
      updates.status === "review" &&
      task.status !== "review" &&
      updated.reviewerId
    )
      await sendNotification(
        updated.reviewerId,
        "Task ready for review",
        `${updated.taskId}: "${updated.title}" is ready for review.`,
        "ready_for_review",
        req.io,
        {
          relatedType: "task",
          relatedId: updated._id,
          href: taskHref,
          dedupeKey: `review:${updated.emailNotificationVersion}`,
        },
      );

    SocketService.emitTaskChange("task_updated", updated);
    const auditedFields = [
      "title",
      "description",
      "priority",
      "storyPoints",
      "type",
      "dueDate",
      "startDate",
      "estimatedHours",
      "status",
      "dependencies",
      "labels",
      "acceptanceCriteria",
      "assigneeIds",
      "parentTaskId",
      "sprintId",
      "isBlocked",
      "blockReason",
    ];
    const previousValue = Object.fromEntries(
      auditedFields
        .filter((field) => updates[field] !== undefined)
        .map((field) => [field, task[field]]),
    );
    const newValue = Object.fromEntries(
      auditedFields
        .filter((field) => updates[field] !== undefined)
        .map((field) => [field, updated[field]]),
    );
    await logAudit(
      req.user.id,
      req.user.name || "User",
      "TASK_UPDATED",
      "Tasks",
      `Updated task ${updated.taskId}`,
      {
        affectedType: "Task",
        affectedId: updated._id,
        previousValue,
        newValue,
      },
    );

    res.json(serializeTaskAssignees(updated));
  } catch (err) {
    if (err.name === "ValidationError" || err.name === "CastError") {
      return res.status(400).json({ error: err.message });
    }
    res.status(500).json({ error: err.message });
  }
};

const updateAssigneeCompletion = async (req, res) => {
  try {
    const task = await Task.findById(req.params.id);
    if (!task) return res.status(404).json({ error: "Task not found" });
    const isAssignee = getTaskAssigneeIds(task).includes(String(req.user.id));
    const isAdmin = String(req.user?.role || "").toLowerCase() === "admin";
    if (!isAssignee && !isAdmin) {
      return res.status(403).json({ error: "Access denied" });
    }

    const { completed } = req.body;
    const userId = req.user.id;
    let completion = task.assigneeCompletions.find(
      (c) => String(c.user) === String(userId),
    );
    if (!completion) {
      task.assigneeCompletions.push({
        user: userId,
        completed: Boolean(completed),
        completedAt: completed ? new Date() : null,
      });
    } else {
      completion.completed = Boolean(completed);
      completion.completedAt = completed ? new Date() : null;
    }

    const allCompleted =
      task.assigneeCompletions.length > 0 &&
      task.assigneeCompletions.every((c) => c.completed);
    if (allCompleted) {
      task.status = "done";
    } else if (task.status === "done" && !allCompleted) {
      task.status = "in_progress";
    }

    await task.save();
    const populated = await Task.findById(task._id)
      .populate("assigneeIds", "name email avatar designation")
      .populate("assigneeId", "name email avatar designation")
      .populate("projectId");

    SocketService.emitTaskChange("task_updated", populated);
    res.json(serializeTaskAssignees(populated));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

const markTaskCompleted = async (req, res) => {
  try {
    const task = await Task.findById(req.params.id);
    if (!task) return res.status(404).json({ error: "Task not found" });
    const isAssignee = getTaskAssigneeIds(task).includes(String(req.user.id));
    const isAdmin = String(req.user?.role || "").toLowerCase() === "admin";
    if (!isAssignee && !isAdmin) {
      return res.status(403).json({ error: "Access denied" });
    }

    task.status = "done";
    task.assigneeCompletions.forEach((c) => {
      c.completed = true;
      c.completedAt = new Date();
    });

    await task.save();
    const populated = await Task.findById(task._id)
      .populate("assigneeIds", "name email avatar designation")
      .populate("assigneeId", "name email avatar designation")
      .populate("projectId");

    SocketService.emitTaskChange("task_updated", populated);
    res.json(serializeTaskAssignees(populated));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

const deleteTask = async (req, res) => {
  try {
    if (String(req.user?.role || "").toLowerCase() !== "admin") {
      return res.status(403).json({ error: "Admin access required" });
    }
    const task = await Task.findById(req.params.id);
    if (!task) return res.status(404).json({ error: "Task not found" });
    const owningProject = await Project.findById(task.projectId)
      .select("status")
      .lean();
    if (["Completed", "Archived"].includes(String(owningProject?.status || "")))
      return res
        .status(409)
        .json({
          error:
            "Work items in completed or archived projects are retained for historical records.",
        });
    const Sprint = require("../models/Sprint");
    const sprint = task.sprintId
      ? await Sprint.findById(task.sprintId).select("status").lean()
      : null;
    if (String(sprint?.status || "").toLowerCase() === "completed") {
      return res
        .status(409)
        .json({
          error: "Task cannot be deleted because its sprint is completed.",
        });
    }

    const childCount = await Task.countDocuments({ parentTaskId: task._id });
    if (childCount > 0) {
      return res
        .status(409)
        .json({
          error:
            "Cannot delete work item because it has active child items. Delete or reassign child items first.",
        });
    }
    await Task.deleteOne({ _id: task._id });
    if (task.sprintId)
      await recordSprintScopeChange(
        task.sprintId,
        task,
        "removed",
        req.user.id,
        task.sprintId,
        null,
      );
    SocketService.emitTaskChange("task_deleted", {
      _id: String(task._id),
      taskId: task.taskId,
    });
    await logAudit(
      req.user.id,
      req.user.name || "Admin",
      "TASK_DELETED",
      "Tasks",
      `Deleted task ${task.taskId}: ${task.title}`,
      {
        affectedType: "Task",
        affectedId: task._id,
        previousValue: {
          taskId: task.taskId,
          title: task.title,
          status: task.status,
          assigneeIds: task.assigneeIds,
          sprintId: task.sprintId,
        },
      },
    );
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

const handleApprovalAction = async (req, res) => {
  res.json({ success: true });
};
const addComment = async (req, res) => {
  try {
    const text = String(req.body.text || "").trim();
    if (!text)
      return res.status(400).json({ error: "Comment text is required." });
    const task = await Task.findById(req.params.id);
    if (!task) return res.status(404).json({ error: "Task not found." });
    if (
      String(req.user.role || "").toLowerCase() === "employee" &&
      !getTaskAssigneeIds(task).includes(String(req.user.id))
    )
      return res
        .status(403)
        .json({ error: "You can only comment on tasks assigned to you." });
    const comment = { author: req.user.id, text, createdAt: new Date() };
    task.comments.push(comment);
    task.auditHistory.push({
      action: "COMMENT_ADDED",
      performedBy: req.user.id,
      details: `Comment added to ${task.taskId}`,
      timestamp: new Date(),
    });
    await task.save();
    const mentionTokens = [
      ...new Set(
        (text.match(/@[A-Za-z0-9._-]+/g) || []).map((value) =>
          value.slice(1).toLowerCase(),
        ),
      ),
    ];
    if (mentionTokens.length || text.includes("@")) {
      const project = await Project.findById(task.projectId)
        .select("members lead")
        .lean();
      const candidateIds = [
        ...new Set([
          ...(project?.members || []).map(String),
          ...(project?.lead ? [String(project.lead)] : []),
          ...getTaskAssigneeIds(task),
        ]),
      ];
      const candidates = await User.find({
        _id: { $in: candidateIds, $ne: req.user.id },
      }).select("_id role name email employeeId");
      const normalizedText = text.toLowerCase();
      const mentioned = candidates.filter((user) =>
        [user.name, user.email, user.employeeId]
          .filter(Boolean)
          .some((value) =>
            normalizedText.includes(`@${String(value).toLowerCase()}`),
          ),
      );
      const savedComment = task.comments[task.comments.length - 1];
      for (const user of mentioned)
        await sendNotification(
          user._id,
          "You were mentioned",
          `${req.user.name || "A teammate"} mentioned you on ${task.taskId}.`,
          "mention",
          req.io,
          {
            relatedType: "task",
            relatedId: task._id,
            href:
              String(user.role).toLowerCase() === "admin"
                ? `/admin/tasks/${task._id}`
                : `/employee/tasks/${task._id}`,
            dedupeKey: `mention:${savedComment._id}`,
          },
        );
    }
    const updated = await Task.findById(task._id)
      .populate("comments.author", "name avatar")
      .lean();
    SocketService.emitTaskChange("task_updated", updated);
    res.status(201).json(updated.comments[updated.comments.length - 1]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};
const addWorkLog = async (req, res) => {
  res.status(501).json({ error: "Use the work-logs API to record time." });
};
const addAttachment = async (req, res) => {
  try {
    if (!req.file)
      return res.status(400).json({ error: "Choose a file to upload." });
    const {
      uploadFileToCloudinary,
    } = require("../infrastructure/storage/cloudinaryService");
    const uploaded = await uploadFileToCloudinary(
      req.file.path,
      "kaizensprint_task_attachments",
    );
    const task = await Task.findById(req.params.id);
    if (!task) return res.status(404).json({ error: "Task not found." });
    if (
      String(req.user.role || "").toLowerCase() === "employee" &&
      !getTaskAssigneeIds(task).includes(String(req.user.id))
    )
      return res
        .status(403)
        .json({ error: "You can only attach files to tasks assigned to you." });
    const attachment = {
      name: req.file.originalname,
      url: uploaded.url,
      publicId: uploaded.publicId,
      fileSize: req.file.size,
      uploadedBy: req.user.id,
      uploadedAt: new Date(),
    };
    task.attachments.push(attachment);
    task.auditHistory.push({
      action: "ATTACHMENT_ADDED",
      performedBy: req.user.id,
      details: `Attachment added to ${task.taskId}`,
      timestamp: new Date(),
    });
    await task.save();
    SocketService.emitTaskChange("task_updated", task);
    res.status(201).json(task.attachments[task.attachments.length - 1]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};
const deleteAttachment = async (req, res) => {
  try {
    const task = await Task.findById(req.params.id);
    if (!task) return res.status(404).json({ error: "Task not found." });
    if (
      String(req.user.role || "").toLowerCase() === "employee" &&
      !getTaskAssigneeIds(task).includes(String(req.user.id))
    )
      return res
        .status(403)
        .json({
          error: "You can only remove attachments from tasks assigned to you.",
        });
    const attachment = task.attachments.find(
      (item) => String(item._id) === String(req.params.attachmentId),
    );
    if (!attachment)
      return res.status(404).json({ error: "Attachment not found." });
    if (attachment.publicId) {
      const {
        cloudinary,
      } = require("../infrastructure/storage/cloudinaryService");
      await cloudinary.uploader
        .destroy(attachment.publicId, { resource_type: "auto" })
        .catch(() => {});
    }
    task.attachments = task.attachments.filter(
      (item) => String(item._id) !== String(req.params.attachmentId),
    );
    await task.save();
    SocketService.emitTaskChange("task_updated", task);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

const reorderTasks = async (req, res) => {
  try {
    const ids = req.body.taskIds;
    if (!Array.isArray(ids) || ids.some((id) => !mongoose.isValidObjectId(id)))
      return res
        .status(400)
        .json({ error: "Provide a valid ordered list of task IDs." });
    const records = await Task.find({ _id: { $in: ids } })
      .select("_id projectId sprintId")
      .lean();
    if (records.length !== ids.length)
      return res
        .status(404)
        .json({ error: "One or more tasks were not found." });
    const scope = new Set(
      records.map((task) => `${task.projectId}:${task.sprintId || "backlog"}`),
    );
    if (scope.size !== 1)
      return res
        .status(400)
        .json({
          error:
            "Reordered items must belong to the same project and sprint/backlog.",
        });
    await Promise.all(
      ids.map((id, index) =>
        Task.updateOne({ _id: id }, { $set: { orderIndex: index + 1 } }),
      ),
    );
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

const bulkUpdateTasks = async (req, res) => {
  try {
    const ids = req.body.taskIds;
    const { status, priority, assigneeId } = req.body.updates || {};
    if (
      !Array.isArray(ids) ||
      !ids.length ||
      ids.some((id) => !mongoose.isValidObjectId(id))
    )
      return res.status(400).json({ error: "Select one or more valid tasks." });
    if (
      status !== undefined &&
      !["backlog", "todo", "in_progress", "review", "testing", "done"].includes(
        status,
      )
    )
      return res.status(400).json({ error: "Unsupported task status." });
    if (
      priority !== undefined &&
      !["low", "medium", "high", "urgent", "critical"].includes(priority)
    )
      return res.status(400).json({ error: "Unsupported task priority." });
    const records = await Task.find({ _id: { $in: ids } });
    if (records.length !== new Set(ids.map(String)).size)
      return res
        .status(404)
        .json({ error: "One or more tasks were not found." });
    if (assigneeId) {
      const employee = await User.findById(assigneeId).select(
        "role accountStatus status deletedAt",
      );
      if (!activeEmployee(employee))
        return res.status(400).json({ error: "Choose an active employee." });
      const projects = await Project.find({
        _id: {
          $in: [...new Set(records.map((task) => String(task.projectId)))],
        },
      })
        .select("lead members")
        .lean();
      if (
        projects.some(
          (project) =>
            ![
              String(project.lead),
              ...(project.members || []).map(String),
            ].includes(String(assigneeId)),
        )
      )
        return res
          .status(400)
          .json({
            error: "The employee must belong to every selected task project.",
          });
    }
    for (const task of records) {
      if (status !== undefined) task.status = status;
      if (priority !== undefined) task.priority = priority;
      if (assigneeId !== undefined) {
        task.assigneeIds = assigneeId ? [assigneeId] : [];
        task.assigneeCompletions = assigneeId
          ? [{ user: assigneeId, completed: false, completedAt: null }]
          : [];
      }
      task.auditHistory.push({
        action: "TASK_BULK_UPDATED",
        performedBy: req.user.id,
        details: "Task updated through bulk action.",
        timestamp: new Date(),
      });
      await task.save();
      SocketService.emitTaskChange("task_updated", task);
    }
    res.json({ success: true, updatedCount: records.length });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

module.exports = {
  getTasks,
  getTaskById,
  createTask,
  updateTask,
  updateAssigneeCompletion,
  markTaskCompleted,
  deleteTask,
  handleApprovalAction,
  addComment,
  addWorkLog,
  addAttachment,
  deleteAttachment,
  reorderTasks,
  bulkUpdateTasks,
};
