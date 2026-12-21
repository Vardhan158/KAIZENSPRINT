const crypto = require("node:crypto");
const mailer = require("../infrastructure/email/smtpMailer");
const { isPendingInvitation } = require("../utils/accountStatus");
const User = require("../models/User");
const Task = require("../models/Task");
const { getTaskAssigneeIds } = require("../utils/taskAssigneeQuery");
const Project = require("../models/Project");
const Bug = require("../models/Bug");
const Setting = require("../models/Setting");
const bcrypt = require("bcryptjs");
const { logAudit } = require("../utils/notifier");
const SocketService = require("../infrastructure/sockets/SocketService");
const {
  uploadToCloudinary,
} = require("../infrastructure/storage/cloudinaryService");
const {
  getLeafWorkItems,
  sumEstimatedHours,
} = require("../utils/workItemEffort");

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

class EmployeeService {
  static async validatePasswordComplexity(password) {
    try {
      const settings = await Setting.findOne().lean();
      const sec = settings?.accountSecurity || {};
      const minLen = Number(sec.minPasswordLength || 10);
      const reqNum = sec.requireNumber !== false;
      const reqSpecial = sec.requireSpecialChar !== false;

      if (!password || password.length < minLen) {
        return `Password must be at least ${minLen} characters long.`;
      }
      if (!/[A-Z]/.test(password)) {
        return "Password must contain at least one uppercase letter.";
      }
      if (!/[a-z]/.test(password)) {
        return "Password must contain at least one lowercase letter.";
      }
      if (reqNum && !/[0-9]/.test(password)) {
        return "Password must contain at least one number.";
      }
      if (reqSpecial && !/[^A-Za-z0-9]/.test(password)) {
        return "Password must contain at least one special character.";
      }
      return null;
    } catch {
      if (!password || password.length < 10)
        return "Password must be at least 10 characters long.";
      return null;
    }
  }

  static async createEmployeeId(userId) {
    const base = `EMP-${new Date().getFullYear()}-${String(userId).slice(-6).toUpperCase()}`;
    let employeeId = base;
    let suffix = 1;
    while (await User.exists({ employeeId }))
      employeeId = `${base}-${suffix++}`;
    return employeeId;
  }

  static async ensureEmployeeId(user) {
    if (
      !user ||
      String(user.role).toLowerCase() !== "employee" ||
      user.employeeId
    )
      return user;
    user.employeeId = await EmployeeService.createEmployeeId(user._id);
    await user.save();
    return user;
  }

  static async getUsersAndOptions(actor) {
    const isAdmin = String(actor?.role || "").toLowerCase() === "admin";
    if (!isAdmin) {
      const projects = await Project.find({
        $or: [{ lead: actor?.id }, { members: actor?.id }],
      })
        .select("lead members")
        .lean();
      const memberIds = [
        ...new Set(
          [
            String(actor?.id || ""),
            ...projects.flatMap((project) =>
              [project.lead, ...(project.members || [])]
                .filter(Boolean)
                .map(String),
            ),
          ].filter(Boolean),
        ),
      ];
      return User.find({ _id: { $in: memberIds }, deletedAt: null })
        .select(
          "name role designation department employeeId avatar accountStatus",
        )
        .lean();
    }
    const users = await User.find({ deletedAt: null })
      .select("-password -passwordHash")
      .lean();
    return users;
  }

  static async getFormOptions({ directory = false } = {}) {
    const settings = await Setting.findOne().lean();
    const standardHoursPerDay = Number(
      settings?.workingDays?.standardHoursPerDay,
    );
    const departments = (settings?.departments || []).filter(
      (department) => String(department.status).toLowerCase() === "active",
    );
    const designations = (settings?.designations || []).filter(
      (designation) => String(designation.status).toLowerCase() === "active",
    );

    if (directory) {
      const reportingManagers = await User.find({
        deletedAt: null,
        accountStatus: "Active",
        status: "ACTIVE",
      })
        .select("name designation role employeeId avatar")
        .lean();
      return { departments, designations, reportingManagers };
    }
    return { departments, designations };
  }

