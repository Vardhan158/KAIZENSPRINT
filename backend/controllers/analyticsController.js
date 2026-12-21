const User = require("../models/User");
const { getTaskAssigneeIds } = require("../utils/taskAssigneeQuery");
const Task = require("../models/Task");
const {
  getLeafWorkItems,
  sumEstimatedHours,
} = require("../utils/workItemEffort");

const getWorkloadAnalytics = async (req, res) => {
  try {
    const [users, tasks] = await Promise.all([
      User.find({
        role: { $in: ["employee", "EMPLOYEE"] },
        accountStatus: { $nin: ["Archived", "ARCHIVED"] },
        status: { $nin: ["ARCHIVED", "Archived"] },
        deletedAt: null,
      })
        .select("_id name email avatar designation workloadCapacity")
        .lean(),
      Task.find()
        .select(
          "assigneeIds assigneeId parentTaskId type storyPoints estimatedHours status",
        )
        .lean(),
    ]);

    const workloadReport = users.map((user) => {
      const assignedTasks = tasks.filter(
        (t) =>
          String(t.status).toLowerCase() !== "done" &&
          getTaskAssigneeIds(t).includes(user._id.toString()),
      );
      const leafTasks = getLeafWorkItems(tasks).filter(
        (task) =>
          String(task.status).toLowerCase() !== "done" &&
          getTaskAssigneeIds(task).includes(user._id.toString()),
      );
      const totalPoints = leafTasks.reduce(
        (sum, t) => sum + (Number(t.storyPoints) || 0),
        0,
      );
      const estimatedHours = sumEstimatedHours(leafTasks);
      const capacity = Number(user.workloadCapacity) || null;
      const loadPercentage = capacity
        ? Math.round((estimatedHours / capacity) * 100)
        : null;

      let status = loadPercentage === null ? "Not calculated" : "Optimal";
      if (loadPercentage !== null && loadPercentage > 110)
        status = "Overloaded";
      else if (loadPercentage !== null && loadPercentage < 50)
        status = "Available";

      return {
        user,
        activeTasksCount: assignedTasks.length,
        totalStoryPoints: totalPoints,
        estimatedHours,
        capacity,
        loadPercentage,
        status,
      };
    });

    res.json(workloadReport);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

module.exports = { getWorkloadAnalytics };
