const Project = require('../models/Project');
const Task = require('../models/Task');
const Sprint = require('../models/Sprint');
const Bug = require('../models/Bug');
const { getProjectMetrics } = require('../services/projectMetrics');
const { sendNotification, logAudit } = require('../utils/notifier');
const { queueAssignmentEmail } = require('../services/EmailNotificationService');

const getProjects = async (req, res) => {
  try {
    const filter = String(req.user?.role || '').toLowerCase() === 'admin'
      ? {}
      : { $or: [{ lead: req.user.id }, { members: req.user.id }] };
    const projects = await Project.find(filter)
      .populate('lead', 'name email avatar designation employeeId role')
      .populate('members', 'name email avatar designation employeeId role')
      .lean();
    const metrics = await getProjectMetrics(projects.map(project => project._id));
    res.json(projects.map(project => ({ ...project, ...(metrics.get(String(project._id)) || {}) })));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

const createProject = async (req, res) => {
  try {
    if (String(req.user.role).toLowerCase() !== 'admin') {
      return res.status(403).json({ error: 'Admin access required' });
    }

    const { name, key, description, lead, members, startDate, endDate, priority, methodology, status, projectColor } = req.body;

    if (!String(name || '').trim() || !String(key || '').trim() || !String(description || '').trim() || !lead || !startDate || !endDate) {
      return res.status(400).json({ error: 'Complete all required fields (Name, Key, Description, Project Lead, Start Date, Expected End Date).' });
    }

    if (new Date(startDate) > new Date(endDate)) {
      return res.status(400).json({ error: 'Start Date cannot be later than Expected End Date.' });
    }

    const normalizedKey = String(key).toUpperCase().trim();
    const existingKey = await Project.findOne({ key: normalizedKey });
    if (existingKey) {
      return res.status(400).json({ error: `Project key "${normalizedKey}" already exists. Please choose a unique key.` });
    }

    const memberList = Array.isArray(members) ? [...members] : [];
    if (lead && !memberList.includes(lead)) {
      memberList.push(lead);
    }

    const created = await Project.create({
      name: String(name).trim(),
      key: normalizedKey,
      description: String(description).trim(),
      lead,
      members: memberList,
      startDate,
      endDate,
      priority: priority || 'High',
      methodology: methodology || 'Scrum',
      status: status || 'Active',
      projectColor: projectColor || 'from-indigo-500 to-purple-500'
    });

    const populated = await Project.findById(created._id)
      .populate('lead', 'name email avatar designation employeeId role')
      .populate('members', 'name email avatar designation employeeId role');

    if (populated.members && populated.members.length > 0) {
      for (const member of populated.members) {
        await sendNotification(
          member._id,
          'Project Assignment',
          `You have been assigned to project: "${populated.name}" (${populated.key}).`,
          'project_assigned',
          req.io
        );
      }
    }
    const leadId = String(populated.lead?._id || populated.lead);
    const memberIds = (populated.members || []).map((member) => String(member._id || member)).filter((id) => id !== leadId);
    if (leadId) await queueAssignmentEmail({ eventType: 'project_lead_assigned', sourceType: 'project', sourceId: created._id, recipientIds: [leadId], actorId: req.user.id, eventVersion: created.emailNotificationVersion });
    if (memberIds.length) await queueAssignmentEmail({ eventType: 'project_assigned', sourceType: 'project', sourceId: created._id, recipientIds: memberIds, actorId: req.user.id, eventVersion: created.emailNotificationVersion });

    await logAudit(
      req.user.id,
      req.user.name || 'Admin',
      'PROJECT_CREATED',
      'Projects',
      `Created new project: ${populated.name} [${populated.key}]`
    );

    if (req.io) {
      req.io.emit('project_created', populated);
    }

    res.json(populated);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

const updateProject = async (req, res) => {
  try {
    if (String(req.user.role).toLowerCase() !== 'admin') {
      return res.status(403).json({ error: 'Admin access required' });
    }

    const { id } = req.params;
    const { startDate, endDate, key } = req.body;

    if (startDate && endDate && new Date(startDate) > new Date(endDate)) {
      return res.status(400).json({ error: 'Start Date cannot be later than Expected End Date.' });
    }

    if (key) {
      const normalizedKey = String(key).toUpperCase().trim();
      const existingKey = await Project.findOne({ key: normalizedKey, _id: { $ne: id } });
      if (existingKey) {
        return res.status(400).json({ error: `Project key "${normalizedKey}" already exists.` });
      }
      req.body.key = normalizedKey;
    }

    const before = await Project.findById(id).lean();
    if (!before) return res.status(404).json({ error: 'Project not found' });
    const updateData = { ...req.body };
    delete updateData.emailNotificationVersion;
    const leadChanged = updateData.lead && String(updateData.lead) !== String(before.lead);
    const newMembers = Array.isArray(updateData.members)
      ? updateData.members.filter((memberId) => !(before.members || []).some((existing) => String(existing) === String(memberId)))
      : [];
    const endDateChanged = updateData.endDate && String(updateData.endDate) !== String(before.endDate);
    if (leadChanged || newMembers.length || endDateChanged) updateData.emailNotificationVersion = (before.emailNotificationVersion || 0) + 1;
    const updated = await Project.findByIdAndUpdate(id, updateData, { new: true })
      .populate('lead', 'name email avatar designation employeeId role')
      .populate('members', 'name email avatar designation employeeId role');

    const newLeadId = leadChanged ? String(updated.lead?._id || updated.lead) : '';
    const memberIds = [...new Set([...newMembers.map(String), ...(newLeadId ? [newLeadId] : [])])];
    if (newLeadId) await queueAssignmentEmail({ eventType: 'project_lead_assigned', sourceType: 'project', sourceId: id, recipientIds: [newLeadId], actorId: req.user.id, eventVersion: updated.emailNotificationVersion });
    const others = memberIds.filter((memberId) => memberId !== newLeadId);
    if (others.length) await queueAssignmentEmail({ eventType: 'project_assigned', sourceType: 'project', sourceId: id, recipientIds: others, actorId: req.user.id, eventVersion: updated.emailNotificationVersion });
    if (endDateChanged) {
      const recipients = [...new Set([String(updated.lead?._id || updated.lead), ...(updated.members || []).map((member) => String(member._id || member))])];
      await queueAssignmentEmail({ eventType: 'project_deadline_changed', sourceType: 'project', sourceId: id, recipientIds: recipients, actorId: req.user.id, details: { endDate: updated.endDate }, eventVersion: updated.emailNotificationVersion });
    }

    await logAudit(
      req.user.id,
      req.user.name || 'Admin',
      'PROJECT_UPDATED',
      'Projects',
      `Updated project details for ${updated.name}`
    );

    if (req.io) {
      req.io.emit('project_updated', updated);
    }

    res.json(updated);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

const deleteProject = async (req, res) => {
  try {
    if (String(req.user?.role || '').toLowerCase() !== 'admin') {
      return res.status(403).json({ error: 'Admin access required' });
    }

    const project = await Project.findById(req.params.id);
    if (!project) return res.status(404).json({ error: 'Project not found' });

    const [hasTasks, hasSprints, hasBugs] = await Promise.all([
      Task.exists({ projectId: project._id }),
      Sprint.exists({ projectId: project._id }),
      Bug.exists({ projectId: project._id })
    ]);
    const dependencies = [
      hasTasks && 'tasks',
      hasSprints && 'sprints',
      hasBugs && 'bugs'
    ].filter(Boolean);

    if (dependencies.length) {
      return res.status(409).json({
        error: `This project cannot be deleted while it has ${dependencies.join(', ')}. This protects its historical records.`
      });
    }

    await Project.deleteOne({ _id: project._id });
    await logAudit(
      req.user.id,
      req.user.name || 'Admin',
      'PROJECT_DELETED',
      'Projects',
      `Deleted project: ${project.name} [${project.key}]`
    );
    if (req.io) req.io.emit('project_deleted', { _id: String(project._id), key: project.key });

    return res.json({ success: true, message: 'Project deleted successfully.' });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};

module.exports = { getProjects, createProject, updateProject, deleteProject };
