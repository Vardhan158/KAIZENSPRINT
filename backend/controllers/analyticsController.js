const User = require('../models/User');
const { getTaskAssigneeIds } = require('../utils/taskAssigneeQuery');
const Task = require('../models/Task');

const getWorkloadAnalytics = async (req, res) => {
  try {
    const [users, tasks] = await Promise.all([
      User.find({ role: { $in: ['employee', 'EMPLOYEE'] }, accountStatus: { $nin: ['Archived', 'ARCHIVED'] }, status: { $nin: ['ARCHIVED', 'Archived'] }, deletedAt: null }).select('_id name email avatar designation workloadCapacity').lean(),
      Task.find({ status: { $ne: 'done' } }).select('assigneeIds assigneeId storyPoints estimatedHours').lean()
    ]);

    const workloadReport = users.map(user => {
      const assignedTasks = tasks.filter(t => getTaskAssigneeIds(t).includes(user._id.toString()));
      const totalPoints = assignedTasks.reduce((sum, t) => sum + (t.storyPoints || 3), 0);
      const estimatedHours = totalPoints * 6;
      const capacity = user.workloadCapacity || 40;
      const loadPercentage = Math.round((estimatedHours / capacity) * 100);

      let status = 'Optimal';
      if (loadPercentage > 110) status = 'Overloaded';
      else if (loadPercentage < 50) status = 'Available';

      return {
        user,
        activeTasksCount: assignedTasks.length,
        totalStoryPoints: totalPoints,
        estimatedHours,
        capacity,
        loadPercentage,
        status
      };
    });

    res.json(workloadReport);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

module.exports = { getWorkloadAnalytics };
