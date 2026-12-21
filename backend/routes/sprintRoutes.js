const express = require("express");
const router = express.Router();
const {
  getSprints,
  getSprintMetricsController,
  createSprint,
  updateSprint,
  deleteSprint,
  updateSprintStatus,
} = require("../controllers/sprintController");
const { authenticateToken } = require("../middleware/auth");
const Sprint = require("../models/Sprint");
const Task = require("../models/Task");
const Project = require("../models/Project");
const mongoose = require("mongoose");
const {
  withAssigneeFilter,
  serializeTaskAssignees,
} = require("../utils/taskAssigneeQuery");

router.get("/", authenticateToken, getSprints);

// Employee board data is scoped to the authenticated employee's assigned sprints and tasks.
router.get("/employee-board", authenticateToken, async (req, res) => {
  try {
    if (String(req.user?.role || "").toLowerCase() !== "employee") {
      return res.status(403).json({ error: "Employee access is required." });
    }

    const employeeId = String(req.user.id);
    const employeeObjectId = new mongoose.Types.ObjectId(employeeId);
    const employeeTasks = await Task.find(withAssigneeFilter(employeeObjectId))
      .select(
        "_id projectId sprintId assigneeIds assigneeId assigneeCompletions",
      )
      .lean();
    const assignedSprintIds = [
      ...new Set(
        employeeTasks
          .map((task) => String(task.sprintId || ""))
          .filter(mongoose.isValidObjectId),
      ),
    ].map((id) => new mongoose.Types.ObjectId(id));
    const sprintFilter = {
      $or: [
        { members: employeeObjectId },
        ...(assignedSprintIds.length
          ? [{ _id: { $in: assignedSprintIds } }]
          : []),
        {
          status: /^completed$/i,
          "closureSnapshot.committedTasks.assigneeId": employeeObjectId,
        },
        {
          status: /^completed$/i,
          "closureSnapshot.committedTasks.assigneeIds": employeeObjectId,
        },
      ],
    };
    const requestedProjectIds = [
      req.query.projectId,
      ...(Array.isArray(req.query.projectIds)
        ? req.query.projectIds
        : String(req.query.projectIds || "").split(",")),
    ]
      .map((id) => String(id || "").trim())
      .filter(Boolean);
    if (requestedProjectIds.some((id) => !mongoose.isValidObjectId(id))) {
      return res.status(400).json({ error: "A valid project is required." });
    }
    const candidateSprints = await Sprint.find(sprintFilter)
      .populate("projectId", "_id name key")
      .populate("projectIds", "_id name key")
      .populate("members", "_id")
      .sort({ startDate: -1, createdAt: -1 })
      .lean();
    const projectIdFilters = [...new Set(requestedProjectIds)];
    const employeeTasksBySprint = new Map();
    for (const task of employeeTasks) {
      const key = String(task.sprintId || "");
      if (!employeeTasksBySprint.has(key)) employeeTasksBySprint.set(key, []);
      employeeTasksBySprint.get(key).push(task);
    }
    const currentProjects = await Project.find({
      $or: [{ members: employeeObjectId }, { lead: employeeObjectId }],
    })
      .select("_id name key")
      .lean();
    const eligibleProjectIds = new Set([
      ...currentProjects.map((project) => String(project._id)),
      ...employeeTasks
        .map((task) => String(task.projectId || ""))
        .filter(mongoose.isValidObjectId),
    ]);
    const isEmployeeAssignedToSnapshot = (sprint) =>
      (sprint.closureSnapshot?.committedTasks || []).some((task) => {
        const taskMongoId = String(task.taskMongoId || task._id || "");
        return (
          [task.assigneeId, ...(task.assigneeIds || [])].some(
            (id) => String(id?._id || id || "") === employeeId,
          ) ||
          employeeTasksBySprint
            .get(String(sprint._id))
            ?.some((assignedTask) => String(assignedTask._id) === taskMongoId)
        );
      });
    for (const sprint of candidateSprints) {
      if (
        String(sprint.status || "").toLowerCase() !== "completed" ||
        !isEmployeeAssignedToSnapshot(sprint)
      )
        continue;
      const snapshotHasTaskWithoutCurrentRecord = (
        sprint.closureSnapshot?.committedTasks || []
      ).some((task) => {
        const taskMongoId = String(task.taskMongoId || task._id || "");
        const directlyAssigned = [
          task.assigneeId,
          ...(task.assigneeIds || []),
        ].some((id) => String(id?._id || id || "") === employeeId);
        return (
          directlyAssigned &&
          !employeeTasksBySprint
            .get(String(sprint._id))
            ?.some((assignedTask) => String(assignedTask._id) === taskMongoId)
        );
      });
      if (snapshotHasTaskWithoutCurrentRecord) {
        const primaryProjectId = String(
          sprint.projectId?._id || sprint.projectId || "",
        );
        if (mongoose.isValidObjectId(primaryProjectId))
          eligibleProjectIds.add(primaryProjectId);
      }
    }
    const sprintProjectIds = (sprint) =>
      [
        sprint.projectId?._id || sprint.projectId,
        ...(sprint.projectIds || []).map((project) => project?._id || project),
        ...(employeeTasksBySprint.get(String(sprint._id)) || []).map(
          (task) => task.projectId,
        ),
      ]
        .map((id) => String(id || ""))
        .filter(Boolean);
    const sprints = projectIdFilters.length
      ? candidateSprints.filter((sprint) =>
          sprintProjectIds(sprint).some(
            (id) => eligibleProjectIds.has(id) && projectIdFilters.includes(id),
          ),
        )
      : candidateSprints;

    const requestedSprintId = String(req.query.sprintId || "");
    if (requestedSprintId && !mongoose.isValidObjectId(requestedSprintId)) {
      return res.status(400).json({ error: "A valid sprint is required." });
    }
    const selectedSprint = requestedSprintId
      ? sprints.find((sprint) => String(sprint._id) === requestedSprintId)
      : sprints.find(
          (sprint) => String(sprint.status || "").toLowerCase() === "active",
        ) || null;
    if (requestedSprintId && !selectedSprint) {
      return res
        .status(403)
        .json({ error: "This sprint is not assigned to your account." });
    }

    let tasks = [];
    let historicalSnapshotAvailable = true;
    let historicalTaskDataAvailable = true;
    let historicalDataSource = null;
    if (
      selectedSprint &&
      String(selectedSprint.status || "").toLowerCase() === "completed"
    ) {
      const snapshot = selectedSprint.closureSnapshot;
      historicalSnapshotAvailable = Boolean(snapshot);
      if (snapshot) {
        historicalDataSource = "closure_snapshot";
        const assignedHistoricalTasks = new Map(
          (employeeTasksBySprint.get(String(selectedSprint._id)) || []).map(
            (task) => [String(task._id), task],
          ),
        );
        tasks = (snapshot.committedTasks || [])
          .filter((task) => {
            const taskMongoId = String(task.taskMongoId || task._id || "");
            return (
              [task.assigneeId, ...(task.assigneeIds || [])].some(
                (id) => String(id?._id || id || "") === employeeId,
              ) || assignedHistoricalTasks.has(taskMongoId)
            );
          })
          .map((task) => {
            const taskMongoId = String(task.taskMongoId || task._id || "");
            const currentTask = assignedHistoricalTasks.get(taskMongoId);
            const assigneeIds = [
              ...(task.assigneeIds || []),
              ...(currentTask?.assigneeIds ||
                (currentTask?.assigneeId ? [currentTask.assigneeId] : [])),
            ];
            const uniqueAssigneeIds = [
              ...new Map(
                assigneeIds
                  .filter(Boolean)
                  .map((assignee) => [
                    String(assignee?._id || assignee),
                    assignee,
                  ]),
              ).values(),
            ];
            const completions = [
              ...(task.assigneeCompletions || []),
              ...(currentTask?.assigneeCompletions || []),
            ];
            const uniqueCompletions = [
              ...new Map(
                completions
                  .filter((completion) => completion?.user)
                  .map((completion) => [
                    String(completion.user?._id || completion.user),
                    completion,
                  ]),
              ).values(),
            ];
            return {
              ...task,
              assigneeIds: uniqueAssigneeIds,
              assigneeCompletions: uniqueCompletions,
              _id: taskMongoId,
              historical: true,
              sprintId: String(selectedSprint._id),
              projectId: currentTask?.projectId || selectedSprint.projectId,
            };
          });
      } else {
        const [ownedTasks, historicalRecordCount] = await Promise.all([
          Task.find(
            withAssigneeFilter(req.user.id, { sprintId: selectedSprint._id }),
          )
            .populate("assigneeIds", "name avatar designation")
            .populate("assigneeId", "name avatar designation")
            .populate("projectId", "_id name key")
            .select("-comments -workLogs -auditHistory -attachments")
            .sort({ orderIndex: 1, createdAt: -1 })
            .lean(),
          Task.countDocuments({ sprintId: selectedSprint._id }),
        ]);
        tasks = ownedTasks.map((task) => ({
          ...serializeTaskAssignees(task),
          historical: true,
        }));
        historicalTaskDataAvailable = historicalRecordCount > 0;
        if (historicalTaskDataAvailable) historicalDataSource = "task_records";
      }
    } else if (selectedSprint) {
      tasks = await Task.find(
        withAssigneeFilter(req.user.id, { sprintId: selectedSprint._id }),
      )
        .populate("assigneeIds", "name avatar designation")
        .populate("assigneeId", "name avatar designation")
        .populate("projectId", "_id name key")
        .select("-comments -workLogs -auditHistory -attachments")
        .sort({ orderIndex: 1, createdAt: -1 })
        .lean();
      tasks = tasks.map(serializeTaskAssignees);
    }

    const projects = await Project.find({
      _id: {
        $in: [...eligibleProjectIds].map(
          (id) => new mongoose.Types.ObjectId(id),
        ),
      },
    })
      .select("_id name key")
      .sort({ name: 1 })
      .lean();
    const projectById = new Map(
      projects.map((project) => [String(project._id), project]),
    );
    const serializeEmployeeSprint = (sprint) => {
      if (!sprint) return null;
      const { closureSnapshot, ...safeSprint } = sprint;
      const primaryProjectId = String(
        sprint.projectId?._id || sprint.projectId || "",
      );
      safeSprint.projectId = projectById.get(primaryProjectId) || null;
      safeSprint.projectIds = [...new Set(sprintProjectIds(sprint))]
        .filter((id) => eligibleProjectIds.has(id))
        .map((id) => projectById.get(id))
        .filter(Boolean);
      return safeSprint;
    };
    const safeSprints = sprints.map(serializeEmployeeSprint);
    const safeSelectedSprint = serializeEmployeeSprint(selectedSprint);
    return res.json({
      projects,
      sprints: safeSprints,
      selectedSprint: safeSelectedSprint,
      tasks,
      historicalSnapshotAvailable,
      historicalTaskDataAvailable,
      historicalDataSource,
    });
  } catch (error) {
    return res
      .status(500)
      .json({
        error: error.message || "Unable to load the employee sprint board.",
      });
  }
});

