const express = require('express');
const router = express.Router();
const { getTasks, getTaskById, createTask, updateTask, markTaskCompleted, deleteTask, handleApprovalAction, addComment, addWorkLog, addAttachment, deleteAttachment } = require('../controllers/taskController');
const { authenticateToken } = require('../middleware/auth');
const { requireMutableTask, requireOpenSprintForTask } = require('../middleware/taskSprintProtection');
const upload = require('../middleware/upload');

const requireAdmin = (req, res, next) => {
  if (String(req.user?.role).toLowerCase() !== 'admin') {
    return res.status(403).json({ error: 'Only administrators can manage task records.' });
  }
  next();
};

router.get('/', authenticateToken, getTasks);
router.get('/:id', authenticateToken, getTaskById);
router.post('/', authenticateToken, requireAdmin, requireOpenSprintForTask, createTask);
router.patch('/:id/complete', authenticateToken, requireMutableTask, markTaskCompleted);
router.patch('/:id', authenticateToken, requireMutableTask, requireOpenSprintForTask, updateTask);
router.delete('/:id/attachments/:attachmentId', authenticateToken, requireMutableTask, deleteAttachment);
router.delete('/:id', authenticateToken, requireAdmin, requireMutableTask, deleteTask);
router.post('/:id/approval', authenticateToken, requireAdmin, requireMutableTask, handleApprovalAction);
router.post('/:id/comments', authenticateToken, requireMutableTask, addComment);
router.post('/:id/worklogs', authenticateToken, requireMutableTask, addWorkLog);
router.post('/:id/worklog', authenticateToken, requireMutableTask, addWorkLog);
router.post('/:id/attachments', authenticateToken, requireMutableTask, upload.single('file'), addAttachment);

module.exports = router;

