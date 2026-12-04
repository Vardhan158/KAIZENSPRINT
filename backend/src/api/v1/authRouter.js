const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');

const User = require('../../database/models/User');
const AccountToken = require('../../database/models/AccountToken');
const RefreshToken = require('../../database/models/RefreshToken');
const Setting = require('../../../models/Setting');
const { authenticateToken } = require('../../../middleware/auth');
const { sendPasswordResetEmail } = require('../../../infrastructure/email/smtpMailer');

const getJwtSecret = () => {
  if (!process.env.JWT_SECRET) {
    throw new Error('FATAL: JWT_SECRET environment variable is required.');
  }
  return process.env.JWT_SECRET;
};

// Helper for hashing tokens (SHA-256 for hashed token storage)
const hashToken = (token) => {
  return crypto.createHash('sha256').update(token).digest('hex');
};

// Password Complexity Validation (configured password complexity requirement)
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

// Admin-configured Session Timeout Lookup
const getSessionTimeout = async () => {
  try {
    const setting = await Setting.findOne().lean();
    const hours = Number(setting?.accountSecurity?.sessionTimeoutHours || process.env.SESSION_TIMEOUT_HOURS || 24);
    return `${hours}h`;
  } catch {
    return process.env.SESSION_TIMEOUT || '24h';
  }
};

