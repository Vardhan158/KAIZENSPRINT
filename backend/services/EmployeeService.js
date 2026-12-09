const User = require('../models/User');
const Task = require('../models/Task');
const { withAssigneeFilter } = require('../utils/taskAssigneeQuery');
const Project = require('../models/Project');
const Bug = require('../models/Bug');
const Setting = require('../models/Setting');
const bcrypt = require('bcryptjs');
const { logAudit } = require('../utils/notifier');
const SocketService = require('../infrastructure/sockets/SocketService');
const { uploadToCloudinary } = require('../infrastructure/storage/cloudinaryService');

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

class EmployeeService {
  static validatePasswordComplexity(password) {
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
  }

  static async createEmployeeId(userId) {
    const base = `EMP-${new Date().getFullYear()}-${String(userId).slice(-6).toUpperCase()}`;
    let employeeId = base;
    let suffix = 1;
    while (await User.exists({ employeeId })) employeeId = `${base}-${suffix++}`;
    return employeeId;
  }

  static async ensureEmployeeId(user) {
    if (!user || String(user.role).toLowerCase() !== 'employee' || user.employeeId) return user;
    user.employeeId = await EmployeeService.createEmployeeId(user._id);
    await user.save();
    return user;
  }

  static async getFormOptions() {
    const settings = await Setting.findOne().lean();
    const standardHoursPerDay = Number(settings?.workingDays?.standardHoursPerDay);
    const departments = (settings?.departments || []).filter(department => String(department.status).toLowerCase() === 'active');
    const designations = (settings?.designations || []).filter(designation => String(designation.status).toLowerCase() === 'active');

    return {
      departments: departments.length ? departments.map(d => d.name) : ['Engineering', 'Product Management', 'UI/UX Design', 'Quality Assurance', 'Human Resources'],
      designations: designations.length ? designations.map(ds => ds.name) : ['Lead Architect', 'Senior Full Stack Dev', 'Product Manager', 'UI/UX Designer', 'QA Engineer'],
      defaultWorkingHours: Number.isFinite(standardHoursPerDay) ? standardHoursPerDay : 8
    };
  }

  static async getUsersAndOptions() {
    const adminEmail = process.env.ADMIN_EMAIL || 'admin@kaizensprint.io';
    // Older MongoDB records may have mixed-case role/status values. Exact
    // `$in` matching caused those employees to disappear from assignment
    // selectors even though they are valid, non-archived employee records.
    const users = await User.find({
      email: { $ne: adminEmail },
      role: /^employee$/i,
      accountStatus: { $not: /^archived$/i },
      status: { $not: /^archived$/i },
      deletedAt: null
    })
      .select('-password -passwordHash')
      .sort({ createdAt: -1 });

    const formOptions = await EmployeeService.getFormOptions();
    const standardHoursPerDay = formOptions.defaultWorkingHours;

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

    return {
      users: enhancedUsers,
      options: formOptions
    };
  }

