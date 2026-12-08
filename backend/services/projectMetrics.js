const Task = require('../models/Task');
const Sprint = require('../models/Sprint');

async function getProjectMetrics(projectIds = []) {
  const ids = [...new Set(projectIds.map(String))];
  if (!ids.length) return new Map();

  const objectIds = projectIds.filter(id => ids.includes(String(id)));
  const [taskCounts, sprintCounts] = await Promise.all([
    Task.aggregate([
      { $match: { projectId: { $in: objectIds } } },
      { $group: {
        _id: '$projectId',
        totalTasks: { $sum: 1 },
        completedTasks: { $sum: { $cond: [{ $eq: ['$status', 'done'] }, 1, 0] } }
      } }
    ]),
    Sprint.aggregate([
      { $match: { projectId: { $in: objectIds }, status: { $regex: /^active$/i } } },
      { $group: { _id: '$projectId', activeSprints: { $sum: 1 } } }
    ])
  ]);

  const taskMap = new Map(taskCounts.map(item => [String(item._id), item]));
  const sprintMap = new Map(sprintCounts.map(item => [String(item._id), item.activeSprints]));
  return new Map(ids.map(id => {
    const task = taskMap.get(id);
    const totalTasks = task?.totalTasks || 0;
    const completedTasks = task?.completedTasks || 0;
    return [id, {
      totalTasks,
      completedTasks,
      progressPercent: totalTasks ? Math.round((completedTasks / totalTasks) * 100) : 0,
      activeSprints: sprintMap.get(id) || 0
    }];
  }));
}

module.exports = { getProjectMetrics };
