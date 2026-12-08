const Sprint = require('../models/Sprint');
const Project = require('../models/Project');
const User = require('../models/User');
const Task = require('../models/Task');
const Issue = require('../src/database/models/Issue');
const DailyStandup = require('../src/database/models/DailyStandup');
const { getSprintMetrics } = require('../services/sprintMetricsService');
const { sendNotification, logAudit } = require('../utils/notifier');
const { queueAssignmentEmail } = require('../services/EmailNotificationService');

const parseDate = value => {
  if (!value) return null;
  const raw = String(value).trim();
  const match = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (match) return new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  const dmy = raw.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (dmy) return new Date(Date.UTC(Number(dmy[3]), Number(dmy[2]) - 1, Number(dmy[1])));
  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? null : new Date(Date.UTC(parsed.getUTCFullYear(), parsed.getUTCMonth(), parsed.getUTCDate()));
};
const isActiveEmployee = user => user && String(user.role || '').toLowerCase() === 'employee'
  && !user.deletedAt
  && String(user.accountStatus || 'active').toLowerCase() === 'active'
  && String(user.status || 'active').toLowerCase() === 'active';
const sprintNameKey = value => String(value || '').normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
const DUPLICATE_SPRINT_MESSAGE = 'A sprint with this name already exists in this project.';

async function sprintNameExists(projectId, name, excludeId) {
  const existing = await Sprint.find({ projectId, ...(excludeId ? { _id: { $ne: excludeId } } : {}) }).select('name').lean();
  const key = sprintNameKey(name);
  return existing.some(sprint => sprintNameKey(sprint.name) === key);
}

async function ensureSprintNameIndex() {
  await Sprint.collection.createIndex({ projectId: 1, sprintNameKey: 1 }, {
    unique: true,
    name: 'uniq_sprint_project_name_key',
    partialFilterExpression: { sprintNameKey: { $type: 'string' } }
  });
}

async function generateSprintId() {
  const year = new Date().getFullYear();
  const regex = new RegExp(`^SPRINT-${year}-\\d+$`);
  const existingCount = await Sprint.countDocuments({ sprintId: regex });

  let seq = existingCount + 1;
  let candidateId = `SPRINT-${year}-${String(seq).padStart(3, '0')}`;

  let attempt = 0;
  while (await Sprint.exists({ sprintId: candidateId }) && attempt < 20) {
    attempt++;
    seq++;
    candidateId = `SPRINT-${year}-${String(seq).padStart(3, '0')}`;
  }
  return candidateId;
}