  static async getEmployeeDirectory(query = {}) {
    const search = String(query.search || '').trim();
    const status = String(query.status || '').trim();
    const adminEmail = (process.env.ADMIN_EMAIL || 'admin@kaizensprint.io').toLowerCase().trim();

    const allUsers = await User.find({
      accountStatus: { $nin: ['Archived', 'ARCHIVED'] },
      status: { $nin: ['ARCHIVED', 'Archived'] },
      deletedAt: null
    })
      .select('employeeId name email role designation mobileNumber workingHoursPerDay accountStatus status avatar createdAt updatedAt')
      .sort({ name: 1 })
      .lean();

    const employeeUsers = allUsers.filter(u => {
      const isSystemAdmin = (u.email || '').toLowerCase().trim() === adminEmail || String(u.role || '').toLowerCase() === 'admin';
      return !isSystemAdmin;
    });

    for (const employee of employeeUsers) {
      if (!employee.employeeId) await EmployeeService.ensureEmployeeId(await User.findById(employee._id));
    }

    let activeCount = 0;
    let inactiveCount = 0;

    employeeUsers.forEach(emp => {
      const st = String(emp.accountStatus || emp.status || 'Active').toLowerCase();
      if (st.includes('inactive')) {
        emp.accountStatus = 'Inactive';
        emp.status = 'INACTIVE';
        inactiveCount++;
      } else {
        emp.accountStatus = 'Active';
        emp.status = 'ACTIVE';
        activeCount++;
      }
    });

    let filteredEmployees = employeeUsers;
    if (search) {
      const searchLower = search.toLowerCase();
      filteredEmployees = filteredEmployees.filter(emp =>
        (emp.employeeId && emp.employeeId.toLowerCase().includes(searchLower)) ||
        (emp.name && emp.name.toLowerCase().includes(searchLower)) ||
        (emp.email && emp.email.toLowerCase().includes(searchLower))
      );
    }
    if (status && status !== 'All') {
      const statusLower = status.toLowerCase();
      filteredEmployees = filteredEmployees.filter(emp =>
        String(emp.accountStatus || emp.status).toLowerCase().includes(statusLower)
      );
    }

    return {
      employees: filteredEmployees,
      summary: {
        total: employeeUsers.length,
        active: activeCount,
        inactive: inactiveCount
      }
    };
  }

  static async getEmployeeWorkload(employeeId) {
    const user = await User.findById(employeeId);
    const settings = await Setting.findOne().lean();
    const standardHoursPerDay = Number(settings?.workingDays?.standardHoursPerDay);
    const tasks = await Task.find(withAssigneeFilter(employeeId, { status: { $ne: 'done' } }));
    const allocatedHours = tasks.reduce((sum, t) => sum + (t.estimatedHours || (t.storyPoints || 3) * 6), 0);

    const configuredCapacity = Number(user?.workloadCapacity);
    const userHoursPerDay = Number(user?.workingHoursPerDay);

    const hoursPerDay = Number.isFinite(userHoursPerDay) && userHoursPerDay > 0
      ? userHoursPerDay
      : (Number.isFinite(standardHoursPerDay) && standardHoursPerDay > 0 ? standardHoursPerDay : null);

    const capacityHours = Number.isFinite(configuredCapacity) && configuredCapacity > 0
      ? configuredCapacity
      : (hoursPerDay !== null ? hoursPerDay * 5 : null);

    const workloadPercentage = (capacityHours === null || capacityHours <= 0) ? null : Math.round((allocatedHours / capacityHours) * 100);

    return {
      employeeId,
      allocatedHours,
      capacityHours,
      workingHoursPerDay: hoursPerDay,
      workloadPercentage,
      activeTasksCount: tasks.length
    };
  }

  static async createUser(body, reqUser, io) {
    const { name, email, password, role } = body;
    const normalizedEmail = String(email || '').trim().toLowerCase();
    const rawPassword = String(password || '').trim();
    const assignedRole = String(role || 'employee').trim().toLowerCase();

    if (!String(name || '').trim() || !normalizedEmail || !rawPassword) {
      throw new Error('Username, email and password are required.');
    }

    if (!emailPattern.test(normalizedEmail)) {
      throw new Error('Enter a valid email address.');
    }

    const complexityError = EmployeeService.validatePasswordComplexity(rawPassword);
    if (complexityError) {
      throw new Error(complexityError);
    }

    const existing = await User.findOne({ email: normalizedEmail });
    if (existing) {
      throw new Error('An account with this email address already exists.');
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
      newUser.employeeId = await EmployeeService.createEmployeeId(newUser._id);
      await newUser.save();
    }

    const safeUser = newUser.toObject();
    delete safeUser.password;
    delete safeUser.passwordHash;

    await logAudit(
      reqUser ? reqUser.id : newUser._id,
      reqUser ? reqUser.name : 'Admin',
      'USER_CREATED',
      'Employees',
      `Created employee account for ${safeUser.name} (${safeUser.email})`
    );

    if (io) {
      io.emit('user_created', safeUser);
    }

    return safeUser;
  }

