const Setting = require("../models/Setting");
const User = require("../models/User");
const { logAudit } = require("../utils/notifier");

// Helper to get or create settings singleton
const getOrCreateSettings = async () => {
  let settings = await Setting.findOne();
  if (!settings) {
    settings = await Setting.create({
      orgProfile: {
        name: "",
        logoUrl: "",
        timezone: "UTC-05:00 (Eastern Time)",
        currency: "USD ($)",
        address: "",
        contactEmail: "",
      },
      departments: [
        {
          id: "DEP-1",
          name: "Engineering",
          code: "ENG",
          headName: "KGS",
          status: "Active",
        },
        {
          id: "DEP-2",
          name: "Product Management",
          code: "PROD",
          headName: "Alex Rivera",
          status: "Active",
        },
        {
          id: "DEP-3",
          name: "UI/UX Design",
          code: "DES",
          headName: "Elena Rostova",
          status: "Active",
        },
        {
          id: "DEP-4",
          name: "Quality Assurance",
          code: "QA",
          headName: "Marcus Chen",
          status: "Active",
        },
        {
          id: "DEP-5",
          name: "Human Resources",
          code: "HR",
          headName: "Sarah Jenkins",
          status: "Active",
        },
      ],
      designations: [
        {
          id: "DESG-1",
          name: "Lead Architect",
          department: "Engineering",
          level: "L4 - Executive",
          status: "Active",
        },
        {
          id: "DESG-2",
          name: "Senior Full Stack Dev",
          department: "Engineering",
          level: "L3 - Senior",
          status: "Active",
        },
        {
          id: "DESG-3",
          name: "Product Manager",
          department: "Product Management",
          level: "L3 - Senior",
          status: "Active",
        },
        {
          id: "DESG-4",
          name: "UI/UX Designer",
          department: "UI/UX Design",
          level: "L2 - Mid Level",
          status: "Active",
        },
        {
          id: "DESG-5",
          name: "QA Engineer",
          department: "Quality Assurance",
          level: "L2 - Mid Level",
          status: "Active",
        },
      ],
      sprintDefaults: {
        defaultDurationWeeks: 2,
        estimationScale: "Fibonacci (1,2,3,5,8,13)",
        autoAssignReviewers: true,
        requireApproval: true,
      },
      issuePriorities: [
        {
          priority: "Low",
          colorHex: "#3b82f6",
          responseSlaHours: 12,
          resolutionSlaHours: 72,
        },
        {
          priority: "Medium",
          colorHex: "#10b981",
          responseSlaHours: 8,
          resolutionSlaHours: 48,
        },
        {
          priority: "High",
          colorHex: "#f59e0b",
          responseSlaHours: 4,
          resolutionSlaHours: 24,
        },
        {
          priority: "Urgent",
          colorHex: "#ef4444",
          responseSlaHours: 2,
          resolutionSlaHours: 12,
        },
        {
          priority: "Blocker",
          colorHex: "#8b5cf6",
          responseSlaHours: 1,
          resolutionSlaHours: 6,
        },
      ],
      notificationPreferences: {
        account_created: { inApp: true, email: true },
        project_assigned: { inApp: true, email: true },
        task_assigned: { inApp: true, email: true },
        sprint_started: { inApp: true, email: false },
        review_submitted: { inApp: true, email: true },
        task_approved: { inApp: true, email: true },
        changes_requested: { inApp: true, email: true },
        task_overdue: { inApp: true, email: true },
        bug_reported: { inApp: true, email: true },
        blocker_reported: { inApp: true, email: true },
        mention: { inApp: true, email: true },
        sprint_completed: { inApp: true, email: false },
      },
      accountSecurity: {
        minPasswordLength: 8,
        requireSpecialChar: true,
        requireNumber: true,
        twoFactorEnforced: false,
        sessionTimeoutMinutes: 60,
      },
    });
  } else {
    // Sanitize legacy sample organization values.
    let modified = false;
    if (settings.orgProfile) {
      if (settings.orgProfile.name === "KaizenSprint Global Inc.") {
        settings.orgProfile.name = "";
        modified = true;
      }
      if (
        settings.orgProfile.logoUrl &&
        settings.orgProfile.logoUrl.includes("unsplash.com")
      ) {
        settings.orgProfile.logoUrl = "";
        modified = true;
      }
      if (
        settings.orgProfile.address ===
        "100 Innovation Way, Tech District, CA 94105"
      ) {
        settings.orgProfile.address = "";
        modified = true;
      }
      if (settings.orgProfile.contactEmail === "admin@kaizensprint.io") {
        settings.orgProfile.contactEmail = "";
        modified = true;
      }
    }
    if (modified) {
      await settings.save();
      console.log(
        "[Settings Migration] Cleaned up legacy sample organization values from MongoDB.",
      );
    }
  }
  return settings;
};

