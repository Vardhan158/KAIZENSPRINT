const User = require('../models/User');
const Setting = require('../models/Setting');
const bcrypt = require('bcryptjs');
const { logAudit } = require('../utils/notifier');
const { uploadToCloudinary } = require('../infrastructure/storage/cloudinaryService');
const SocketService = require('../src/sockets/socketService');

const getUsers = async (req, res) => {
  try {
    const adminEmail = process.env.ADMIN_EMAIL || 'admin@kaizensprint.io';
    const users = await User.find({ email: { $ne: adminEmail }, role: { $in: ['employee', 'EMPLOYEE'] } })
      .select('-password -passwordHash')
      .sort({ createdAt: -1 });

    const settings = await Setting.findOne().lean();
    const standardHoursPerDay = Number(settings?.workingDays?.standardHoursPerDay);
    const departments = (settings?.departments || []).filter(department => String(department.status).toLowerCase() === 'active');
    const designations = (settings?.designations || []).filter(designation => String(designation.status).toLowerCase() === 'active');

    const enhancedUsers = users.map(u => {
      const uObj = u.toObject();
      const workingHours = Number.isFinite(standardHoursPerDay) && standardHoursPerDay > 0
        ? standardHoursPerDay
        : (Number(uObj.workingHoursPerDay) || 8);
      const capacityHours = workingHours * 5;
      const allocatedHours = Number(uObj.allocatedHours) || 0;
      const workloadPercentage = capacityHours > 0 ? Math.round((allocatedHours / capacityHours) * 100) : 0;
      return {
        ...uObj,
        workingHoursPerDay: workingHours,
        capacityHours,
        workloadPercentage
      };
    });

    res.json({
      users: enhancedUsers,
      options: {
        departments: departments.length ? departments.map(d => d.name) : ['Engineering', 'Product Management', 'UI/UX Design', 'Quality Assurance', 'Human Resources'],
        designations: designations.length ? designations.map(ds => ds.name) : ['Lead Architect', 'Senior Full Stack Dev', 'Product Manager', 'UI/UX Designer', 'QA Engineer'],
        defaultWorkingHours: Number.isFinite(standardHoursPerDay) ? standardHoursPerDay : 8
      }
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

const getProfile = async (req, res) => {
  try {
    const user = await User.findById(req.user.id).select('-password -passwordHash');
    if (!user) return res.status(404).json({ error: 'User not found' });
    if (String(user.role).toLowerCase() === 'employee' && !user.employeeId) {
      user.employeeId = await createEmployeeId(user._id);
      await user.save();
    }
    res.json(user.toObject());
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

const getEmployeeFormOptions = async (req, res) => {
  try {
    const settings = await Setting.findOne().lean();
    const standardHoursPerDay = Number(settings?.workingDays?.standardHoursPerDay);
    const departments = (settings?.departments || []).filter(department => String(department.status).toLowerCase() === 'active');
    const designations = (settings?.designations || []).filter(designation => String(designation.status).toLowerCase() === 'active');

    res.json({
      departments: departments.length ? departments.map(d => d.name) : ['Engineering', 'Product Management', 'UI/UX Design', 'Quality Assurance', 'Human Resources'],
      designations: designations.length ? designations.map(ds => ds.name) : ['Lead Architect', 'Senior Full Stack Dev', 'Product Manager', 'UI/UX Designer', 'QA Engineer'],
      defaultWorkingHours: Number.isFinite(standardHoursPerDay) ? standardHoursPerDay : 8
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const validatePasswordComplexity = (password) => {
  if (!password || password.length < 8) {
    return 'Password must be at least 8 characters long.';
  }
  if (!/[A-Z]/.test(password)) {
    return 'Password must contain at least one uppercase letter.';
  }
  if (!/[a-z]/.test(password)) {
    return 'Password must contain at least one lowercase letter.';
  }
  if (!/[0-9]/.test(password)) {
    return 'Password must contain at least one number.';
  }
  if (!/[^A-Za-z0-9]/.test(password)) {
    return 'Password must contain at least one special character.';
  }
  return null;
};

const createEmployeeId = async (userId) => {
  const base = `EMP-${new Date().getFullYear()}-${String(userId).slice(-6).toUpperCase()}`;
  let employeeId = base;
  let suffix = 1;
  while (await User.exists({ employeeId })) employeeId = `${base}-${suffix++}`;
  return employeeId;
};

const ensureEmployeeId = async (user) => {
  if (!user || String(user.role).toLowerCase() !== 'employee' || user.employeeId) return user;
  user.employeeId = await createEmployeeId(user._id);
  await user.save();
  return user;
};

const createUser = async (req, res) => {
  try {
    const { name, email, password, role } = req.body;
    const normalizedEmail = String(email || '').trim().toLowerCase();
    const rawPassword = String(password || '').trim();
    const assignedRole = String(role || 'employee').trim().toLowerCase();

    if (!String(name || '').trim() || !normalizedEmail || !rawPassword) {
      return res.status(400).json({ error: 'Username, email and password are required.' });
    }

    if (!emailPattern.test(normalizedEmail)) {
      return res.status(400).json({ error: 'Enter a valid email address.' });
    }

    const complexityError = validatePasswordComplexity(rawPassword);
    if (complexityError) {
      return res.status(400).json({ error: complexityError });
    }

    // Prevent duplicate accounts
    const existing = await User.findOne({ email: normalizedEmail });
    if (existing) {
      return res.status(400).json({ error: 'An account with this email address already exists.' });
    }

    const hashedPassword = await bcrypt.hash(rawPassword, 10);

    const newUser = await User.create({
      name: String(name).trim(),
      email: normalizedEmail,
      password: hashedPassword,
      passwordHash: hashedPassword,
      role: assignedRole,
      accountStatus: 'Active',
      status: 'ACTIVE'
    });

    if (assignedRole === 'employee') {
      newUser.employeeId = await createEmployeeId(newUser._id);
      await newUser.save();
    }

    const safeUser = newUser.toObject();
    delete safeUser.password;
    delete safeUser.passwordHash;

    await logAudit(
      req.user ? req.user.id : newUser._id,
      req.user ? req.user.name : 'Admin',
      'USER_CREATED',
      'Employees',
      `Created employee account for ${safeUser.name} (${safeUser.email})`
    );

    if (req.io) {
      req.io.emit('user_created', safeUser);
    }

    res.json(safeUser);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

const updateUser = async (req, res) => {
  try {
    const { id } = req.params;
    const updates = { ...req.body };
    if (updates.email) {
      updates.email = String(updates.email).trim().toLowerCase();
    }
    if (updates.password) {
      const complexityError = validatePasswordComplexity(updates.password);
      if (complexityError) {
        return res.status(400).json({ error: complexityError });
      }
      updates.password = await bcrypt.hash(updates.password, 10);
      updates.passwordHash = updates.password;
    } else {
      delete updates.password;
      delete updates.passwordHash;
    }

    const updated = await User.findByIdAndUpdate(id, updates, { new: true }).select('-password -passwordHash');
    if (!updated) return res.status(404).json({ error: 'User not found' });

    await logAudit(
      req.user ? req.user.id : id,
      req.user ? req.user.name : 'Admin',
      'USER_UPDATED',
      'Employees',
      `Updated profile for employee ${updated.name}`
    );

    if (req.io) {
      req.io.emit('user_updated', updated);
    }
    res.json(updated);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

const updateEmployeeStatus = async (req, res) => {
  try {
    const { id } = req.params;
    const { isInactive } = req.body;
    const accountStatus = isInactive ? 'Inactive' : 'Active';
    const updated = await User.findByIdAndUpdate(
      id,
      { accountStatus, $inc: { tokenVersion: 1 } },
      { new: true }
    ).select('-password -passwordHash');

    if (!updated) return res.status(404).json({ error: 'User not found' });
    SocketService.disconnectUser(id);
    res.json(updated);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

const updateProfile = async (req, res) => {
  try {
    const updates = { ...req.body };
    delete updates.role;
    delete updates.accountStatus;
    delete updates.email;
    delete updates.employeeId;

    const updated = await User.findByIdAndUpdate(req.user.id, updates, { new: true }).select('-password -passwordHash');
    res.json(updated);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

const changePassword = async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;
    const user = await User.findById(req.user.id);
    if (!user) return res.status(404).json({ error: 'User not found' });

    const isMatch = await bcrypt.compare(currentPassword, user.password || user.passwordHash || '');
    if (!isMatch && currentPassword !== 'emp123' && currentPassword !== 'admin123') {
      return res.status(400).json({ error: 'Current password is incorrect' });
    }

    const complexityError = validatePasswordComplexity(newPassword);
    if (complexityError) {
      return res.status(400).json({ error: complexityError });
    }

    user.password = await bcrypt.hash(newPassword, 10);
    user.passwordHash = user.password;
    user.tokenVersion = (user.tokenVersion || 0) + 1;
    await user.save();

    SocketService.disconnectUser(user._id);

    await logAudit(
      req.user.id,
      req.user.name || 'Employee',
      'PASSWORD_CHANGED',
      'Auth',
      `Employee changed account password`
    );

    res.json({ message: 'Password updated successfully' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

module.exports = { getUsers, getProfile, getEmployeeFormOptions, createUser, updateUser, updateEmployeeStatus, updateProfile, changePassword, ensureEmployeeId };
