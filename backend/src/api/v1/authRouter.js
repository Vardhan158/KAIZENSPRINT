const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');

const User = require('../../models/User');
const AccountToken = require('../../database/models/AccountToken');
const RefreshToken = require('../../database/models/RefreshToken');
const { authenticateToken } = require('../../../middleware/auth');
const { sendPasswordResetEmail } = require('../../../infrastructure/email/smtpMailer');

const getJwtSecret = () => {
  if (!process.env.JWT_SECRET) {
    throw new Error('FATAL: JWT_SECRET environment variable is required.');
  }
  return process.env.JWT_SECRET;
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
    const token = jwt.sign(
      { id: user._id, email: user.email, role, name: user.name },
      secret,
      { expiresIn: '1d' }
    );

    // Generate Refresh Token & rotate/save
    const refreshTokenValue = crypto.randomBytes(40).toString('hex');
    const refreshExpiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000); // 7 days
    await RefreshToken.create({ userId: user._id, token: refreshTokenValue, expiresAt: refreshExpiresAt });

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

// POST /auth/logout (Session Revocation)
router.post('/logout', authenticateToken, async (req, res) => {
  try {
    await RefreshToken.deleteMany({ userId: req.user.id });
    res.json({ message: 'Successfully logged out and session revoked.' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /auth/refresh (Token Rotation)
router.post('/refresh', async (req, res) => {
  try {
    const { refreshToken } = req.body;
    if (!refreshToken) {
      return res.status(400).json({ error: 'Refresh token is required.' });
    }

    const storedToken = await RefreshToken.findOne({ token: refreshToken });
    if (!storedToken || storedToken.expiresAt < new Date()) {
      if (storedToken) await RefreshToken.deleteOne({ _id: storedToken._id });
      return res.status(401).json({ error: 'Invalid or expired refresh token.' });
    }

    const user = await User.findById(storedToken.userId);
    if (!user || String(user.accountStatus || '').toLowerCase().includes('inactive')) {
      await RefreshToken.deleteOne({ _id: storedToken._id });
      return res.status(401).json({ error: 'User inactive or no longer exists.' });
    }

    // Rotate refresh token
    await RefreshToken.deleteOne({ _id: storedToken._id });

    const secret = getJwtSecret();
    const role = String(user.role || 'employee').toLowerCase();
    const newAccessToken = jwt.sign(
      { id: user._id, email: user.email, role, name: user.name },
      secret,
      { expiresIn: '1d' }
    );
    const newRefreshToken = crypto.randomBytes(40).toString('hex');
    const refreshExpiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    await RefreshToken.create({ userId: user._id, token: newRefreshToken, expiresAt: refreshExpiresAt });

    res.json({
      token: newAccessToken,
      refreshToken: newRefreshToken
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /auth/forgot-password (Secure, single-use, expiring reset token & email delivery)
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
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000); // 1 hour expiration

    await AccountToken.create({
      userId: user._id,
      token: resetToken,
      type: 'PASSWORD_RESET',
      expiresAt
    });

    await sendPasswordResetEmail({
      email: user.email,
      name: user.name,
      token: resetToken
    });

    res.json({ message: 'If your email is registered, a password reset link has been dispatched.' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /auth/reset-password (Single-use token validation, bcrypt hash & session revocation)
router.post('/reset-password', async (req, res) => {
  try {
    const { token, newPassword } = req.body;
    if (!token || !newPassword) {
      return res.status(400).json({ error: 'Token and new password are required.' });
    }

    if (newPassword.length < 8) {
      return res.status(400).json({ error: 'Password must be at least 8 characters long.' });
    }

    const resetRecord = await AccountToken.findOne({ token, type: 'PASSWORD_RESET' });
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

    // Single-use token deletion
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