  static async getEmployeeDirectory(query) {
    return EmployeeService.getDirectory(query);
  }

  static async getDirectory({
    role,
    status,
    department,
    page = 1,
    limit = 10,
    search,
    currentUserRole,
    currentUserId,
  }) {
    const query = { deletedAt: null };
    if (String(currentUserRole || "").toLowerCase() !== "admin") {
      query.accountStatus = "Active";
      query.status = "ACTIVE";
    }
    if (role && role !== "All") {
      query.role = role.toLowerCase();
    }
    if (status && status !== "All") {
      query.accountStatus = status;
    }
    if (department && department !== "All") query.department = department;
    if (search && search.trim()) {
      const regex = new RegExp(search.trim(), "i");
      query.$or = [
        { name: regex },
        { email: regex },
        { employeeId: regex },
        { designation: regex },
        { department: regex },
      ];
    }

    const skip = (Math.max(1, page) - 1) * Math.max(1, limit);
    const [rawEmployees, total] = await Promise.all([
      User.find(query)
        .sort({ name: 1 })
        .skip(skip)
        .limit(Number(limit))
        .select("-password -passwordHash")
        .lean(),
      User.countDocuments(query),
    ]);

    const employees = await Promise.all(
      rawEmployees.map(async (emp) => {
        const userDoc = await User.findById(emp._id);
        await EmployeeService.ensureEmployeeId(userDoc);
        return User.findById(emp._id).select("-password -passwordHash").lean();
      }),
    );

    const [allTotal, activeCount, inactiveCount, pendingCount] =
      await Promise.all([
        User.countDocuments({ deletedAt: null }),
        User.countDocuments({ deletedAt: null, accountStatus: "Active" }),
        User.countDocuments({ deletedAt: null, accountStatus: "Inactive" }),
        User.countDocuments({
          deletedAt: null,
          accountStatus: "Pending Invitation",
        }),
      ]);

    return {
      employees,
      pagination: {
        total,
        page: Number(page),
        pages: Math.ceil(total / limit) || 1,
        limit: Number(limit),
      },
      summary: {
        total: allTotal,
        active: activeCount,
        inactive: inactiveCount,
        pendingInvitation: pendingCount,
      },
    };
  }