const getSprints = async (req, res) => {
  try {
    const sprints = await Sprint.find()
      .populate('projectId', '_id name key status')
      .populate('members', 'name email avatar designation')
      .lean();

    res.json(sprints);
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
};

const getSprintMetricsController = async (req, res) => {
  try {
    const sprint = await Sprint.findById(req.params.id).select('members');
    if (!sprint) return res.status(404).json({ error: 'Sprint not found.' });
    const isAdmin = String(req.user?.role || '').toLowerCase() === 'admin';
    const isAssigned = (sprint.members || []).some(member => String(member) === String(req.user?.id));
    if (!isAdmin && !isAssigned) return res.status(403).json({ error: 'Access denied. You are not assigned to this sprint.' });
    const metrics = await getSprintMetrics(req.params.id);
    if (!metrics) return res.status(404).json({ error: 'Sprint not found.' });
    return res.json(metrics);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};

const createSprint = async (req, res) => {
  try {
    if (req.user.role !== 'admin') return res.status(403).json({ error: 'Admin access required' });
    const { name, projectId, goal, startDate, endDate, durationWeeks, members, capacityHours, plannedStoryPoints, description } = req.body;

    if (!String(name || '').trim() || !String(goal || '').trim() || !projectId) {
      return res.status(400).json({ error: 'Sprint name, goal and project are required.' });
    }
    const start = parseDate(startDate);
    const end = parseDate(endDate);
    if (!start || !end || end <= start) return res.status(400).json({ error: 'Sprint dates are invalid; end date must be after start date.' });

    const project = await Project.findById(projectId).select('_id lead members startDate endDate');
    if (!project) return res.status(404).json({ error: 'Project not found.' });
    await ensureSprintNameIndex();
    if (await sprintNameExists(projectId, name)) return res.status(409).json({ error: DUPLICATE_SPRINT_MESSAGE });
    const projectStart = parseDate(project.startDate);
    const projectEnd = parseDate(project.endDate);
    if ((projectStart && start < projectStart) || (projectEnd && end > projectEnd)) {
      return res.status(400).json({ error: 'Sprint dates must fall within the project timeline.' });
    }

    const projectMemberIds = new Set([...(project.members || []).map(id => String(id)), String(project.lead)]);
    const requestedIds = [...new Set((Array.isArray(members) ? members : []).map(id => String(id?._id || id)).filter(Boolean))];
    if (requestedIds.some(id => !projectMemberIds.has(id))) {
      return res.status(400).json({ error: 'Sprint members must be assigned to the selected project.' });
    }
    const recipientIds = [...new Set([...requestedIds, String(project.lead)])];
    const recipients = await User.find({ _id: { $in: recipientIds } }).select('_id role accountStatus status deletedAt');
    const activeIds = new Set(recipients.filter(isActiveEmployee).map(user => String(user._id)));
    if (recipientIds.some(id => !activeIds.has(id))) {
      return res.status(400).json({ error: 'Sprint members and project lead must be active employees.' });
    }

    const sprintId = await generateSprintId();

    const newSprint = {
      sprintId,
      name: String(name).trim(),
      projectId,
      goal,
      startDate,
      endDate,
      durationWeeks: durationWeeks || 2,
      members: recipientIds,
      capacityHours: capacityHours || 480,
      plannedStoryPoints: plannedStoryPoints || 34,
      description: description || '',
      status: 'planned'
    };

    const created = await Sprint.create(newSprint);
    const populated = await Sprint.findById(created._id)
      .populate('projectId')
      .populate('members', 'name email avatar designation');
    await queueAssignmentEmail({ eventType: 'sprint_assigned', sourceType: 'sprint', sourceId: created._id, recipientIds: created.members, actorId: req.user.id, eventVersion: created.emailNotificationVersion });

    await logAudit(
      req.user.id,
      req.user.name || 'Admin',
      'SPRINT_PLANNED',
      'Sprints',
      `Planned new sprint: ${sprintId} ("${name}")`
    );

    if (req.io) {
      req.io.emit('sprint_created', populated);
    }
    res.json(populated);
  } catch (err) {
    if (err?.code === 11000 && err?.keyPattern?.sprintNameKey) return res.status(409).json({ error: DUPLICATE_SPRINT_MESSAGE });
    res.status(err.status || 500).json({ error: err.message });
  }
};

const updateSprint = async (req, res) => {
  try {
    if (String(req.user?.role || '').toLowerCase() !== 'admin') return res.status(403).json({ error: 'Admin access required' });
    const sprint = await Sprint.findById(req.params.id);
    if (!sprint) return res.status(404).json({ error: 'Sprint not found.' });
    if (!['planned', 'planning'].includes(String(sprint.status || '').toLowerCase())) return res.status(400).json({ error: 'Only planned sprints can be edited.' });
    const { name, goal, startDate, endDate, members, capacityHours, plannedStoryPoints, description } = req.body;
    if (!String(name || '').trim() || !String(goal || '').trim()) return res.status(400).json({ error: 'Sprint name and goal are required.' });
    const start = parseDate(startDate);
    const end = parseDate(endDate);
    if (!start || !end || end <= start) return res.status(400).json({ error: 'Sprint dates are invalid; end date must be after start date.' });
    if (await sprintNameExists(sprint.projectId, name, sprint._id)) return res.status(409).json({ error: DUPLICATE_SPRINT_MESSAGE });
    await ensureSprintNameIndex();
    const project = await Project.findById(sprint.projectId).select('startDate endDate');
    const projectStart = parseDate(project?.startDate);
    const projectEnd = parseDate(project?.endDate);
    if ((projectStart && start < projectStart) || (projectEnd && end > projectEnd)) return res.status(400).json({ error: 'Sprint dates must fall within the project timeline.' });
    const updated = await Sprint.findByIdAndUpdate(sprint._id, {
      name: String(name).trim(), sprintNameKey: sprintNameKey(name), goal: String(goal).trim(), startDate, endDate,
      ...(Array.isArray(members) ? { members: [...new Set(members.map(id => String(id?._id || id)))] } : {}),
      ...(capacityHours !== undefined ? { capacityHours } : {}),
      ...(plannedStoryPoints !== undefined ? { plannedStoryPoints } : {}),
      ...(description !== undefined ? { description } : {})
    }, { new: true, runValidators: true }).populate('projectId').populate('members', 'name email avatar designation');
    if (req.io) req.io.emit('sprint_updated', updated);
    return res.json(updated);
  } catch (err) {
    if (err?.code === 11000 && err?.keyPattern?.sprintNameKey) return res.status(409).json({ error: DUPLICATE_SPRINT_MESSAGE });
    return res.status(err.status || 500).json({ error: err.message });
  }
};

const deleteSprint = async (req, res) => {
  try {
    if (String(req.user?.role || '').toLowerCase() !== 'admin') return res.status(403).json({ error: 'Admin access required' });
    const sprint = await Sprint.findById(req.params.id);
    if (!sprint) return res.status(404).json({ error: 'Sprint not found.' });
    if (!['planned', 'planning'].includes(String(sprint.status || '').toLowerCase())) return res.status(400).json({ error: 'Only planned sprints can be deleted.' });
    const [taskCount, issueCount, standupCount] = await Promise.all([
      Task.countDocuments({ sprintId: sprint._id }),
      Issue.countDocuments({ sprintId: sprint._id }),
      DailyStandup.countDocuments({ sprintId: sprint._id })
    ]);
    if (taskCount || issueCount || standupCount) return res.status(409).json({ error: 'This sprint has linked tasks, issues or standup history and cannot be deleted.' });
    await Sprint.deleteOne({ _id: sprint._id });
    if (req.io) req.io.emit('sprint_deleted', { _id: String(sprint._id), projectId: String(sprint.projectId) });
    return res.json({ success: true, _id: String(sprint._id) });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};

const updateSprintStatus = async (req, res) => {
  try {
    if (req.user.role !== 'admin') return res.status(403).json({ error: 'Admin access required' });
    const { id } = req.params;
    const { status } = req.body; // 'planning', 'active', 'completed'

    const targetSprint = await Sprint.findById(id);
    if (!targetSprint) return res.status(404).json({ error: 'Sprint not found' });

    if (targetSprint.status === 'completed' && status !== 'completed') {
      return res.status(400).json({ error: 'Unauthorized modification: Completed sprints are immutable and cannot be modified or reactivated.' });
    }

    if (status === 'active') {
      await Sprint.updateMany({ projectId: targetSprint.projectId, status: 'active' }, { status: 'completed' });
    }

    const statusChanged = targetSprint.status !== status;
    const updated = await Sprint.findByIdAndUpdate(id, { status, ...(statusChanged ? { emailNotificationVersion: (targetSprint.emailNotificationVersion || 0) + 1 } : {}) }, { new: true })
      .populate('projectId')
      .populate('members', 'name email avatar designation');

    // Notifications for Sprint Members
    if (updated.members && updated.members.length > 0) {
      for (const member of updated.members) {
        if (status === 'active') {
          await sendNotification(
            member._id,
            'Sprint Launched! 🚀',
            `Sprint "${updated.name}" (${updated.sprintId}) has officially started. Goal: ${updated.goal}`,
            'sprint_started',
            req.io
          );
        } else if (status === 'completed') {
          await sendNotification(
            member._id,
            'Sprint Completed 🏆',
            `Sprint "${updated.name}" (${updated.sprintId}) has been successfully completed.`,
            'sprint_completed',
            req.io
          );
        }
      }
    }
    if (status === 'active' && statusChanged) await queueAssignmentEmail({ eventType: 'sprint_started', sourceType: 'sprint', sourceId: id, recipientIds: updated.members.map((member) => member._id || member), actorId: req.user.id, eventVersion: updated.emailNotificationVersion });

    await logAudit(
      req.user.id,
      req.user.name || 'Admin',
      `SPRINT_${status.toUpperCase()}`,
      'Sprints',
      `Sprint ${updated.sprintId} status updated to: ${status}`
    );

    if (req.io) {
      req.io.emit('sprint_updated', updated);
    }
    res.json(updated);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

module.exports = { getSprints, getSprintMetricsController, createSprint, updateSprint, deleteSprint, updateSprintStatus };


