const Project = require("../models/Project");
const Task = require("../models/Task");
const Sprint = require("../models/Sprint");
const Bug = require("../models/Bug");
const User = require("../models/User");
const mongoose = require("mongoose");
const { getProjectMetrics } = require("../services/projectMetrics");
const { sendNotification, logAudit } = require("../utils/notifier");
const {
  queueAssignmentEmail,
} = require("../services/EmailNotificationService");
const { sumEstimatedHours } = require("../utils/workItemEffort");

const collectProjectCompletionData = async (project) => {
  const [items, bugs, sprints] = await Promise.all([
    Task.find({ projectId: project._id })
      .select("taskId title type status estimatedHours workLogs")
      .lean(),
    Bug.find({ projectId: project._id })
      .select("bugId title workflowStatus severity timeLogs")
      .lean(),
    Sprint.find({
      $or: [
        { projectId: project._id },
        { _id: { $in: project.sprintIds || [] } },
      ],
    })
      .select("sprintId name status")
      .lean(),
  ]);
  const epics = items.filter(
    (item) => String(item.type).toLowerCase() === "epic",
  );
  const stories = items.filter(
    (item) => String(item.type).toLowerCase() === "story",
  );
  const tasks = items.filter(
    (item) => !["epic", "story"].includes(String(item.type).toLowerCase()),
  );
  const incompleteTasks = tasks.filter(
    (item) => String(item.status).toLowerCase() !== "done",
  );
  const resolvedBugStates = new Set([
    "verified",
    "closed",
    "rejected",
    "duplicate",
  ]);
  const unresolvedBugs = bugs.filter(
    (bug) =>
      !resolvedBugStates.has(String(bug.workflowStatus || "").toLowerCase()),
  );
  const estimatedHours = sumEstimatedHours(items);
  const actualTaskHours = items.reduce(
    (sum, item) =>
      sum +
      (item.workLogs || []).reduce(
        (total, entry) => total + (Number(entry.hours) || 0),
        0,
      ),
    0,
  );
  const actualBugHours = bugs.reduce(
    (sum, bug) =>
      sum +
      (bug.timeLogs || []).reduce(
        (total, entry) => total + (Number(entry.hours) || 0),
        0,
      ),
    0,
  );
  return {
    generatedAt: new Date(),
    project: {
      id: project._id,
      key: project.key,
      name: project.name,
      status: project.status,
    },
    summary: {
      epics: epics.length,
      stories: stories.length,
      tasks: tasks.length,
      completedTasks: tasks.filter(
        (item) => String(item.status).toLowerCase() === "done",
      ).length,
      incompleteTasks: incompleteTasks.length,
      bugs: bugs.length,
      unresolvedBugs: unresolvedBugs.length,
      sprints: sprints.length,
      estimatedHours,
      actualHours: actualTaskHours + actualBugHours,
    },
    epics,
    stories,
    incompleteTasks,
    unresolvedBugs,
    sprints,
  };
};

