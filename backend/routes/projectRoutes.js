const express = require('express');
const router = express.Router();
const Project = require('../models/Project');
const { getProjects, createProject, updateProject, deleteProject, getProjectCompletionReview, completeProject, getFinalProjectReport, archiveProject } = require('../controllers/projectController');
const { requireAdmin, authorizeProjectMembers, authorizeProjectAccess } = require('../middleware/authorization');
const { authenticateToken } = require('../middleware/auth');

router.get('/', authenticateToken, getProjects);
router.post('/', authenticateToken, requireAdmin, authorizeProjectMembers, createProject);
router.get('/:id/completion-review', authenticateToken, authorizeProjectAccess, getProjectCompletionReview);
router.get('/:id/final-report', authenticateToken, authorizeProjectAccess, getFinalProjectReport);
router.post('/:id/complete', authenticateToken, requireAdmin, completeProject);
router.post('/:id/archive', authenticateToken, requireAdmin, archiveProject);
router.patch('/:id', authenticateToken, updateProject);
router.put('/:id', authenticateToken, requireAdmin, updateProject);
router.delete('/:id', authenticateToken, deleteProject);
router.get('/:id', authenticateToken, authorizeProjectAccess, async (req, res) => {
  try {
    const p = await Project.findById(req.params.id)
      .populate('lead', 'name email avatar designation employeeId role')
      .populate('members', 'name email avatar designation employeeId role')
      .populate('sprintIds', '_id name status startDate endDate');
    if (!p) return res.status(404).json({ error: 'Project not found' });
    res.json(p);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
