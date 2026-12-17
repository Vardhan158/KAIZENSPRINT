const Task = require('../models/Task');
const Project = require('../models/Project');
const Sprint = require('../models/Sprint');
const User = require('../models/User');
const Bug = require('../models/Bug');
const mongoose = require('mongoose');
const { queueAssignmentEmail } = require('../services/EmailNotificationService');
const { sendNotification, logAudit } = require('../utils/notifier');
const SocketService = require('../infrastructure/sockets/SocketService');
const { getTaskAssigneeIds, serializeTaskAssignees } = require('../utils/taskAssigneeQuery');

const activeEmployee = user => String(user?.role || '').toLowerCase() === 'employee'
  && !user?.deletedAt
  && user?.isActive !== false
  && ![user?.accountStatus, user?.status].filter(Boolean).some(value => ['inactive', 'archived'].includes(String(value).toLowerCase()));

const isActiveEmployee = user => user && !user.deletedAt && !String(user.accountStatus || user.status || '').toLowerCase().includes('inactive');

const normalizeTaskDate = dateStr => {
  if (!dateStr) return '';
  const iso = String(dateStr).match(/^(\d{4}-\d{2}-\d{2})/);
  if (iso) return iso[1];
  const dmy = String(dateStr).match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  return dmy ? `${dmy[3]}-${dmy[2]}-${dmy[1]}` : '';
};

const getNextTaskId = async (projectId) => {
  const project = await Project.findById(projectId).select('key');
  const prefix = project?.key ? project.key.toUpperCase() : 'PRJ';
  const count = await Task.countDocuments({ projectId });
  return `${prefix}-${count + 1}`;
};

