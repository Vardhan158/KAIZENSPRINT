const mongoose = require("mongoose");
const Bug = require("../models/Bug");
const User = require("../models/User");
const Project = require("../models/Project");
const Task = require("../models/Task");
const Sprint = require("../models/Sprint");
const { sendNotification, logAudit } = require("../utils/notifier");
const {
  queueAssignmentEmail,
} = require("../services/EmailNotificationService");
const {
  uploadFileToCloudinary,
  cloudinary,
} = require("../infrastructure/storage/cloudinaryService");

const isAdmin = (req) => String(req.user?.role || "").toLowerCase() === "admin";
const isActiveEmployee = (user) =>
  user &&
  ["employee", "admin"].includes(String(user.role || "").toLowerCase()) &&
  !user.deletedAt &&
  String(user.accountStatus || "active").toLowerCase() === "active" &&
  String(user.status || "active").toLowerCase() === "active";
const pushHistory = (bug, action, details, userId) =>
  bug.history.push({
    action,
    details: String(details || ""),
    performedBy: userId,
    createdAt: new Date(),
  });
const populateBug = (query) =>
  query
    .populate("assignedTo", "name email avatar designation")
    .populate("qaReviewer", "name email avatar designation")
    .populate("reportedBy", "name email avatar")
    .populate("projectId", "_id name key status members lead")
    .populate("taskId", "title taskId type")
    .populate("storyId", "title taskId type")
    .populate("epicId", "title taskId epicCode type")
    .populate("sprintId", "name sprintId status")
    .populate("timeLogs.author", "name avatar")
    .populate("history.performedBy", "name");

