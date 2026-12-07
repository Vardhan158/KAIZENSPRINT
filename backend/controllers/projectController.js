const Project = require('../models/Project');
const { sendNotification, logAudit } = require('../utils/notifier');

const getProjects = async (req, res) => {
  try {
    const projects = await Project.find()
      .populate('lead', 'name email avatar designation employeeId role')
      .populate('members', 'name email avatar designation employeeId role')
      .lean();
    res.json(projects);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

const createProject = async (req, res) => {
  try {
    if (String(req.user.role).toLowerCase() !== 'admin') {
      return res.status(403).json({ error: 'Admin access required' });
    }

    const { name, key, description, lead, members, startDate, endDate, priority, methodology, status, projectColor } = req.body;

    if (!String(name || '').trim() || !String(key || '').trim() || !String(description || '').trim() || !lead || !startDate || !endDate) {
      return res.status(400).json({ error: 'Complete all required fields (Name, Key, Description, Project Lead, Start Date, Expected End Date).' });
    }

    if (new Date(startDate) > new Date(endDate)) {
      return res.status(400).json({ error: 'Start Date cannot be later than Expected End Date.' });
    }

    const normalizedKey = String(key).toUpperCase().trim();
    const existingKey = await Project.findOne({ key: normalizedKey });
    if (existingKey) {
      return res.status(400).json({ error: `Project key "${normalizedKey}" already exists. Please choose a unique key.` });
    }

    const memberList = Array.isArray(members) ? [...members] : [];
    if (lead && !memberList.includes(lead)) {
      memberList.push(lead);
    }

    const created = await Project.create({
      name: String(name).trim(),
      key: normalizedKey,
      description: String(description).trim(),
      lead,
      members: memberList,
      startDate,
      endDate,
      priority: priority || 'High',
      methodology: methodology || 'Scrum',
      status: status || 'Active',
      projectColor: projectColor || 'from-indigo-500 to-purple-500'
    });

    const populated = await Project.findById(created._id)
      .populate('lead', 'name email avatar designation employeeId role')
      .populate('members', 'name email avatar designation employeeId role');

    if (populated.members && populated.members.length > 0) {
      for (const member of populated.members) {
        await sendNotification(
          member._id,
          'Project Assignment',
          `You have been assigned to project: "${populated.name}" (${populated.key}).`,
          'project_assigned',
          req.io
        );
      }
    }

    await logAudit(
      req.user.id,
      req.user.name || 'Admin',
      'PROJECT_CREATED',
      'Projects',
      `Created new project: ${populated.name} [${populated.key}]`
    );

    if (req.io) {
      req.io.emit('project_created', populated);
    }

    res.json(populated);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

const updateProject = async (req, res) => {
  try {
    if (String(req.user.role).toLowerCase() !== 'admin') {
      return res.status(403).json({ error: 'Admin access required' });
    }

    const { id } = req.params;
    const { startDate, endDate, key } = req.body;

    if (startDate && endDate && new Date(startDate) > new Date(endDate)) {
      return res.status(400).json({ error: 'Start Date cannot be later than Expected End Date.' });
    }

    if (key) {
      const normalizedKey = String(key).toUpperCase().trim();
      const existingKey = await Project.findOne({ key: normalizedKey, _id: { $ne: id } });
      if (existingKey) {
        return res.status(400).json({ error: `Project key "${normalizedKey}" already exists.` });
      }
      req.body.key = normalizedKey;
    }

    const updated = await Project.findByIdAndUpdate(id, req.body, { new: true })
      .populate('lead', 'name email avatar designation employeeId role')
      .populate('members', 'name email avatar designation employeeId role');

    await logAudit(
      req.user.id,
      req.user.name || 'Admin',
      'PROJECT_UPDATED',
      'Projects',
      `Updated project details for ${updated.name}`
    );

    if (req.io) {
      req.io.emit('project_updated', updated);
    }

    res.json(updated);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

module.exports = { getProjects, createProject, updateProject };