  static async updateUser(id, body, reqUser, io, file) {
    const updates = { ...body };
    if (updates.email) {
      updates.email = String(updates.email).trim().toLowerCase();
    }
    if (updates.password) {
      const complexityError = EmployeeService.validatePasswordComplexity(updates.password);
      if (complexityError) {
        throw new Error(complexityError);
      }
      updates.password = await bcrypt.hash(updates.password, 10);
      updates.passwordHash = updates.password;
    } else {
      delete updates.password;
      delete updates.passwordHash;
    }

    if (file) {
      try {
        const cloudinaryResult = await uploadToCloudinary(file.path, 'kaizensprint_avatars');
        if (cloudinaryResult) {
          updates.avatar = `${cloudinaryResult}?v=${Date.now()}`;
        }
      } catch (uploadErr) {
        console.error('[Profile Photo Upload Error]', uploadErr.message);
        throw new Error(`Profile photo upload failed: ${uploadErr.message}`);
      }
    }

    const updated = await User.findByIdAndUpdate(id, updates, { new: true }).select('-password -passwordHash');
    if (!updated) throw new Error('User not found');

    await logAudit(
      reqUser ? reqUser.id : id,
      reqUser ? reqUser.name : 'Admin',
      'USER_UPDATED',
      'Employees',
      `Updated profile for employee ${updated.name}`
    );

    if (io) {
      io.emit('user_updated', updated);
      io.emit('employee_updated', updated);
    }
    return updated;
  }

  static async updateEmployeeStatus(id, isInactive) {
    const accountStatus = isInactive ? 'Inactive' : 'Active';
    const updated = await User.findByIdAndUpdate(
      id,
      { accountStatus, $inc: { tokenVersion: 1 } },
      { new: true }
    ).select('-password -passwordHash');

    if (!updated) throw new Error('User not found');
    if (io) io.in(`user_${id}`).disconnectSockets(true);
    return updated;
  }

  static async deleteEmployee(id, reqUser, io) {
    const user = await User.findById(id);
    if (!user || user.deletedAt || ['archived'].includes(String(user.accountStatus || '').toLowerCase()) || String(user.status || '').toLowerCase() === 'archived') throw new Error('Employee not found.');

    const assignedTasksCount = await Task.countDocuments(withAssigneeFilter(id, { status: { $ne: 'done' } }));
    const ledProjectsCount = await Project.countDocuments({ lead: id });
    const assignedBugsCount = await Bug.countDocuments({ assignedTo: id, workflowStatus: { $ne: 'closed' } });

    if (assignedTasksCount > 0 || ledProjectsCount > 0 || assignedBugsCount > 0) {
      const reasons = [];
      if (assignedTasksCount > 0) reasons.push(`${assignedTasksCount} active assigned task(s)`);
      if (ledProjectsCount > 0) reasons.push(`leading ${ledProjectsCount} active project(s)`);
      if (assignedBugsCount > 0) reasons.push(`${assignedBugsCount} unresolved bug(s)`);
      throw new Error(`Cannot delete employee: User has unresolved dependencies (${reasons.join(', ')}). Please reassign or close their tasks/projects/bugs first, or deactivate the account instead.`);
    }

    user.accountStatus = 'Archived';
    user.status = 'ARCHIVED';
    user.deletedAt = new Date();
    user.tokenVersion = (user.tokenVersion || 0) + 1;
    await user.save();

    await logAudit(
      reqUser ? reqUser.id : id,
      reqUser ? reqUser.name : 'Admin',
      'USER_DELETED',
      'Employees',
      `Archived employee record for ${user.name}`
    );

    if (io) {
      io.emit('user_deleted', { _id: id });
      io.emit('employee_deleted', { _id: id });
    }

    SocketService.disconnectUser(id);

    return { message: 'Employee archived successfully', _id: id };
  }
}

module.exports = EmployeeService;
