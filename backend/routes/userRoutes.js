const express = require('express');
const router = express.Router();
const { getUsers, getProfile, getEmployeeFormOptions, createUser, updateUser, updateEmployeeStatus, updateProfile, changePassword, deleteEmployee } = require('../controllers/userController');
const { authenticateToken } = require('../middleware/auth');
const upload = require('../middleware/upload');

const requireAdmin = (req, res, next) => {
  if (String(req.user?.role).toLowerCase() !== 'admin') {
    return res.status(403).json({ error: 'Only administrators can perform this action.' });
  }
  next();
};

router.get('/', authenticateToken, getUsers);
router.get('/profile', authenticateToken, getProfile);
router.get('/form-options', authenticateToken, getEmployeeFormOptions);
router.post('/', authenticateToken, upload.single('profilePhoto'), createUser);
router.put('/profile', authenticateToken, upload.single('profilePhoto'), updateProfile);
router.put('/change-password', authenticateToken, changePassword);
router.patch('/:id', authenticateToken, requireAdmin, upload.single('profilePhoto'), updateUser);
router.patch('/:id/status', authenticateToken, requireAdmin, updateEmployeeStatus);
router.delete('/:id', authenticateToken, requireAdmin, deleteEmployee);

module.exports = router;
