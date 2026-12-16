const express = require('express');
const router = express.Router();
const { getProjects, createProject, updateProject, deleteProject } = require('../controllers/projectController');
const { requireAdmin, authorizeProjectMembers } = require('../middleware/authorization');
const { authenticateToken } = require('../middleware/auth');

router.get('/', authenticateToken, getProjects);
router.post('/', authenticateToken, requireAdmin, authorizeProjectMembers, createProject);
router.patch('/:id', authenticateToken, updateProject);
router.delete('/:id', authenticateToken, deleteProject);

module.exports = router;