const getTasks = async (req, res) => {
  try {
    const isEmp = String(req.user?.role || '').toLowerCase() === 'employee';
    const filter = isEmp ? { $or: [{ assigneeIds: req.user.id }, { assigneeId: req.user.id }] } : {};
    const tasks = await Task.find(filter)
      .populate('assigneeIds', 'name email avatar designation')
      .populate('assigneeId', 'name email avatar designation')
      .populate('projectId')
      .lean();
    res.json(tasks.map(serializeTaskAssignees));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

const getTaskById = async (req, res) => {
  try {
    const task = await Task.findById(req.params.id)
      .populate('assigneeIds', 'name email avatar designation')
      .populate('assigneeId', 'name email avatar designation')
      .populate('projectId');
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
    const isEpic = String(type || '').toLowerCase() === 'epic';
    console.log('createTask req.body:', req.body, 'isEpic:', isEpic);
    const normalizedDueDate = dueDate ? normalizeTaskDate(dueDate) : '';
    const normalizedStartDate = startDate ? normalizeTaskDate(startDate) : null;
    const hours = Number(estimatedHours) || 0;

    const hasSprint = Boolean(sprintId && mongoose.Types.ObjectId.isValid(sprintId));
    if (!cleanTitle || !mongoose.Types.ObjectId.isValid(projectId) || (!isEpic && hasSprint && (!normalizedDueDate || estimatedHours === undefined || estimatedHours === null || String(estimatedHours).trim() === '' || !Number.isFinite(hours) || hours < 0))) {
      return res.status(400).json({ error: 'Task title, valid project, due date and estimated-hours are required when assigned to a sprint.' });
    }
    if (normalizedStartDate && normalizedDueDate && normalizedDueDate < normalizedStartDate) {
      return res.status(400).json({ error: 'Due date must be on or after the start date.' });
    }

    const project = await Project.findById(projectId).select('_id key lead members sprintIds startDate endDate');
    if (!project) return res.status(404).json({ error: 'Selected project was not found.' });

    if (parentTaskId && mongoose.Types.ObjectId.isValid(parentTaskId)) {
      const parentTask = await Task.findById(parentTaskId).select('type projectId').lean();
      if (!parentTask) return res.status(404).json({ error: 'Parent task not found.' });
      if (parentTask && String(parentTask.type || '').toLowerCase() === 'epic' && isEpic) {
        return res.status(400).json({ error: 'Epics cannot be parented to other Epics.' });
      }
      if (String(parentTask.projectId) !== String(project._id)) {
        return res.status(400).json({ error: 'Child issue and parent Epic must belong to the same project.' });
      }
    }

    let sprint = null;
    if (sprintId && mongoose.Types.ObjectId.isValid(sprintId)) {
      const validSprintIds = (project.sprintIds || []).map(id => String(id));
      if (!validSprintIds.includes(String(sprintId))) {
        return res.status(400).json({ error: 'Tasks cannot exist without a valid sprint-project association. Selected sprint does not belong to the selected project.' });
      }
      sprint = await Sprint.findById(sprintId).select('_id projectId status startDate endDate members');
      if (!sprint) return res.status(404).json({ error: 'Selected sprint was not found.' });
      if (!['planned', 'active'].includes(String(sprint.status || '').toLowerCase())) {
        return res.status(400).json({ error: 'Tasks can only be assigned to planned or active sprints.' });
      }
      const sprintStart = normalizeTaskDate(sprint.startDate);
      const sprintEnd = normalizeTaskDate(sprint.endDate);
      if (sprintStart && sprintEnd) {
        if ((normalizedStartDate && (normalizedStartDate < sprintStart || normalizedStartDate > sprintEnd))
          || (normalizedDueDate && (normalizedDueDate < sprintStart || normalizedDueDate > sprintEnd))) {
          return res.status(400).json({ error: 'Task dates must fall within the selected sprint timeline.' });
        }
      }
    }

    const resolvedAssigneeIds = Array.isArray(assigneeIds) ? assigneeIds : (assigneeId ? [assigneeId] : []);
    if (!isEpic && hasSprint && !resolvedAssigneeIds.length) return res.status(400).json({ error: 'Assign at least one eligible employee to the task.' });
    const projectMemberIds = new Set([...(project.members || []).map(String), String(project.lead)]);
    const sprintMemberIds = sprint ? new Set((sprint.members || []).map(String)) : projectMemberIds;

    for (const empId of resolvedAssigneeIds) {
      if (!mongoose.Types.ObjectId.isValid(empId)) {
        return res.status(400).json({ error: `Selected assignee ID is invalid: ${empId}` });
      }
      if (!projectMemberIds.has(String(empId))) {
        return res.status(400).json({ error: 'All assignees must be employees assigned to the selected project.' });
      }
      if (sprint && !sprintMemberIds.has(String(empId))) {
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
          sprintId: sprint ? sprint._id : null,
          assigneeIds: resolvedAssigneeIds,
          assigneeCompletions,
          reporterId: req.user.id,
          priority: priority || 'medium',
          storyPoints: isEpic ? 0 : (Number(storyPoints) || 3),
          estimatedHours: isEpic ? 0 : hours,
          startDate: normalizedStartDate || '',
          dueDate: normalizedDueDate || '',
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
    if (err.name === 'ValidationError' || err.name === 'CastError') {
      return res.status(400).json({ error: err.message });
    }
    res.status(500).json({ error: err.message });
  }
};

const updateTask = async (req, res) => {
  try {
    const task = await Task.findById(req.params.id);
    if (!task) return res.status(404).json({ error: 'Task not found' });
    const isEmp = String(req.user?.role || '').toLowerCase() === 'employee';
    const isAssignee = getTaskAssigneeIds(task).includes(String(req.user.id));
    if (isEmp && !isAssignee) {
      return res.status(403).json({ error: 'You are only authorized to update tasks assigned to you.' });
    }

    const { title, description, priority, storyPoints, type, dueDate, startDate, estimatedHours, status, dependencies, labels, acceptanceCriteria, assigneeIds, assigneeId, parentTaskId } = req.body;
    const updates = {};
    if (title !== undefined) updates.title = String(title).trim();
    if (description !== undefined) updates.description = String(description).trim();
    if (priority !== undefined) updates.priority = priority;
    if (storyPoints !== undefined) updates.storyPoints = Number(storyPoints) || 3;
    if (type !== undefined) updates.type = type;
    if (dueDate !== undefined) updates.dueDate = normalizeTaskDate(dueDate);
    if (startDate !== undefined) updates.startDate = normalizeTaskDate(startDate);
    if (estimatedHours !== undefined) updates.estimatedHours = Number(estimatedHours) || 0;
    if (dependencies !== undefined) updates.dependencies = String(dependencies).trim();
    if (labels !== undefined) updates.labels = Array.isArray(labels) ? labels.map(l => String(l).trim()).filter(Boolean) : [];
    if (acceptanceCriteria !== undefined) updates.acceptanceCriteria = acceptanceCriteria;

    if (parentTaskId !== undefined) {
      if (parentTaskId && mongoose.Types.ObjectId.isValid(parentTaskId)) {
        const parentTask = await Task.findById(parentTaskId).select('type projectId').lean();
        if (!parentTask) return res.status(404).json({ error: 'Parent task not found.' });
        const effectiveType = type !== undefined ? String(type).toLowerCase() : String(task.type || '').toLowerCase();
        if (effectiveType === 'epic' && String(parentTask.type || '').toLowerCase() === 'epic') {
          return res.status(400).json({ error: 'Epics cannot be parented to other Epics.' });
        }
        if (String(parentTask.projectId) !== String(task.projectId)) {
          return res.status(400).json({ error: 'Child issue and parent Epic must belong to the same project.' });
        }
        updates.parentTaskId = parentTaskId;
      } else {
        updates.parentTaskId = null;
      }
    }

    if (!isEmp && (assigneeIds !== undefined || assigneeId !== undefined)) {
      const newAssignees = Array.isArray(assigneeIds) ? assigneeIds : (assigneeId ? [assigneeId] : []);
      updates.assigneeIds = newAssignees;
      updates.assigneeCompletions = newAssignees.map(empId => ({
        user: empId,
        completed: task.assigneeCompletions?.find(c => String(c.user) === String(empId))?.completed || false,
        completedAt: task.assigneeCompletions?.find(c => String(c.user) === String(empId))?.completedAt || null
      }));
    }

    if (status !== undefined) {
      const nextStatus = String(status).toLowerCase();
      const effectiveType = type !== undefined ? String(type).toLowerCase() : String(task.type || '').toLowerCase();
      if (effectiveType === 'epic') {
        if (['todo', 'in_progress', 'done'].includes(nextStatus)) {
          if (nextStatus === 'done') {
            const childTasks = await Task.find({ parentTaskId: task._id }).select('status').lean();
            const hasChildren = childTasks.length > 0;
            const allChildrenDone = hasChildren && childTasks.every(c => String(c.status || '').toLowerCase() === 'done');
            if (!hasChildren || !allChildrenDone) {
              return res.status(400).json({ error: 'Epic cannot be marked as Done until at least one child issue exists and all linked child issues are completed.' });
            }
          }
          updates.status = nextStatus;
        } else {
          return res.status(400).json({ error: 'Invalid status for Epic.' });
        }
      } else {
        if (['backlog', 'todo', 'in_progress', 'review', 'testing', 'done'].includes(nextStatus)) {
          updates.status = nextStatus;
        }
      }
    }

    updates.emailNotificationVersion = (task.emailNotificationVersion || 0) + 1;
    const updated = await Task.findByIdAndUpdate(req.params.id, updates, { new: true })
      .populate('assigneeIds', 'name email avatar designation')
      .populate('assigneeId', 'name email avatar designation')
      .populate('projectId');

    SocketService.emitTaskChange('task_updated', updated);
    await logAudit(
      req.user.id,
      req.user.name || 'User',
      'TASK_UPDATED',
      'Tasks',
      `Updated task ${updated.taskId}`
    );

    res.json(serializeTaskAssignees(updated));
  } catch (err) {
    if (err.name === 'ValidationError' || err.name === 'CastError') {
      return res.status(400).json({ error: err.message });
    }
    res.status(500).json({ error: err.message });
  }
};

const updateAssigneeCompletion = async (req, res) => {
  try {
    const task = await Task.findById(req.params.id);
    if (!task) return res.status(404).json({ error: 'Task not found' });
    const isAssignee = getTaskAssigneeIds(task).includes(String(req.user.id));
    const isAdmin = String(req.user?.role || '').toLowerCase() === 'admin';
    if (!isAssignee && !isAdmin) {
      return res.status(403).json({ error: 'Access denied' });
    }

    const { completed } = req.body;
    const userId = req.user.id;
    let completion = task.assigneeCompletions.find(c => String(c.user) === String(userId));
    if (!completion) {
      task.assigneeCompletions.push({ user: userId, completed: Boolean(completed), completedAt: completed ? new Date() : null });
    } else {
      completion.completed = Boolean(completed);
      completion.completedAt = completed ? new Date() : null;
    }

    const allCompleted = task.assigneeCompletions.length > 0 && task.assigneeCompletions.every(c => c.completed);
    if (allCompleted) {
      task.status = 'done';
    } else if (task.status === 'done' && !allCompleted) {
      task.status = 'in_progress';
    }

    await task.save();
    const populated = await Task.findById(task._id)
      .populate('assigneeIds', 'name email avatar designation')
      .populate('assigneeId', 'name email avatar designation')
      .populate('projectId');

    SocketService.emitTaskChange('task_updated', populated);
    res.json(serializeTaskAssignees(populated));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

const markTaskCompleted = async (req, res) => {
  try {
    const task = await Task.findById(req.params.id);
    if (!task) return res.status(404).json({ error: 'Task not found' });
    const isAssignee = getTaskAssigneeIds(task).includes(String(req.user.id));
    const isAdmin = String(req.user?.role || '').toLowerCase() === 'admin';
    if (!isAssignee && !isAdmin) {
      return res.status(403).json({ error: 'Access denied' });
    }

    task.status = 'done';
    task.assigneeCompletions.forEach(c => {
      c.completed = true;
      c.completedAt = new Date();
    });

    await task.save();
    const populated = await Task.findById(task._id)
      .populate('assigneeIds', 'name email avatar designation')
      .populate('assigneeId', 'name email avatar designation')
      .populate('projectId');

    SocketService.emitTaskChange('task_updated', populated);
    res.json(serializeTaskAssignees(populated));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

const deleteTask = async (req, res) => {
  try {
    if (String(req.user?.role || '').toLowerCase() !== 'admin') {
      return res.status(403).json({ error: 'Admin access required' });
    }
    const task = await Task.findById(req.params.id);
    if (!task) return res.status(404).json({ error: 'Task not found' });
    const Sprint = require('../models/Sprint');
    const sprint = task.sprintId ? await Sprint.findById(task.sprintId).select('status').lean() : null;
    if (String(sprint?.status || '').toLowerCase() === 'completed') {
      return res.status(409).json({ error: 'Task cannot be deleted because its sprint is completed.' });
    }

    await Task.deleteOne({ _id: task._id });
    SocketService.emitTaskChange('task_deleted', { _id: String(task._id), taskId: task.taskId });
    await logAudit(
      req.user.id,
      req.user.name || 'Admin',
      'TASK_DELETED',
      'Tasks',
      `Deleted task ${task.taskId}: ${task.title}`
    );
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

const handleApprovalAction = async (req, res) => { res.json({ success: true }); };
const addComment = async (req, res) => { res.json({ success: true }); };
const addWorkLog = async (req, res) => { res.json({ success: true }); };
const addAttachment = async (req, res) => { res.json({ success: true }); };
const deleteAttachment = async (req, res) => { res.json({ success: true }); };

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
