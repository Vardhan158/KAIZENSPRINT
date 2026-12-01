const express = require('express');
const router = express.Router();
const { getTasks, getTaskById, createTask, updateTask, markTaskCompleted, deleteTask, handleApprovalAction, addComment, addWorkLog, addAttachment, deleteAttachment } = require('../controllers/taskController');
const { authenticateToken } = require('../middleware/auth');
const upload = require('../middleware/upload');

const requireAdmin = (req, res, next) => {
  if (String(req.user?.role).toLowerCase() !== 'admin') {
    return res.status(403).json({ error: 'Only administrators can manage task records.' });
  }
  next();
};

router.get('/', authenticateToken, getTasks);
router.get('/:id', authenticateToken, getTaskById);
router.post('/', authenticateToken, requireAdmin, createTask);
router.patch('/:id/complete', authenticateToken, markTaskCompleted);
router.patch('/:id', authenticateToken, requireAdmin, updateTask);
router.delete('/:id/attachments/:attachmentId', authenticateToken, deleteAttachment);
router.delete('/:id', authenticateToken, requireAdmin, deleteTask);
router.post('/:id/approval', authenticateToken, requireAdmin, handleApprovalAction);
router.post('/:id/comments', authenticateToken, addComment);
router.post('/:id/worklogs', authenticateToken, addWorkLog);
router.post('/:id/worklog', authenticateToken, addWorkLog);
router.post('/:id/attachments', authenticateToken, upload.single('file'), addAttachment);

module.exports = router;
