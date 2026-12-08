const SprintRepository = require('./sprint.repository');
const Sprint = require('../../../models/Sprint');
const Project = require('../../../models/Project');
const User = require('../../../models/User');
const Task = require('../../../models/Task');
const { sendNotification, logAudit } = require('../../../utils/notifier');
const { queueAssignmentEmail } = require('../../../services/EmailNotificationService');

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

class SprintService {
  static async getAllSprints() {
    const sprints = await SprintRepository.findAll();
    const year = new Date().getFullYear();
    let seq = 1;

    for (const s of sprints) {
      if (!s.sprintId || !s.sprintId.startsWith(`SPRINT-${year}-`)) {
        let newId = `SPRINT-${year}-${String(seq).padStart(3, '0')}`;
        while (await Sprint.exists({ sprintId: newId })) {
          seq++;
          newId = `SPRINT-${year}-${String(seq).padStart(3, '0')}`;
        }
        s.sprintId = newId;
        await Sprint.updateOne({ _id: s._id }, { sprintId: newId });
      }
      seq++;
    }

    return sprints;
  }

  static async createSprint(data, user, io) {
    if (!String(data.name || '').trim() || !String(data.goal || '').trim() || !data.projectId) {
      const error = new Error('Sprint name, goal and project are required.'); error.status = 400; throw error;
    }
    const start = parseDate(data.startDate);
    const end = parseDate(data.endDate);
    if (!start || !end || end <= start) { const error = new Error('Sprint dates are invalid; end date must be after start date.'); error.status = 400; throw error; }
    const project = await Project.findById(data.projectId).select('_id lead members startDate endDate');
    if (!project) { const error = new Error('Project not found.'); error.status = 404; throw error; }
    const existingNames = await Sprint.find({ projectId: project._id }).select('name').lean();
    const nameKey = String(data.name).normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
    if (existingNames.some(sprint => String(sprint.name || '').normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase() === nameKey)) {
      const error = new Error('A sprint with this name already exists in this project.'); error.status = 409; throw error;
    }
    await Sprint.collection.createIndex({ projectId: 1, sprintNameKey: 1 }, {
      unique: true,
      name: 'uniq_sprint_project_name_key',
      partialFilterExpression: { sprintNameKey: { $type: 'string' } }
    });
    const projectStart = parseDate(project.startDate);
    const projectEnd = parseDate(project.endDate);
    if ((projectStart && start < projectStart) || (projectEnd && end > projectEnd)) { const error = new Error('Sprint dates must fall within the project timeline.'); error.status = 400; throw error; }
    const projectMemberIds = new Set([...(project.members || []).map(id => String(id)), String(project.lead)]);
    const requestedIds = [...new Set((Array.isArray(data.members) ? data.members : []).map(id => String(id?._id || id)).filter(Boolean))];
    if (requestedIds.some(id => !projectMemberIds.has(id))) { const error = new Error('Sprint members must be assigned to the selected project.'); error.status = 400; throw error; }
    const recipientIds = [...new Set([...requestedIds, String(project.lead)])];
    const recipients = await User.find({ _id: { $in: recipientIds } }).select('_id role accountStatus status deletedAt');
    const activeIds = new Set(recipients.filter(isActiveEmployee).map(member => String(member._id)));
    if (recipientIds.some(id => !activeIds.has(id))) { const error = new Error('Sprint members and project lead must be active employees.'); error.status = 400; throw error; }
    const sprintId = await generateSprintId();

    const sprintData = {
      ...data,
      name: String(data.name).trim(),
      members: recipientIds,
      sprintId,
      status: 'planned'
    };

    const created = await SprintRepository.create(sprintData);
    const populated = await SprintRepository.findById(created._id);
    await queueAssignmentEmail({ eventType: 'sprint_assigned', sourceType: 'sprint', sourceId: created._id, recipientIds: created.members, actorId: user.id, eventVersion: created.emailNotificationVersion });

    await logAudit(user.id, user.name || 'Admin', 'SPRINT_PLANNED', 'Sprints', `Planned new sprint: ${sprintId} ("${data.name}")`);

    if (io) io.emit('sprint_created', populated);
    return populated;
  }

  static async updateSprintStatus(id, status, user, io, carryoverSprintId = null) {
    const targetSprint = await SprintRepository.findById(id);
    if (!targetSprint) throw new Error('Sprint not found');

    // Rule: Completed sprint cannot be modified
    if (targetSprint.status === 'completed' && status !== 'completed') {
      throw new Error('Unauthorized modification: Completed sprints cannot be reopened or modified.');
    }

    if (status === 'active') {
      await SprintRepository.markActiveSprintsCompleted(targetSprint.projectId);
    }

    // Rule: Sprint completed with unfinished tasks require carryover destination
    if (status === 'completed') {
      const unfinishedTasks = await Task.find({ sprintId: id, status: { $ne: 'done' } });
      if (unfinishedTasks.length > 0) {
        const destinationSprint = carryoverSprintId || null;
        await Task.updateMany({ sprintId: id, status: { $ne: 'done' } }, { sprintId: destinationSprint });
        console.log(`Carried over ${unfinishedTasks.length} unfinished tasks to ${destinationSprint || 'Backlog'}`);
      }
    }

    const statusChanged = targetSprint.status !== status;
    const updated = await SprintRepository.updateById(id, { status, ...(statusChanged ? { emailNotificationVersion: (targetSprint.emailNotificationVersion || 0) + 1 } : {}) });

    if (updated.members && updated.members.length > 0) {
      for (const member of updated.members) {
        if (status === 'active') {
          await sendNotification(member._id, 'Sprint Launched! 🚀', `Sprint "${updated.name}" (${updated.sprintId}) has started.`, 'sprint_started', io);
        } else if (status === 'completed') {
          await sendNotification(member._id, 'Sprint Completed 🏆', `Sprint "${updated.name}" (${updated.sprintId}) completed.`, 'sprint_completed', io);
        }
      }
    }
    if (status === 'active' && statusChanged) await queueAssignmentEmail({ eventType: 'sprint_started', sourceType: 'sprint', sourceId: id, recipientIds: updated.members.map((member) => member._id || member), actorId: user.id, eventVersion: updated.emailNotificationVersion });

    await logAudit(user.id, user.name || 'Admin', `SPRINT_${status.toUpperCase()}`, 'Sprints', `Sprint ${updated.sprintId} status updated to: ${status}`);

    if (io) io.emit('sprint_updated', updated);
    return updated;
  }
}

module.exports = SprintService;