router.post("/", authenticateToken, createSprint);
router.patch("/:id", authenticateToken, updateSprint);
router.put("/:id", authenticateToken, updateSprint);
router.delete("/:id", authenticateToken, deleteSprint);
router.patch("/:id/status", authenticateToken, updateSprintStatus);
router.get("/:id/metrics", authenticateToken, getSprintMetricsController);

router.get("/:id", authenticateToken, async (req, res) => {
  try {
    const sprint = await Sprint.findById(req.params.id)
      .populate("projectId")
      .populate("members", "name email avatar designation");
    if (!sprint) return res.status(404).json({ error: "Sprint not found" });
    const isAdmin = String(req.user?.role || "").toLowerCase() === "admin";
    const isAssigned = (sprint.members || []).some(
      (member) => String(member._id || member) === String(req.user.id),
    );
    if (!isAdmin && !isAssigned)
      return res
        .status(403)
        .json({ error: "Access denied. You are not assigned to this sprint." });
    res.json(sprint);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get("/:id/board", authenticateToken, async (req, res) => {
  try {
    const sprint = await Sprint.findById(req.params.id).select("members");
    if (!sprint) return res.status(404).json({ error: "Sprint not found" });
    const isAdmin = String(req.user?.role || "").toLowerCase() === "admin";
    const isAssigned = (sprint.members || []).some(
      (member) => String(member) === String(req.user.id),
    );
    if (!isAdmin && !isAssigned)
      return res
        .status(403)
        .json({ error: "Access denied. You are not assigned to this sprint." });
    const taskFilter = { sprintId: req.params.id };
    const filter = isAdmin
      ? taskFilter
      : withAssigneeFilter(req.user.id, taskFilter);
    const tasks = await Task.find(filter)
      .populate("assigneeIds", "name email avatar designation")
      .populate("assigneeId", "name email avatar designation")
      .populate("projectId");
    res.json(tasks.map(serializeTaskAssignees));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
