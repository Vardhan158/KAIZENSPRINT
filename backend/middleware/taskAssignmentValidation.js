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
    const hasAssigneeField = Object.hasOwn(body, 'assigneeId');
    if (!hasSprintField && !hasProjectField && !hasAssigneeField) return next();

    const role = String(req.user?.role || '').toLowerCase();
    if ((hasSprintField || hasProjectField) && role !== 'admin') {
      return res.status(403).json({ error: 'Only Admins can change a task project or sprint.' });
    }

    const existingTask = req.params.id ? await Task.findById(req.params.id).select('projectId sprintId assigneeId') : null;
    if (req.params.id && !existingTask) return res.status(404).json({ error: 'Task not found.' });

    const projectId = hasProjectField ? body.projectId : existingTask?.projectId;
    const sprintId = hasSprintField ? body.sprintId : existingTask?.sprintId;
    const assigneeId = hasAssigneeField ? body.assigneeId : existingTask?.assigneeId;

    if (!projectId || !mongoose.Types.ObjectId.isValid(projectId)) {
      return res.status(400).json({ error: 'A valid project is required for task assignment.' });
    }
    const project = await Project.findById(projectId).select('_id lead members');
    if (!project) return res.status(404).json({ error: 'Selected project was not found.' });

    let sprint = null;
    if (sprintId) {
      if (!mongoose.Types.ObjectId.isValid(sprintId)) return res.status(400).json({ error: 'Selected sprint is invalid.' });
      sprint = await Sprint.findById(sprintId).select('_id projectId status members');
      if (!sprint) return res.status(404).json({ error: 'Selected sprint was not found.' });
      if (String(sprint.projectId) !== String(project._id)) {
        return res.status(400).json({ error: 'Selected sprint does not belong to the selected project.' });
      }
      if (!['planned', 'active'].includes(String(sprint.status || '').toLowerCase())) {
        return res.status(400).json({ error: 'Tasks can only be assigned to planned or active sprints.' });
      }
    }

    if (assigneeId) {
      if (!mongoose.Types.ObjectId.isValid(assigneeId)) return res.status(400).json({ error: 'Selected assignee is invalid.' });
      const projectMembers = new Set([String(project.lead || ''), ...(project.members || []).map(String)]);
      if (!projectMembers.has(String(assigneeId))) {
        return res.status(400).json({ error: 'Assignee must be the project lead or a project member.' });
      }
      if (sprint && !(sprint.members || []).some(member => String(member) === String(assigneeId))) {
        return res.status(400).json({ error: 'Assignee must belong to the selected sprint team.' });
      }
      if (hasAssigneeField || hasSprintField || hasProjectField) {
        const assignee = await User.findById(assigneeId).select('role accountStatus status deletedAt');
        if (!isActiveEmployee(assignee)) return res.status(400).json({ error: 'Assignee must be an active employee.' });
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
      Sprint.findById(sprintId).select('_id projectId status members'),
      Task.findById(taskId).select('_id projectId assigneeId')
    ]);
    if (!sprint) return res.status(404).json({ error: 'Sprint not found.' });
    if (!task) return res.status(404).json({ error: 'Task not found.' });
    if (!['planned', 'active'].includes(String(sprint.status || '').toLowerCase())) {
      return res.status(400).json({ error: 'Tasks can only be assigned to planned or active sprints.' });
    }
    if (String(sprint.projectId) !== String(task.projectId)) {
      return res.status(400).json({ error: 'The sprint and task must belong to the same project.' });
    }
    if (task.assigneeId) {
      const [project, assignee] = await Promise.all([
        Project.findById(sprint.projectId).select('_id lead members'),
        User.findById(task.assigneeId).select('role accountStatus status deletedAt')
      ]);
      const projectMembers = new Set([String(project?.lead || ''), ...(project?.members || []).map(String)]);
      if (!project || !projectMembers.has(String(task.assigneeId))) {
        return res.status(400).json({ error: 'The task assignee must belong to the selected project.' });
      }
      if (!(sprint.members || []).some(member => String(member) === String(task.assigneeId))) {
        return res.status(400).json({ error: 'The task assignee must belong to the selected sprint team.' });
      }
      if (!isActiveEmployee(assignee)) return res.status(400).json({ error: 'The task assignee must be an active employee.' });
    }
    next();
  } catch (error) {
    next(error);
  }
};

module.exports = { validateTaskAssignment, validateTaskSprintMove };

