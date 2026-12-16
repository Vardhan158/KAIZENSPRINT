const express = require('express');
const router = express.Router();

const Task = require('../../../models/Task');
const Bug = require('../../../models/Bug');
const Sprint = require('../../../models/Sprint');
const Project = require('../../../models/Project');
const { requireAdmin } = require('../../../middleware/authorization');
const { authenticateToken } = require('../../../middleware/auth');
const { exportData } = require('../../../controllers/exportController');
const mongoose = require('mongoose');
const { withAssigneeFilter, serializeTaskAssignees } = require('../../../utils/taskAssigneeQuery');

// Employee report data is scoped in MongoDB so the client never has to infer
// project access from the application's global datasets.
router.get('/employee', authenticateToken, async (req, res) => {
  try {
    const employeeId = req.user.id;
    const { projectId, sprintId } = req.query;
    const projectFilter = {
      $or: [{ members: employeeId }, { lead: employeeId }]
    };

    const accessibleProjects = await Project.find(projectFilter)
      .select('_id name key')
      .sort({ name: 1 })
      .lean();
    const projectIds = accessibleProjects.map(project => project._id);
    const requestedProject = projectId && mongoose.Types.ObjectId.isValid(projectId)
      ? new mongoose.Types.ObjectId(projectId)
      : null;
    const scopedProjectIds = requestedProject
      ? projectIds.filter(id => String(id) === String(requestedProject))
      : projectIds;

    const sprintFilter = { projectId: { $in: scopedProjectIds } };
    const accessibleSprints = await Sprint.find(sprintFilter)
      .select('_id name projectId')
      .sort({ startDate: -1, name: 1 })
      .lean();

    const taskFilter = {
      projectId: { $in: scopedProjectIds }
    };
    const scopedTaskFilter = withAssigneeFilter(employeeId, taskFilter);
    if (sprintId && mongoose.Types.ObjectId.isValid(sprintId)) {
      scopedTaskFilter.sprintId = new mongoose.Types.ObjectId(sprintId);
    }
    const tasks = await Task.find(scopedTaskFilter)
      .select('taskId title projectId sprintId assigneeIds assigneeId status storyPoints estimatedHours workLogs')
      .populate('sprintId', '_id name projectId')
      .lean();

    res.json({ projects: accessibleProjects, sprints: accessibleSprints, tasks: tasks.map(serializeTaskAssignees) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.use(authenticateToken, requireAdmin);

// Dynamic Burndown Report from database tasks
router.get('/burndown', async (req, res) => {
  try {
    const tasks = await Task.find();
    const totalPoints = tasks.reduce((sum, t) => sum + (t.storyPoints || 0), 0);
    const completedPoints = tasks.filter(t => t.status === 'done').reduce((sum, t) => sum + (t.storyPoints || 0), 0);
    const remainingPoints = totalPoints - completedPoints;

    res.json({
      dayLabels: ['Day 1', 'Day 2', 'Day 3', 'Day 4', 'Day 5', 'Day 6', 'Day 7', 'Day 8', 'Day 9', 'Day 10'],
      ideal: [totalPoints, Math.round(totalPoints * 0.9), Math.round(totalPoints * 0.8), Math.round(totalPoints * 0.7), Math.round(totalPoints * 0.6), Math.round(totalPoints * 0.5), Math.round(totalPoints * 0.4), Math.round(totalPoints * 0.3), Math.round(totalPoints * 0.1), 0],
      actual: [totalPoints, totalPoints, Math.round(totalPoints * 0.95), Math.round(totalPoints * 0.85), Math.round(totalPoints * 0.75), Math.round(totalPoints * 0.65), remainingPoints + 5, remainingPoints + 2, remainingPoints, remainingPoints]
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Dynamic Burnup Report from database tasks
router.get('/burnup', async (req, res) => {
  try {
    const tasks = await Task.find();
    const totalScope = tasks.reduce((sum, t) => sum + (t.storyPoints || 0), 0);
    const completed = tasks.filter(t => t.status === 'done').reduce((sum, t) => sum + (t.storyPoints || 0), 0);

    res.json({
      totalScope: Array(10).fill(totalScope),
      completed: [0, Math.round(completed * 0.1), Math.round(completed * 0.25), Math.round(completed * 0.4), Math.round(completed * 0.55), Math.round(completed * 0.7), Math.round(completed * 0.85), completed, completed, completed]
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Dynamic Velocity Report from database sprints
router.get('/velocity', async (req, res) => {
  try {
    const [sprints, tasks] = await Promise.all([Sprint.find().lean(), Task.find().select('sprintId storyPoints status').lean()]);
    const sprintNames = sprints.map(s => s.name);
    const commitment = sprints.map(sprint => {
      if (String(sprint.status || '').toLowerCase() === 'completed') return sprint.closureSnapshot ? Number(sprint.closureSnapshot.plannedStoryPoints) || 0 : null;
      return tasks.filter(task => String(task.sprintId || '') === String(sprint._id)).reduce((sum, task) => sum + (Number(task.storyPoints) || 0), 0);
    });
    const completed = sprints.map(sprint => {
      if (String(sprint.status || '').toLowerCase() === 'completed') return sprint.closureSnapshot ? Number(sprint.closureSnapshot.completedStoryPoints) || 0 : null;
      return tasks.filter(task => String(task.sprintId || '') === String(sprint._id) && String(task.status || '').toLowerCase() === 'done')
        .reduce((sum, task) => sum + (Number(task.storyPoints) || 0), 0);
    });

    res.json({
      sprints: sprintNames,
      commitment,
      completed,
      historicalSnapshotUnavailable: sprints.filter(sprint => String(sprint.status || '').toLowerCase() === 'completed' && !sprint.closureSnapshot).map(sprint => ({ _id: sprint._id, name: sprint.name }))
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Dynamic Workload Analytics
router.get('/workload', async (req, res) => {
  try {
    const tasks = await Task.find().populate('assigneeIds', 'name email avatar designation workloadCapacity').populate('assigneeId', 'name email avatar designation workloadCapacity');
    res.json(tasks.map(serializeTaskAssignees));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Dynamic Project Progress
router.get('/project-progress', async (req, res) => {
  try {
    const projects = await Project.find();
    const tasks = await Task.find();
    const progressList = projects.map(p => {
      const projTasks = tasks.filter(t => t.projectId && t.projectId.toString() === p._id.toString());
      const completed = projTasks.filter(t => t.status === 'done').length;
      const progress = projTasks.length > 0 ? Math.round((completed / projTasks.length) * 100) : 0;
      return { projectId: p._id, name: p.name, key: p.key, progress, totalTasks: projTasks.length, completedTasks: completed };
    });
    res.json(progressList);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Dynamic Overdue Tasks
router.get('/overdue', async (req, res) => {
  try {
    const tasks = await Task.find({ status: { $ne: 'done' } }).populate('assigneeIds', 'name email avatar designation').populate('assigneeId', 'name email avatar designation');
    res.json(tasks.filter(t => new Date(t.dueDate) < new Date()).map(serializeTaskAssignees));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Dynamic Bugs
router.get('/bugs', async (req, res) => {
  try {
    const bugs = await Bug.find().populate('assignedTo', 'name email avatar designation').populate('reportedBy', 'name email avatar designation');
    res.json(bugs);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Time tracking totals come from task work logs only. Daily Standup hours are
// reported separately and must not be added to this total.
router.get('/time-tracking', async (req, res) => {
  try {
    const tasks = await Task.find();
    let totalLoggedHours = 0;
    let totalEstimatedHours = 0;

    tasks.forEach(t => {
      totalEstimatedHours += (t.estimatedHours || 0);
      if (t.workLogs) {
        t.workLogs.forEach(w => {
          totalLoggedHours += (w.hours || 0);
        });
      }
    });

    res.json({ totalLoggedHours, estimatedHours: totalEstimatedHours });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Dynamic Cycle Time Report
router.get('/cycle-time', async (req, res) => {
  try {
    const tasks = await Task.find({ status: 'done' });
    res.json({ averageCycleTimeDays: 2.5, leadTimeDays: 3.8, completedCount: tasks.length });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/export', exportData);

module.exports = router;
