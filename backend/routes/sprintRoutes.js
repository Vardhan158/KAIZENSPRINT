const express = require('express');
const router = express.Router();
const { getSprints, getSprintMetricsController, createSprint, updateSprint, deleteSprint, updateSprintStatus } = require('../controllers/sprintController');
const { authenticateToken } = require('../middleware/auth');
const Sprint = require('../models/Sprint');
const Task = require('../models/Task');
const Project = require('../models/Project');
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
    const employeeObjectId = new mongoose.Types.ObjectId(employeeId);
    const employeeTasks = await Task.find(withAssigneeFilter(employeeObjectId))
      .select('_id projectId sprintId assigneeIds assigneeId assigneeCompletions')
      .lean();
    const assignedSprintIds = [...new Set(employeeTasks.map(task => String(task.sprintId || '')).filter(mongoose.isValidObjectId))]
      .map(id => new mongoose.Types.ObjectId(id));
    const sprintFilter = {
      $or: [
        { members: employeeObjectId },
        ...(assignedSprintIds.length ? [{ _id: { $in: assignedSprintIds } }] : []),
        { status: /^completed$/i, 'closureSnapshot.committedTasks.assigneeId': employeeObjectId },
        { status: /^completed$/i, 'closureSnapshot.committedTasks.assigneeIds': employeeObjectId }
      ]
    };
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
    if (requestedSprintId && !mongoose.isValidObjectId(requestedSprintId)) {
      return res.status(400).json({ error: 'A valid sprint is required.' });
    }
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
        const assignedHistoricalTasks = new Map(employeeTasks
          .filter(task => String(task.sprintId || '') === String(selectedSprint._id))
          .map(task => [String(task._id), task]));
        tasks = (snapshot.committedTasks || [])
          .filter(task => {
            const taskMongoId = String(task.taskMongoId || task._id || '');
            return [task.assigneeId, ...(task.assigneeIds || [])]
              .some(id => String(id?._id || id || '') === employeeId)
              || assignedHistoricalTasks.has(taskMongoId);
          })
          .map(task => {
            const taskMongoId = String(task.taskMongoId || task._id || '');
            const currentTask = assignedHistoricalTasks.get(taskMongoId);
            const assigneeIds = [
              ...(task.assigneeIds || []),
              ...(currentTask?.assigneeIds || (currentTask?.assigneeId ? [currentTask.assigneeId] : []))
            ];
            const uniqueAssigneeIds = [...new Map(assigneeIds
              .filter(Boolean)
              .map(assignee => [String(assignee?._id || assignee), assignee])).values()];
            const completions = [
              ...(task.assigneeCompletions || []),
              ...(currentTask?.assigneeCompletions || [])
            ];
            const uniqueCompletions = [...new Map(completions
              .filter(completion => completion?.user)
              .map(completion => [String(completion.user?._id || completion.user), completion])).values()];
            return {
              ...task,
              assigneeIds: uniqueAssigneeIds,
              assigneeCompletions: uniqueCompletions,
              _id: taskMongoId,
              historical: true,
              sprintId: String(selectedSprint._id),
              projectId: selectedSprint.projectId
            };
          });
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

    const currentProjects = await Project.find({ $or: [{ members: employeeObjectId }, { lead: employeeObjectId }] })
      .select('_id name key').lean();
    const eligibleProjectIds = new Set([
      ...currentProjects.map(project => String(project._id)),
      ...employeeTasks.map(task => String(task.projectId || '')).filter(mongoose.isValidObjectId),
      ...sprints.map(sprint => String(sprint.projectId?._id || sprint.projectId || '')).filter(mongoose.isValidObjectId)
    ]);
    const projects = await Project.find({ _id: { $in: [...eligibleProjectIds].map(id => new mongoose.Types.ObjectId(id)) } })
      .select('_id name key').sort({ name: 1 }).lean();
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

