const express = require('express');
const router = express.Router();

const Task = require('../../../models/Task');
const Sprint = require('../../../models/Sprint');
const mongoose = require('mongoose');
const { authenticateToken } = require('../../../middleware/auth');
const { withAssigneeFilter } = require('../../../utils/taskAssigneeQuery');

const requireEmployee = (req, res, next) => {
  if (String(req.user?.role).toLowerCase() !== 'employee') return res.status(403).json({ error: 'Employee access required' });
  next();
};

router.get('/my', authenticateToken, requireEmployee, async (req, res) => {
  try {
    const activeSprints = await Sprint.find({ status: /^active$/i }).select('_id').lean();
    const [tasks, historyTasks] = await Promise.all([
      Task.find(withAssigneeFilter(req.user.id, { sprintId: { $in: activeSprints.map(sprint => sprint._id) } }))
      .select('_id taskId title projectId sprintId')
      .populate('projectId', '_id name key').populate('sprintId', '_id name status')
      .sort({ createdAt: -1 }).lean(),
      Task.find({ 'workLogs.author': req.user.id })
        .select('_id taskId title workLogs')
        .populate('workLogs.author', '_id name email avatar').lean()
    ]);
    const logs = historyTasks.flatMap(task => (task.workLogs || [])
      .filter(log => String(log.author?._id || log.author) === String(req.user.id))
      .map(log => ({ ...log, taskMongoId: task._id, taskId: task.taskId, taskTitle: task.title })))
      .sort((a, b) => new Date(b.loggedAt || b.createdAt) - new Date(a.loggedAt || a.createdAt));
    res.json({ tasks, logs });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.post('/my', authenticateToken, requireEmployee, async (req, res) => {
  try {
    const { taskId, hours, note } = req.body;
    const parsedHours = Number(hours);
    if (!taskId || !/^[a-f\d]{24}$/i.test(String(taskId)) || !Number.isFinite(parsedHours) || parsedHours < 0.5 || parsedHours > 24) return res.status(400).json({ error: 'Select an assigned task and enter between 0.5 and 24 working hours.' });
    const task = await Task.findOne(withAssigneeFilter(req.user.id, { _id: taskId }));
    if (!task) return res.status(403).json({ error: 'You can only log hours against your own assigned tasks.' });
    const sprint = await Sprint.findById(task.sprintId).select('status').lean();
    if (String(sprint?.status || '').toLowerCase() !== 'active') {
      return res.status(409).json({ error: 'You can only log hours against tasks in an active sprint.' });
    }
    const description = String(note || '').trim();
    task.workLogs.push({ author: req.user.id, hours: parsedHours, note: description, description, loggedAt: new Date() });
    await task.save();
    const response = await Task.findById(task._id).populate('workLogs.author', '_id name email avatar').lean();
    const createdLog = response.workLogs[response.workLogs.length - 1];
    if (req.io) req.io.emit('work_log_logged', { taskId: task._id, log: createdLog });
    res.status(201).json({ task: response, log: { ...createdLog, taskMongoId: task._id, taskId: task.taskId, taskTitle: task.title } });
  } catch (err) {
    if (err.code === 'TASK_SPRINT_COMPLETED') return res.status(409).json({ error: err.message });
    res.status(500).json({ error: err.message });
  }
});

// GET /work-logs
router.get('/', authenticateToken, async (req, res) => {
  try {
    const tasks = await Task.find({ 'workLogs.0': { $exists: true } }).populate('workLogs.author', 'name email avatar');
    const logs = [];
    tasks.forEach(t => {
      t.workLogs.forEach(w => {
        logs.push({ _id: w._id, taskId: t.taskId, taskTitle: t.title, author: w.author, hours: w.hours, note: w.note, createdAt: w.createdAt });
      });
    });
    res.json(logs);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /work-logs
router.post('/', authenticateToken, async (req, res) => {
  try {
    const { issueId, hours, description } = req.body;
    const parsedHours = Number(hours);
    if (!mongoose.isValidObjectId(issueId) || !Number.isFinite(parsedHours) || parsedHours < 0.5 || parsedHours > 24) {
      return res.status(400).json({ error: 'Select an assigned task and enter between 0.5 and 24 working hours.' });
    }
    const isEmployee = String(req.user?.role || '').toLowerCase() === 'employee';
    const task = isEmployee
      ? await Task.findOne(withAssigneeFilter(req.user.id, { _id: issueId }))
      : await Task.findById(issueId);
    if (!task) return res.status(isEmployee ? 403 : 404).json({ error: isEmployee ? 'You can only log hours against your own assigned tasks.' : 'Issue not found' });
    if (isEmployee) {
      const sprint = await Sprint.findById(task.sprintId).select('status').lean();
      if (String(sprint?.status || '').toLowerCase() !== 'active') {
        return res.status(409).json({ error: 'You can only log hours against tasks in an active sprint.' });
      }
    } else {
      const sprint = await Sprint.findById(task.sprintId).select('status').lean();
      if (String(sprint?.status || '').toLowerCase() === 'completed') {
        return res.status(409).json({ error: 'Time logs cannot be added to completed sprint tasks.' });
      }
    }

    task.workLogs.push({ author: req.user.id, hours: parsedHours, note: description });
    await task.save();
    res.json(task);
  } catch (err) {
    if (err.code === 'TASK_SPRINT_COMPLETED') return res.status(409).json({ error: err.message });
    res.status(500).json({ error: err.message });
  }
});

// PATCH /work-logs/:id
router.patch('/:id', authenticateToken, async (req, res) => {
  res.status(405).json({ error: 'Time logs are read-only.' });
});

// DELETE /work-logs/:id
router.delete('/:id', authenticateToken, async (req, res) => {
  res.status(405).json({ error: 'Time logs are read-only.' });
});

module.exports = router;

