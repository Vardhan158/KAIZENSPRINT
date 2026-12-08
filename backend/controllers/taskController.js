const Task = require('../models/Task');
const Project = require('../models/Project');
const Sprint = require('../models/Sprint');
const User = require('../models/User');
const mongoose = require('mongoose');
const { logAudit, sendNotification } = require('../utils/notifier');
const SocketService = require('../infrastructure/sockets/SocketService');
const { queueAssignmentEmail } = require('../services/EmailNotificationService');
const { uploadToCloudinary, cloudinary } = require('../infrastructure/storage/cloudinaryService');
const fs = require('fs/promises');
const path = require('path');

async function getNextTaskId(projectId) {
  const project = await Project.findById(projectId);
  const prefix = String(project?.key || '').trim().toUpperCase();
  if (!prefix) throw new Error('The selected project must have a project key before tasks can be created.');
  const count = await Task.countDocuments({ projectId });
  let candidateId = `${prefix}-${101 + count}`;
  let counter = 101 + count;
  while (await Task.exists({ taskId: candidateId })) {
    counter++;
    candidateId = `${prefix}-${counter}`;
  }
  return candidateId;
}

const normalizeTaskDate = value => {
  const raw = String(value || '').trim();
  const iso = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const dmy = raw.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  const parts = iso ? [Number(iso[1]), Number(iso[2]), Number(iso[3])] : dmy ? [Number(dmy[3]), Number(dmy[2]), Number(dmy[1])] : null;
  if (!parts) return null;
  const date = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
  return date.getUTCFullYear() === parts[0] && date.getUTCMonth() === parts[1] - 1 && date.getUTCDate() === parts[2]
    ? `${String(parts[0]).padStart(4, '0')}-${String(parts[1]).padStart(2, '0')}-${String(parts[2]).padStart(2, '0')}`
    : null;
};

const isActiveEmployee = user => user
  && String(user.role || '').toLowerCase() === 'employee'
  && !user.deletedAt
  && String(user.accountStatus || '').toLowerCase() === 'active'
  && String(user.status || '').toLowerCase() === 'active';