  static async createUser(body, actor, file) {
    const { name, email, password, role } = body;
    const normalizedEmail = String(email || "")
      .trim()
      .toLowerCase();
    const rawPassword = String(password || "").trim();
    const assignedRole = String(role || "employee")
      .trim()
      .toLowerCase();

    const invite = assignedRole === "employee" && password === undefined;
    if (
      !String(name || "").trim() ||
      !normalizedEmail ||
      (!invite && !rawPassword)
    ) {
      throw new Error("Username, email and password are required.");
    }

    if (!emailPattern.test(normalizedEmail)) {
      throw new Error("Enter a valid email address.");
    }

    const complexityError =
      !invite &&
      (await EmployeeService.validatePasswordComplexity(rawPassword));
    if (complexityError) {
      throw new Error(complexityError);
    }

    const existing = await User.findOne({ email: normalizedEmail });
    if (existing) {
      throw new Error("An account with this email address already exists.");
    }

    const activationToken = invite
      ? crypto.randomBytes(32).toString("hex")
      : null;
    const invitationSentAt = invite ? new Date() : null;
    const hashedPassword = await bcrypt.hash(
      invite ? crypto.randomBytes(32).toString("hex") : rawPassword,
      10,
    );

    let avatar = "";
    if (file) {
      try {
        const cloudinaryResult = await uploadToCloudinary(
          file.path,
          "kaizensprint_avatars",
        );
        if (cloudinaryResult) avatar = `${cloudinaryResult}?v=${Date.now()}`;
      } catch (uploadErr) {
        console.warn("[Cloudinary Warning] Falling back to default avatar due to upload error:", uploadErr.message);
        avatar = "https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150";
      }
    }
    const organizationSettings = await Setting.findOne()
      .select("workingDays.standardHoursPerDay")
      .lean();
    const configuredDailyHours = Number(
      organizationSettings?.workingDays?.standardHoursPerDay,
    );
    const requestedDailyHours = Number(body.workingHoursPerDay);
    const newUser = await User.create({
      name: String(name).trim(),
      email: normalizedEmail,
      password: hashedPassword,
      passwordHash: hashedPassword,
      role: assignedRole,
      designation: body.designation,
      avatar,
      department: body.department,
      joiningDate: body.joiningDate || undefined,
      skills: Array.isArray(body.skills)
        ? body.skills
        : String(body.skills || "")
            .split(",")
            .map((skill) => skill.trim())
            .filter(Boolean),
      mobileNumber: body.mobileNumber,
      reportingManager: body.reportingManager || null,
      workingHoursPerDay:
        Number.isFinite(requestedDailyHours) && requestedDailyHours > 0
          ? requestedDailyHours
          : Number.isFinite(configuredDailyHours) && configuredDailyHours > 0
            ? configuredDailyHours
            : null,
      workloadCapacity:
        body.workloadCapacity !== undefined && body.workloadCapacity !== ""
          ? Number(body.workloadCapacity)
          : null,
      availabilityPercentage:
        body.availabilityPercentage !== undefined
          ? Number(body.availabilityPercentage)
          : 100,
      accountStatus: invite ? "Pending Invitation" : "Active",
      status: invite ? "PENDING_INVITATION" : "ACTIVE",
      activationTokenHash: activationToken
        ? crypto.createHash("sha256").update(activationToken).digest("hex")
        : null,
      activationTokenExpiresAt: activationToken
        ? new Date(Date.now() + 48 * 60 * 60 * 1000)
        : null,
      invitationSentAt,
    });

    await EmployeeService.ensureEmployeeId(newUser);
    const populated = await User.findById(newUser._id)
      .select("-password -passwordHash")
      .lean();

    if (invite && activationToken) {
      mailer
        .sendEmployeeInvitation({
          email: normalizedEmail,
          name: String(name).trim(),
          token: activationToken,
        })
        .catch(() => {});
    }

    await logAudit(
      actor.id,
      actor.name || "Admin",
      "EMPLOYEE_CREATED",
      "Employees",
      `Created new employee: ${populated.name} (${populated.email})`,
      {
        affectedType: "Employee",
        affectedId: populated._id,
        newValue: {
          employeeId: populated.employeeId,
          name: populated.name,
          email: populated.email,
          role: populated.role,
          department: populated.department,
          accountStatus: populated.accountStatus,
        },
      },
    );
    return populated;
  }