const getSettings = async (req, res) => {
  try {
    const settings = await getOrCreateSettings();
    res.json(settings);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

const updateSettingsSection = async (req, res) => {
  try {
    if (req.user.role !== "admin") {
      return res
        .status(403)
        .json({ error: "Admin access required to update settings" });
    }
    const { section } = req.params;
    if (
      !["orgProfile", "workingDays", "accountSecurity", "departments"].includes(
        section,
      )
    ) {
      return res.status(404).json({ error: "Settings section not found." });
    }
    const settings = await getOrCreateSettings();
    const sectionBefore = settings.get(section) ?? null;
    const previousSectionValue =
      sectionBefore && typeof sectionBefore.toObject === "function"
        ? JSON.parse(JSON.stringify(sectionBefore.toObject()))
        : JSON.parse(JSON.stringify(sectionBefore));
    let expectedWorkingDays;
    let expectedStandardHours;
    let expectedOvertimeThreshold;
    let expectedCoreHoursStart;
    let expectedCoreHoursEnd;

    if (section === "departments") {
      const depts = req.body.departments ?? req.body;
      if (!Array.isArray(depts))
        return res.status(400).json({ error: "Invalid departments array." });
      for (const d of depts) {
        if (!d.name || !d.code)
          return res
            .status(400)
            .json({ error: "Department name and code are required." });
      }

      const oldDepts = settings.departments || [];
      for (const oldDept of oldDepts) {
        const stillExists = depts.some(
          (d) => String(d.id || d.code) === String(oldDept.id || oldDept.code),
        );
        const becameInactive = depts.find(
          (d) =>
            String(d.id || d.code) === String(oldDept.id || oldDept.code) &&
            String(d.status).toLowerCase() === "inactive",
        );
        if (!stillExists || becameInactive) {
          const hasEmployees = await User.exists({
            department: oldDept.name,
            deletedAt: null,
          });
          if (hasEmployees) {
            return res
              .status(409)
              .json({
                error: `Cannot delete or deactivate department "${oldDept.name}" while active employees are assigned to it.`,
              });
          }
        }
      }

      settings.departments = depts;
      settings.markModified("departments");
    } else if (section === "workingDays") {
      const workingDays = req.body.workingDays ?? req.body;
      const workDays = Array.isArray(workingDays?.workDays)
        ? [...new Set(workingDays.workDays)]
        : null;
      const standardHoursPerDay = Number(workingDays?.standardHoursPerDay);
      const overtimeThresholdHours = Number(
        workingDays?.overtimeThresholdHours,
      );
      const coreHoursStart = String(workingDays?.coreHoursStart || "").trim();
      const coreHoursEnd = String(workingDays?.coreHoursEnd || "").trim();
      expectedWorkingDays = workDays;
      expectedStandardHours = standardHoursPerDay;
      expectedOvertimeThreshold = overtimeThresholdHours;
      expectedCoreHoursStart = coreHoursStart;
      expectedCoreHoursEnd = coreHoursEnd;
      const supportedDays = [
        "Monday",
        "Tuesday",
        "Wednesday",
        "Thursday",
        "Friday",
        "Saturday",
        "Sunday",
      ];

      if (
        !workDays ||
        workDays.length === 0 ||
        workDays.some((day) => !supportedDays.includes(day))
      ) {
        return res
          .status(400)
          .json({ error: "Select at least one valid working day." });
      }
      if (
        !Number.isFinite(standardHoursPerDay) ||
        standardHoursPerDay < 4 ||
        standardHoursPerDay > 12
      ) {
        return res
          .status(400)
          .json({
            error: "Standard hours per day must be between 4 and 12 hours.",
          });
      }
      if (
        !Number.isFinite(overtimeThresholdHours) ||
        overtimeThresholdHours < 35 ||
        overtimeThresholdHours > 60
      ) {
        return res
          .status(400)
          .json({
            error:
              "Overtime threshold must be between 35 and 60 hours per week.",
          });
      }
      if (!coreHoursStart || !coreHoursEnd) {
        return res
          .status(400)
          .json({ error: "Core hours start and end are required." });
      }

      settings.workingDays = {
        ...(settings.workingDays || {}),
        workDays,
        standardHoursPerDay,
        overtimeThresholdHours,
        coreHoursStart,
        coreHoursEnd,
      };
      settings.markModified("workingDays");
    } else if (section === "accountSecurity") {
      const sec = req.body.accountSecurity ?? req.body;
      const minutes =
        sec.sessionTimeoutMinutes !== undefined
          ? Number(sec.sessionTimeoutMinutes)
          : sec.sessionTimeoutHours !== undefined
            ? Number(sec.sessionTimeoutHours) * 60
            : undefined;

      if (minutes !== undefined) {
        if (!Number.isFinite(minutes) || minutes < 5 || minutes > 10080) {
          return res
            .status(400)
            .json({
              error:
                "Session timeout must be between 5 and 10080 minutes (7 days).",
            });
        }
        settings.accountSecurity = {
          ...(settings.accountSecurity || {}),
          ...sec,
          sessionTimeoutMinutes: minutes,
          sessionTimeoutHours: Number((minutes / 60).toFixed(2)),
        };
      } else {
        settings.accountSecurity = {
          ...(settings.accountSecurity || {}),
          ...req.body,
        };
      }
      settings.markModified("accountSecurity");
    } else if (req.body[section] !== undefined) {
      settings[section] = req.body[section];
    } else {
      settings[section] = { ...settings[section], ...req.body };
    }
    settings.updatedAt = new Date();
    await settings.save();

    const persistedSettings = await Setting.findById(settings._id).lean();
    if (section === "departments") {
      const depts = req.body.departments ?? req.body;
      if (!Array.isArray(depts))
        return res.status(400).json({ error: "Invalid departments array." });
      for (const d of depts) {
        if (!d.name || !d.code)
          return res
            .status(400)
            .json({ error: "Department name and code are required." });
      }

      const oldDepts = settings.departments || [];
      for (const oldDept of oldDepts) {
        const stillExists = depts.some(
          (d) => String(d.id || d.code) === String(oldDept.id || oldDept.code),
        );
        const becameInactive = depts.find(
          (d) =>
            String(d.id || d.code) === String(oldDept.id || oldDept.code) &&
            String(d.status).toLowerCase() === "inactive",
        );
        if (!stillExists || becameInactive) {
          const hasEmployees = await User.exists({
            department: oldDept.name,
            deletedAt: null,
          });
          if (hasEmployees) {
            return res
              .status(409)
              .json({
                error: `Cannot delete or deactivate department "${oldDept.name}" while active employees are assigned to it.`,
              });
          }
        }
      }

      settings.departments = depts;
      settings.markModified("departments");
    } else if (section === "workingDays") {
      const saved = persistedSettings?.workingDays;
      const confirmed =
        Array.isArray(saved?.workDays) &&
        JSON.stringify(saved.workDays) ===
          JSON.stringify(expectedWorkingDays) &&
        Number(saved.standardHoursPerDay) === expectedStandardHours &&
        Number(saved.overtimeThresholdHours) === expectedOvertimeThreshold &&
        saved.coreHoursStart === expectedCoreHoursStart &&
        saved.coreHoursEnd === expectedCoreHoursEnd;
      if (!confirmed)
        return res
          .status(500)
          .json({ error: "Working hours were not confirmed in MongoDB." });
    }

    await logAudit(
      req.user.id,
      req.user.name || "Admin",
      `SETTINGS_UPDATED_${section.toUpperCase()}`,
      "Settings",
      `Updated configuration for section: ${section}`,
      {
        affectedType: "Setting",
        affectedId: settings._id,
        previousValue: previousSectionValue,
        newValue: persistedSettings?.[section] ?? null,
      },
    );

    if (req.io) {
      req.io.emit("settings_updated", { section, settings: persistedSettings });
    }

    res.json(persistedSettings);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

const getActiveSessions = async (req, res) => {
  try {
    if (String(req.user?.role || "").toLowerCase() !== "admin")
      return res.status(403).json({ error: "Admin access required." });
    const users = await User.find({ accountStatus: "Active" }).select(
      "name email role designation avatar employeeId",
    );
    const sessions = users.map((u, i) => ({
      id: `SESS-${u._id}`,
      userId: u._id,
      userName: u.name,
      userEmail: u.email,
      role: u.role,
      device: i % 2 === 0 ? "Chrome on Windows 11" : "Safari on macOS Sequoia",
      ipAddress: `192.168.1.${10 + i}`,
      loginTime: new Date(
        Date.now() - (i * 3600000 + 1200000),
      ).toLocaleString(),
      status: "Active",
    }));
    res.json(sessions);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

module.exports = { getSettings, updateSettingsSection, getActiveSessions };
