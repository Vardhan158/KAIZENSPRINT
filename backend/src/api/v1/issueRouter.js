const express = require('express');
const router = express.Router();

const Task = require('../../../models/Task');
const Project = require('../../../models/Project');
const { authenticateToken } = require('../../../middleware/auth');
const { authorizeIssueModification } = require('../../../middleware/authorization');
const { getPaginationAndFilters } = require('../../middleware/pagination');
const { sendNotification, logAudit } = require('../../../utils/notifier');
const { queueAssignmentEmail } = require('../../../services/EmailNotificationService');
const { requireMutableTask, requireOpenSprintForTask } = require('../../../middleware/taskSprintProtection');
const { validateTaskAssignment } = require('../../../middleware/taskAssignmentValidation');
const SocketService = require('../../../infrastructure/sockets/SocketService');

const requireAdmin = (req, res, next) => {
  if (String(req.user?.role || '').toLowerCase() !== 'admin') {
    return res.status(403).json({ error: 'Access denied. Admin privileges required.' });
  }
  next();
};

// GET /issues (Record-level authorization: employees see ONLY assigned tasks - no reporter-based bypass)
router.get('/', authenticateToken, async (req, res) => {
  try {
    const { page, limit, skip, search } = getPaginationAndFilters(req);
    const filter = {};
    const userRole = String(req.user?.role || '').toLowerCase();

    if (userRole !== 'admin') {
      filter.assigneeId = req.user.id;
    }

    if (req.query.status) filter.status = req.query.status;
    if (req.query.assigneeId) {
      if (userRole !== 'admin' && String(req.query.assigneeId) !== String(req.user.id)) {
        return res.status(403).json({ error: 'Access denied. You can only view your own assigned tasks.' });
      }
      filter.assigneeId = req.query.assigneeId;
    }
    if (req.query.projectId) {
      if (userRole !== 'admin') {
        const project = await Project.findById(req.query.projectId);
        const isMember = project && (String(project.lead) === String(req.user.id) || (project.members && project.members.some(m => String(m) === String(req.user.id))));
        if (!isMember) {
          return res.status(403).json({ error: 'Access denied. You are not a member of this project.' });
        }
      }
      filter.projectId = req.query.projectId;
    }
    if (req.query.sprintId) filter.sprintId = req.query.sprintId === 'null' ? null : req.query.sprintId;
    if (search) {
      const existingAssignee = filter.assigneeId;
      filter.$and = [
        existingAssignee ? { assigneeId: existingAssignee } : {},
        {
          $or: [
            { title: { $regex: search, $options: 'i' } },
            { taskId: { $regex: search, $options: 'i' } },
            { description: { $regex: search, $options: 'i' } }
          ]
        }
      ];
      delete filter.assigneeId;
    }

    const tasks = await Task.find(filter)
      .populate('assigneeId', 'name email avatar designation')
      .populate('reporterId', 'name email avatar')
      .populate('reviewerId', 'name email avatar designation')
      .populate('projectId')
      .populate('sprintId')
      .skip(skip)
      .limit(limit)
      .sort({ orderIndex: 1, createdAt: -1 });

    res.json(tasks);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /issues (Admin only - task creation & initial assignment)
router.post('/', authenticateToken, requireAdmin, validateTaskAssignment, requireOpenSprintForTask, async (req, res) => {
  try {
    if (!String(req.body?.acceptanceCriteria || '').trim()) {
      return res.status(400).json({ error: 'Acceptance criteria is required.' });
    }
    const { projectId, assigneeId } = req.body;
    if (projectId && assigneeId) {
      const project = await Project.findById(projectId);
      if (project) {
        const isLead = project.lead && String(project.lead) === String(assigneeId);
        const isMember = project.members && project.members.some(m => String(m) === String(assigneeId));
        if (!isLead && !isMember) {
          return res.status(400).json({ error: 'Assignment rejected: Task cannot be assigned to an employee who is not a member of this project.' });
        }
      }
    }

    const count = await Task.countDocuments();
    const taskId = `KGS-${101 + count}`;
    const taskData = { ...req.body, acceptanceCriteria: String(req.body.acceptanceCriteria).trim(), taskId, reporterId: req.user.id, emailNotificationVersion: 1 };

    const created = await Task.create(taskData);
    const populated = await Task.findById(created._id)
      .populate('assigneeId', 'name email avatar designation')
      .populate('projectId');
    SocketService.emitTaskChange('task_created', populated);

    if (created.assigneeId) await queueAssignmentEmail({ eventType: 'task_assigned', sourceType: 'task', sourceId: created._id, recipientIds: [created.assigneeId], actorId: req.user.id, eventVersion: created.emailNotificationVersion });

    if (populated.assigneeId) {
      await sendNotification(populated.assigneeId._id, 'New Task Assigned', `You have been assigned to task ${populated.taskId}: "${populated.title}".`, 'task_assigned', req.io);
    }

    res.json(populated);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /issues/:id (Record-level authorization: assignee only for employees)
router.get('/:id', authenticateToken, async (req, res) => {
  try {
    const task = await Task.findById(req.params.id)
      .populate('assigneeId', 'name email avatar designation')
      .populate('reporterId', 'name email avatar')
      .populate('reviewerId', 'name email avatar designation')
      .populate('projectId')
      .populate('sprintId')
      .populate('comments.author', 'name email avatar')
      .populate('workLogs.author', 'name email avatar');

    if (!task) return res.status(404).json({ error: 'Issue not found' });

    const userRole = String(req.user?.role || '').toLowerCase();
    if (userRole !== 'admin') {
      const isAssignee = task.assigneeId && String(task.assigneeId._id || task.assigneeId) === String(req.user.id);
      if (!isAssignee) {
        return res.status(403).json({ error: 'Access denied. You do not have permission to view this task.' });
      }
    }

    res.json(task);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PATCH /issues/:id (With Optimistic Concurrency Control & Assignment Checks)
router.patch('/:id', authenticateToken, authorizeIssueModification, requireMutableTask, validateTaskAssignment, requireOpenSprintForTask, async (req, res) => {
  try {
    const task = await Task.findById(req.params.id);
    if (!task) return res.status(404).json({ error: 'Task not found' });
    if (Object.hasOwn(req.body || {}, 'acceptanceCriteria') && !String(req.body.acceptanceCriteria || '').trim()) {
      return res.status(400).json({ error: 'Acceptance criteria is required.' });
    }

    // Optimistic Concurrency Control Check
    if (req.body.version !== undefined && req.body.version !== task.version) {
      return res.status(409).json({ error: 'Conflict: This task was modified by another user. Please refresh and try again.' });
    }

    // Only Admin can modify task assignments
    if (req.body.assigneeId && String(req.user?.role || '').toLowerCase() !== 'admin') {
      return res.status(403).json({ error: 'Access denied. Only admins can assign tasks.' });
    }

    if (req.body.assigneeId) {
      const project = await Project.findById(task.projectId);
      if (project) {
        const isLead = project.lead && String(project.lead) === String(req.body.assigneeId);
        const isMember = project.members && project.members.some(m => String(m) === String(req.body.assigneeId));
        if (!isLead && !isMember) {
          return res.status(400).json({ error: 'Assignment rejected: Employee is not assigned to this project.' });
        }
      }
    }

    const oldAssigneeId = String(task.assigneeId || '');
    const assignmentChanged = Boolean(req.body.assigneeId && String(req.body.assigneeId) !== oldAssigneeId);
    const reopened = String(req.user?.role || '').toLowerCase() === 'admin'
      && String(task.status || '').toLowerCase() === 'done'
      && req.body.status && String(req.body.status).toLowerCase() !== 'done';
    const deadlineChanged = Boolean(String(req.user?.role || '').toLowerCase() === 'admin' && req.body.dueDate && String(req.body.dueDate) !== String(task.dueDate || ''));
    const nextNotificationVersion = (task.emailNotificationVersion || 0) + (assignmentChanged || deadlineChanged ? 1 : 0);
    const safeUpdates = { ...req.body };
    delete safeUpdates.emailNotificationVersion;
    if (Object.hasOwn(safeUpdates, 'acceptanceCriteria')) {
      safeUpdates.acceptanceCriteria = String(safeUpdates.acceptanceCriteria).trim();
    }
    Object.assign(task, safeUpdates);
    task.emailNotificationVersion = nextNotificationVersion;
    task.version = (task.version || 0) + 1;
    await task.save();

    const updated = await Task.findById(task._id)
      .populate('assigneeId', 'name email avatar designation')
      .populate('reporterId', 'name email avatar')
      .populate('reviewerId', 'name email avatar designation')
      .populate('projectId')
      .populate('sprintId');
    SocketService.emitTaskChange('task_updated', updated, oldAssigneeId);

    if (assignmentChanged) await queueAssignmentEmail({ eventType: oldAssigneeId ? 'task_reassigned' : 'task_assigned', sourceType: 'task', sourceId: task._id, recipientIds: [task.assigneeId], actorId: req.user.id, eventVersion: task.emailNotificationVersion });
    if (deadlineChanged && task.assigneeId) await queueAssignmentEmail({ eventType: 'task_deadline_changed', sourceType: 'task', sourceId: task._id, recipientIds: [task.assigneeId], actorId: req.user.id, details: { dueDate: task.dueDate }, eventVersion: task.emailNotificationVersion });

    if (assignmentChanged && updated.assigneeId) {
      await sendNotification(updated.assigneeId._id, oldAssigneeId ? 'Task Reassigned' : 'Task Assigned', `Task ${updated.taskId}: "${updated.title}" is assigned to you.`, oldAssigneeId ? 'task_reassigned' : 'task_assigned', req.io);
    }
    if (reopened && updated.assigneeId) await sendNotification(updated.assigneeId._id, 'Task Reopened', `Task ${updated.taskId}: "${updated.title}" was reopened.`, 'task_reopened', req.io);
    res.json(updated);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PATCH /issues/:id/status
router.patch('/:id/status', authenticateToken, authorizeIssueModification, requireMutableTask, async (req, res) => {
  try {
    const task = await Task.findById(req.params.id);
    if (!task) return res.status(404).json({ error: 'Task not found' });

    const wasCompleted = String(task.status || '').toLowerCase() === 'done';
    task.status = req.body.status;
    task.version = (task.version || 0) + 1;
    await task.save();

    const updated = await Task.findById(task._id)
      .populate('assigneeId', 'name email avatar designation')
      .populate('projectId');
    SocketService.emitTaskChange('task_updated', updated, task.assigneeId);

    if (String(req.user?.role || '').toLowerCase() === 'admin' && wasCompleted && String(updated.status || '').toLowerCase() !== 'done' && updated.assigneeId) {
      await sendNotification(updated.assigneeId._id || updated.assigneeId, 'Task Reopened', `Task ${updated.taskId}: "${updated.title}" was reopened.`, 'task_reopened', req.io);
    }

    res.json(updated);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PATCH /issues/:id/assign (Admin only)
router.patch('/:id/assign', authenticateToken, requireAdmin, requireMutableTask, validateTaskAssignment, async (req, res) => {
  try {
    const { assigneeId } = req.body;
    const task = await Task.findById(req.params.id);
    if (!task) return res.status(404).json({ error: 'Task not found' });

    const oldAssigneeId = String(task.assigneeId || '');
    const nextAssigneeId = String(assigneeId || '');
    const assignmentChanged = oldAssigneeId !== nextAssigneeId;
    task.assigneeId = assigneeId || null;
    if (assignmentChanged) task.emailNotificationVersion = (task.emailNotificationVersion || 0) + 1;
    task.version = (task.version || 0) + 1;
    await task.save();

    const updated = await Task.findById(task._id)
      .populate('assigneeId', 'name email avatar designation')
      .populate('projectId');
    SocketService.emitTaskChange('task_assigned', updated, oldAssigneeId);

    if (assignmentChanged && updated.assigneeId) {
      await sendNotification(updated.assigneeId._id, 'Task Assigned', `You have been assigned to task ${updated.taskId}: "${updated.title}".`, 'task_assigned', req.io);
      await queueAssignmentEmail({ eventType: oldAssigneeId ? 'task_reassigned' : 'task_assigned', sourceType: 'task', sourceId: task._id, recipientIds: [updated.assigneeId._id], actorId: req.user.id, eventVersion: task.emailNotificationVersion });
    }

    res.json(updated);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PATCH /issues/:id/rank
router.patch('/:id/rank', authenticateToken, requireAdmin, requireMutableTask, async (req, res) => {
  try {
    const { orderIndex } = req.body;
    const task = await Task.findByIdAndUpdate(req.params.id, { orderIndex: Number(orderIndex) || 0 }, { new: true });
    SocketService.emitTaskChange('task_updated', task);
    res.json(task);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /issues/:id/subtasks
router.post('/:id/subtasks', authenticateToken, authorizeIssueModification, requireMutableTask, async (req, res) => {
  try {
    const task = await Task.findById(req.params.id);
    if (!task) return res.status(404).json({ error: 'Task not found' });

    task.subtasks.push({ title: req.body.title, completed: false });
    await task.save();
    res.json(task);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /issues/:id/dependencies
router.post('/:id/dependencies', authenticateToken, authorizeIssueModification, requireMutableTask, async (req, res) => {
  try {
    const task = await Task.findById(req.params.id);
    if (!task) return res.status(404).json({ error: 'Task not found' });

    if (req.body.dependencyId && !task.dependencies.includes(req.body.dependencyId)) {
      task.dependencies.push(req.body.dependencyId);
      await task.save();
    }
    res.json(task);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /issues/:id/comments
router.post('/:id/comments', authenticateToken, requireMutableTask, async (req, res) => {
  try {
    const task = await Task.findById(req.params.id);
    if (!task) return res.status(404).json({ error: 'Task not found' });

    task.comments.push({ author: req.user.id, text: req.body.text });
    await task.save();

    const populated = await Task.findById(task._id).populate('comments.author', 'name email avatar');
    res.json(populated.comments);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /issues/:id/comments
router.get('/:id/comments', authenticateToken, async (req, res) => {
  try {
    const task = await Task.findById(req.params.id).populate('comments.author', 'name email avatar');
    if (!task) return res.status(404).json({ error: 'Issue not found' });
    res.json(task.comments);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /issues/:id/attachments
router.post('/:id/attachments', authenticateToken, authorizeIssueModification, requireMutableTask, async (req, res) => {
  try {
    const task = await Task.findById(req.params.id);
    if (!task) return res.status(404).json({ error: 'Task not found' });

    task.attachments.push({ name: req.body.name, url: req.body.url, uploadedBy: req.user.id });
    await task.save();
    res.json(task);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /issues/:id/activity
router.get('/:id/activity', authenticateToken, async (req, res) => {
  try {
    const task = await Task.findById(req.params.id);
    if (!task) return res.status(404).json({ error: 'Issue not found' });
    res.json(task.auditHistory || []);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
