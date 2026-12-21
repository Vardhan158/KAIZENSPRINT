const { verifyGoogleIdentity } = require("../../../services/googleIdentity");
const { isPendingInvitation } = require("../../../utils/accountStatus");
const express = require("express");
const router = express.Router();
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const crypto = require("crypto");

const User = require("../../database/models/User");
const AccountToken = require("../../database/models/AccountToken");
const RefreshToken = require("../../database/models/RefreshToken");
const Setting = require("../../../models/Setting");
const { authenticateToken } = require("../../../middleware/auth");
const {
  sendPasswordResetEmail,
} = require("../../../infrastructure/email/smtpMailer");

const { getJwtSecret } = require("../../../config/jwt");

// Helper for hashing tokens (SHA-256 for hashed token storage)
const hashToken = (token) => {
  return crypto.createHash("sha256").update(token).digest("hex");
};

// Password Complexity Validation (configured password complexity requirement)
const validatePasswordComplexity = (password) => {
  if (!password || password.length < 8) {
    return "Password must be at least 8 characters long.";
  }
  if (!/[A-Z]/.test(password)) {
    return "Password must contain at least one uppercase letter.";
  }
  if (!/[a-z]/.test(password)) {
    return "Password must contain at least one lowercase letter.";
  }
  if (!/[0-9]/.test(password)) {
    return "Password must contain at least one number.";
  }
  if (!/[^A-Za-z0-9]/.test(password)) {
    return "Password must contain at least one special character.";
  }
  return null;
};

// Admin-configured Session Timeout Lookup (canonical sessionTimeoutMinutes with hours backward compatibility & unit conversion)
const getSessionTimeout = async () => {
  try {
    const setting = await Setting.findOne().lean();
    const sec = setting?.accountSecurity || {};
    const minutes = Number(
      sec.sessionTimeoutMinutes ??
        (sec.sessionTimeoutHours
          ? Number(sec.sessionTimeoutHours) * 60
          : null) ??
        process.env.SESSION_TIMEOUT_MINUTES ??
        (process.env.SESSION_TIMEOUT_HOURS
          ? Number(process.env.SESSION_TIMEOUT_HOURS) * 60
          : null) ??
        60,
    );
    if (!Number.isFinite(minutes) || minutes <= 0) return 3600;
    return Math.round(minutes * 60); // seconds
  } catch {
    return 3600;
  }
};

// Consume only the pending employee's unexpired invitation, exactly once.
router.post("/activate-account", async (req, res, next) => {
  try {
    const { token, newPassword } = req.body;
    if (
      typeof token !== "string" ||
      !token ||
      typeof newPassword !== "string"
    ) {
      return res
        .status(400)
        .json({ error: "Activation code and password are required." });
    }
    const error = validatePasswordComplexity(newPassword);
    if (error) return res.status(400).json({ error });
    const passwordHash = await bcrypt.hash(newPassword, 10);
    const activated = await User.findOneAndUpdate(
      {
        role: "employee",
        accountStatus: "Pending Invitation",
        status: "PENDING_INVITATION",
        deletedAt: null,
        activationTokenHash: hashToken(token),
        activationTokenExpiresAt: { $gt: new Date() },
      },
      {
        $set: {
          password: passwordHash,
          passwordHash,
          emailVerified: true,
          accountStatus: "Active",
          status: "ACTIVE",
        },
        $unset: { activationTokenHash: 1, activationTokenExpiresAt: 1 },
        $inc: { tokenVersion: 1 },
      },
    ).select("_id");
    if (!activated)
      return res
        .status(400)
        .json({ error: "Invalid or expired activation code." });
    res.json({ message: "Account activated." });
  } catch (error) {
    next(error);
  }
});

// POST /auth/login
router.post("/login", async (req, res) => {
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
      return res
        .status(403)
        .json({
          error: "Account archived. Please contact your administrator.",
        });
    }
    if (isPendingInvitation(user) || accountStatus.includes("inactive")) {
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
      return res.status(400).json({ error: "Invalid email or password." });
    }

    const role = String(user.role || "employee").toLowerCase();
    user.lastLoginAt = new Date();
    await user.save();

    const secret = getJwtSecret();
    const expiresIn = await getSessionTimeout();
    const token = jwt.sign(
      {
        id: user._id,
        email: user.email,
        role,
        name: user.name,
        version: user.tokenVersion || 0,
      },
      secret,
      { expiresIn },
    );

    // Generate Refresh Token & rotate/save with hashed storage
    const refreshTokenValue = crypto.randomBytes(40).toString("hex");
    const refreshHash = hashToken(refreshTokenValue);
    const refreshExpiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000); // 7 days
    await RefreshToken.create({
      userId: user._id,
      token: refreshHash,
      expiresAt: refreshExpiresAt,
    });

    res.json({
      token,
      refreshToken: refreshTokenValue,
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
});

