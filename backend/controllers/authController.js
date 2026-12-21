const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const User = require("../models/User");
const { logAudit } = require("../utils/notifier");

const { getJwtSecret } = require("../config/jwt");

const login = async (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      return res
        .status(400)
        .json({ error: "Email and password are required." });
    }

    const normalizedEmail = String(email).toLowerCase().trim();
    const user = await User.findOne({ email: normalizedEmail });

    if (!user) {
      await logAudit(
        null,
        normalizedEmail,
        "LOGIN_FAILED",
        "Auth",
        "Login failed: account was not found.",
        req.ip,
        { affectedType: "Account", metadata: { email: normalizedEmail } },
      );
      return res.status(400).json({ error: "Invalid email or password." });
    }

    const accountStatus = String(
      user.accountStatus || user.status || "",
    ).toLowerCase();
    if (
      user.deletedAt ||
      accountStatus === "archived" ||
      String(user.status || "").toLowerCase() === "archived"
    ) {
      await logAudit(
        user._id,
        user.name,
        "LOGIN_BLOCKED_ARCHIVED",
        "Security",
        "Login blocked for archived account.",
        req.ip,
        { affectedType: "Employee", affectedId: user._id },
      );
      return res
        .status(403)
        .json({
          error: "Account archived. Please contact your administrator.",
        });
    }
    if (accountStatus.includes("inactive")) {
      await logAudit(
        user._id,
        user.name,
        "LOGIN_BLOCKED_INACTIVE",
        "Security",
        "Login blocked for inactive account.",
        req.ip,
        { affectedType: "Employee", affectedId: user._id },
      );
      return res
        .status(403)
        .json({
          error: "Account deactivated. Please contact your administrator.",
        });
    }

    const isPassMatch = await bcrypt.compare(
      password,
      user.password || user.passwordHash || "",
    );
    if (!isPassMatch) {
      await logAudit(
        user._id,
        user.name,
        "LOGIN_FAILED",
        "Auth",
        "Login failed: invalid credentials.",
        req.ip,
        { affectedType: "Employee", affectedId: user._id },
      );
      return res.status(400).json({ error: "Invalid email or password." });
    }

    const role = String(user.role || "employee").toLowerCase();
    user.lastLoginAt = new Date();
    await user.save();
    await logAudit(
      user._id,
      user.name,
      "LOGIN_SUCCEEDED",
      "Auth",
      "User signed in successfully.",
      req.ip,
      {
        affectedType: "Employee",
        affectedId: user._id,
        newValue: { lastLoginAt: user.lastLoginAt },
      },
    );

    const token = jwt.sign(
      { id: user._id, email: user.email, role, name: user.name },
      getJwtSecret(),
      { expiresIn: "7d" },
    );

    res.json({
      token,
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        role,
        designation: user.designation,
        avatar: user.avatar,
      },
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

module.exports = { login };
