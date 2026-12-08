const express = require('express');
const router = express.Router();

const Project = require('../../../models/Project');
const Task = require('../../../models/Task');
const { authenticateToken } = require('../../../middleware/auth');
const { authorizeProjectAccess } = require('../../../middleware/authorization');
const { getPaginationAndFilters } = require('../../middleware/pagination');
const { queueAssignmentEmail } = require('../../../services/EmailNotificationService');
const { getProjectMetrics } = require('../../../services/projectMetrics');

const requireAdmin = (req, res, next) => {
  if (String(req.user?.role || '').toLowerCase() !== 'admin') {
    return res.status(403).json({ error: 'Access denied. Admin privileges required.' });
  }
  next();
};

// GET /projects
router.get('/', authenticateToken, async (req, res) => {
  try {
    const { page, limit, skip, search } = getPaginationAndFilters(req);
    const filters = [];
    if (search) {
      filters.push({ $or: [
        { name: { $regex: search, $options: 'i' } },
        { key: { $regex: search, $options: 'i' } }
      ] });
    }
    if (String(req.user?.role || '').toLowerCase() !== 'admin') {
      filters.push({ $or: [{ lead: req.user.id }, { members: req.user.id }] });
    }
    const filter = filters.length ? { $and: filters } : {};
    const projects = await Project.find(filter)
      .populate('lead', 'name email avatar designation employeeId role')
      .populate('members', 'name email avatar designation employeeId role')
      .skip(skip)
      .limit(limit)
      .lean();

    const metrics = await getProjectMetrics(projects.map(project => project._id));
    res.json(projects.map(project => ({ ...project, ...(metrics.get(String(project._id)) || {}) })));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /projects (Admin only)
router.post('/', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const created = await Project.create({ ...req.body, emailNotificationVersion: 1 });
    const leadId = String(created.lead || '');
    const memberIds = [...new Set((created.members || []).map(String).filter((id) => id !== leadId))];
    if (leadId) await queueAssignmentEmail({ eventType: 'project_lead_assigned', sourceType: 'project', sourceId: created._id, recipientIds: [leadId], actorId: req.user.id, eventVersion: created.emailNotificationVersion });
    if (memberIds.length) await queueAssignmentEmail({ eventType: 'project_assigned', sourceType: 'project', sourceId: created._id, recipientIds: memberIds, actorId: req.user.id, eventVersion: created.emailNotificationVersion });
    if (req.io) req.io.emit('project_created', created);
    res.json(created);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /projects/:id
router.get('/:id', authenticateToken, authorizeProjectAccess, async (req, res) => {
  try {
    const project = await Project.findById(req.params.id)
      .populate('lead', 'name email avatar designation employeeId role')
      .populate('members', 'name email avatar designation employeeId role');
    if (!project) return res.status(404).json({ error: 'Project not found' });
    res.json(project);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PATCH /projects/:id (Admin only)
router.patch('/:id', authenticateToken, requireAdmin, authorizeProjectAccess, async (req, res) => {
  try {
    const before = await Project.findById(req.params.id);
    if (!before) return res.status(404).json({ error: 'Project not found' });
    const update = { ...req.body };
    delete update.emailNotificationVersion;
    const leadChanged = update.lead && String(update.lead) !== String(before.lead);
    const newMembers = Array.isArray(update.members) ? update.members.filter((id) => !(before.members || []).some((existing) => String(existing) === String(id))) : [];
    const deadlineChanged = update.endDate && String(update.endDate) !== String(before.endDate);
    if (leadChanged || newMembers.length || deadlineChanged) update.emailNotificationVersion = (before.emailNotificationVersion || 0) + 1;
    const updated = await Project.findByIdAndUpdate(req.params.id, update, { new: true });
    const leadId = leadChanged ? String(updated.lead || '') : '';
    if (leadId) await queueAssignmentEmail({ eventType: 'project_lead_assigned', sourceType: 'project', sourceId: updated._id, recipientIds: [leadId], actorId: req.user.id, eventVersion: updated.emailNotificationVersion });
    const memberIds = [...new Set([...newMembers.map(String), ...(leadId ? [leadId] : [])])].filter((id) => id !== leadId);
    if (memberIds.length) await queueAssignmentEmail({ eventType: 'project_assigned', sourceType: 'project', sourceId: updated._id, recipientIds: memberIds, actorId: req.user.id, eventVersion: updated.emailNotificationVersion });
    if (deadlineChanged) await queueAssignmentEmail({ eventType: 'project_deadline_changed', sourceType: 'project', sourceId: updated._id, recipientIds: [updated.lead, ...updated.members], actorId: req.user.id, details: { endDate: updated.endDate }, eventVersion: updated.emailNotificationVersion });
    if (req.io) req.io.emit('project_updated', updated);
    res.json(updated);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PATCH /projects/:id/status (Admin only)
router.patch('/:id/status', authenticateToken, requireAdmin, authorizeProjectAccess, async (req, res) => {
  try {
    const updated = await Project.findByIdAndUpdate(req.params.id, { status: req.body.status }, { new: true });
    if (req.io) req.io.emit('project_updated', updated);
    res.json(updated);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /projects/:id/members (Admin only)
router.post('/:id/members', authenticateToken, requireAdmin, authorizeProjectAccess, async (req, res) => {
  try {
    const project = await Project.findById(req.params.id);
    if (!project) return res.status(404).json({ error: 'Project not found' });
    if (req.body.employeeId && !project.members.some((memberId) => String(memberId) === String(req.body.employeeId))) {
      project.members.push(req.body.employeeId);
      project.emailNotificationVersion = (project.emailNotificationVersion || 0) + 1;
      await project.save();
      await queueAssignmentEmail({ eventType: 'project_assigned', sourceType: 'project', sourceId: project._id, recipientIds: [req.body.employeeId], actorId: req.user.id, eventVersion: project.emailNotificationVersion });
      if (req.io) req.io.emit('project_updated', project);
    }
    res.json(project);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /projects/:id/members
router.get('/:id/members', authenticateToken, authorizeProjectAccess, async (req, res) => {
  try {
    const project = await Project.findById(req.params.id).populate('members', 'name email avatar designation employeeId role');
    res.json(project ? project.members : []);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// DELETE /projects/:id/members/:employeeId (Admin only)
router.delete('/:id/members/:employeeId', authenticateToken, requireAdmin, authorizeProjectAccess, async (req, res) => {
  try {
    const { id: projectId, employeeId } = req.params;
    const project = await Project.findById(projectId);
    if (project) {
      project.members = project.members.filter(m => String(m) !== String(employeeId));
      await project.save();

      // Resolve active task assignments before removal
      await Task.updateMany(
        { projectId, assigneeId: employeeId, status: { $ne: 'done' } },
        { assigneeId: null }
      );
      if (req.io) req.io.emit('project_updated', project);
    }
    res.json({ success: true, message: 'Member removed and active tasks unassigned.' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /projects/:id/overview
router.get('/:id/overview', authenticateToken, authorizeProjectAccess, async (req, res) => {
  try {
    const project = await Project.findById(req.params.id).populate('lead').populate('members');
    if (!project) return res.status(404).json({ error: 'Project not found' });
    const metrics = await getProjectMetrics([project._id]);
    res.json({ project, ...(metrics.get(String(project._id)) || {}) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /projects/:id/timeline
router.get('/:id/timeline', authenticateToken, authorizeProjectAccess, async (req, res) => {
  try {
    const tasks = await Task.find({ projectId: req.params.id });
    res.json(tasks);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
