const express = require('express');
const router = express.Router();

const Sprint = require('../../../models/Sprint');
const Task = require('../../../models/Task');
const Setting = require('../../../models/Setting');
const { authenticateToken } = require('../../../middleware/auth');
const SprintService = require('../../modules/sprints/sprint.service');
const { queueAssignmentEmail } = require('../../../services/EmailNotificationService');
const sprintNameKey = value => String(value || '').normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
const duplicateNameError = 'A sprint with this name already exists in this project.';
async function sprintNameExists(projectId, name, excludeId) {
  const rows = await Sprint.find({ projectId, ...(excludeId ? { _id: { $ne: excludeId } } : {}) }).select('name').lean();
  return rows.some(row => sprintNameKey(row.name) === sprintNameKey(name));
}

const requireAdmin = (req, res, next) => {
  if (String(req.user?.role || '').toLowerCase() !== 'admin') {
    return res.status(403).json({ error: 'Access denied. Admin privileges required.' });
  }
  next();
};

// GET /sprints
router.get('/', authenticateToken, async (req, res) => {
  try {
    const sprints = await SprintService.getAllSprints();
    res.json(sprints);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /sprints (Admin only)
router.post('/', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const sprint = await SprintService.createSprint(req.body, req.user, req.io);
    res.json(sprint);
  } catch (err) {
    if (err?.code === 11000 && err?.keyPattern?.sprintNameKey) return res.status(409).json({ error: duplicateNameError });
    res.status(err.status || 500).json({ error: err.message });
  }
});

// GET /sprints/:id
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

// PATCH /sprints/:id (Admin only)
router.patch('/:id', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const existing = await Sprint.findById(req.params.id);
    if (!existing) return res.status(404).json({ error: 'Sprint not found' });
    if (!['planned', 'planning'].includes(String(existing.status || '').toLowerCase())) {
      return res.status(400).json({ error: 'Only planned sprints can be edited.' });
    }
    const updates = { ...req.body };
    delete updates.emailNotificationVersion;
    if (updates.name && await sprintNameExists(existing.projectId, updates.name, existing._id)) {
      return res.status(409).json({ error: duplicateNameError });
    }
    if (updates.name) updates.sprintNameKey = sprintNameKey(updates.name);
    await Sprint.collection.createIndex({ projectId: 1, sprintNameKey: 1 }, {
      unique: true,
      name: 'uniq_sprint_project_name_key',
      partialFilterExpression: { sprintNameKey: { $type: 'string' } }
    });
    const oldMembers = new Set((existing.members || []).map(String));
    const addedMembers = Array.isArray(updates.members) ? updates.members.filter((id) => !oldMembers.has(String(id))) : [];
    const endDateChanged = updates.endDate && String(updates.endDate) !== String(existing.endDate || '');
    const startDateChanged = updates.startDate && String(updates.startDate) !== String(existing.startDate || '');
    if (addedMembers.length || endDateChanged || startDateChanged) updates.emailNotificationVersion = (existing.emailNotificationVersion || 0) + 1;
    const updated = await Sprint.findByIdAndUpdate(req.params.id, updates, { new: true });
    if (addedMembers.length) await queueAssignmentEmail({ eventType: 'sprint_assigned', sourceType: 'sprint', sourceId: updated._id, recipientIds: addedMembers, actorId: req.user.id, eventVersion: updated.emailNotificationVersion });
    if (endDateChanged || startDateChanged) await queueAssignmentEmail({ eventType: 'sprint_deadline_changed', sourceType: 'sprint', sourceId: updated._id, recipientIds: updated.members, actorId: req.user.id, details: { startDate: updated.startDate, endDate: updated.endDate }, eventVersion: updated.emailNotificationVersion });
    if (req.io) req.io.emit('sprint_updated', updated);
    res.json(updated);
  } catch (err) {
    if (err?.code === 11000 && err?.keyPattern?.sprintNameKey) return res.status(409).json({ error: duplicateNameError });
    res.status(err.status || 500).json({ error: err.message });
  }
});