  static async updateEmployee(id, updates, actor) {
    const targetUser = await User.findById(id);
    if (!targetUser) throw new Error("Employee not found.");

    const actorId = actor?.id || actor?._id;
    const isSelf = actorId && String(targetUser._id) === String(actorId);
    const isTargetAdmin =
      String(targetUser.role || "").toLowerCase() === "admin";
    const newRole = updates.role
      ? String(updates.role).toLowerCase()
      : String(targetUser.role).toLowerCase();
    const newStatus = updates.accountStatus
      ? String(updates.accountStatus)
      : String(targetUser.accountStatus);

    if (isSelf && (newRole !== "admin" || newStatus !== "Active")) {
      throw new Error(
        "Administrators cannot change their own role or deactivate/archive their own account.",
      );
    }

    if (isTargetAdmin && (newRole !== "admin" || newStatus !== "Active")) {
      const activeAdminsCount = await User.countDocuments({
        role: /^admin$/i,
        accountStatus: "Active",
        deletedAt: null,
        _id: { $ne: id },
      });
      if (activeAdminsCount < 1) {
        throw new Error(
          "Cannot remove or demote the last active administrator.",
        );
      }
    }

    if (updates.email) {
      updates.email = String(updates.email).trim().toLowerCase();
      const duplicate = await User.findOne({
        email: updates.email,
        _id: { $ne: id },
      });
      if (duplicate)
        throw new Error("An account with this email address already exists.");
    }
    if (updates.skills !== undefined && !Array.isArray(updates.skills)) {
      updates.skills = String(updates.skills)
        .split(",")
        .map((skill) => skill.trim())
        .filter(Boolean);
    }
    if (!updates.reportingManager || updates.reportingManager === "" || updates.reportingManager === "null" || updates.reportingManager === "undefined" || !mongoose.Types.ObjectId.isValid(updates.reportingManager)) {
      updates.reportingManager = null;
    }
    if (updates.workingHoursPerDay === "" || updates.workingHoursPerDay === "null" || updates.workingHoursPerDay === undefined) {
      delete updates.workingHoursPerDay;
    } else {
      const hrs = Number(updates.workingHoursPerDay);
      if (!Number.isNaN(hrs)) updates.workingHoursPerDay = hrs;
      else delete updates.workingHoursPerDay;
    }
    if (
      updates.joiningDate &&
      Number.isNaN(new Date(updates.joiningDate).getTime())
    ) {
      throw new Error("Enter a valid joining date.");
    }
    if (updates.accountStatus) {
      updates.status =
        updates.accountStatus === "Active"
          ? "ACTIVE"
          : updates.accountStatus === "Inactive"
            ? "INACTIVE"
            : "PENDING_INVITATION";
    }
    if (updates.password) {
      const complexityError = await EmployeeService.validatePasswordComplexity(
        updates.password,
      );
      if (complexityError) {
        throw new Error(complexityError);
      }
      updates.password = await bcrypt.hash(updates.password, 10);
      updates.passwordHash = updates.password;
    } else {
      delete updates.password;
      delete updates.passwordHash;
    }

    const previousValue = Object.fromEntries(
      Object.keys(updates)
        .filter((key) => !["password", "passwordHash"].includes(key))
        .map((key) => [key, targetUser[key]]),
    );
    const updated = await User.findByIdAndUpdate(id, updates, { new: true })
      .select("-password -passwordHash")
      .lean();
    if (!updated) throw new Error("Employee not found.");
    await EmployeeService.ensureEmployeeId(await User.findById(id));
    const newValue = Object.fromEntries(
      Object.keys(previousValue).map((key) => [key, updated[key]]),
    );
    await logAudit(
      actor?.id,
      actor?.name || "Admin",
      "EMPLOYEE_UPDATED",
      "Employees",
      `Updated employee details: ${updated.name}`,
      {
        affectedType: "Employee",
        affectedId: updated._id,
        previousValue,
        newValue,
      },
    );
    if (
      previousValue.role !== undefined &&
      String(previousValue.role).toLowerCase() !==
        String(updated.role).toLowerCase()
    )
      await logAudit(
        actor?.id,
        actor?.name || "Admin",
        "EMPLOYEE_ROLE_CHANGED",
        "Employees",
        `Changed role for ${updated.name}.`,
        {
          affectedType: "Employee",
          affectedId: updated._id,
          previousValue: { role: previousValue.role },
          newValue: { role: updated.role },
        },
      );
    return updated;
  }

  static async updateUser(id, updates, actor, io, file) {
    if (file) {
      try {
        const cloudinaryResult = await uploadToCloudinary(
          file.path,
          "kaizensprint_avatars",
        );
        if (cloudinaryResult) {
          updates.avatar = cloudinaryResult.startsWith("data:")
            ? cloudinaryResult
            : `${cloudinaryResult}?v=${Date.now()}`;
        }
      } catch (uploadErr) {
        throw new Error(`Profile photo upload failed: ${uploadErr.message}`);
      }
    }
    const updated = await EmployeeService.updateEmployee(
      id,
      updates,
      actor || { id: id, name: "Admin" },
    );
    if (io) {
      io.emit("user_updated", updated);
      io.emit("employee_updated", updated);
    }
    return updated;
  }