// POST /auth/google (Invitation-only Google Sign-In for existing active employee accounts)
router.post("/google", async (req, res) => {
  try {
    const identity = await verifyGoogleIdentity(req.body);
    if (!identity) {
      return res
        .status(403)
        .json({
          error:
            "Please sign in using the email address registered by your administrator.",
        });
    }

    const normalizedEmail = identity.email;

    // Match verified Google email with an existing employee account created by Admin in MongoDB
    const user = await User.findOne({ email: normalizedEmail }).select(
      "+googleId",
    );

    if (!user) {
      return res.status(403).json({
        error:
          "Please sign in using the email address registered by your administrator.",
      });
    }

    // Reject inactive employees
    const accountStatus = String(
      user.accountStatus || user.status || "",
    ).toLowerCase();
    if (
      user.deletedAt ||
      accountStatus === "archived" ||
      String(user.status || "").toLowerCase() === "archived"
    ) {
      return res
        .status(403)
        .json({
          error:
            "Please sign in using the email address registered by your administrator.",
        });
    }
    if (isPendingInvitation(user) || accountStatus.includes("inactive")) {
      return res
        .status(403)
        .json({
          error:
            "Please sign in using the email address registered by your administrator.",
        });
    }

    // Reject Admin accounts from Google login
    const role = String(user.role || "employee").toLowerCase();
    if (
      role !== "employee" ||
      (user.googleId && user.googleId !== identity.subject)
    ) {
      return res
        .status(403)
        .json({
          error:
            "Please sign in using the email address registered by your administrator.",
        });
    }

    user.googleId = identity.subject;
    if (identity.picture && !user.avatar) {
      user.avatar = identity.picture;
    }
    user.lastLoginAt = new Date();
    await user.save();

    const secret = getJwtSecret();
    const expiresIn = await getSessionTimeout();
    const jwtToken = jwt.sign(
      {
        id: user._id,
        email: user.email,
        role,
        name: user.name,
        version: user.tokenVersion || 0,
      },
      secret,
      { expiresIn },
    );

    const refreshTokenValue = crypto.randomBytes(40).toString("hex");
    const refreshHash = hashToken(refreshTokenValue);
    const refreshExpiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    await RefreshToken.create({
      userId: user._id,
      token: refreshHash,
      expiresAt: refreshExpiresAt,
    });

    res.json({
      token: jwtToken,
      refreshToken: refreshTokenValue,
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
});

// POST /auth/logout (Session Revocation)
router.post("/logout", authenticateToken, async (req, res) => {
  try {
    await RefreshToken.deleteMany({ userId: req.user.id });
    // Increment tokenVersion atomically to instantly invalidate all previously issued access tokens
    await User.findByIdAndUpdate(req.user.id, { $inc: { tokenVersion: 1 } });
    res.json({ message: "Successfully logged out and session revoked." });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /auth/refresh (Atomic Refresh-Token Rotation & Expiration Enforcement)
router.post("/refresh", async (req, res) => {
  try {
    const { refreshToken } = req.body;
    if (!refreshToken) {
      return res.status(400).json({ error: "Refresh token is required." });
    }

    const refreshHash = hashToken(refreshToken);
    // Atomic findOneAndDelete prevents concurrent reuse of the same refresh token
    const storedToken = await RefreshToken.findOneAndDelete({
      token: refreshHash,
    });

    if (!storedToken || storedToken.expiresAt < new Date()) {
      return res
        .status(401)
        .json({ error: "Invalid or expired refresh token." });
    }

    const user = await User.findById(storedToken.userId);
    const accountStatus = String(
      user?.accountStatus || user?.status || "",
    ).toLowerCase();
    if (
      !user ||
      user.deletedAt ||
      accountStatus === "archived" ||
      accountStatus.includes("inactive") ||
      isPendingInvitation(user)
    ) {
      return res
        .status(401)
        .json({
          error: "User account archived, inactive, or no longer exists.",
        });
    }

    const secret = getJwtSecret();
    const role = String(user.role || "employee").toLowerCase();
    const expiresIn = await getSessionTimeout();
    const newAccessToken = jwt.sign(
      {
        id: user._id,
        email: user.email,
        role,
        name: user.name,
        version: user.tokenVersion || 0,
      },
      secret,
      { expiresIn },
    );
    const newRefreshToken = crypto.randomBytes(40).toString("hex");
    const newRefreshHash = hashToken(newRefreshToken);
    const refreshExpiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    await RefreshToken.create({
      userId: user._id,
      token: newRefreshHash,
      expiresAt: refreshExpiresAt,
    });

    res.json({
      token: newAccessToken,
      refreshToken: newRefreshToken,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /auth/forgot-password (Secure, single-use, expiring reset token & instant non-blocking email dispatch)
router.post("/forgot-password", async (req, res) => {
  try {
    const { email } = req.body;
    if (!email) {
      return res.status(400).json({ error: "Email address is required." });
    }

    const normalizedEmail = String(email).toLowerCase().trim();
    const user = await User.findOne({ email: normalizedEmail });

    if (user && !isPendingInvitation(user)) {
      // Remove any existing password reset tokens for this user
      await AccountToken.deleteMany({
        userId: user._id,
        type: "PASSWORD_RESET",
      });

      const resetToken = crypto.randomBytes(32).toString("hex");
      const tokenHash = hashToken(resetToken);
      const expiresAt = new Date(Date.now() + 60 * 60 * 1000); // 1 hour expiration

      await AccountToken.create({
        userId: user._id,
        token: tokenHash,
        type: "PASSWORD_RESET",
        expiresAt,
      });

      // Persist reset state before returning while keeping the response identical
      // for unknown accounts to prevent email enumeration.
      res.json({
        message:
          "If your email is registered, a password reset link has been dispatched.",
      });

      // Dispatch email asynchronously in the background to ensure zero request latency / hanging
      sendPasswordResetEmail({
        email: user.email,
        name: user.name,
        token: resetToken,
      }).catch((err) => {
        console.error("[Background Email Dispatch Error]", err.message);
      });
      return;
    }
    // Always return the same response for unknown and pending accounts.
    res.json({
      message:
        "If your email is registered, a password reset link has been dispatched.",
    });
  } catch (err) {
    if (!res.headersSent) {
      res.status(500).json({ error: err.message });
    }
  }
});

// POST /auth/reset-password (Atomic single-use token consumption, direct expiration check, password complexity validation, bcrypt hash & session revocation)
router.post("/reset-password", async (req, res) => {
  try {
    const { token, newPassword } = req.body;
    if (!token || !newPassword) {
      return res
        .status(400)
        .json({ error: "Token and new password are required." });
    }

    const complexityError = validatePasswordComplexity(newPassword);
    if (complexityError) {
      return res.status(400).json({ error: complexityError });
    }

    const tokenHash = hashToken(token);
    // Atomic findOneAndDelete prevents concurrent reuse of the same password reset token
    const resetRecord = await AccountToken.findOneAndDelete({
      token: tokenHash,
      type: "PASSWORD_RESET",
      expiresAt: { $gt: new Date() },
    });

    if (!resetRecord) {
      return res
        .status(400)
        .json({ error: "Password reset link is invalid or has expired." });
    }

    const user = await User.findById(resetRecord.userId);
    if (!user) {
      return res.status(400).json({ error: "User account not found." });
    }

    const hashedPassword = await bcrypt.hash(newPassword, 10);
    user.password = hashedPassword;
    user.passwordHash = hashedPassword;
    // Increment tokenVersion atomically to revoke all previously issued access tokens and refresh tokens
    user.tokenVersion = (user.tokenVersion || 0) + 1;
    await user.save();

    await RefreshToken.deleteMany({ userId: user._id });

    res.json({
      message:
        "Password reset successful. All active sessions have been revoked. Please sign in.",
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /auth/me
router.get("/me", authenticateToken, async (req, res) => {
  res.json(req.user);
});

// PATCH /auth/change-password
router.patch("/change-password", authenticateToken, async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;
    if (!currentPassword || !newPassword) {
      return res
        .status(400)
        .json({ error: "Current and new passwords are required." });
    }

    const complexityError = validatePasswordComplexity(newPassword);
    if (complexityError) {
      return res.status(400).json({ error: complexityError });
    }

    const user = await User.findById(req.user.id);
    if (!user) return res.status(404).json({ error: "User not found" });

    const isMatch = await bcrypt.compare(
      currentPassword,
      user.password || user.passwordHash || "",
    );
    if (!isMatch) {
      return res.status(400).json({ error: "Current password is incorrect." });
    }

    const hashedPassword = await bcrypt.hash(newPassword, 10);
    user.password = hashedPassword;
    user.passwordHash = hashedPassword;
    user.tokenVersion = (user.tokenVersion || 0) + 1;
    await user.save();

    await RefreshToken.deleteMany({ userId: user._id });

    res.json({
      message: "Password updated successfully and all other sessions revoked.",
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
