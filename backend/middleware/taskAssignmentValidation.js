const mongoose = require('mongoose');
const Task = require('../models/Task');
const Project = require('../models/Project');
const Sprint = require('../models/Sprint');
const User = require('../models/User');

const isActiveEmployee = user => user
  && String(user.role || '').toLowerCase() === 'employee'
  && !user.deletedAt
  && String(user.accountStatus || '').toLowerCase() === 'active'
  && String(user.status || '').toLowerCase() === 'active';

const validateTaskAssignment = async (req, res, next) => {
  try {
    const body = req.body || {};
    const hasSprintField = Object.hasOwn(body, 'sprintId');
    const hasProjectField = Object.hasOwn(body, 'projectId');
    const hasAssigneeField = Object.hasOwn(body, 'assigneeIds') || Object.hasOwn(body, 'assigneeId');
    if (!hasSprintField && !hasProjectField && !hasAssigneeField) return next();

    const role = String(req.user?.role || '').toLowerCase();
    if ((hasSprintField || hasProjectField) && role !== 'admin') {
      return res.status(403).json({ error: 'Only Admins can change a task project or sprint.' });
    }

    const existingTask = req.params.id ? await Task.findById(req.params.id).select('projectId sprintId assigneeIds') : null;
    if (req.params.id && !existingTask) return res.status(404).json({ error: 'Task not found.' });

    const projectId = hasProjectField ? body.projectId : existingTask?.projectId;
    const sprintId = hasSprintField ? body.sprintId : existingTask?.sprintId;
    const assigneeIds = hasAssigneeField
      ? (Array.isArray(body.assigneeIds) ? body.assigneeIds : (body.assigneeId ? [body.assigneeId] : []))
      : (existingTask?.assigneeIds || []);

    if (!projectId || !mongoose.Types.ObjectId.isValid(projectId)) {
      return res.status(400).json({ error: 'A valid project is required for task assignment.' });
    }
    const project = await Project.findById(projectId).select('_id lead members sprintIds');
    if (!project) return res.status(404).json({ error: 'Selected project was not found.' });

    if (!sprintId || !mongoose.Types.ObjectId.isValid(sprintId)) {
      return res.status(400).json({ error: 'Tasks cannot exist without a valid sprint-project association. Sprint ID is required.' });
    }

    const validSprintIds = (project.sprintIds || []).map(id => String(id));
    if (!validSprintIds.includes(String(sprintId))) {
      return res.status(400).json({ error: 'Selected sprint does not belong to the selected project.' });
    }

    const sprint = await Sprint.findById(sprintId).select('_id status members');
    if (!sprint) return res.status(404).json({ error: 'Selected sprint was not found.' });
    if (!['planned', 'active'].includes(String(sprint.status || '').toLowerCase())) {
      return res.status(400).json({ error: 'Tasks can only be assigned to planned or active sprints.' });
    }

    if (assigneeIds.length > 0) {
      const projectMembers = new Set([String(project.lead || ''), ...(project.members || []).map(String)]);
      const sprintMembers = new Set((sprint.members || []).map(String));

      for (const assigneeId of assigneeIds) {
        if (!mongoose.Types.ObjectId.isValid(assigneeId)) {
          return res.status(400).json({ error: `Selected assignee is invalid: ${assigneeId}` });
        }
        if (!projectMembers.has(String(assigneeId))) {
          return res.status(400).json({ error: `Assignee must be the project lead or a project member: ${assigneeId}` });
        }
        if (!sprintMembers.has(String(assigneeId))) {
          return res.status(400).json({ error: `Assignee must belong to the selected sprint team: ${assigneeId}` });
        }
        const assignee = await User.findById(assigneeId).select('role accountStatus status deletedAt');
        if (!isActiveEmployee(assignee)) {
          return res.status(400).json({ error: `Assignee must be an active employee: ${assigneeId}` });
        }
      }
    }

    next();
  } catch (error) {
    next(error);
  }
};

const validateTaskSprintMove = async (req, res, next) => {
  try {
    const { id: sprintId } = req.params;
    const taskId = req.body?.issueId;
    if (!mongoose.Types.ObjectId.isValid(sprintId) || !mongoose.Types.ObjectId.isValid(taskId)) {
      return res.status(400).json({ error: 'A valid sprint and task are required.' });
    }
    const [sprint, task] = await Promise.all([
      Sprint.findById(sprintId).select('_id status members'),
      Task.findById(taskId).select('_id projectId assigneeIds')
    ]);
    if (!sprint) return res.status(404).json({ error: 'Sprint not found.' });
    if (!task) return res.status(404).json({ error: 'Task not found.' });
    if (!['planned', 'active'].includes(String(sprint.status || '').toLowerCase())) {
      return res.status(400).json({ error: 'Tasks can only be assigned to planned or active sprints.' });
    }

    const project = await Project.findById(task.projectId).select('_id lead members sprintIds');
    const validSprintIds = (project?.sprintIds || []).map(id => String(id));
    if (!project || !validSprintIds.includes(String(sprintId))) {
      return res.status(400).json({ error: 'The sprint and task project must be associated.' });
    }

    const assigneeIds = task.assigneeIds || [];
    if (assigneeIds.length > 0) {
      const projectMembers = new Set([String(project.lead || ''), ...(project.members || []).map(String)]);
      const sprintMembers = new Set((sprint.members || []).map(String));

      for (const assigneeId of assigneeIds) {
        if (!projectMembers.has(String(assigneeId)) || !sprintMembers.has(String(assigneeId))) {
          return res.status(400).json({ error: 'All task assignees must belong to the project and sprint team.' });
        }
        const assignee = await User.findById(assigneeId).select('role accountStatus status deletedAt');
        if (!isActiveEmployee(assignee)) {
          return res.status(400).json({ error: 'All task assignees must be active employees.' });
        }
      }
    }
    next();
  } catch (error) {
    next(error);
  }
};

module.exports = { validateTaskAssignment, validateTaskSprintMove };