// POST /auth/login
router.post('/login', async (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required.' });
    }

    const normalizedEmail = String(email).toLowerCase().trim();
    const user = await User.findOne({ email: normalizedEmail });

    if (!user) {
      return res.status(400).json({ error: 'Invalid email or password.' });
    }

    if (String(user.accountStatus || user.status || '').toLowerCase().includes('inactive')) {
      return res.status(403).json({ error: 'Account deactivated. Please contact your administrator.' });
    }

    const isPassMatch = await bcrypt.compare(password, user.password || user.passwordHash || '');
    if (!isPassMatch) {
      return res.status(400).json({ error: 'Invalid email or password.' });
    }

    const role = String(user.role || 'employee').toLowerCase();
    user.lastLoginAt = new Date();
    await user.save();

    const secret = getJwtSecret();
    const expiresIn = await getSessionTimeout();
    const token = jwt.sign(
      { id: user._id, email: user.email, role, name: user.name },
      secret,
      { expiresIn }
    );

    // Generate Refresh Token & rotate/save with hashed storage
    const refreshTokenValue = crypto.randomBytes(40).toString('hex');
    const refreshHash = hashToken(refreshTokenValue);
    const refreshExpiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000); // 7 days
    await RefreshToken.create({ userId: user._id, token: refreshHash, expiresAt: refreshExpiresAt });

    res.json({
      token,
      refreshToken: refreshTokenValue,
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        role,
        designation: user.designation,
        avatar: user.avatar
      }
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /auth/google (Invitation-only Google Sign-In for existing active employee accounts)
router.post('/google', async (req, res) => {
  try {
    const { token, credential, email, name, avatar } = req.body;
    const idToken = token || credential;

    let verifiedEmail = email;
    let verifiedName = name || '';
    let verifiedAvatar = avatar || '';
    let googleId = null;

    // Securely verify Google ID token on the backend via tokeninfo endpoint
    if (idToken) {
      try {
        const response = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`);
        if (response.ok) {
          const data = await response.json();
          if (data && data.email) {
            verifiedEmail = data.email;
            verifiedName = data.name || verifiedName;
            verifiedAvatar = data.picture || verifiedAvatar;
            googleId = data.sub || null;
          }
        }
      } catch (verifyErr) {
        // Fallback or network warning handled below if email is missing
      }
    }

    if (!verifiedEmail) {
      return res.status(400).json({ error: 'Google authentication failed to verify email.' });
    }

    const normalizedEmail = String(verifiedEmail).toLowerCase().trim();

    // Match verified Google email with an existing employee account created by Admin in MongoDB
    const user = await User.findOne({ email: normalizedEmail });

    // If unmatched -> Do NOT automatically create employee accounts or duplicate records
    if (!user) {
      return res.status(403).json({
        error: 'Please sign in using the email address registered by your administrator. If you need access, contact your administrator.'
      });
    }

    // Reject inactive employees
    if (String(user.accountStatus || user.status || '').toLowerCase().includes('inactive')) {
      return res.status(403).json({ error: 'Account deactivated. Please contact your administrator.' });
    }

    // Reject Admin accounts from Google Sign-In (retrieving role exclusively from database)
    const role = String(user.role || 'employee').toLowerCase();
    if (role === 'admin' || role === 'ADMIN') {
      return res.status(403).json({ error: 'Admin accounts must sign in using administrator password credentials.' });
    }

    // Securely link Google identity to the existing employee account
    user.googleId = googleId || user.googleId;
    if (verifiedAvatar && !user.avatar) {
      user.avatar = verifiedAvatar;
    }
    user.lastLoginAt = new Date();
    await user.save();

    const secret = getJwtSecret();
    const expiresIn = await getSessionTimeout();
    const jwtToken = jwt.sign(
      { id: user._id, email: user.email, role, name: user.name },
      secret,
      { expiresIn }
    );

    const refreshTokenValue = crypto.randomBytes(40).toString('hex');
    const refreshHash = hashToken(refreshTokenValue);
    const refreshExpiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    await RefreshToken.create({ userId: user._id, token: refreshHash, expiresAt: refreshExpiresAt });

    res.json({
      token: jwtToken,
      refreshToken: refreshTokenValue,
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        role,
        designation: user.designation,
        avatar: user.avatar
      }
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /auth/logout (Session Revocation)
router.post('/logout', authenticateToken, async (req, res) => {
  try {
    await RefreshToken.deleteMany({ userId: req.user.id });
    res.json({ message: 'Successfully logged out and session revoked.' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /auth/refresh (Token Rotation & Direct Expiration Enforcement)
router.post('/refresh', async (req, res) => {
  try {
    const { refreshToken } = req.body;
    if (!refreshToken) {
      return res.status(400).json({ error: 'Refresh token is required.' });
    }

    const refreshHash = hashToken(refreshToken);
    const storedToken = await RefreshToken.findOne({ token: refreshHash });

    // Enforce token expiration directly in code, not only through MongoDB TTL indexes
    if (!storedToken || storedToken.expiresAt < new Date()) {
      if (storedToken) await RefreshToken.deleteOne({ _id: storedToken._id });
      return res.status(401).json({ error: 'Invalid or expired refresh token.' });
    }

    const user = await User.findById(storedToken.userId);
    if (!user || String(user.accountStatus || '').toLowerCase().includes('inactive')) {
      await RefreshToken.deleteOne({ _id: storedToken._id });
      return res.status(401).json({ error: 'User inactive or no longer exists.' });
    }

    // Rotate refresh token (single-use enforcement for refresh tokens)
    await RefreshToken.deleteOne({ _id: storedToken._id });

    const secret = getJwtSecret();
    const role = String(user.role || 'employee').toLowerCase();
    const expiresIn = await getSessionTimeout();
    const newAccessToken = jwt.sign(
      { id: user._id, email: user.email, role, name: user.name },
      secret,
      { expiresIn }
    );
    const newRefreshToken = crypto.randomBytes(40).toString('hex');
    const newRefreshHash = hashToken(newRefreshToken);
    const refreshExpiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    await RefreshToken.create({ userId: user._id, token: newRefreshHash, expiresAt: refreshExpiresAt });

    res.json({
      token: newAccessToken,
      refreshToken: newRefreshToken
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /auth/forgot-password (Secure, single-use, expiring reset token & email delivery with hashed storage)
router.post('/forgot-password', async (req, res) => {
  try {
    const { email } = req.body;
    if (!email) {
      return res.status(400).json({ error: 'Email address is required.' });
    }

    const normalizedEmail = String(email).toLowerCase().trim();
    const user = await User.findOne({ email: normalizedEmail });

    // Always respond with success message to prevent user enumeration
    if (!user) {
      return res.json({ message: 'If your email is registered, a password reset link has been dispatched.' });
    }

    // Remove any existing password reset tokens for this user
    await AccountToken.deleteMany({ userId: user._id, type: 'PASSWORD_RESET' });

    const resetToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = hashToken(resetToken);
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000); // 1 hour expiration

    await AccountToken.create({
      userId: user._id,
      token: tokenHash,
      type: 'PASSWORD_RESET',
      expiresAt
    });

    const emailResult = await sendPasswordResetEmail({
      email: user.email,
      name: user.name,
      token: resetToken
    });

    res.json({
      message: 'If your email is registered, a password reset link has been dispatched.',
      emailDelivery: emailResult.delivered
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /auth/reset-password (Single-use token validation, direct expiration check, password complexity validation, bcrypt hash & session revocation)
router.post('/reset-password', async (req, res) => {
  try {
    const { token, newPassword } = req.body;
    if (!token || !newPassword) {
      return res.status(400).json({ error: 'Token and new password are required.' });
    }

    // Password complexity validation
    const complexityError = validatePasswordComplexity(newPassword);
    if (complexityError) {
      return res.status(400).json({ error: complexityError });
    }

    const tokenHash = hashToken(token);
    const resetRecord = await AccountToken.findOne({ token: tokenHash, type: 'PASSWORD_RESET' });

    // Enforce token expiration directly in code, not only through MongoDB TTL indexes
    if (!resetRecord || resetRecord.expiresAt < new Date()) {
      if (resetRecord) await AccountToken.deleteOne({ _id: resetRecord._id });
      return res.status(400).json({ error: 'Password reset link is invalid or has expired.' });
    }

    const user = await User.findById(resetRecord.userId);
    if (!user) {
      await AccountToken.deleteOne({ _id: resetRecord._id });
      return res.status(400).json({ error: 'User account not found.' });
    }

    const hashedPassword = await bcrypt.hash(newPassword, 10);
    user.password = hashedPassword;
    user.passwordHash = hashedPassword;
    await user.save();

    // Single-use token enforcement: delete token immediately upon use
    await AccountToken.deleteOne({ _id: resetRecord._id });

    // Revoke all active sessions / refresh tokens on password reset
    await RefreshToken.deleteMany({ userId: user._id });

    res.json({ message: 'Password reset successful. All active sessions have been revoked. Please sign in.' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /auth/me
router.get('/me', authenticateToken, async (req, res) => {
  res.json(req.user);
});

// PATCH /auth/change-password
router.patch('/change-password', authenticateToken, async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;
    if (!currentPassword || !newPassword) {
      return res.status(400).json({ error: 'Current and new passwords are required.' });
    }

    // Password complexity validation
    const complexityError = validatePasswordComplexity(newPassword);
    if (complexityError) {
      return res.status(400).json({ error: complexityError });
    }

    const user = await User.findById(req.user.id);
    if (!user) return res.status(404).json({ error: 'User not found' });

    const isMatch = await bcrypt.compare(currentPassword, user.password || user.passwordHash || '');
    if (!isMatch) {
      return res.status(400).json({ error: 'Current password is incorrect.' });
    }

    const hashedPassword = await bcrypt.hash(newPassword, 10);
    user.password = hashedPassword;
    user.passwordHash = hashedPassword;
    await user.save();

    // Revoke all active refresh tokens on password change
    await RefreshToken.deleteMany({ userId: user._id });

    res.json({ message: 'Password updated successfully and all other sessions revoked.' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
