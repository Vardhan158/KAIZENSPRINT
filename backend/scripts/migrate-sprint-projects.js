/**
 * Migration Script: Sprint → Projects → Tasks → Multiple Employees Restructuring
 *
 * Admin-Approved Mappings for Unmapped Projects:
 * 1. Warehub 360 -> Sprint: "sprint 1" (6b18e94c49732cdaf23542fc)
 * 2. Tele-consultation -> Sprint: "Sprint 1 - Core Development" (6b179298b827e529327f08be)
 * 3. Ukraine Headquarters and region management -> Sprint: "Sprint 1 - Core Development" (6b179298b827e529327f08be)
 * 4. Property management system -> Sprint: "Sprint 1 - Core Development" (6b179298b827e529327f08be)
 *
 * Controls: DRY_RUN = process.env.DRY_RUN !== 'false'. Uses collection level updates to migrate historical records safely.
 */

const mongoose = require('mongoose');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../.env') });

const Project = require('../models/Project');
const Sprint = require('../models/Sprint');
const Task = require('../models/Task');
const User = require('../models/User');

const DRY_RUN = process.env.DRY_RUN !== 'false';

const ADMIN_APPROVED_MAPPINGS = {
  '6b18e2e549732cdaf2353ad8': '6b18e94c49732cdaf23542fc', // Warehub 360 -> sprint 1
  '6b18e34f49732cdaf2353b60': '6b179298b827e529327f08be', // Tele-consultation -> Sprint 1 - Core Development
  '6b18e49749732cdaf2353c2d': '6b179298b827e529327f08be', // Ukraine HQ -> Sprint 1 - Core Development
  '6b18e4f449732cdaf2353cd2': '6b179298b827e529327f08be'  // Property management system -> Sprint 1 - Core Development
};

async function runMigration() {
  const mongoUri = process.env.MONGODB_URI;
  console.log(`[Migration] Connecting to MongoDB at: ${mongoUri}`);
  console.log(`[Migration] Mode: ${DRY_RUN ? 'DRY RUN (Read-Only)' : 'LIVE EXECUTION'}`);

  await mongoose.connect(mongoUri, {
    useNewUrlParser: true,
    useUnifiedTopology: true
  });

  try {
    console.log('\n--- Step 1: Applying Project → Sprint Mappings ---');
    const projects = await Project.find({}).lean();
    console.log(`Found ${projects.length} total projects.`);

    let projectsUpdated = 0;
    for (const proj of projects) {
      let sprintIds = proj.sprintIds || [];
      if (!sprintIds.length) {
        const associatedSprints = await Sprint.find({ projectId: proj._id }).select('_id name').lean();
        sprintIds = associatedSprints.map(s => s._id);

        if (!sprintIds.length) {
          const approvedSprintId = ADMIN_APPROVED_MAPPINGS[String(proj._id)];
          if (approvedSprintId) {
            sprintIds = [new mongoose.Types.ObjectId(approvedSprintId)];
            console.log(`[Project] ADMIN MAPPED: "${proj.name}" (${proj._id}) -> Assigned to approved sprint ID: ${approvedSprintId}`);
          } else {
            console.warn(`[Project] WARNING: Unmapped project "${proj.name}" (${proj._id}) has no Admin-approved mapping.`);
          }
        }
      }

      if (sprintIds.length > 0) {
        console.log(`[Project] Updating "${proj.name}" with sprintIds:`, sprintIds);
        if (!DRY_RUN) {
          await Project.collection.updateOne({ _id: proj._id }, { $set: { sprintIds } });
          projectsUpdated++;
        }
      }
    }
    console.log(`[Project Step] Projects updated: ${projectsUpdated}`);

    console.log('\n--- Step 2: Migrating Tasks (Multi-Assignees & Sprint Validation) ---');
    const tasks = await Task.find({}).lean();
    console.log(`Found ${tasks.length} active tasks.`);

    let tasksUpdated = 0;
    for (const task of tasks) {
      let updateFields = {};
      let assigneeIds = task.assigneeIds || [];

      // Migrate single assigneeId to assigneeIds array
      if ((!assigneeIds || assigneeIds.length === 0) && task.assigneeId) {
        assigneeIds = [task.assigneeId];
        updateFields.assigneeIds = assigneeIds;
      }

      // Initialize assigneeCompletions if missing
      if (!task.assigneeCompletions || task.assigneeCompletions.length === 0) {
        updateFields.assigneeCompletions = assigneeIds.map(userId => ({
          user: userId,
          completed: task.status === 'done',
          completedAt: task.status === 'done' ? (task.createdAt || new Date()) : null
        }));
      }

      // Validate sprintId matches project
      if (task.projectId) {
        const project = await Project.findById(task.projectId).select('sprintIds').lean();
        if (project && project.sprintIds && project.sprintIds.length > 0) {
          const validSprints = project.sprintIds.map(id => String(id));
          if (!validSprints.includes(String(task.sprintId))) {
            updateFields.sprintId = project.sprintIds[0];
            console.log(`[Task] Aligned task ${task.taskId} sprintId to project's sprint.`);
          }
        }
      }

      if (Object.keys(updateFields).length > 0) {
        console.log(`[Task] Updating task ${task.taskId}:`, Object.keys(updateFields));
        if (!DRY_RUN) {
          await Task.collection.updateOne({ _id: task._id }, { $set: updateFields });
          tasksUpdated++;
        }
      }
    }
    console.log(`[Task Step] Tasks updated: ${tasksUpdated}`);

    console.log('\n[Migration] Migration execution completed successfully.');
    if (DRY_RUN) {
      console.log('[Migration] NOTE: DRY_RUN=true. No changes were written to live DB.');
    } else {
      console.log('[Migration] LIVE EXECUTION COMMITTED successfully.');
    }
  } catch (error) {
    console.error('[Migration] Error during migration execution:', error);
    throw error;
  } finally {
    await mongoose.disconnect();
    console.log('[Migration] Disconnected from MongoDB.');
  }
}

if (require.main === module) {
  runMigration().catch(err => {
    console.error(err);
    process.exit(1);
  });
}

module.exports = { runMigration };