const getTasks = async (req, res) => {
  try {
    const taskScope = String(req.user?.role).toLowerCase() === 'employee'
      ? { assigneeId: req.user.id }
      : {};
    const tasks = await Task.find(taskScope)
      .populate('assigneeId', 'name email avatar designation')
      .populate('reporterId', 'name email avatar')
      .populate('reviewerId', 'name email avatar designation')
      .populate('projectId', '_id name key status')
      .populate('sprintId', '_id name status startDate endDate')
      .populate('parentTaskId', '_id taskId title status')
      .select('-comments -workLogs -auditHistory -attachments')
      .sort({ orderIndex: 1, createdAt: -1 })
      .lean();

    res.json(tasks);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

const createTask = async (req, res) => {
  try {
    const { title, description, projectId, sprintId, assigneeId, priority, storyPoints, type, dueDate, startDate, estimatedHours, dependencies, labels, acceptanceCriteria, parentTaskId } = req.body;
    const cleanTitle = String(title || '').trim();
    const normalizedDueDate = normalizeTaskDate(dueDate);
    const normalizedStartDate = startDate ? normalizeTaskDate(startDate) : null;
    const hours = Number(estimatedHours);
    if (!cleanTitle || !String(acceptanceCriteria || '').trim() || !mongoose.Types.ObjectId.isValid(projectId) || !normalizedDueDate
      || (startDate && !normalizedStartDate) || estimatedHours === undefined || estimatedHours === null
      || String(estimatedHours).trim() === '' || !Number.isFinite(hours) || hours < 0) {
      return res.status(400).json({ error: 'Task title, project, acceptance criteria, due date and a valid estimated-hours value are required.' });
    }
    if (normalizedStartDate && normalizedDueDate < normalizedStartDate) {
      return res.status(400).json({ error: 'Due date must be on or after the start date.' });
    }

    const project = await Project.findById(projectId).select('_id key lead members startDate endDate');
    if (!project) return res.status(404).json({ error: 'Selected project was not found.' });

    let sprint = null;
    if (sprintId) {
      if (!mongoose.Types.ObjectId.isValid(sprintId)) return res.status(400).json({ error: 'Selected sprint is invalid.' });
      sprint = await Sprint.findById(sprintId).select('_id projectId status startDate endDate members');
      if (!sprint) return res.status(404).json({ error: 'Selected sprint was not found.' });
      if (String(sprint.projectId) !== String(project._id)) return res.status(400).json({ error: 'Selected sprint does not belong to the selected project.' });
      if (!['planned', 'active'].includes(String(sprint.status || '').toLowerCase())) return res.status(400).json({ error: 'Tasks can only be assigned to planned or active sprints.' });
      const sprintStart = normalizeTaskDate(sprint.startDate);
      const sprintEnd = normalizeTaskDate(sprint.endDate);
      if (!sprintStart || !sprintEnd || sprintEnd < sprintStart) return res.status(400).json({ error: 'Selected sprint must have a valid date range.' });
      if ((normalizedStartDate && (normalizedStartDate < sprintStart || normalizedStartDate > sprintEnd))
        || normalizedDueDate < sprintStart || normalizedDueDate > sprintEnd) {
        return res.status(400).json({ error: 'Task dates must fall within the selected sprint timeline.' });
      }
    }

    let assignee = null;
    if (assigneeId) {
      if (!mongoose.Types.ObjectId.isValid(assigneeId)) return res.status(400).json({ error: 'Selected assignee is invalid.' });
      const projectMemberIds = new Set([...(project.members || []).map(String), String(project.lead)]);
      if (!projectMemberIds.has(String(assigneeId))) return res.status(400).json({ error: 'Assignee must be an employee assigned to the selected project.' });
      if (sprint && !(sprint.members || []).some(memberId => String(memberId) === String(assigneeId))) {
        return res.status(400).json({ error: 'Assignee must belong to the selected sprint team.' });
      }
      assignee = await User.findById(assigneeId).select('role accountStatus status deletedAt');
      if (!isActiveEmployee(assignee)) return res.status(400).json({ error: 'Assignee must be an active employee.' });
    }

    let taskId = await getNextTaskId(project._id);
    let newTask;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        newTask = await Task.create({
          taskId,
          title: cleanTitle,
          description: String(description || '').trim(),
          projectId: project._id,
          sprintId: sprint?._id || null,
          assigneeId: assignee?._id || null,
          reporterId: req.user.id,
          priority: priority || 'medium',
          storyPoints: Number(storyPoints) || 3,
          estimatedHours: hours,
          startDate: normalizedStartDate || '',
          dueDate: normalizedDueDate,
          dependencies: String(dependencies || '').trim(),
          labels: Array.isArray(labels) ? labels.map(label => String(label).trim()).filter(Boolean) : [],
          type: type || 'task',
          acceptanceCriteria: acceptanceCriteria || '',
          parentTaskId: parentTaskId || null,
          status: 'todo',
          auditHistory: [{
            action: 'TASK_CREATED',
            performedBy: req.user.id,
            details: `Created task ${taskId}: ${cleanTitle}`,
            timestamp: new Date()
          }]
        });
        break;
      } catch (createError) {
        if (createError.code !== 11000 || attempt === 2) throw createError;
        taskId = await getNextTaskId(project._id);
      }
    }
    SocketService.emitTaskChange('task_created', newTask);
    if (newTask.assigneeId) await queueAssignmentEmail({ eventType: 'task_assigned', sourceType: 'task', sourceId: newTask._id, recipientIds: [newTask.assigneeId], actorId: req.user.id, eventVersion: newTask.emailNotificationVersion });

    await logAudit(
      req.user.id,
      req.user.name || 'Admin',
      'TASK_CREATED',
      'Tasks',
      `Created task ${taskId}: ${title}`
    );

    if (newTask.assigneeId) await sendNotification(newTask.assigneeId, 'New Task Assigned', `You have been assigned to task ${newTask.taskId}: "${newTask.title}".`, 'task_assigned', req.io);
    res.json(newTask);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

const updateTask = async (req, res) => {
  try {
    const { id } = req.params;
    const task = await Task.findById(id);
    if (!task) return res.status(404).json({ error: 'Task not found' });

    const isEmployee = String(req.user?.role).toLowerCase() === 'employee';
    if (isEmployee) {
      if (!task.assigneeId || String(task.assigneeId) !== String(req.user.id)) {
        return res.status(403).json({ error: 'You are only authorized to update your assigned tasks.' });
      }
      delete req.body.assigneeId;
      delete req.body.projectId;
      delete req.body.reporterId;
    }

    const updates = { ...req.body };
    delete updates.emailNotificationVersion;
    if (Object.hasOwn(updates, 'acceptanceCriteria')) {
      updates.acceptanceCriteria = String(updates.acceptanceCriteria || '').trim();
      if (!updates.acceptanceCriteria) return res.status(400).json({ error: 'Acceptance criteria is required.' });
    }
    if (Object.hasOwn(updates, 'estimatedHours')) {
      const hours = Number(updates.estimatedHours);
      if (String(updates.estimatedHours).trim() === '' || !Number.isFinite(hours) || hours < 0) {
        return res.status(400).json({ error: 'Enter a valid non-negative estimated-hours value.' });
      }
      updates.estimatedHours = hours;
    }
    if (Object.hasOwn(updates, 'dueDate')) {
      const normalizedDueDate = normalizeTaskDate(updates.dueDate);
      if (!normalizedDueDate) return res.status(400).json({ error: 'A valid due date is required.' });
      updates.dueDate = normalizedDueDate;
    }
    if (Object.hasOwn(updates, 'startDate')) {
      const normalizedStartDate = updates.startDate ? normalizeTaskDate(updates.startDate) : '';
      if (updates.startDate && !normalizedStartDate) return res.status(400).json({ error: 'Enter a valid start date.' });
      updates.startDate = normalizedStartDate;
    }
    const nextStartDate = Object.hasOwn(updates, 'startDate') ? updates.startDate : normalizeTaskDate(task.startDate);
    const nextDueDate = Object.hasOwn(updates, 'dueDate') ? updates.dueDate : normalizeTaskDate(task.dueDate);
    if (nextStartDate && nextDueDate && nextDueDate < nextStartDate) {
      return res.status(400).json({ error: 'Due date must be on or after the start date.' });
    }
    const isAdmin = String(req.user?.role || '').toLowerCase() === 'admin';
    const previousAssigneeId = String(task.assigneeId || '');
    const assignmentChanged = isAdmin && updates.assigneeId && String(updates.assigneeId) !== previousAssigneeId;
    const reopened = isAdmin && String(task.status || '').toLowerCase() === 'done'
      && updates.status && String(updates.status).toLowerCase() !== 'done';
    const deadlineChanged = isAdmin && updates.dueDate && String(updates.dueDate) !== String(task.dueDate || '');
    if (assignmentChanged || deadlineChanged) updates.emailNotificationVersion = (task.emailNotificationVersion || 0) + 1;
    if (updates.status && updates.status !== task.status) {
      task.auditHistory = task.auditHistory || [];
      task.auditHistory.push({
        action: 'STATUS_CHANGED',
        performedBy: req.user.id,
        details: `Changed status from ${task.status} to ${updates.status}`,
        timestamp: new Date()
      });
    }

    Object.assign(task, updates);
    await task.save();

    const updated = await Task.findById(id)
      .populate('assigneeId', 'name email avatar designation')
      .populate('projectId')
      .populate('sprintId');

    SocketService.emitTaskChange('task_updated', updated, previousAssigneeId);
    if (assignmentChanged) await queueAssignmentEmail({ eventType: previousAssigneeId ? 'task_reassigned' : 'task_assigned', sourceType: 'task', sourceId: task._id, recipientIds: [task.assigneeId], actorId: req.user.id, eventVersion: task.emailNotificationVersion });
    if (deadlineChanged && task.assigneeId) await queueAssignmentEmail({ eventType: 'task_deadline_changed', sourceType: 'task', sourceId: task._id, recipientIds: [task.assigneeId], actorId: req.user.id, details: { dueDate: task.dueDate }, eventVersion: task.emailNotificationVersion });
    if (assignmentChanged && task.assigneeId) await sendNotification(task.assigneeId, previousAssigneeId ? 'Task Reassigned' : 'Task Assigned', `Task ${task.taskId}: "${task.title}" is assigned to you.`, previousAssigneeId ? 'task_reassigned' : 'task_assigned', req.io);
    if (reopened && task.assigneeId) await sendNotification(task.assigneeId, 'Task Reopened', `Task ${task.taskId}: "${task.title}" was reopened.`, 'task_reopened', req.io);

    res.json(updated);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

const markTaskCompleted = async (req, res) => {
  try {
    const task = await Task.findOne({ _id: req.params.id, assigneeId: req.user.id });
    if (!task) return res.status(404).json({ error: 'Assigned task not found' });

    if (task.status !== 'done') {
      task.status = 'done';
      task.auditHistory = task.auditHistory || [];
      task.auditHistory.push({
        action: 'STATUS_CHANGED',
        performedBy: req.user.id,
        details: `Marked task ${task.taskId} as completed`,
        timestamp: new Date()
      });
      await task.save();
    }

    const updated = await Task.findById(task._id)
      .populate('assigneeId', 'name email avatar designation')
      .populate('projectId')
      .populate('sprintId');
    SocketService.emitTaskChange('task_updated', updated);
    res.json(updated);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

const deleteTask = async (req, res) => {
  try {
    const { id } = req.params;
    const deleted = await Task.findByIdAndDelete(id);
    if (!deleted) return res.status(404).json({ error: 'Task not found' });
    SocketService.emitTaskDeleted(deleted._id, deleted.projectId, deleted.assigneeId);
    res.json({ message: 'Task deleted successfully' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

const handleApprovalAction = async (req, res) => {
  try {
    const { id } = req.params;
    const { action, feedback, newAssigneeId } = req.body;
    const task = await Task.findById(id);
    if (!task) return res.status(404).json({ error: 'Task not found' });

    task.auditHistory = task.auditHistory || [];

    const oldAssigneeId = String(task.assigneeId || '');
    let notificationType = '';
    if (action === 'Approve') {
      task.status = 'done';
      task.auditHistory.push({
        action: 'TASK_APPROVED',
        performedBy: req.user.id,
        details: feedback ? `Approved with note: ${feedback}` : 'Approved task',
        timestamp: new Date()
      });
    } else if (action === 'Request Changes') {
      notificationType = 'task_changes_requested';
      task.status = 'in_progress';
      task.auditHistory.push({
        action: 'CHANGES_REQUESTED',
        performedBy: req.user.id,
        details: feedback ? `Changes requested: ${feedback}` : 'Requested changes',
        timestamp: new Date()
      });
    } else if (action === 'Reopen') {
      task.status = 'in_progress';
      notificationType = 'task_reopened';
      task.auditHistory.push({
        action: 'TASK_REOPENED',
        performedBy: req.user.id,
        details: feedback ? `Reopened with note: ${feedback}` : 'Reopened task',
        timestamp: new Date()
      });
    } else if (action === 'Reassign' && newAssigneeId) {
      task.assigneeId = newAssigneeId;
      if (String(newAssigneeId) !== oldAssigneeId) notificationType = 'task_reassigned';
      task.auditHistory.push({
        action: 'TASK_REASSIGNED',
        performedBy: req.user.id,
        details: feedback ? `Reassigned with note: ${feedback}` : 'Reassigned task',
        timestamp: new Date()
      });
    }

    if (notificationType === 'task_changes_requested' || notificationType === 'task_reassigned') task.emailNotificationVersion = (task.emailNotificationVersion || 0) + 1;
    await task.save();
    const updated = await Task.findById(id)
      .populate('assigneeId', 'name email avatar designation')
      .populate('projectId')
      .populate('sprintId');

    SocketService.emitTaskChange('task_updated', updated, oldAssigneeId);
    if ((notificationType === 'task_changes_requested' || notificationType === 'task_reassigned') && task.assigneeId) await queueAssignmentEmail({ eventType: notificationType, sourceType: 'task', sourceId: task._id, recipientIds: [task.assigneeId], actorId: req.user.id, details: notificationType === 'task_changes_requested' ? { feedback: String(feedback || '').trim() } : {}, eventVersion: task.emailNotificationVersion });
    if (notificationType && task.assigneeId) {
      await sendNotification(task.assigneeId, notificationType === 'task_changes_requested' ? 'Changes Requested on Task' : notificationType === 'task_reopened' ? 'Task Reopened' : 'Task Reassigned',
        notificationType === 'task_changes_requested' ? `Reviewer requested changes on ${task.taskId}: ${String(feedback || '').trim()}` : notificationType === 'task_reopened' ? `Task ${task.taskId}: "${task.title}" was reopened.` : `Task ${task.taskId} has been reassigned to you.`,
        notificationType, req.io);
    }
    res.json(updated);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

const addComment = async (req, res) => {
  try {
    const { id } = req.params;
    const { text } = req.body;
    const task = await Task.findById(id);
    if (!task) return res.status(404).json({ error: 'Task not found' });
    task.comments = task.comments || [];
    task.comments.push({ author: req.user.id, text: String(text || '').trim(), createdAt: new Date() });
    await task.save();
    const populated = await Task.findById(id)
      .populate('comments.author', 'name email avatar');
    res.json(populated);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

const addWorkLog = async (req, res) => {
  try {
    const { id } = req.params;
    const { hours, description, note } = req.body;
    const task = await Task.findById(id);
    if (!task) return res.status(404).json({ error: 'Task not found' });
    if (String(req.user?.role).toLowerCase() === 'employee' && String(task.assigneeId) !== String(req.user.id)) {
      return res.status(403).json({ error: 'You can only log hours against your own assigned tasks.' });
    }
    const parsedHours = Number(hours);
    if (!Number.isFinite(parsedHours) || parsedHours < 0.5 || parsedHours > 24) {
      return res.status(400).json({ error: 'Working hours must be between 0.5 and 24.' });
    }
    task.workLogs = task.workLogs || [];
    const workDesc = String(note || description || '').trim();
    task.workLogs.push({
      author: req.user.id,
      hours: parsedHours,
      note: workDesc,
      description: workDesc,
      loggedAt: new Date()
    });
    await task.save();
    const populated = await Task.findById(id)
      .populate('workLogs.author', 'name email avatar');
    res.json(populated);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

const addAttachment = async (req, res) => {
  try {
    const { id } = req.params;
    const task = await Task.findById(id);
    if (!task) return res.status(404).json({ error: 'Task not found' });

    if (!req.file) {
      return res.status(400).json({ error: 'No image file provided.' });
    }

    const ext = path.extname(req.file.originalname).toLowerCase();
    const allowedExts = ['.png', '.jpg', '.jpeg', '.webp'];
    const allowedMimeTypes = ['image/png', 'image/jpeg', 'image/jpg', 'image/webp'];

    if (!allowedExts.includes(ext) || !allowedMimeTypes.includes(req.file.mimetype)) {
      await fs.unlink(req.file.path).catch(() => {});
      return res.status(400).json({ error: 'Invalid file format. Only PNG, JPG, JPEG, and WEBP images are allowed.' });
    }

    if (req.file.size > 10 * 1024 * 1024) {
      await fs.unlink(req.file.path).catch(() => {});
      return res.status(400).json({ error: 'Image size exceeds the 10MB limit.' });
    }

    const cloudinaryResult = await cloudinary.uploader.upload(req.file.path, {
      folder: 'kaizensprint_task_attachments',
      resource_type: 'image'
    });

    await fs.unlink(req.file.path).catch(() => {});

    task.attachments = task.attachments || [];
    task.attachments.push({
      name: req.file.originalname,
      url: cloudinaryResult.secure_url,
      publicId: cloudinaryResult.public_id,
      fileSize: req.file.size,
      uploadedBy: req.user.id,
      uploadedAt: new Date()
    });

    await task.save();

    const populated = await Task.findById(id)
      .populate('comments.author', 'name email avatar')
      .populate('workLogs.author', 'name email avatar')
      .populate('attachments.uploadedBy', 'name email avatar');

    res.json(populated);
  } catch (err) {
    if (req.file && req.file.path) {
      await fs.unlink(req.file.path).catch(() => {});
    }
    res.status(500).json({ error: err.message });
  }
};

const deleteAttachment = async (req, res) => {
  try {
    const { id, attachmentId } = req.params;
    const task = await Task.findById(id);
    if (!task) return res.status(404).json({ error: 'Task not found' });

    task.attachments = (task.attachments || []).filter(a => String(a._id) !== String(attachmentId) && a.url !== attachmentId);
    await task.save();

    const populated = await Task.findById(id)
      .populate('comments.author', 'name email avatar')
      .populate('workLogs.author', 'name email avatar')
      .populate('attachments.uploadedBy', 'name email avatar');

    res.json(populated);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

const getTaskById = async (req, res) => {
  try {
    const taskScope = String(req.user?.role).toLowerCase() === 'employee'
      ? { _id: req.params.id, assigneeId: req.user.id }
      : { _id: req.params.id };
    const task = await Task.findOne(taskScope)
      .populate('assigneeId', 'name email avatar designation')
      .populate('reporterId', 'name email avatar')
      .populate('reviewerId', 'name email avatar designation')
      .populate('projectId')
      .populate('sprintId')
      .populate('parentTaskId')
      .populate('comments.author', 'name email avatar')
      .populate('workLogs.author', 'name email avatar')
      .populate('auditHistory.performedBy', 'name email avatar');

    if (!task) return res.status(404).json({ error: 'Task not found' });
    res.json(task);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

module.exports = {
  getTasks,
  getTaskById,
  createTask,
  updateTask,
  markTaskCompleted,
  deleteTask,
  handleApprovalAction,
  addComment,
  addWorkLog,
  addAttachment,
  deleteAttachment
};
