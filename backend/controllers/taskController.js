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
const { getTaskAssigneeIds, withAssigneeFilter, serializeTaskAssignees } = require('../utils/taskAssigneeQuery');
const { getTaskCompletionSummary, getStatusFromTaskCompletions } = require('../utils/taskCompletion');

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
    const isEmployee = String(req.user?.role).toLowerCase() === 'employee';
    const taskScope = isEmployee ? withAssigneeFilter(req.user.id) : {};
    const tasks = await Task.find(taskScope)
      .populate('assigneeIds', 'name email avatar designation')
      .populate('assigneeId', 'name email avatar designation')
      .populate('reporterId', 'name email avatar')
      .populate('reviewerId', 'name email avatar designation')
      .populate('projectId', '_id name key status')
      .populate('sprintId', '_id name status startDate endDate')
      .populate('parentTaskId', '_id taskId title status')
      .select('-comments -workLogs -auditHistory -attachments')
      .sort({ orderIndex: 1, createdAt: -1 })
      .lean();

    res.json(tasks.map(serializeTaskAssignees));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

const getTaskById = async (req, res) => {
  try {
    const isEmployee = String(req.user?.role).toLowerCase() === 'employee';
    const taskScope = isEmployee
      ? withAssigneeFilter(req.user.id, { _id: req.params.id })
      : { _id: req.params.id };
    const task = await Task.findOne(taskScope)
      .populate('assigneeIds', 'name email avatar designation')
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
    res.json(serializeTaskAssignees(task));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

const createTask = async (req, res) => {
  try {
    const { title, description, projectId, sprintId, assigneeIds, assigneeId, priority, storyPoints, type, dueDate, startDate, estimatedHours, dependencies, labels, acceptanceCriteria, parentTaskId } = req.body;
    const cleanTitle = String(title || '').trim();
    const normalizedDueDate = normalizeTaskDate(dueDate);
    const normalizedStartDate = startDate ? normalizeTaskDate(startDate) : null;
    const hours = Number(estimatedHours);

    if (!cleanTitle || !mongoose.Types.ObjectId.isValid(projectId) || !sprintId || !mongoose.Types.ObjectId.isValid(sprintId) || !normalizedDueDate
      || (startDate && !normalizedStartDate) || estimatedHours === undefined || estimatedHours === null
      || String(estimatedHours).trim() === '' || !Number.isFinite(hours) || hours < 0) {
      return res.status(400).json({ error: 'Task title, valid project, valid sprint association, due date and estimated-hours are required.' });
    }
    if (normalizedStartDate && normalizedDueDate < normalizedStartDate) {
      return res.status(400).json({ error: 'Due date must be on or after the start date.' });
    }

    const project = await Project.findById(projectId).select('_id key lead members sprintIds startDate endDate');
    if (!project) return res.status(404).json({ error: 'Selected project was not found.' });

    const validSprintIds = (project.sprintIds || []).map(id => String(id));
    if (!validSprintIds.includes(String(sprintId))) {
      return res.status(400).json({ error: 'Tasks cannot exist without a valid sprint-project association. Selected sprint does not belong to the selected project.' });
    }

    const sprint = await Sprint.findById(sprintId).select('_id projectId status startDate endDate members');
    if (!sprint) return res.status(404).json({ error: 'Selected sprint was not found.' });
    if (!['planned', 'active'].includes(String(sprint.status || '').toLowerCase())) {
      return res.status(400).json({ error: 'Tasks can only be assigned to planned or active sprints.' });
    }

    const sprintStart = normalizeTaskDate(sprint.startDate);
    const sprintEnd = normalizeTaskDate(sprint.endDate);
    if (sprintStart && sprintEnd) {
      if ((normalizedStartDate && (normalizedStartDate < sprintStart || normalizedStartDate > sprintEnd))
        || normalizedDueDate < sprintStart || normalizedDueDate > sprintEnd) {
        return res.status(400).json({ error: 'Task dates must fall within the selected sprint timeline.' });
      }
    }

    const resolvedAssigneeIds = Array.isArray(assigneeIds) ? assigneeIds : (assigneeId ? [assigneeId] : []);
    if (!resolvedAssigneeIds.length) return res.status(400).json({ error: 'Assign at least one eligible employee to the task.' });
    const projectMemberIds = new Set([...(project.members || []).map(String), String(project.lead)]);
    const sprintMemberIds = new Set((sprint.members || []).map(String));

    for (const empId of resolvedAssigneeIds) {
      if (!mongoose.Types.ObjectId.isValid(empId)) {
        return res.status(400).json({ error: `Selected assignee ID is invalid: ${empId}` });
      }
      if (!projectMemberIds.has(String(empId))) {
        return res.status(400).json({ error: 'All assignees must be employees assigned to the selected project.' });
      }
      if (!sprintMemberIds.has(String(empId))) {
        return res.status(400).json({ error: 'All assignees must belong to the selected sprint team.' });
      }
      const employee = await User.findById(empId).select('role accountStatus status deletedAt');
      if (!isActiveEmployee(employee)) {
        return res.status(400).json({ error: 'All assignees must be active employees.' });
      }
    }

    const assigneeCompletions = resolvedAssigneeIds.map(empId => ({
      user: empId,
      completed: false,
      completedAt: null
    }));

    let taskId = await getNextTaskId(project._id);
    let newTask;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        newTask = await Task.create({
          taskId,
          title: cleanTitle,
          description: String(description || '').trim(),
          projectId: project._id,
          sprintId: sprint._id,
          assigneeIds: resolvedAssigneeIds,
          assigneeCompletions,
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
    if (resolvedAssigneeIds.length > 0) {
      await queueAssignmentEmail({ eventType: 'task_assigned', sourceType: 'task', sourceId: newTask._id, recipientIds: resolvedAssigneeIds, actorId: req.user.id, eventVersion: newTask.emailNotificationVersion });
      for (const empId of resolvedAssigneeIds) {
        await sendNotification(empId, 'New Task Assigned', `You have been assigned to task ${newTask.taskId}: "${newTask.title}".`, 'task_assigned', req.io);
      }
    }

    await logAudit(
      req.user.id,
      req.user.name || 'Admin',
      'TASK_CREATED',
      'Tasks',
      `Created task ${taskId}: ${title}`
    );

    const responseTask = await Task.findById(newTask._id)
      .populate('assigneeIds', 'name email avatar designation')
      .populate('assigneeId', 'name email avatar designation');
    res.json(serializeTaskAssignees(responseTask));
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
      const assignedIds = getTaskAssigneeIds(task);
      if (!assignedIds.includes(String(req.user.id))) {
        return res.status(403).json({ error: 'You are only authorized to update tasks assigned to you.' });
      }
      delete req.body.assigneeIds;
      delete req.body.assigneeId;
      delete req.body.projectId;
      delete req.body.sprintId;
      delete req.body.reporterId;
    }

    const updates = { ...req.body };
    delete updates.emailNotificationVersion;
    const isAdmin = String(req.user?.role || '').toLowerCase() === 'admin';
    if (isAdmin && !Array.isArray(updates.assigneeIds) && Object.hasOwn(req.body, 'assigneeId')) {
      updates.assigneeIds = req.body.assigneeId ? [String(req.body.assigneeId)] : [];
    }
    delete updates.assigneeId;
    delete updates.assigneeCompletions;
    const previousAssigneeIds = getTaskAssigneeIds(task);
    const newAssigneeIds = Array.isArray(updates.assigneeIds) ? updates.assigneeIds.map(String) : previousAssigneeIds;
    const previousAssigneeSet = new Set(previousAssigneeIds);
    const assignmentChanged = isAdmin && (newAssigneeIds.length !== previousAssigneeSet.size || newAssigneeIds.some(assigneeId => !previousAssigneeSet.has(assigneeId)));
    const deadlineChanged = isAdmin && updates.dueDate && String(updates.dueDate) !== String(task.dueDate || '');

    const completionSummary = getTaskCompletionSummary(task, newAssigneeIds);
    const legacyCompletedTaskWithoutCompletionRecords = String(task.status || '').toLowerCase() === 'done' && completionSummary.recordedAssigneeCount === 0;
    if (String(updates.status || '').toLowerCase() === 'done' && !completionSummary.allCompleted && !legacyCompletedTaskWithoutCompletionRecords) {
      return res.status(400).json({ error: 'A task can be completed only after every assigned employee marks it complete.' });
    }
    if (completionSummary.allCompleted || completionSummary.hasCompletedAssignees || task.status === 'done') {
      updates.status = getStatusFromTaskCompletions(task, newAssigneeIds);
    }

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
      .populate('assigneeIds', 'name email avatar designation')
      .populate('assigneeId', 'name email avatar designation')
      .populate('projectId')
      .populate('sprintId');

    SocketService.emitTaskChange('task_updated', updated, previousAssigneeIds);
    if (assignmentChanged && newAssigneeIds.length) {
      await queueAssignmentEmail({ eventType: 'task_assigned', sourceType: 'task', sourceId: task._id, recipientIds: newAssigneeIds, actorId: req.user.id, eventVersion: task.emailNotificationVersion });
      for (const empId of newAssigneeIds) {
        await sendNotification(empId, 'Task Assignment', `Task ${task.taskId}: "${task.title}" has been updated/assigned to you.`, 'task_assigned', req.io);
      }
    }
    if (deadlineChanged && newAssigneeIds.length) {
      await queueAssignmentEmail({ eventType: 'task_deadline_changed', sourceType: 'task', sourceId: task._id, recipientIds: newAssigneeIds, actorId: req.user.id, details: { dueDate: task.dueDate }, eventVersion: task.emailNotificationVersion });
    }

    res.json(serializeTaskAssignees(updated));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

const updateAssigneeCompletion = async (req, res) => {
  try {
    const { id } = req.params;
    const { completed } = req.body;
    const userId = req.user.id;
    if (typeof completed !== 'boolean') return res.status(400).json({ error: 'Completion state must be a boolean.' });

    const task = await Task.findById(id);
    if (!task) return res.status(404).json({ error: 'Task not found' });

    const isEmployee = String(req.user?.role).toLowerCase() === 'employee';
    const targetUserId = isEmployee ? userId : (req.body.userId || userId);

    const assignedIds = getTaskAssigneeIds(task);
    if (isEmployee && !assignedIds.includes(String(userId))) {
      return res.status(403).json({ error: 'You are not assigned to this task.' });
    }
    if (!assignedIds.includes(String(targetUserId))) {
      return res.status(400).json({ error: 'Completion updates must target an assigned employee.' });
    }

    if (!task.assigneeCompletions) task.assigneeCompletions = [];
    let entry = task.assigneeCompletions.find(c => String(c.user) === String(targetUserId));
    if (!entry) {
      task.assigneeCompletions.push({
        user: targetUserId,
        completed: Boolean(completed),
        completedAt: completed ? new Date() : null
      });
    } else {
      entry.completed = Boolean(completed);
      entry.completedAt = completed ? new Date() : null;
    }

    const previousStatus = task.status;
    task.status = getStatusFromTaskCompletions(task, assignedIds);
    if (task.status !== previousStatus) {
      task.auditHistory = task.auditHistory || [];
      task.auditHistory.push({
        action: 'STATUS_CHANGED',
        performedBy: userId,
        details: `Task ${task.taskId} status changed from ${previousStatus} to ${task.status} based on assignee completion.`,
        timestamp: new Date()
      });
    }

    await task.save();

    const updated = await Task.findById(id)
      .populate('assigneeIds', 'name email avatar designation')
      .populate('assigneeId', 'name email avatar designation')
      .populate('projectId')
      .populate('sprintId');

    SocketService.emitTaskChange('task_updated', updated);
    res.json(serializeTaskAssignees(updated));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

const markTaskCompleted = async (req, res) => {
  try {
    const userId = req.user.id;
    if (req.body?.completed !== undefined && typeof req.body.completed !== 'boolean') {
      return res.status(400).json({ error: 'Completion state must be a boolean.' });
    }
    const task = await Task.findOne(withAssigneeFilter(userId, { _id: req.params.id }));
    if (!task) return res.status(404).json({ error: 'Assigned task not found' });

    if (!task.assigneeCompletions) task.assigneeCompletions = [];
    let entry = task.assigneeCompletions.find(c => String(c.user) === String(userId));
    if (entry) {
      entry.completed = true;
      entry.completedAt = new Date();
    } else {
      task.assigneeCompletions.push({ user: userId, completed: true, completedAt: new Date() });
    }

    const assignedIds = getTaskAssigneeIds(task);
    const previousStatus = task.status;
    task.status = getStatusFromTaskCompletions(task, assignedIds);
    if (task.status !== previousStatus) {
      task.auditHistory = task.auditHistory || [];
      task.auditHistory.push({
        action: 'STATUS_CHANGED',
        performedBy: userId,
        details: `Task ${task.taskId} status changed from ${previousStatus} to ${task.status} based on assignee completion.`,
        timestamp: new Date()
      });
    }

    await task.save();

    const updated = await Task.findById(task._id)
      .populate('assigneeIds', 'name email avatar designation')
      .populate('assigneeId', 'name email avatar designation')
      .populate('projectId')
      .populate('sprintId');
    SocketService.emitTaskChange('task_updated', updated);
    res.json(serializeTaskAssignees(updated));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

const deleteTask = async (req, res) => {
  try {
    const task = await Task.findById(req.params.id);
    if (!task) return res.status(404).json({ error: 'Task not found' });

    await Task.deleteOne({ _id: task._id });
    SocketService.emitTaskChange('task_deleted', { _id: String(task._id), taskId: task.taskId }, getTaskAssigneeIds(task));
    await logAudit(req.user.id, req.user.name || 'Admin', 'TASK_DELETED', 'Tasks', `Deleted task ${task.taskId}`);
    res.json({ success: true, message: 'Task deleted successfully.' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

const handleApprovalAction = async (req, res) => {
  try {
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

const addComment = async (req, res) => {
  try {
    const task = await Task.findById(req.params.id);
    if (!task) return res.status(404).json({ error: 'Task not found' });
    task.comments = task.comments || [];
    task.comments.push({ author: req.user.id, text: req.body.text });
    await task.save();
    const updated = await Task.findById(req.params.id).populate('comments.author', 'name email avatar');
    res.json(updated);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

const addWorkLog = async (req, res) => {
  try {
    const task = await Task.findById(req.params.id);
    if (!task) return res.status(404).json({ error: 'Task not found' });
    if (String(req.user?.role || '').toLowerCase() === 'employee') {
      if (!getTaskAssigneeIds(task).includes(String(req.user.id))) {
        return res.status(403).json({ error: 'You can only log hours against your own assigned tasks.' });
      }
      const sprint = await Sprint.findById(task.sprintId).select('status').lean();
      if (String(sprint?.status || '').toLowerCase() !== 'active') {
        return res.status(409).json({ error: 'You can only log hours against tasks in an active sprint.' });
      }
    }
    const hours = Number(req.body.hours);
    if (!Number.isFinite(hours) || hours < 0.5 || hours > 24) {
      return res.status(400).json({ error: 'Enter between 0.5 and 24 working hours.' });
    }
    task.workLogs = task.workLogs || [];
    task.workLogs.push({ author: req.user.id, hours, note: req.body.note || req.body.description || '' });
    await task.save();
    const updated = await Task.findById(req.params.id).populate('workLogs.author', 'name email avatar');
    res.json(updated);
  } catch (err) {
    if (err.code === 'TASK_SPRINT_COMPLETED') return res.status(409).json({ error: err.message });
    res.status(500).json({ error: err.message });
  }
};

const addAttachment = async (req, res) => {
  try {
    const task = await Task.findById(req.params.id);
    if (!task) return res.status(404).json({ error: 'Task not found' });
    if (!req.file) return res.status(400).json({ error: 'No file uploaded' });

    let uploadResult;
    try {
      uploadResult = await uploadToCloudinary(req.file.path, 'task_attachments');
    } finally {
      await fs.unlink(req.file.path).catch(() => {});
    }

    task.attachments = task.attachments || [];
    task.attachments.push({
      name: req.file.originalname,
      url: uploadResult.secure_url,
      publicId: uploadResult.public_id,
      fileSize: req.file.size,
      uploadedBy: req.user.id
    });
    await task.save();
    res.json(task);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

const deleteAttachment = async (req, res) => {
  try {
    const task = await Task.findById(req.params.id);
    if (!task) return res.status(404).json({ error: 'Task not found' });
    const att = (task.attachments || []).id(req.params.attachmentId);
    if (!att) return res.status(404).json({ error: 'Attachment not found' });

    if (att.publicId) {
      try { await cloudinary.uploader.destroy(att.publicId); } catch (e) {}
    }
    att.deleteOne();
    await task.save();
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
  updateAssigneeCompletion,
  markTaskCompleted,
  deleteTask,
  handleApprovalAction,
  addComment,
  addWorkLog,
  addAttachment,
  deleteAttachment
};
