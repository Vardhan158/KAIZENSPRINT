/**
 * Post-Migration Validation Script
 * Validates record counts, sprint-project-task relationships, assigneeIds, and historical records.
 */

const mongoose = require('mongoose');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../.env') });

const Project = require('../models/Project');
const Sprint = require('../models/Sprint');
const Task = require('../models/Task');

async function validate() {
  const mongoUri = process.env.MONGODB_URI;
  console.log(`[Validation] Connecting to MongoDB at: ${mongoUri}`);
  await mongoose.connect(mongoUri, { useNewUrlParser: true, useUnifiedTopology: true });

  const projectCount = await Project.countDocuments();
  const sprintCount = await Sprint.countDocuments();
  const taskCount = await Task.countDocuments();

  console.log(`\n--- Record Counts Validation ---`);
  console.log(`- Projects: ${projectCount} (Expected: 6)`);
  console.log(`- Sprints: ${sprintCount} (Expected: 4)`);
  console.log(`- Tasks: ${taskCount} (Expected: 1)`);

  if (projectCount !== 6 || sprintCount !== 4 || taskCount !== 1) {
    console.error('[Validation] ERROR: Record counts mismatch!');
    process.exit(1);
  }

  console.log(`\n--- Sprint-Project Relationships Validation ---`);
  const projects = await Project.find({}).lean();
  for (const p of projects) {
    const hasSprints = Array.isArray(p.sprintIds) && p.sprintIds.length > 0;
    console.log(`- Project "${p.name}": sprintIds count = ${p.sprintIds ? p.sprintIds.length : 0} [${hasSprints ? 'VALID' : 'INVALID'}]`);
    if (!hasSprints) {
      console.error(`[Validation] ERROR: Project "${p.name}" has no sprintIds!`);
      process.exit(1);
    }
  }

  console.log(`\n--- Task Relationships & Multiple Assignees Validation ---`);
  const tasks = await Task.find({}).lean();
  for (const t of tasks) {
    const hasProject = !!t.projectId;
    const hasSprint = !!t.sprintId;
    const hasAssigneeIds = Array.isArray(t.assigneeIds);
    const hasCompletions = Array.isArray(t.assigneeCompletions);
    console.log(`- Task ${t.taskId}: projectId=${hasProject}, sprintId=${hasSprint}, assigneeIdsCount=${t.assigneeIds?.length || 0}, completionsCount=${t.assigneeCompletions?.length || 0}`);
    if (!hasProject || !hasSprint || !hasAssigneeIds || !hasCompletions) {
      console.error(`[Validation] ERROR: Task ${t.taskId} missing required associations or assignee arrays!`);
      process.exit(1);
    }
  }

  console.log('\n[Validation] All post-migration validations PASSED successfully.');
  await mongoose.disconnect();
}

validate().catch(err => {
  console.error('[Validation] Failed:', err);
  process.exit(1);
});