const getProjectCompletionReview = async (req, res) => {
  try {
    const project = await Project.findById(req.params.id);
    if (!project) return res.status(404).json({ error: "Project not found." });
    res.json({
      projectId: project._id,
      status: project.status,
      completionReview: project.completionReview,
      report: await collectProjectCompletionData(project),
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

const completeProject = async (req, res) => {
  try {
    if (String(req.user?.role || "").toLowerCase() !== "admin")
      return res.status(403).json({ error: "Admin access required." });
    const project = await Project.findById(req.params.id);
    if (!project) return res.status(404).json({ error: "Project not found." });
    if (project.status === "Archived")
      return res
        .status(409)
        .json({ error: "Archived projects cannot be completed again." });
    if (project.status === "Completed")
      return res.status(409).json({ error: "Project is already completed." });
    if (req.body.acceptanceCriteriaVerified !== true)
      return res
        .status(400)
        .json({
          error: "Verify the project acceptance criteria before completion.",
        });
    const deliveryNotes = String(req.body.deliveryNotes || "").trim();
    if (deliveryNotes.length < 10)
      return res
        .status(400)
        .json({ error: "Add final delivery notes (at least 10 characters)." });
    const report = await collectProjectCompletionData(project);
    const exceptions = Array.isArray(req.body.approvedExceptions)
      ? req.body.approvedExceptions
      : [];
    const exceptionKeys = new Set(
      exceptions
        .filter(
          (item) =>
            item?.recordType &&
            item?.recordId &&
            String(item.reason || "").trim(),
        )
        .map(
          (item) =>
            `${String(item.recordType).toLowerCase()}:${String(item.recordId)}`,
        ),
    );
    const unapproved = [
      ...report.incompleteTasks.map((item) => ({
        recordType: "task",
        recordId: String(item._id),
        title: item.title,
      })),
      ...report.unresolvedBugs.map((item) => ({
        recordType: "bug",
        recordId: String(item._id),
        title: item.title,
      })),
    ].filter(
      (item) => !exceptionKeys.has(`${item.recordType}:${item.recordId}`),
    );
    if (unapproved.length)
      return res
        .status(409)
        .json({
          error:
            "Every incomplete task and unresolved bug needs an approved exception before completion.",
          unapproved,
        });
    const approvedExceptions = exceptions.map((item) => ({
      recordType: String(item.recordType),
      recordId: String(item.recordId),
      reason: String(item.reason).trim(),
    }));
    const previousStatus = project.status;
    project.status = "Completed";
    project.completionReview = {
      acceptanceCriteriaVerified: true,
      deliveryNotes,
      approvedExceptions,
      reviewedBy: req.user.id,
      completedAt: new Date(),
      archivedAt: null,
      snapshot: report,
    };
    await project.save();
    await logAudit(
      req.user.id,
      req.user.name || "Admin",
      "PROJECT_COMPLETED",
      "Projects",
      `Completed project ${project.name} [${project.key}]`,
      {
        affectedType: "Project",
        affectedId: project._id,
        previousValue: { status: previousStatus },
        newValue: {
          status: project.status,
          acceptanceCriteriaVerified: true,
          deliveryNotes,
          approvedExceptions,
          completionSnapshot: report,
        },
      },
    );
    if (req.io) req.io.emit("project_updated", project);
    res.json(project);
  } catch (err) {
    res
      .status(err.name === "ValidationError" ? 400 : 500)
      .json({ error: err.message });
  }
};

const getFinalProjectReport = async (req, res) => {
  try {
    const project = await Project.findById(req.params.id);
    if (!project) return res.status(404).json({ error: "Project not found." });
    const report =
      project.completionReview?.snapshot ||
      (await collectProjectCompletionData(project));
    res.json({ ...report, completionReview: project.completionReview || null });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

const archiveProject = async (req, res) => {
  try {
    if (String(req.user?.role || "").toLowerCase() !== "admin")
      return res.status(403).json({ error: "Admin access required." });
    const project = await Project.findById(req.params.id);
    if (!project) return res.status(404).json({ error: "Project not found." });
    if (project.status !== "Completed")
      return res
        .status(409)
        .json({ error: "Only completed projects can be archived." });
    const previousStatus = project.status;
    project.status = "Archived";
    project.completionReview.archivedAt = new Date();
    await project.save();
    await logAudit(
      req.user.id,
      req.user.name || "Admin",
      "PROJECT_ARCHIVED",
      "Projects",
      `Archived project ${project.name} [${project.key}]`,
      {
        affectedType: "Project",
        affectedId: project._id,
        previousValue: { status: previousStatus },
        newValue: {
          status: project.status,
          archivedAt: project.completionReview.archivedAt,
        },
      },
    );
    if (req.io) req.io.emit("project_updated", project);
    res.json(project);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

const getProjects = async (req, res) => {
  try {
    const filter =
      String(req.user?.role || "").toLowerCase() === "admin"
        ? {}
        : { $or: [{ lead: req.user.id }, { members: req.user.id }] };
    const projects = await Project.find(filter)
      .populate("lead", "name email avatar designation employeeId role")
      .populate("members", "name email avatar designation employeeId role")
      .populate("sprintIds", "_id name status startDate endDate")
      .lean();
    const metrics = await getProjectMetrics(
      projects.map((project) => project._id),
    );
    res.json(
      projects.map((project) => ({
        ...project,
        ...(metrics.get(String(project._id)) || {}),
      })),
    );
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

const createProject = async (req, res) => {
  try {
    if (String(req.user.role).toLowerCase() !== "admin") {
      return res.status(403).json({ error: "Admin access required" });
    }

    const {
      name,
      key,
      description,
      lead,
      members,
      sprintIds,
      startDate,
      endDate,
      priority,
      methodology,
      status,
      projectColor,
    } = req.body;

    if (!String(name || "").trim() || !String(key || "").trim() || !lead) {
      return res
        .status(400)
        .json({
          error: "Complete all required fields (Name, Key, Project Lead).",
        });
    }

    const rawSprints = Array.isArray(sprintIds)
      ? sprintIds
      : req.body.sprintId
        ? [req.body.sprintId]
        : [];
    const sprintsArray = rawSprints.filter(
      (id) => id && mongoose.Types.ObjectId.isValid(String(id)),
    );
    for (const sprintId of sprintsArray) {
      const sprintExists = await Sprint.exists({ _id: sprintId });
      if (!sprintExists) {
        return res
          .status(404)
          .json({ error: `Associated sprint not found: ${sprintId}` });
      }
    }

    const normStartDate = startDate ? String(startDate).trim() : "";
    const normEndDate = endDate ? String(endDate).trim() : "";
    if (
      (normStartDate && Number.isNaN(Date.parse(normStartDate))) ||
      (normEndDate && Number.isNaN(Date.parse(normEndDate)))
    ) {
      return res
        .status(400)
        .json({ error: "Project dates must be valid dates." });
    }
    if (
      normStartDate &&
      normEndDate &&
      new Date(normStartDate) > new Date(normEndDate)
    ) {
      return res
        .status(400)
        .json({ error: "Start Date cannot be later than Expected End Date." });
    }

    const normalizedKey = String(key).toUpperCase().trim();
    const existingKey = await Project.findOne({ key: normalizedKey });
    if (existingKey) {
      return res
        .status(400)
        .json({
          error: `Project key "${normalizedKey}" already exists. Please choose a unique key.`,
        });
    }

    const memberList = Array.isArray(members) ? [...members] : [];
    if (lead && !memberList.includes(lead)) {
      memberList.push(lead);
    }

    const created = await Project.create({
      name: String(name).trim(),
      key: normalizedKey,
      description: String(description || "").trim(),
      lead,
      members: memberList,
      sprintIds: sprintsArray,
      startDate: normStartDate,
      endDate: normEndDate,
      priority: priority || "High",
      methodology: methodology || "Scrum",
      status: status || "Active",
      projectColor: projectColor || "from-indigo-500 to-purple-500",
    });

    const populated = await Project.findById(created._id)
      .populate("lead", "name email avatar designation employeeId role")
      .populate("members", "name email avatar designation employeeId role")
      .populate("sprintIds", "_id name status startDate endDate");

    if (populated.members && populated.members.length > 0) {
      for (const member of populated.members) {
        await sendNotification(
          member._id,
          "Project Assignment",
          `You have been assigned to project: "${populated.name}" (${populated.key}).`,
          "project_assigned",
          req.io,
          {
            relatedType: "project",
            relatedId: populated._id,
            href: "/employee/projects",
            dedupeKey: `project-assignment:${populated.emailNotificationVersion || 1}`,
          },
        );
      }
    }
    const leadId = String(populated.lead?._id || populated.lead);
    const memberIds = (populated.members || [])
      .map((member) => String(member._id || member))
      .filter((id) => id !== leadId);
    if (leadId)
      await queueAssignmentEmail({
        eventType: "project_lead_assigned",
        sourceType: "project",
        sourceId: created._id,
        recipientIds: [leadId],
        actorId: req.user.id,
        eventVersion: created.emailNotificationVersion,
      });
    if (memberIds.length)
      await queueAssignmentEmail({
        eventType: "project_assigned",
        sourceType: "project",
        sourceId: created._id,
        recipientIds: memberIds,
        actorId: req.user.id,
        eventVersion: created.emailNotificationVersion,
      });

    await logAudit(
      req.user.id,
      req.user.name || "Admin",
      "PROJECT_CREATED",
      "Projects",
      `Created new project: ${populated.name} [${populated.key}]`,
      {
        affectedType: "Project",
        affectedId: populated._id,
        newValue: {
          name: populated.name,
          key: populated.key,
          status: populated.status,
          lead: populated.lead?._id || populated.lead,
          members: populated.members?.map((member) => member._id || member),
          startDate: populated.startDate,
          endDate: populated.endDate,
        },
      },
    );

    if (req.io) {
      req.io.emit("project_created", populated);
    }

    res.json(populated);
  } catch (err) {
    if (err.name === "ValidationError" || err.name === "CastError") {
      return res.status(400).json({ error: err.message });
    }
    res.status(500).json({ error: err.message });
  }
};

const updateProject = async (req, res) => {
  try {
    if (String(req.user.role).toLowerCase() !== "admin") {
      return res.status(403).json({ error: "Admin access required" });
    }

    const { id } = req.params;
    const { startDate, endDate, key, sprintIds } = req.body;

    if (sprintIds !== undefined) {
      const rawSprints = Array.isArray(sprintIds) ? sprintIds : [sprintIds];
      const sprintsArray = rawSprints.filter(
        (sid) => sid && mongoose.Types.ObjectId.isValid(String(sid)),
      );
      for (const sprintId of sprintsArray) {
        const sprintExists = await Sprint.exists({ _id: sprintId });
        if (!sprintExists) {
          return res
            .status(404)
            .json({ error: `Associated sprint not found: ${sprintId}` });
        }
      }
      req.body.sprintIds = sprintsArray;
    }

    const normStartDate =
      startDate !== undefined ? String(startDate).trim() : undefined;
    const normEndDate =
      endDate !== undefined ? String(endDate).trim() : undefined;
    if (
      normStartDate &&
      normEndDate &&
      new Date(normStartDate) > new Date(normEndDate)
    ) {
      return res
        .status(400)
        .json({ error: "Start Date cannot be later than Expected End Date." });
    }

    if (key) {
      const normalizedKey = String(key).toUpperCase().trim();
      const existingKey = await Project.findOne({
        key: normalizedKey,
        _id: { $ne: id },
      });
      if (existingKey) {
        return res
          .status(400)
          .json({ error: `Project key "${normalizedKey}" already exists.` });
      }
      req.body.key = normalizedKey;
    }

    const before = await Project.findById(id).lean();
    if (!before) return res.status(404).json({ error: "Project not found" });
    if (["Completed", "Archived"].includes(String(req.body.status || "")))
      return res
        .status(409)
        .json({
          error:
            "Use the project completion review and archive workflow to complete or archive a project.",
        });
    const updateData = { ...req.body };
    delete updateData.completionReview;
    if (normStartDate !== undefined) updateData.startDate = normStartDate;
    if (normEndDate !== undefined) updateData.endDate = normEndDate;
    delete updateData.emailNotificationVersion;
    const leadChanged =
      updateData.lead && String(updateData.lead) !== String(before.lead);
    const newMembers = Array.isArray(updateData.members)
      ? updateData.members.filter(
          (memberId) =>
            !(before.members || []).some(
              (existing) => String(existing) === String(memberId),
            ),
        )
      : [];
    const newAssignmentIds = [
      ...new Set([
        ...newMembers.map(String),
        ...(leadChanged ? [String(updateData.lead)] : []),
      ]),
    ];
    if (newAssignmentIds.length) {
      const employees = await User.find({ _id: { $in: newAssignmentIds } })
        .select("_id role accountStatus status deletedAt")
        .lean();
      if (
        employees.length !== newAssignmentIds.length ||
        employees.some(
          (employee) =>
            String(employee.role || "").toLowerCase() !== "employee" ||
            employee.deletedAt ||
            ["inactive", "archived"].includes(
              String(employee.accountStatus || "").toLowerCase(),
            ) ||
            ["inactive", "archived"].includes(
              String(employee.status || "").toLowerCase(),
            ),
        )
      )
        return res
          .status(400)
          .json({
            error:
              "New project members and project lead must be active employees.",
          });
    }
    const endDateChanged =
      updateData.endDate &&
      String(updateData.endDate) !== String(before.endDate);
    if (leadChanged || newMembers.length || endDateChanged)
      updateData.emailNotificationVersion =
        (before.emailNotificationVersion || 0) + 1;
    const updated = await Project.findByIdAndUpdate(id, updateData, {
      new: true,
    })
      .populate("lead", "name email avatar designation employeeId role")
      .populate("members", "name email avatar designation employeeId role")
      .populate("sprintIds", "_id name status startDate endDate");

    const newLeadId = leadChanged
      ? String(updated.lead?._id || updated.lead)
      : "";
    const memberIds = [
      ...new Set([
        ...newMembers.map(String),
        ...(newLeadId ? [newLeadId] : []),
      ]),
    ];
    for (const memberId of memberIds)
      await sendNotification(
        memberId,
        "Project Assignment",
        `You have been assigned to project: "${updated.name}" (${updated.key}).`,
        "project_assigned",
        req.io,
        {
          relatedType: "project",
          relatedId: updated._id,
          href: "/employee/projects",
          dedupeKey: `project-assignment:${updated.emailNotificationVersion}`,
        },
      );
    if (newLeadId)
      await queueAssignmentEmail({
        eventType: "project_lead_assigned",
        sourceType: "project",
        sourceId: id,
        recipientIds: [newLeadId],
        actorId: req.user.id,
        eventVersion: updated.emailNotificationVersion,
      });
    const others = memberIds.filter((memberId) => memberId !== newLeadId);
    if (others.length)
      await queueAssignmentEmail({
        eventType: "project_assigned",
        sourceType: "project",
        sourceId: id,
        recipientIds: others,
        actorId: req.user.id,
        eventVersion: updated.emailNotificationVersion,
      });
    if (endDateChanged) {
      const recipients = [
        ...new Set([
          String(updated.lead?._id || updated.lead),
          ...(updated.members || []).map((member) =>
            String(member._id || member),
          ),
        ]),
      ];
      await queueAssignmentEmail({
        eventType: "project_deadline_changed",
        sourceType: "project",
        sourceId: id,
        recipientIds: recipients,
        actorId: req.user.id,
        details: { endDate: updated.endDate },
        eventVersion: updated.emailNotificationVersion,
      });
    }

    await logAudit(
      req.user.id,
      req.user.name || "Admin",
      "PROJECT_UPDATED",
      "Projects",
      `Updated project details for ${updated.name}`,
      {
        affectedType: "Project",
        affectedId: updated._id,
        previousValue: Object.fromEntries(
          Object.keys(updateData).map((field) => [field, before[field]]),
        ),
        newValue: Object.fromEntries(
          Object.keys(updateData).map((field) => [
            field,
            updated[field]?._id || updated[field],
          ]),
        ),
      },
    );

    if (req.io) {
      req.io.emit("project_updated", updated);
    }

    res.json(updated);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

const deleteProject = async (req, res) => {
  try {
    if (String(req.user?.role || "").toLowerCase() !== "admin") {
      return res.status(403).json({ error: "Admin access required" });
    }

    const project = await Project.findById(req.params.id);
    if (!project) return res.status(404).json({ error: "Project not found" });
    if (["Completed", "Archived"].includes(project.status))
      return res
        .status(409)
        .json({
          error:
            "Completed project records are retained and cannot be deleted.",
        });

    const [hasTasks, hasBugs, hasSprints] = await Promise.all([
      Task.exists({ projectId: project._id }),
      Bug.exists({ projectId: project._id }),
      Sprint.exists({
        $or: [
          { projectId: project._id },
          { _id: { $in: project.sprintIds || [] } },
        ],
      }),
    ]);
    const dependencies = [
      hasTasks && "tasks",
      hasBugs && "bugs",
      hasSprints && "sprints",
    ].filter(Boolean);

    if (dependencies.length) {
      return res.status(409).json({
        error: `This project cannot be deleted while it has ${dependencies.join(", ")}. This protects its historical records.`,
      });
    }

    await Project.deleteOne({ _id: project._id });
    await logAudit(
      req.user.id,
      req.user.name || "Admin",
      "PROJECT_DELETED",
      "Projects",
      `Deleted project: ${project.name} [${project.key}]`,
    );
    if (req.io)
      req.io.emit("project_deleted", {
        _id: String(project._id),
        key: project.key,
      });

    return res.json({
      success: true,
      message: "Project deleted successfully.",
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};

module.exports = {
  getProjects,
  createProject,
  updateProject,
  deleteProject,
  getProjectCompletionReview,
  completeProject,
  getFinalProjectReport,
  archiveProject,
};
