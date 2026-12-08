const express = require('express');
const router = express.Router();
const { getSprints, getSprintMetricsController, createSprint, updateSprint, deleteSprint, updateSprintStatus } = require('../controllers/sprintController');
const { authenticateToken } = require('../middleware/auth');
const Sprint = require('../models/Sprint');
const Task = require('../models/Task');

router.get('/', authenticateToken, getSprints);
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
    const tasks = await Task.find({ sprintId: req.params.id }).populate('assigneeId', 'name email avatar designation').populate('projectId');
    res.json(tasks);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;

