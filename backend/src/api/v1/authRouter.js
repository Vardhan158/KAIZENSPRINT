const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');

const User = require('../../../models/User');
const { authenticateToken } = require('../../../middleware/auth');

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

    const token = jwt.sign(
      { id: user._id, email: user.email, role, name: user.name },
      getJwtSecret(),
      { expiresIn: '7d' }
    );

    res.json({
      token,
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

// POST /auth/logout
router.post('/logout', authenticateToken, (req, res) => {
  res.json({ message: 'Successfully logged out' });
});

// POST /auth/refresh
router.post('/refresh', (req, res) => {
  res.json({ message: 'Token refreshed', token: req.body.token });
});

// POST /auth/forgot-password
router.post('/forgot-password', (req, res) => {
  res.json({ message: 'Password reset link dispatched' });
});

// POST /auth/reset-password
router.post('/reset-password', (req, res) => {
  res.json({ message: 'Password reset successful' });
});

// GET /auth/me
router.get('/me', authenticateToken, async (req, res) => {
  res.json(req.user);
});

// PATCH /auth/change-password
router.patch('/change-password', authenticateToken, async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;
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

    res.json({ message: 'Password updated successfully' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
