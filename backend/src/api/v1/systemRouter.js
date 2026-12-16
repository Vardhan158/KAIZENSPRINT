const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');

const Notification = require('../../../models/Notification');
const Setting = require('../../../models/Setting');
const AuditLog = require('../../../models/AuditLog');
const Task = require('../../../models/Task');
const Project = require('../../../models/Project');
const User = require('../../../models/User');
const Bug = require('../../../models/Bug');
const { authenticateToken } = require('../../../middleware/auth');
const { withAssigneeFilter, serializeTaskAssignees } = require('../../../utils/taskAssigneeQuery');

const requireAdmin = (req, res, next) => {
  if (String(req.user?.role || '').toLowerCase() !== 'admin') {
    return res.status(403).json({ error: 'Access denied. Admin privileges required.' });
  }
  next();
};

// Read-only global search across primary workspace records.
router.get('/search', authenticateToken, async (req, res) => {
  try {
    const query = String(req.query.query || '').trim();
    if (query.length < 2) return res.json({ query, results: [] });

    const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const pattern = new RegExp(escaped, 'i');
    const isEmployee = String(req.user?.role).toLowerCase() === 'employee';

    const taskQuery = isEmployee
      ? withAssigneeFilter(req.user.id, { $or: [{ title: pattern }, { taskId: pattern }, { description: pattern }] })
      : { $or: [{ title: pattern }, { taskId: pattern }, { description: pattern }] };

    const employeeQuery = isEmployee
      ? { _id: req.user.id, $or: [{ name: pattern }, { email: pattern }, { designation: pattern }] }
      : { role: { $in: ['employee', 'EMPLOYEE'] }, accountStatus: { $nin: ['Archived', 'ARCHIVED'] }, status: { $nin: ['Archived', 'ARCHIVED'] }, deletedAt: null, $or: [{ name: pattern }, { email: pattern }, { designation: pattern }] };

    const bugQuery = isEmployee
      ? { assignedTo: req.user.id, $or: [{ title: pattern }, { bugId: pattern }, { description: pattern }] }
      : { $or: [{ title: pattern }, { bugId: pattern }, { description: pattern }] };

    const [tasks, projects, employees, bugs] = await Promise.all([
      Task.find(taskQuery).select('taskId title status').limit(5).lean(),
      Project.find(isEmployee ? { members: req.user.id, $or: [{ name: pattern }, { key: pattern }] } : { $or: [{ name: pattern }, { key: pattern }, { description: pattern }] })
        .select('name key status').limit(5).lean(),
      User.find(employeeQuery).select('name email designation').limit(5).lean(),
      Bug.find(bugQuery).select('bugId title workflowStatus').limit(5).lean()
    ]);

    res.json({
      query,
      results: [
        ...tasks.map(item => ({ id: item._id, type: 'task', primary: item.title, secondary: item.taskId, href: isEmployee ? `/employee/tasks` : `/admin/tasks/${item._id}` })),
        ...projects.map(item => ({ id: item._id, type: 'project', primary: item.name, secondary: item.key, href: isEmployee ? `/employee/projects` : `/admin/projects/${item._id}` })),
        ...employees.map(item => ({ id: item._id, type: 'employee', primary: item.name, secondary: item.designation || item.email, href: isEmployee ? `/employee/profile` : `/admin/employees/${item._id}` })),
        ...bugs.map(item => ({ id: item._id, type: 'bug', primary: item.title, secondary: item.bugId, href: isEmployee ? `/employee/bugs` : '/admin/bugs' }))
      ]
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Notifications
router.get('/notifications', authenticateToken, async (req, res) => {
  try {
    const notifs = await Notification.find({ userId: req.user.id }).sort({ createdAt: -1 }).limit(50);
    res.json(notifs);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.patch('/notifications/:id/read', authenticateToken, async (req, res) => {
  try {
    await Notification.findByIdAndUpdate(req.params.id, { read: true });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.patch('/notifications/read-all', authenticateToken, async (req, res) => {
  try {
    await Notification.updateMany({ userId: req.user.id, read: false }, { read: true });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Calendar
router.get('/calendar', authenticateToken, async (req, res) => {
  try {
    const tasks = await Task.find().populate('assigneeIds assigneeId', 'name email avatar designation');
    res.json(tasks.map(serializeTaskAssignees));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Settings (GET read is allowed for authenticated users; PATCH update is Admin only)
router.get('/settings', authenticateToken, async (req, res) => {
  try {
    let settings = await Setting.findOne();
    if (!settings) settings = await Setting.create({
      orgProfile: {
        name: 'KaizenSprint Global Inc.',
        timezone: 'Asia/Kolkata (IST)',
        currency: 'INR (₹)'
      }
    });
    res.json(settings);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.patch('/settings', authenticateToken, requireAdmin, async (req, res) => {
  try {
    let settings = await Setting.findOne();
    if (!settings) settings = await Setting.create({});
    Object.assign(settings, req.body);
    await settings.save();
    res.json(settings);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Audit Logs (Admin only)
router.get('/audit-logs', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const logs = await AuditLog.find().sort({ createdAt: -1 }).limit(100);
    res.json(logs);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Departments / Designations / Holidays management (Admin only)
router.get('/departments', authenticateToken, async (req, res) => {
  try {
    const settings = await Setting.findOne();
    res.json(settings?.departments || []);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/departments', authenticateToken, requireAdmin, async (req, res) => {
  try {
    let settings = await Setting.findOne();
    if (!settings) settings = await Setting.create({});
    if (!settings.departments) settings.departments = [];
    settings.departments.push(req.body);
    await settings.save();
    res.json(settings.departments);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/designations', authenticateToken, async (req, res) => {
  try {
    const settings = await Setting.findOne();
    res.json(settings?.designations || []);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/designations', authenticateToken, requireAdmin, async (req, res) => {
  try {
    let settings = await Setting.findOne();
    if (!settings) settings = await Setting.create({});
    if (!settings.designations) settings.designations = [];
    settings.designations.push(req.body);
    await settings.save();
    res.json(settings.designations);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/holidays', authenticateToken, async (req, res) => {
  try {
    const settings = await Setting.findOne();
    res.json(settings?.holidays || []);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/holidays', authenticateToken, requireAdmin, async (req, res) => {
  try {
    let settings = await Setting.findOne();
    if (!settings) settings = await Setting.create({});
    if (!settings.holidays) settings.holidays = [];
    settings.holidays.push(req.body);
    await settings.save();
    res.json(settings.holidays);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