  static async updateEmployeeStatus(id, isInactive, actor, io) {
    const targetUser = await User.findById(id);
    if (!targetUser) throw new Error("Employee not found.");
    const actorId = actor?.id || actor?._id;
    const isSelf = actorId && String(targetUser._id) === String(actorId);
    const isTargetAdmin =
      String(targetUser.role || "").toLowerCase() === "admin";

    if (isSelf && isInactive) {
      throw new Error("Administrators cannot deactivate their own account.");
    }
    if (isTargetAdmin && isInactive) {
      const activeAdminsCount = await User.countDocuments({
        role: /^admin$/i,
        accountStatus: "Active",
        deletedAt: null,
        _id: { $ne: id },
      });
      if (activeAdminsCount < 1) {
        throw new Error("Cannot deactivate the last active administrator.");
      }
    }

    const status = isInactive ? "Inactive" : "Active";
    const updated = await User.findByIdAndUpdate(
      id,
      { accountStatus: status, status: isInactive ? "INACTIVE" : "ACTIVE" },
      { new: true },
    )
      .select("-password -passwordHash")
      .lean();
    if (!updated) throw new Error("Employee not found.");
    if (io) {
      io.emit("user_updated", updated);
      io.emit("employee_updated", updated);
    }
    return updated;
  }

  static async getEmployeeWorkload(id) {
    const user = await User.findById(id).lean();
    if (!user) throw new Error("Employee not found.");
    const allTasks = await Task.find().lean();
    const tasks = allTasks.filter((task) =>
      getTaskAssigneeIds(task).includes(String(id)),
    );
    const completedTasks = tasks.filter((t) => t.status === "done");
    const workingHoursPerDay = Number(user.workingHoursPerDay) || null;
    const capacityHours = Number(user.workloadCapacity) || null;
    const assignedLeafTasks = getLeafWorkItems(allTasks).filter((task) =>
      getTaskAssigneeIds(task).includes(String(id)),
    );
    const assignedHours = sumEstimatedHours(assignedLeafTasks);
    const workloadPercentage =
      capacityHours > 0
        ? Math.min(150, Math.round((assignedHours / capacityHours) * 100))
        : null;
    return {
      workingHoursPerDay,
      capacityHours,
      assignedHours,
      workloadPercentage,
      totalTasks: tasks.length,
      completedTasks: completedTasks.length,
    };
  }

  static async deleteEmployee(id, actor) {
    const user = await User.findById(id);
    if (!user) throw new Error("Employee not found.");
    const actorId = actor?.id || actor?._id;
    const isSelf = actorId && String(user._id) === String(actorId);
    const isTargetAdmin = String(user.role || "").toLowerCase() === "admin";

    if (isSelf) {
      throw new Error(
        "Administrators cannot archive or delete their own account.",
      );
    }
    if (isTargetAdmin) {
      const activeAdminsCount = await User.countDocuments({
        role: /^admin$/i,
        accountStatus: "Active",
        deletedAt: null,
        _id: { $ne: id },
      });
      if (activeAdminsCount < 1) {
        throw new Error(
          "Cannot archive or delete the last active administrator.",
        );
      }
    }

    user.deletedAt = new Date();
    user.accountStatus = "Archived";
    user.status = "ARCHIVED";
    user.tokenVersion = (user.tokenVersion || 0) + 1;
    await user.save();
    await logAudit(
      actor?.id,
      actor?.name || "Admin",
      "EMPLOYEE_ARCHIVED",
      "Employees",
      `Archived employee account: ${user.name}`,
      {
        affectedType: "Employee",
        affectedId: user._id,
        previousValue: { accountStatus: "Active", status: "ACTIVE" },
        newValue: { accountStatus: user.accountStatus, status: user.status },
      },
    );
    return { success: true };
  }
}

module.exports = EmployeeService;
