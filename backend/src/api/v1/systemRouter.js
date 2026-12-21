const express = require("express");
const router = express.Router();
const Setting = require("../../../models/Setting");
const User = require("../../../models/User");
const { authenticateToken } = require("../../../middleware/auth");

const requireAdmin = (req, res, next) => {
  if (String(req.user?.role).toLowerCase() !== "admin") {
    return res.status(403).json({ error: "Admin access required." });
  }
  next();
};

// Department and designation management (Admin only)
router.get("/departments", authenticateToken, async (req, res) => {
  try {
    const settings = await Setting.findOne();
    res.json(settings?.departments || []);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post(
  "/departments",
  authenticateToken,
  requireAdmin,
  async (req, res) => {
    try {
      const { name, code } = req.body;
      if (!name || !code)
        return res
          .status(400)
          .json({ error: "Department name and code are required." });
      let settings = await Setting.findOne();
      if (!settings) settings = await Setting.create({});
      if (!settings.departments) settings.departments = [];

      const normalizedName = String(name).trim().toLowerCase();
      const normalizedCode = String(code).trim().toLowerCase();
      if (
        settings.departments.some(
          (d) =>
            String(d.name).trim().toLowerCase() === normalizedName ||
            String(d.code).trim().toLowerCase() === normalizedCode,
        )
      ) {
        return res
          .status(400)
          .json({
            error: "A department with this name or code already exists.",
          });
      }

      settings.departments.push(req.body);
      await settings.save();
      res.json(settings.departments);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  },
);

router.put(
  "/departments",
  authenticateToken,
  requireAdmin,
  async (req, res) => {
    try {
      const newDepts = req.body.departments;
      if (!Array.isArray(newDepts))
        return res.status(400).json({ error: "Invalid departments array." });
      for (const d of newDepts) {
        if (!d.name || !d.code)
          return res
            .status(400)
            .json({ error: "Department name and code are required." });
      }
      let settings = await Setting.findOne();
      if (!settings) settings = await Setting.create({ departments: [] });

      const oldDepts = settings.departments || [];
      for (const oldDept of oldDepts) {
        const stillExists = newDepts.some(
          (d) => String(d.id || d.code) === String(oldDept.id || oldDept.code),
        );
        const becameInactive = newDepts.find(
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

      settings.departments = newDepts;
      await settings.save();
      res.json({ departments: settings.departments });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  },
);

router.get("/designations", authenticateToken, async (req, res) => {
  try {
    const settings = await Setting.findOne();
    res.json(settings?.designations || []);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post(
  "/designations",
  authenticateToken,
  requireAdmin,
  async (req, res) => {
    try {
      const { name, department } = req.body;
      if (!name || !department)
        return res
          .status(400)
          .json({ error: "Designation name and department are required." });
      let settings = await Setting.findOne();
      if (!settings) settings = await Setting.create({});
      if (!settings.designations) settings.designations = [];
      settings.designations.push(req.body);
      await settings.save();
      res.json(settings.designations);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  },
);

module.exports = router;