// POST /sprints/:id/start (Admin only)
router.post('/:id/start', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const updated = await SprintService.updateSprintStatus(req.params.id, 'active', req.user, req.io);
    res.json(updated);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /sprints/:id/complete (Admin only)
router.post('/:id/complete', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const { carryoverSprintId } = req.body;
    const updated = await SprintService.updateSprintStatus(req.params.id, 'completed', req.user, req.io, carryoverSprintId);
    res.json(updated);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// POST /sprints/:id/issues (Admin only)
router.post('/:id/issues', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const { issueId } = req.body;
    await Task.findByIdAndUpdate(issueId, { sprintId: req.params.id });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// DELETE /sprints/:id/issues/:issueId (Admin only)
router.delete('/:id/issues/:issueId', authenticateToken, requireAdmin, async (req, res) => {
  try {
    await Task.findByIdAndUpdate(req.params.issueId, { sprintId: null });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /sprints/:id/board
router.get('/:id/board', authenticateToken, async (req, res) => {
  try {
    const tasks = await Task.find({ sprintId: req.params.id });
    res.json(tasks);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /sprints/:id/capacity
router.get('/:id/capacity', authenticateToken, async (req, res) => {
  try {
    const sprint = await Sprint.findById(req.params.id).populate('members');
    const tasks = await Task.find({ sprintId: req.params.id });
    const settings = await Setting.findOne();
    const hoursPerDay = Number(settings?.workingDays?.standardHoursPerDay) || 8;
    const workDaysCount = Array.isArray(settings?.workingDays?.workDays) ? settings.workingDays.workDays.length : 5;
    const weeklyCapacityPerMember = workDaysCount * hoursPerDay;
    const weeks = sprint?.durationWeeks || 2;

    const capacityHours = sprint ? (sprint.capacityHours || (sprint.members.length * weeklyCapacityPerMember * weeks)) : (weeklyCapacityPerMember * weeks);
    const allocatedHours = tasks.reduce((sum, t) => sum + (t.estimatedHours || 0), 0);
    const capacityPercentage = capacityHours > 0 ? Math.round((allocatedHours / capacityHours) * 100) : 0;
    const isExceeded = allocatedHours > capacityHours;

    res.json({
      sprintId: req.params.id,
      capacityHours,
      allocatedHours,
      capacityPercentage,
      isExceeded,
      warningMessage: isExceeded ? `Planning Warning: Allocated workload (${allocatedHours}h) exceeds sprint capacity (${capacityHours}h).` : null
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /sprints/:id/metrics
router.get('/:id/metrics', authenticateToken, async (req, res) => {
  try {
    const sprint = await Sprint.findById(req.params.id);
    const tasks = await Task.find({ sprintId: req.params.id });

    const baselineStoryPoints = sprint ? (sprint.plannedStoryPoints || 0) : 0;
    const currentScopePoints = tasks.reduce((s, t) => s + (t.storyPoints || 0), 0);
    const completedPoints = tasks.filter(t => t.status === 'done').reduce((s, t) => s + (t.storyPoints || 0), 0);

    const completionPercentage = currentScopePoints > 0 ? Math.round((completedPoints / currentScopePoints) * 100) : 0;
    const remainingWorkPoints = Math.max(0, currentScopePoints - completedPoints);
    const scopeChangePoints = currentScopePoints - baselineStoryPoints;

    res.json({
      sprintId: req.params.id,
      baselineStoryPoints,
      currentScopePoints,
      completedPoints,
      remainingWorkPoints,
      scopeChangePoints,
      completionPercentage,
      velocity: completedPoints
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /sprints/:id/retrospective (Admin only)
router.post('/:id/retrospective', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const updated = await Sprint.findByIdAndUpdate(
      req.params.id,
      { retrospective: { ...req.body, updatedAt: new Date() } },
      { new: true }
    )
      .populate('projectId')
      .populate('members', 'name email avatar designation')
      .populate('retrospective.actionItems.owner', 'name email avatar')
      .populate('retrospective.teamFeedback.author', 'name email avatar');
    res.json(updated);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;

