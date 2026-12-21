const Task = require("../models/Task");
const Sprint = require("../models/Sprint");
const Project = require("../models/Project");

async function getProjectMetrics(projectIds = []) {
  const ids = [...new Set(projectIds.map(String))];
  if (!ids.length) return new Map();

  const objectIds = projectIds.filter((id) => ids.includes(String(id)));

  // Execute task aggregation and project queries in parallel
  const [projects, taskCounts] = await Promise.all([
    Project.find({ _id: { $in: objectIds } })
      .select("_id sprintIds")
      .lean(),
    Task.aggregate([
      { $match: { projectId: { $in: objectIds } } },
      {
        $group: {
          _id: "$projectId",
          totalTasks: { $sum: 1 },
          completedTasks: {
            $sum: { $cond: [{ $eq: ["$status", "done"] }, 1, 0] },
          },
        },
      },
    ]),
  ]);

  const taskMap = new Map(taskCounts.map((item) => [String(item._id), item]));

  // Collect all unique sprint IDs across all projects for a single batched query (eliminates N+1 query bottleneck)
  const allSprintIds = [
    ...new Set(projects.flatMap((p) => (p.sprintIds || []).map(String))),
  ];
  const activeSprints =
    allSprintIds.length > 0
      ? await Sprint.find({ _id: { $in: allSprintIds }, status: /^active$/i })
          .select("_id")
          .lean()
      : [];
  const activeSprintIdsSet = new Set(activeSprints.map((s) => String(s._id)));

  const sprintMap = new Map();
  for (const p of projects) {
    const sIds = (p.sprintIds || []).map(String);
    const activeCount = sIds.filter((sId) =>
      activeSprintIdsSet.has(sId),
    ).length;
    sprintMap.set(String(p._id), activeCount);
  }

  return new Map(
    ids.map((id) => {
      const task = taskMap.get(id);
      const totalTasks = task?.totalTasks || 0;
      const completedTasks = task?.completedTasks || 0;
      return [
        id,
        {
          totalTasks,
          completedTasks,
          progressPercent: totalTasks
            ? Math.round((completedTasks / totalTasks) * 100)
            : 0,
          activeSprints: sprintMap.get(id) || 0,
        },
      ];
    }),
  );
}

module.exports = { getProjectMetrics };