const getBugs = async (req, res) => {
  try {
    const visibility = isAdmin(req)
      ? {}
      : {
          $or: [
            { assignedTo: req.user.id },
            { qaReviewer: req.user.id },
            { reportedBy: req.user.id },
          ],
        };
    const bugs = await populateBug(Bug.find(visibility))
      .sort({ createdAt: -1 })
      .lean();
    return res.json(bugs);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};

const createBug = async (req, res) => {
  try {
    const {
      title,
      projectId,
      taskId,
      storyId,
      epicId,
      sprintId,
      description,
      stepsToReproduce,
      expectedResult,
      actualResult,
      severity,
      priority,
      environment,
      assignedTo,
      qaReviewer,
      targetResolutionDate,
    } = req.body;
    if (
      !String(title || "").trim() ||
      !mongoose.isValidObjectId(projectId) ||
      !String(description || "").trim() ||
      !String(stepsToReproduce || "").trim() ||
      !String(expectedResult || "").trim() ||
      !String(actualResult || "").trim()
    )
      return res
        .status(400)
        .json({
          error:
            "Title, project, description, reproduction steps, expected result and actual result are required.",
        });
    const project = await Project.findById(projectId).select(
      "_id members lead sprintIds",
    );
    if (!project) return res.status(404).json({ error: "Project not found." });
    if (
      !isAdmin(req) &&
      ![...(project.members || []), project.lead]
        .filter(Boolean)
        .some((memberId) => String(memberId) === String(req.user.id))
    ) {
      return res
        .status(403)
        .json({
          error: "You can only report bugs for projects assigned to you.",
        });
    }
    const linkedIds = [
      ...new Set([taskId, storyId, epicId].filter(Boolean).map(String)),
    ];
    const linkedItems = linkedIds.length
      ? await Task.find({ _id: { $in: linkedIds }, projectId }).select(
          "_id type parentTaskId",
        )
      : [];
    if (linkedItems.length !== linkedIds.length)
      return res
        .status(400)
        .json({
          error: "Related work items must belong to the selected project.",
        });
    const story = storyId
      ? linkedItems.find((item) => String(item._id) === String(storyId))
      : null;
    const epic = epicId
      ? linkedItems.find((item) => String(item._id) === String(epicId))
      : null;
    if (story && String(story.type).toLowerCase() !== "story")
      return res
        .status(400)
        .json({ error: "Related user story must be a Story work item." });
    if (epic && String(epic.type).toLowerCase() !== "epic")
      return res
        .status(400)
        .json({ error: "Parent epic must be an Epic work item." });
    const primaryWorkItem = taskId
      ? linkedItems.find((item) => String(item._id) === String(taskId))
      : story;
    const parentWorkItem =
      !epic && primaryWorkItem?.parentTaskId
        ? await Task.findById(primaryWorkItem.parentTaskId).select(
            "type parentTaskId projectId",
          )
        : null;
    const grandParentWorkItem = parentWorkItem?.parentTaskId
      ? await Task.findById(parentWorkItem.parentTaskId).select(
          "type projectId",
        )
      : null;
    const inheritedEpic =
      String(parentWorkItem?.type || "").toLowerCase() === "epic"
        ? parentWorkItem._id
        : String(grandParentWorkItem?.type || "").toLowerCase() === "epic"
          ? grandParentWorkItem._id
          : null;
    if (
      sprintId &&
      !(await Sprint.exists({
        _id: sprintId,
        $or: [{ projectId }, { projectIds: projectId }],
      }))
    )
      return res
        .status(400)
        .json({
          error:
            "Selected sprint must be associated with the selected project.",
        });
    if ((assignedTo || qaReviewer) && !isAdmin(req))
      return res
        .status(403)
        .json({ error: "Only admins can assign developers or QA reviewers." });
    const assignments = [
      ...new Set([assignedTo, qaReviewer].filter(Boolean).map(String)),
    ];
    const projectTeamIds = new Set([
      ...(project.members || []).map(String),
      ...(project.lead ? [String(project.lead)] : []),
    ]);
    if (assignments.some((id) => !projectTeamIds.has(id)))
      return res
        .status(400)
        .json({ error: "Bug assignees must be on the selected project team." });
    if (assignments.length) {
      const users = await User.find({ _id: { $in: assignments } }).select(
        "_id role accountStatus status deletedAt",
      );
      if (
        users.length !== assignments.length ||
        users.some((user) => !isActiveEmployee(user))
      )
        return res
          .status(400)
          .json({ error: "Bug assignees must be active employees." });
    }
    const count = await Bug.countDocuments();
    const bugData = {
      bugId: `BUG-${101 + count}`,
      title: String(title).trim(),
      projectId,
      taskId: taskId || null,
      storyId: storyId || null,
      epicId: epicId || inheritedEpic || null,
      sprintId: sprintId || null,
      description: String(description).trim(),
      stepsToReproduce: String(stepsToReproduce).trim(),
      expectedResult: String(expectedResult).trim(),
      actualResult: String(actualResult).trim(),
      severity: severity || "Major",
      priority: priority || "Medium",
      environment: environment || "Testing",
      reportedBy: req.user.id,
      targetResolutionDate: targetResolutionDate || "",
      workflowStatus: assignedTo ? "Assigned" : "Open",
      assignedTo: assignedTo || null,
      qaReviewer: qaReviewer || null,
      history: [
        {
          action: "BUG_REPORTED",
          details: "Bug reported.",
          performedBy: req.user.id,
        },
      ],
    };
    if (req.file) {
      const uploaded = await uploadFileToCloudinary(
        req.file.path,
        "bug_evidence",
      );
      bugData.attachments = [
        {
          name: req.file.originalname,
          url: uploaded.url,
          publicId: uploaded.publicId,
          fileSize: req.file.size,
          uploadedBy: req.user.id,
        },
      ];
    }
    const created = await Bug.create(bugData);
    const teamRecipients = [
      ...new Set([
        ...(project.members || []).map(String),
        ...(project.lead ? [String(project.lead)] : []),
      ]),
    ].filter(
      (id) =>
        id !== String(req.user.id) &&
        id !== String(created.assignedTo || "") &&
        id !== String(created.qaReviewer || ""),
    );
    for (const recipient of teamRecipients)
      await sendNotification(
        recipient,
        "Bug reported",
        `${created.bugId}: "${created.title}" was reported in the project team.`,
        "bug_reported",
        req.io,
        {
          relatedType: "bug",
          relatedId: created._id,
          href: "/admin/bugs",
          dedupeKey: `reported:${created._id}`,
        },
      );
    if (created.assignedTo) {
      await sendNotification(
        created.assignedTo,
        "New Bug Assigned",
        `Bug ${created.bugId}: "${created.title}" has been assigned to you.`,
        "bug_assigned",
        req.io,
        {
          relatedType: "bug",
          relatedId: created._id,
          href: "/employee/bugs",
          dedupeKey: `assigned:${created.emailNotificationVersion}`,
        },
      );
      await queueAssignmentEmail({
        eventType: "bug_assigned",
        sourceType: "bug",
        sourceId: created._id,
        recipientIds: [created.assignedTo],
        actorId: req.user.id,
        eventVersion: created.emailNotificationVersion,
      });
    }
    if (created.qaReviewer)
      await sendNotification(
        created.qaReviewer,
        "QA Review Assigned",
        `Bug ${created.bugId}: "${created.title}" is assigned for verification.`,
        "bug_assigned",
        req.io,
        {
          relatedType: "bug",
          relatedId: created._id,
          href: "/employee/bugs",
          dedupeKey: `qa:${created.emailNotificationVersion}`,
        },
      );
    const populated = await populateBug(Bug.findById(created._id));
    if (req.io) req.io.emit("bug_created", populated);
    await logAudit(
      req.user.id,
      req.user.name || "User",
      "BUG_REPORTED",
      "Bugs",
      `Reported bug ${created.bugId}: ${created.title}`,
      {
        affectedType: "Bug",
        affectedId: created._id,
        newValue: {
          bugId: created.bugId,
          title: created.title,
          workflowStatus: created.workflowStatus,
          severity: created.severity,
        },
      },
    );
    return res.status(201).json(populated);
  } catch (err) {
    return res
      .status(
        err.name === "ValidationError" || err.name === "CastError" ? 400 : 500,
      )
      .json({ error: err.message });
  }
};

const transitionBug = (bug, nextStatus, body, actorId, admin) => {
  const current = bug.workflowStatus || "Open";
  if (current === nextStatus) return null;
  const allowed = {
    Open: ["Assigned", "Rejected", "Duplicate"],
    Reported: ["Triaged", "Assigned", "Rejected", "Duplicate"],
    Triaged: ["Assigned", "Rejected", "Duplicate"],
    Assigned: ["In Progress", "Reopened"],
    "In Progress": ["Resolved"],
    Resolved: ["Retesting"],
    Retesting: ["Verified", "Reopened"],
    Verified: ["Closed", "Reopened"],
    Closed: ["Reopened"],
    Reopened: ["In Progress"],
    Rejected: admin ? ["Reopened"] : [],
    Duplicate: admin ? ["Reopened"] : [],
  };
  if (!(allowed[current] || []).includes(nextStatus))
    return "Invalid bug workflow transition.";
  if (nextStatus === "Resolved" && !String(body.resolutionNotes || "").trim())
    return "Resolution details are required before marking a bug resolved.";
  if (nextStatus === "Retesting" && !bug.qaReviewer && !admin)
    return "Assign a QA reviewer before retesting.";
  if (nextStatus === "Verified" && bug.retestResult !== "Passed")
    return "Record a passing retest result before verification.";
  if (
    nextStatus === "Reopened" &&
    ((current === "Retesting" && bug.retestResult !== "Failed") ||
      !String(body.retestNotes || "").trim())
  )
    return "Record a failed retest and provide failure reasons before reopening this bug.";
  if (nextStatus === "Rejected" && !String(body.dispositionReason || "").trim())
    return "Provide a reason for rejecting this bug.";
  if (
    nextStatus === "Duplicate" &&
    (!body.duplicateOf || !String(body.dispositionReason || "").trim())
  )
    return "Select the original bug and provide a duplicate reason.";
  bug.workflowStatus = nextStatus;
  if (nextStatus === "Resolved") {
    bug.resolutionNotes = String(body.resolutionNotes).trim();
    bug.resolvedAt = new Date();
  }
  if (nextStatus === "Retesting") {
    bug.retestResult = "Not tested";
    bug.retestNotes = "";
  }
  if (nextStatus === "Reopened") bug.resolvedAt = undefined;
  if (nextStatus === "Rejected" || nextStatus === "Duplicate")
    bug.dispositionReason = String(body.dispositionReason).trim();
  if (nextStatus === "Duplicate") bug.duplicateOf = body.duplicateOf;
  pushHistory(bug, "STATUS_CHANGED", `${current} → ${nextStatus}`, actorId);
  return null;
};

const updateBugStatus = async (req, res) => {
  try {
    const bug = await Bug.findById(req.params.id);
    if (!bug) return res.status(404).json({ error: "Bug not found." });
    const admin = isAdmin(req);
    const developer = String(bug.assignedTo || "") === String(req.user.id);
    const qa = String(bug.qaReviewer || "") === String(req.user.id);
    const nextStatus = String(req.body.workflowStatus || "");
    const previousStatus = bug.workflowStatus;
    if (!admin && !developer && !qa)
      return res
        .status(403)
        .json({
          error:
            "Only the assigned developer, QA reviewer or an admin can update this bug.",
        });
    if (
      ["Resolved", "In Progress"].includes(nextStatus) &&
      !admin &&
      !developer
    )
      return res
        .status(403)
        .json({
          error: "Only the assigned developer can update development status.",
        });
    if (
      ["Retesting", "Verified", "Closed"].includes(nextStatus) &&
      !admin &&
      !qa
    )
      return res
        .status(403)
        .json({
          error:
            "Only the assigned QA reviewer can perform verification steps.",
        });
    if (nextStatus === "Reopened" && !admin && !qa)
      return res
        .status(403)
        .json({ error: "Only the assigned QA reviewer can reopen a bug." });
    if (req.body.retestResult !== undefined) {
      if (!admin && !qa)
        return res
          .status(403)
          .json({ error: "Only QA can record retest results." });
      if (!["Not tested", "Passed", "Failed"].includes(req.body.retestResult))
        return res.status(400).json({ error: "Invalid retest result." });
      bug.retestResult = req.body.retestResult;
      bug.retestNotes = String(
        req.body.retestNotes || bug.retestNotes || "",
      ).trim();
      pushHistory(
        bug,
        "RETEST_RECORDED",
        `${bug.retestResult}: ${bug.retestNotes}`,
        req.user.id,
      );
    }
    const error = transitionBug(bug, nextStatus, req.body, req.user.id, admin);
    if (error) return res.status(400).json({ error });
    if (req.body.workflowStatus === "Resolved" && req.body.resolutionNotes)
      bug.resolutionNotes = String(req.body.resolutionNotes).trim();
    await bug.save();
    if (previousStatus !== bug.workflowStatus)
      await logAudit(
        req.user.id,
        req.user.name || "User",
        "BUG_STATUS_CHANGED",
        "Bugs",
        `${bug.bugId}: ${previousStatus} to ${bug.workflowStatus}`,
        {
          affectedType: "Bug",
          affectedId: bug._id,
          previousValue: { workflowStatus: previousStatus },
          newValue: {
            workflowStatus: bug.workflowStatus,
            resolutionNotes: bug.resolutionNotes,
            retestResult: bug.retestResult,
          },
        },
      );
    if (nextStatus === "Resolved" && bug.qaReviewer)
      await sendNotification(
        bug.qaReviewer,
        "Bug ready for QA",
        `${bug.bugId}: "${bug.title}" was resolved and is ready for retesting.`,
        "bug_resolved",
        req.io,
        {
          relatedType: "bug",
          relatedId: bug._id,
          href: "/employee/bugs",
          dedupeKey: `resolved:${bug.emailNotificationVersion}:${bug.resolvedAt?.getTime() || Date.now()}`,
        },
      );
    if (nextStatus === "Reopened" && bug.assignedTo)
      await sendNotification(
        bug.assignedTo,
        "Bug reopened",
        `${bug.bugId}: "${bug.title}" was reopened by QA.`,
        "bug_reopened",
        req.io,
        {
          relatedType: "bug",
          relatedId: bug._id,
          href: "/employee/bugs",
          dedupeKey: `reopened:${bug.history.length}:${previousStatus}`,
        },
      );
    const updated = await populateBug(Bug.findById(bug._id));
    if (req.io) req.io.emit("bug_updated", updated);
    return res.json(updated);
  } catch (err) {
    return res
      .status(
        err.name === "ValidationError" || err.name === "CastError" ? 400 : 500,
      )
      .json({ error: err.message });
  }
};

const updateAssignedBug = async (req, res) => {
  try {
    const bug = await Bug.findById(req.params.id);
    if (!bug) return res.status(404).json({ error: "Bug not found." });
    const initialWorkflowStatus = bug.workflowStatus;
    const admin = isAdmin(req);
    const developer = String(bug.assignedTo || "") === String(req.user.id);
    const qa = String(bug.qaReviewer || "") === String(req.user.id);
    if (!admin && !developer && !qa)
      return res
        .status(403)
        .json({ error: "You are not assigned to this bug." });
    const editableFields = [
      "title",
      "description",
      "stepsToReproduce",
      "expectedResult",
      "actualResult",
      "severity",
      "priority",
      "environment",
      "taskId",
      "storyId",
      "epicId",
      "sprintId",
    ];
    if (!admin && editableFields.some((field) => req.body[field] !== undefined))
      return res
        .status(403)
        .json({ error: "Only admins can edit bug details." });
    if (admin) {
      const changedFields = editableFields.filter(
        (field) =>
          req.body[field] !== undefined &&
          String(bug[field] || "") !== String(req.body[field] || ""),
      );
      const relatedIds = ["taskId", "storyId", "epicId"]
        .map((field) => req.body[field])
        .filter(Boolean);
      if (relatedIds.length) {
        const related = await Task.find({
          _id: { $in: relatedIds },
          projectId: bug.projectId,
        }).select("_id type");
        if (related.length !== new Set(relatedIds.map(String)).size)
          return res
            .status(400)
            .json({
              error: "Related work items must belong to the bug project.",
            });
        if (
          req.body.storyId &&
          String(
            related.find(
              (item) => String(item._id) === String(req.body.storyId),
            )?.type,
          ).toLowerCase() !== "story"
        )
          return res
            .status(400)
            .json({ error: "Related item must be a User Story." });
        if (
          req.body.epicId &&
          String(
            related.find((item) => String(item._id) === String(req.body.epicId))
              ?.type,
          ).toLowerCase() !== "epic"
        )
          return res
            .status(400)
            .json({ error: "Parent item must be an Epic." });
      }
      if (
        req.body.sprintId &&
        !(await Sprint.exists({
          _id: req.body.sprintId,
          $or: [{ projectId: bug.projectId }, { projectIds: bug.projectId }],
        }))
      )
        return res
          .status(400)
          .json({ error: "Sprint must be associated with the bug project." });
      editableFields.forEach((field) => {
        if (req.body[field] !== undefined) bug[field] = req.body[field] || null;
      });
      if (changedFields.length)
        pushHistory(
          bug,
          "BUG_DETAILS_UPDATED",
          `Updated: ${changedFields.join(", ")}`,
          req.user.id,
        );
    }
    if (
      req.body.assignedTo !== undefined ||
      req.body.qaReviewer !== undefined
    ) {
      if (!admin)
        return res
          .status(403)
          .json({
            error: "Only admins can assign developers or QA reviewers.",
          });
      const nextDeveloper = req.body.assignedTo || null;
      const nextQa = req.body.qaReviewer || null;
      const ids = [nextDeveloper, nextQa].filter(Boolean);
      const project = await Project.findById(bug.projectId).select(
        "members lead",
      );
      const projectTeamIds = new Set([
        ...(project?.members || []).map(String),
        ...(project?.lead ? [String(project.lead)] : []),
      ]);
      if (ids.some((id) => !projectTeamIds.has(String(id))))
        return res
          .status(400)
          .json({ error: "Bug assignees must be on the bug project team." });
      const users = ids.length
        ? await User.find({ _id: { $in: ids } }).select(
            "_id role accountStatus status deletedAt",
          )
        : [];
      if (
        users.length !== ids.length ||
        users.some((user) => !isActiveEmployee(user))
      )
        return res
          .status(400)
          .json({ error: "Bug assignees must be active employees." });
      const previous = String(bug.assignedTo || "");
      const previousQa = String(bug.qaReviewer || "");
      bug.assignedTo = nextDeveloper;
      bug.qaReviewer = nextQa;
      if (
        nextDeveloper &&
        ["Open", "Reported", "Triaged"].includes(bug.workflowStatus)
      ) {
        bug.workflowStatus = "Assigned";
        pushHistory(
          bug,
          "STATUS_CHANGED",
          "Bug assigned for development.",
          req.user.id,
        );
      }
      if (previous !== String(nextDeveloper || ""))
        bug.emailNotificationVersion = (bug.emailNotificationVersion || 0) + 1;
      pushHistory(
        bug,
        "ASSIGNMENT_CHANGED",
        `Developer: ${nextDeveloper || "Unassigned"}; QA: ${nextQa || "Unassigned"}`,
        req.user.id,
      );
      if (previous !== String(nextDeveloper || "") && nextDeveloper) {
        await sendNotification(
          nextDeveloper,
          "Bug Assignment Updated",
          `Bug ${bug.bugId}: "${bug.title}" has been assigned to you.`,
          "bug_assigned",
          req.io,
          {
            relatedType: "bug",
            relatedId: bug._id,
            href: "/employee/bugs",
            dedupeKey: `developer:${bug.emailNotificationVersion}`,
          },
        );
        await queueAssignmentEmail({
          eventType: previous ? "bug_reassigned" : "bug_assigned",
          sourceType: "bug",
          sourceId: bug._id,
          recipientIds: [nextDeveloper],
          actorId: req.user.id,
          eventVersion: bug.emailNotificationVersion,
        });
      }
      if (previousQa !== String(nextQa || "") && nextQa)
        await sendNotification(
          nextQa,
          "QA Review Assigned",
          `Bug ${bug.bugId}: "${bug.title}" is assigned for verification.`,
          "bug_assigned",
          req.io,
          {
            relatedType: "bug",
            relatedId: bug._id,
            href: "/employee/bugs",
            dedupeKey: `qa:${bug.history.length}`,
          },
        );
    }
    if (req.body.resolutionNotes !== undefined)
      bug.resolutionNotes = String(req.body.resolutionNotes).trim();
    if (req.body.dispositionReason !== undefined)
      bug.dispositionReason = String(req.body.dispositionReason).trim();
    if (req.body.retestResult !== undefined) {
      if (!admin && !qa)
        return res
          .status(403)
          .json({
            error: "Only the assigned QA reviewer can record retest results.",
          });
      if (!["Not tested", "Passed", "Failed"].includes(req.body.retestResult))
        return res.status(400).json({ error: "Invalid retest result." });
      bug.retestResult = req.body.retestResult;
      bug.retestNotes = String(req.body.retestNotes || "").trim();
      pushHistory(
        bug,
        "RETEST_RECORDED",
        `${bug.retestResult}: ${bug.retestNotes}`,
        req.user.id,
      );
    }
    if (req.body.hours !== undefined) {
      const hours = Number(req.body.hours);
      if (!Number.isFinite(hours) || hours <= 0)
        return res
          .status(400)
          .json({ error: "Time log hours must be greater than zero." });
      bug.timeLogs.push({
        author: req.user.id,
        hours,
        note: String(req.body.note || "").trim(),
      });
      pushHistory(
        bug,
        "TIME_LOGGED",
        `${hours} hours logged. ${String(req.body.note || "").trim()}`,
        req.user.id,
      );
    }
    if (req.file) {
      const uploaded = await uploadFileToCloudinary(
        req.file.path,
        "bug_evidence",
      );
      bug.attachments.push({
        name: req.file.originalname,
        url: uploaded.url,
        publicId: uploaded.publicId,
        fileSize: req.file.size,
        uploadedBy: req.user.id,
      });
      pushHistory(
        bug,
        "EVIDENCE_ADDED",
        `Evidence uploaded: ${req.file.originalname}`,
        req.user.id,
      );
    }
    if (req.body.workflowStatus !== undefined) {
      const nextStatus = String(req.body.workflowStatus);
      if (
        !admin &&
        ["In Progress", "Resolved"].includes(nextStatus) &&
        !developer
      )
        return res
          .status(403)
          .json({
            error: "Only the assigned developer can update development status.",
          });
      if (
        !admin &&
        ["Retesting", "Verified", "Closed"].includes(nextStatus) &&
        !qa
      )
        return res
          .status(403)
          .json({
            error:
              "Only the assigned QA reviewer can perform verification steps.",
          });
      if (nextStatus === "Reopened" && !admin && !qa)
        return res
          .status(403)
          .json({ error: "Only the assigned QA reviewer can reopen a bug." });
      const error = transitionBug(
        bug,
        req.body.workflowStatus,
        req.body,
        req.user.id,
        admin,
      );
      if (error) return res.status(400).json({ error });
    }
    await bug.save();
    if (initialWorkflowStatus !== bug.workflowStatus)
      await logAudit(
        req.user.id,
        req.user.name || "User",
        "BUG_STATUS_CHANGED",
        "Bugs",
        `${bug.bugId}: ${initialWorkflowStatus} to ${bug.workflowStatus}`,
        {
          affectedType: "Bug",
          affectedId: bug._id,
          previousValue: { workflowStatus: initialWorkflowStatus },
          newValue: {
            workflowStatus: bug.workflowStatus,
            resolutionNotes: bug.resolutionNotes,
            retestResult: bug.retestResult,
          },
        },
      );
    const updated = await populateBug(Bug.findById(bug._id));
    if (req.io) req.io.emit("bug_updated", updated);
    return res.json(updated);
  } catch (err) {
    return res
      .status(
        err.name === "ValidationError" || err.name === "CastError" ? 400 : 500,
      )
      .json({ error: err.message });
  }
};

const deleteBugAttachment = async (req, res) => {
  try {
    const bug = await Bug.findById(req.params.id);
    if (!bug) return res.status(404).json({ error: "Bug not found." });
    if (!isAdmin(req))
      return res.status(403).json({ error: "Admin access required." });
    const attachment = bug.attachments.id(req.params.attachmentId);
    if (!attachment)
      return res.status(404).json({ error: "Evidence attachment not found." });
    if (attachment.publicId)
      await cloudinary.uploader
        .destroy(attachment.publicId, { resource_type: "auto" })
        .catch(() => {});
    bug.attachments.pull(req.params.attachmentId);
    pushHistory(
      bug,
      "EVIDENCE_REMOVED",
      `Evidence removed: ${attachment.name}`,
      req.user.id,
    );
    await bug.save();
    if (req.io) req.io.emit("bug_updated", bug);
    return res.json({ success: true });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};

module.exports = {
  getBugs,
  createBug,
  updateBugStatus,
  updateAssignedBug,
  deleteBugAttachment,
};
