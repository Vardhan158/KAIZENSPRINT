const mongoose = require('mongoose');
const Bug = require('../models/Bug');
const User = require('../models/User');
const { sendNotification, logAudit } = require('../utils/notifier');
const { uploadToCloudinary } = require('../infrastructure/storage/cloudinaryService');
const { queueAssignmentEmail } = require('../services/EmailNotificationService');

const getBugs = async (req, res) => {
  try {
    const isAdmin = String(req.user?.role || '').toLowerCase() === 'admin';
    const visibility = isAdmin ? {} : { assignedTo: req.user.id }; // Authorized assigned bugs only (no reporter-based access)
    const bugs = await Bug.find(visibility)
      .populate('assignedTo', 'name email avatar designation')
      .populate('reportedBy', 'name email avatar')
      .populate('projectId', '_id name key status')
      .populate('taskId', 'title taskId')
      .sort({ createdAt: -1 })
      .lean();
    res.json(bugs);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

const createBug = async (req, res) => {
  try {
    const { title, projectId, taskId, description, stepsToReproduce, expectedResult, actualResult, severity, environment, assignedTo } = req.body;
    if (!title || !projectId || !description) {
      return res.status(400).json({ error: 'Title, project and description are required.' });
    }

    const count = await Bug.countDocuments();
    const bugId = `BUG-${101 + count}`;
    const bugData = {
      bugId,
      title: String(title).trim(),
      projectId,
      description: String(description).trim(),
      stepsToReproduce: String(stepsToReproduce || '').trim(),
      expectedResult: String(expectedResult || '').trim(),
      actualResult: String(actualResult || '').trim(),
      severity: severity || 'Major',
      environment: environment || 'Testing',
      reportedBy: req.user.id,
      workflowStatus: 'Reported'
    };

    if (assignedTo && String(req.user.role || '').toLowerCase() !== 'admin') {
      return res.status(403).json({ error: 'Only admins can assign bugs.' });
    }
    if (assignedTo && mongoose.isValidObjectId(assignedTo)) {
      bugData.assignedTo = assignedTo;
    }

    const created = await Bug.create(bugData);
    const populated = await Bug.findById(created._id)
      .populate('assignedTo', 'name email avatar designation')
      .populate('reportedBy', 'name email avatar')
      .populate('projectId', '_id name key status')
      .populate('taskId', 'title taskId');

    if (populated.assignedTo) {
      await sendNotification(populated.assignedTo._id, 'New Bug Assigned', `Bug ${populated.bugId}: "${populated.title}" has been assigned to you.`, 'bug_assigned', req.io);
      await queueAssignmentEmail({ eventType: 'bug_assigned', sourceType: 'bug', sourceId: created._id, recipientIds: [populated.assignedTo._id], actorId: req.user.id, eventVersion: created.emailNotificationVersion });
    }

    if (req.io) req.io.emit('bug_created', populated);
    res.json(populated);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

// Both the status selector and the employee work form follow the same lifecycle.
const nextStage = new Map([
  ['Reported', 'Triaged'], ['Triaged', 'Assigned'], ['Assigned', 'In Progress'],
  ['In Progress', 'Retesting'], ['Retesting', 'Closed'], ['Closed', 'Reopened'],
  ['Reopened', 'In Progress']
]);

function transitionBug(bug, stage) {
  if (stage === bug.workflowStatus) return true;
  if (nextStage.get(bug.workflowStatus) !== stage) return false;
  bug.workflowStatus = stage;
  if (stage === 'Closed') bug.resolvedAt = new Date();
  if (stage === 'Reopened') bug.resolvedAt = undefined;
  return true;
}

const updateBugStatus = async (req, res) => {
  try {
    const { workflowStatus } = req.body;
    const bug = await Bug.findById(req.params.id);
    if (!bug) return res.status(404).json({ error: 'Bug not found' });

    const isAdmin = String(req.user?.role || '').toLowerCase() === 'admin';
    const isAssignee = bug.assignedTo && String(bug.assignedTo) === String(req.user.id);
    if (!isAdmin && !isAssignee) {
      return res.status(403).json({ error: 'Access denied. You can only update your assigned bugs.' });
    }

    if (!workflowStatus || !transitionBug(bug, workflowStatus)) {
      return res.status(400).json({ error: 'Invalid bug workflow transition.' });
    }
    await bug.save();

    const updated = await Bug.findById(bug._id)
      .populate('assignedTo', 'name email avatar designation')
      .populate('reportedBy', 'name email avatar')
      .populate('projectId', '_id name key status')
      .populate('taskId', 'title taskId');

    if (req.io) req.io.emit('bug_updated', updated);
    res.json(updated);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

const updateAssignedBug = async (req, res) => {
  try {
    const bug = await Bug.findById(req.params.id);
    if (!bug) return res.status(404).json({ error: 'Bug not found' });

    const isAdmin = String(req.user?.role || '').toLowerCase() === 'admin';
    const isAssignee = bug.assignedTo && String(bug.assignedTo) === String(req.user.id);
    if (!isAdmin && !isAssignee) {
      return res.status(403).json({ error: 'Access denied. You can only work on your assigned bugs.' });
    }
    if (req.body.assignedTo && !isAdmin) return res.status(403).json({ error: 'Only admins can assign bugs.' });

    const { workflowStatus, resolutionNotes } = req.body;
    if (workflowStatus !== undefined && !transitionBug(bug, workflowStatus)) {
      return res.status(400).json({ error: 'Invalid bug workflow transition.' });
    }
    if (resolutionNotes) bug.resolutionNotes = resolutionNotes;

    const previousAssigneeId = String(bug.assignedTo || '');
    const nextAssigneeId = req.body.assignedTo ? String(req.body.assignedTo) : previousAssigneeId;
    const assignmentChanged = isAdmin && nextAssigneeId !== previousAssigneeId;
    if (assignmentChanged) {
      bug.assignedTo = req.body.assignedTo || null;
      bug.emailNotificationVersion = (bug.emailNotificationVersion || 0) + 1;
    }

    if (req.file) {
      const uploadResult = await uploadToCloudinary(req.file.buffer, 'bug_evidence');
      bug.evidenceUrl = uploadResult.secure_url;
    }
    if (req.body.note) {
      bug.notes = req.body.note;
    }
    await bug.save();

    if (assignmentChanged && bug.assignedTo) await queueAssignmentEmail({ eventType: previousAssigneeId ? 'bug_reassigned' : 'bug_assigned', sourceType: 'bug', sourceId: bug._id, recipientIds: [bug.assignedTo], actorId: req.user.id, eventVersion: bug.emailNotificationVersion });

    const updated = await Bug.findById(bug._id)
      .populate('assignedTo', 'name email avatar designation')
      .populate('reportedBy', 'name email avatar')
      .populate('projectId', '_id name key status')
      .populate('taskId', 'title taskId');

    if (req.io) req.io.emit('bug_updated', updated);
    res.json(updated);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

module.exports = { getBugs, createBug, updateBugStatus, updateAssignedBug };
