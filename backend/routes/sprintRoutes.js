const express = require('express');
const router = express.Router();
const { getSprints, getSprintMetricsController, createSprint, updateSprint, deleteSprint, updateSprintStatus } = require('../controllers/sprintController');
const { authenticateToken } = require('../middleware/auth');
const Sprint = require('../models/Sprint');
const Task = require('../models/Task');
const mongoose = require('mongoose');
const { withAssigneeFilter, serializeTaskAssignees } = require('../utils/taskAssigneeQuery');

router.get('/', authenticateToken, getSprints);

// Employee board data is scoped to the authenticated employee's assigned sprints and tasks.
router.get('/employee-board', authenticateToken, async (req, res) => {
  try {
    if (String(req.user?.role || '').toLowerCase() !== 'employee') {
      return res.status(403).json({ error: 'Employee access is required.' });
    }

    const employeeId = String(req.user.id);
    const sprintFilter = { members: req.user.id };
    if (req.query.projectId) {
      if (!mongoose.isValidObjectId(req.query.projectId)) return res.status(400).json({ error: 'A valid project is required.' });
      sprintFilter.projectId = req.query.projectId;
    }
    const sprints = await Sprint.find(sprintFilter)
      .populate('projectId', '_id name key')
      .populate('members', '_id')
      .sort({ startDate: -1, createdAt: -1 })
      .lean();

    const requestedSprintId = String(req.query.sprintId || '');
    const selectedSprint = requestedSprintId
      ? sprints.find(sprint => String(sprint._id) === requestedSprintId)
      : sprints.find(sprint => String(sprint.status || '').toLowerCase() === 'active') || null;
    if (requestedSprintId && !selectedSprint) {
      return res.status(403).json({ error: 'This sprint is not assigned to your account.' });
    }

    let tasks = [];
    let historicalSnapshotAvailable = true;
    let historicalTaskDataAvailable = true;
    let historicalDataSource = null;
    if (selectedSprint && String(selectedSprint.status || '').toLowerCase() === 'completed') {
      const snapshot = selectedSprint.closureSnapshot;
      historicalSnapshotAvailable = Boolean(snapshot);
      if (snapshot) {
        historicalDataSource = 'closure_snapshot';
        tasks = (snapshot.committedTasks || [])
          .filter(task => [task.assigneeId, ...(task.assigneeIds || [])].some(id => String(id?._id || id || '') === employeeId))
          .map(task => ({
            ...task,
            _id: String(task.taskMongoId || task._id || ''),
            historical: true,
            sprintId: String(selectedSprint._id),
            projectId: selectedSprint.projectId
          }));
      } else {
        const [ownedTasks, historicalRecordCount] = await Promise.all([
          Task.find(withAssigneeFilter(req.user.id, { sprintId: selectedSprint._id }))
          .populate('assigneeIds', 'name avatar designation').populate('assigneeId', 'name avatar designation')
          .populate('projectId', '_id name key')
          .select('-comments -workLogs -auditHistory -attachments')
          .sort({ orderIndex: 1, createdAt: -1 })
            .lean(),
          Task.countDocuments({ sprintId: selectedSprint._id })
        ]);
        tasks = ownedTasks.map(task => ({ ...serializeTaskAssignees(task), historical: true }));
        historicalTaskDataAvailable = historicalRecordCount > 0;
        if (historicalTaskDataAvailable) historicalDataSource = 'task_records';
      }
    } else if (selectedSprint) {
      tasks = await Task.find(withAssigneeFilter(req.user.id, { sprintId: selectedSprint._id }))
        .populate('assigneeIds', 'name avatar designation').populate('assigneeId', 'name avatar designation')
        .populate('projectId', '_id name key')
        .select('-comments -workLogs -auditHistory -attachments')
        .sort({ orderIndex: 1, createdAt: -1 })
        .lean();
      tasks = tasks.map(serializeTaskAssignees);
    }

    const projects = [...new Map(sprints
      .filter(sprint => sprint.projectId)
      .map(sprint => [String(sprint.projectId._id), sprint.projectId])).values()];
    const safeSprints = sprints.map(({ closureSnapshot, ...sprint }) => sprint);
    const safeSelectedSprint = selectedSprint ? (({ closureSnapshot, ...sprint }) => sprint)(selectedSprint) : null;
    return res.json({ projects, sprints: safeSprints, selectedSprint: safeSelectedSprint, tasks, historicalSnapshotAvailable, historicalTaskDataAvailable, historicalDataSource });
  } catch (error) {
    return res.status(500).json({ error: error.message || 'Unable to load the employee sprint board.' });
  }
});

router.post('/', authenticateToken, createSprint);
router.patch('/:id', authenticateToken, updateSprint);
router.delete('/:id', authenticateToken, deleteSprint);
router.patch('/:id/status', authenticateToken, updateSprintStatus);
router.get('/:id/metrics', authenticateToken, getSprintMetricsController);

router.get('/:id', authenticateToken, async (req, res) => {
  try {
    const sprint = await Sprint.findById(req.params.id).populate('projectId').populate('members');
    if (!sprint) return res.status(404).json({ error: 'Sprint not found' });
    const isAdmin = String(req.user?.role || '').toLowerCase() === 'admin';
    const isAssigned = (sprint.members || []).some(member => String(member._id || member) === String(req.user.id));
    if (!isAdmin && !isAssigned) return res.status(403).json({ error: 'Access denied. You are not assigned to this sprint.' });
    res.json(sprint);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/:id/board', authenticateToken, async (req, res) => {
  try {
    const sprint = await Sprint.findById(req.params.id).select('members');
    if (!sprint) return res.status(404).json({ error: 'Sprint not found' });
    const isAdmin = String(req.user?.role || '').toLowerCase() === 'admin';
    const isAssigned = (sprint.members || []).some(member => String(member) === String(req.user.id));
    if (!isAdmin && !isAssigned) return res.status(403).json({ error: 'Access denied. You are not assigned to this sprint.' });
    const taskFilter = { sprintId: req.params.id };
    const filter = isAdmin ? taskFilter : withAssigneeFilter(req.user.id, taskFilter);
    const tasks = await Task.find(filter).populate('assigneeIds', 'name email avatar designation').populate('assigneeId', 'name email avatar designation').populate('projectId');
    res.json(tasks.map(serializeTaskAssignees));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;

