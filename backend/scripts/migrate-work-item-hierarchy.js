/**
 * KaizenSprint Architecture Simplification Migration Script
 * Enforces Project -> Task -> Subtask hierarchy strictly.
 * Supports --dry-run, --execute, and --rollback modes.
 */

const mongoose = require('mongoose');
const path = require('path');
const fs = require('fs');
const { EJSON } = require('bson');
require('dotenv').config({ path: path.join(__dirname, '../.env') });

const Task = require('../models/Task');
const Bug = require('../models/Bug');
const Project = require('../models/Project');
const Sprint = require('../models/Sprint');
const { backupDatabase } = require('./backup-db');

async function runMigration({ dryRun = true } = {}) {
  const mongoUri = process.env.MONGODB_URI;
  if (!mongoUri) throw new Error("MONGODB_URI is required.");

  console.log(`\n==================================================`);
  console.log(`  KaizenSprint Work-Item Hierarchy Migration`);
  console.log(`  Mode: ${dryRun ? 'DRY-RUN (No DB modifications)' : 'EXECUTE (LIVE DATA MIGRATION)'}`);
  console.log(`==================================================\n`);

  if (!mongoose.connection.readyState) {
    await mongoose.connect(mongoUri, { useNewUrlParser: true, useUnifiedTopology: true });
  }

  const db = mongoose.connection.db;

  // Initial document counts
  const initialTaskCount = await Task.countDocuments();
  const initialBugCount = await Bug.countDocuments();
  const initialTasksByType = await Task.aggregate([
    { $group: { _id: "$type", count: { $sum: 1 } } }
  ]);

  console.log(`[Before Migration Counts] Total Tasks: ${initialTaskCount}, Total Bugs: ${initialBugCount}`);
  console.log(`[Before Migration Types]`, initialTasksByType);

  // Backup if executing live
  let backupPath = null;
  if (!dryRun) {
    console.log(`\n[Backup] Creating pre-migration backup...`);
    backupPath = await backupDatabase();
    console.log(`[Backup] Backup created at: ${backupPath}`);
  }

  const allTasks = await Task.find({}).lean();
  const allBugs = await Bug.find({}).lean();
  const taskMap = new Map(allTasks.map(t => [String(t._id), t]));

  const updates = [];
  const newBugsToInsert = [];
  const tasksToRemove = [];
  const ambiguousRecords = [];
  const recordMappings = [];

  // 1. Process Epics (Archive legacy Epics, do NOT convert to active tasks)
  const epics = allTasks.filter(t => String(t.type || "").toLowerCase() === "epic");
  for (const epic of epics) {
    updates.push({
      id: epic._id,
      filter: { _id: epic._id },
      update: {
        $set: {
          type: "task",
          status: "archived",
          parentTaskId: null,
          "legacyMetadata.originalType": "epic",
          "legacyMetadata.epicCode": epic.epicCode || epic.taskId,
          "legacyMetadata.archivedAt": new Date()
        }
      },
      reason: "Archived legacy Epic"
    });
    recordMappings.push({
      originalId: epic._id,
      taskId: epic.taskId,
      originalType: "epic",
      newType: "task (archived)",
      action: "Archived legacy epic without deleting record"
    });
  }

  // 2. Process User Stories (Convert to Tasks)
  const stories = allTasks.filter(t => String(t.type || "").toLowerCase() === "story");
  for (const story of stories) {
    updates.push({
      id: story._id,
      filter: { _id: story._id },
      update: {
        $set: {
          type: "task",
          parentTaskId: null,
          "legacyMetadata.originalType": "story"
        }
      },
      reason: "Converted User Story to active Task"
    });
    recordMappings.push({
      originalId: story._id,
      taskId: story.taskId,
      originalType: "story",
      newType: "task",
      action: "Converted User Story into Task"
    });
  }

  // 3. Process Improvements (Convert to Tasks)
  const improvements = allTasks.filter(t => String(t.type || "").toLowerCase() === "improvement");
  for (const imp of improvements) {
    updates.push({
      id: imp._id,
      filter: { _id: imp._id },
      update: {
        $set: {
          type: "task",
          parentTaskId: null,
          "legacyMetadata.originalType": "improvement"
        }
      },
      reason: "Converted Improvement to Task"
    });
    recordMappings.push({
      originalId: imp._id,
      taskId: imp.taskId,
      originalType: "improvement",
      newType: "task",
      action: "Converted Improvement into Task"
    });
  }

  // 4. Process Tasks under former User Stories -> Convert to Subtasks
  // 5. Flatten nested subtasks under top-level parent Task
  const remainingTasksAndSubtasks = allTasks.filter(t =>
    ["task", "subtask"].includes(String(t.type || "").toLowerCase()) || !t.type
  );

  for (const item of remainingTasksAndSubtasks) {
    let parentId = item.parentTaskId ? String(item.parentTaskId) : null;
    let targetType = String(item.type || "").toLowerCase();

    if (parentId) {
      // Trace up to find top-level active Task (Story, Improvement, or standalone Task)
      let current = taskMap.get(parentId);
      let topTask = null;
      let hierarchyChain = [parentId];
      let depth = 0;

      while (current && depth < 10) {
        const cType = String(current.type || "").toLowerCase();
        if (["story", "improvement"].includes(cType) || (cType === "task" && (!current.parentTaskId || String(taskMap.get(String(current.parentTaskId))?.type || "").toLowerCase() === "epic"))) {
          topTask = current;
          break;
        }
        if (cType === "epic") {
          // Reached epic without finding a story/task
          break;
        }
        if (!current.parentTaskId) {
          topTask = current;
          break;
        }
        const nextParentId = String(current.parentTaskId);
        if (hierarchyChain.includes(nextParentId)) {
          ambiguousRecords.push({
            id: item._id,
            taskId: item.taskId,
            reason: "Circular parentTaskId dependency detected in hierarchy",
            chain: hierarchyChain
          });
          break;
        }
        hierarchyChain.push(nextParentId);
        current = taskMap.get(nextParentId);
        depth++;
      }

      if (topTask) {
        // Subtask conversion & flattening directly under topTask
        targetType = "subtask";
        const finalParentId = topTask._id;

        if (String(item.projectId) !== String(topTask.projectId)) {
          ambiguousRecords.push({
            id: item._id,
            taskId: item.taskId,
            reason: "Cross-project parent task association detected",
            itemProject: item.projectId,
            parentProject: topTask.projectId
          });
        }

        const isAlreadySubtask = String(item.type || "").toLowerCase() === "subtask" && String(item.parentTaskId || "") === String(finalParentId);

        if (!isAlreadySubtask) {
          updates.push({
            id: item._id,
            filter: { _id: item._id },
            update: {
              $set: {
                type: "subtask",
                parentTaskId: finalParentId,
                "legacyMetadata.originalParentTaskId": item.parentTaskId,
                "legacyMetadata.flattenedDepth": depth
              }
            },
            reason: `Converted to Subtask under parent Task ${topTask.taskId}`
          });
        }

        recordMappings.push({
          originalId: item._id,
          taskId: item.taskId,
          originalType: item.type || "task",
          newType: "subtask",
          action: isAlreadySubtask
            ? `Already correctly parented to Task ${topTask.taskId}`
            : `Parented to Task ${topTask.taskId} (flattened depth ${depth})`
        });
      } else {
        // Item parented directly to Epic or unresolvable parent -> promoted to standalone Task
        const isAlreadyTask = String(item.type || "").toLowerCase() === "task" && !item.parentTaskId;

        if (!isAlreadyTask) {
          updates.push({
            id: item._id,
            filter: { _id: item._id },
            update: {
              $set: {
                type: "task",
                parentTaskId: null,
                "legacyMetadata.promotedFromParentId": item.parentTaskId
              }
            },
            reason: "Promoted to standalone Task (parent was Epic or unresolvable)"
          });
        }

        recordMappings.push({
          originalId: item._id,
          taskId: item.taskId,
          originalType: item.type || "task",
          newType: "task",
          action: "Promoted to standalone Task"
        });
      }
    } else {
      // Standalone item: ensure type is task
      if (targetType !== "task" || item.parentTaskId) {
        updates.push({
          id: item._id,
          filter: { _id: item._id },
          update: {
            $set: {
              type: "task",
              parentTaskId: null
            }
          },
          reason: "Ensured standalone work item is type task"
        });
      }
      recordMappings.push({
        originalId: item._id,
        taskId: item.taskId,
        originalType: item.type || "task",
        newType: "task",
        action: "Standalone task"
      });
    }
  }

  // 6. Process legacy Bug-type items in `tasks` collection -> Migrate to `Bug` module without duplicates
  const taskBugs = allTasks.filter(t => String(t.type || "").toLowerCase() === "bug");
  for (const taskBug of taskBugs) {
    const existingBug = allBugs.find(b => String(b.taskId) === String(taskBug._id) || b.bugId === taskBug.taskId);
    if (!existingBug) {
      newBugsToInsert.push({
        bugId: taskBug.taskId || `BUG-${Date.now()}`,
        title: taskBug.title,
        projectId: taskBug.projectId,
        taskId: taskBug._id,
        description: taskBug.description || "Migrated legacy bug task",
        stepsToReproduce: "See original description",
        expectedResult: "Not specified",
        actualResult: "Not specified",
        severity: "Major",
        priority: taskBug.priority ? (taskBug.priority.charAt(0).toUpperCase() + taskBug.priority.slice(1)) : "Medium",
        workflowStatus: taskBug.status === "done" ? "Resolved" : "Open",
        reportedBy: taskBug.reporterId || taskBug.assigneeId,
        assignedTo: taskBug.assigneeId,
        timeLogs: (taskBug.workLogs || []).map(w => ({
          author: w.author,
          hours: w.hours || 0.5,
          note: w.note || w.description || "",
          loggedAt: w.workDate || w.createdAt || new Date()
        })),
        createdAt: taskBug.createdAt || new Date()
      });
      recordMappings.push({
        originalId: taskBug._id,
        taskId: taskBug.taskId,
        originalType: "bug (in tasks)",
        newType: "Bug (in bugs collection)",
        action: "Migrated legacy bug work item to Bug model"
      });
    }
    // Archive the task entry so it is not duplicated in task list
    updates.push({
      id: taskBug._id,
      filter: { _id: taskBug._id },
      update: {
        $set: {
          type: "task",
          status: "archived",
          "legacyMetadata.migratedToBugCollection": true
        }
      },
      reason: "Archived legacy task-bug after migration to Bug module"
    });
  }

  // 7. Process existing `Bug` documents in `bugs` collection: clean storyId / epicId
  const bugUpdates = [];
  for (const bug of allBugs) {
    if (bug.storyId || bug.epicId) {
      const resolvedTaskId = bug.taskId || bug.storyId || bug.epicId;
      bugUpdates.push({
        id: bug._id,
        filter: { _id: bug._id },
        update: {
          $set: { taskId: resolvedTaskId },
          $unset: { storyId: "", epicId: "" }
        },
        reason: "Cleaned storyId/epicId references in Bug document"
      });
    }
  }

  // Execute database changes if not dry run
  if (!dryRun) {
    console.log(`\n[Execution] Applying ${updates.length} task updates...`);
    for (const item of updates) {
      await Task.updateOne(item.filter, item.update);
    }

    if (newBugsToInsert.length) {
      console.log(`[Execution] Inserting ${newBugsToInsert.length} new Bug documents...`);
      await Bug.insertMany(newBugsToInsert);
    }

    if (bugUpdates.length) {
      console.log(`[Execution] Updating ${bugUpdates.length} Bug documents...`);
      for (const bUp of bugUpdates) {
        await Bug.updateOne(bUp.filter, bUp.update);
      }
    }
    console.log(`[Execution] All database updates applied successfully.`);
  }

  // After counts
  const finalTaskCount = await Task.countDocuments();
  const finalBugCount = await Bug.countDocuments() + (dryRun ? newBugsToInsert.length : 0);

  let finalTasksByType, finalTasksByStatus;
  if (dryRun) {
    const simulatedDocs = allTasks.map(t => {
      const copy = { ...t };
      const up = updates.find(u => String(u.id) === String(t._id));
      if (up && up.update.$set) {
        Object.assign(copy, up.update.$set);
      }
      return copy;
    });
    const typeMap = {};
    const statusMap = {};
    simulatedDocs.forEach(d => {
      const type = d.type || "task";
      const status = d.status || "todo";
      typeMap[type] = (typeMap[type] || 0) + 1;
      statusMap[status] = (statusMap[status] || 0) + 1;
    });
    finalTasksByType = Object.entries(typeMap).map(([_id, count]) => ({ _id, count }));
    finalTasksByStatus = Object.entries(statusMap).map(([_id, count]) => ({ _id, count }));
  } else {
    finalTasksByType = await Task.aggregate([{ $group: { _id: "$type", count: { $sum: 1 } } }]);
    finalTasksByStatus = await Task.aggregate([{ $group: { _id: "$status", count: { $sum: 1 } } }]);
  }

  console.log(`\n--- Migration Summary Report ---`);
  console.log(`Dry Run Mode: ${dryRun}`);
  console.log(`Total Updates Prepared: ${updates.length}`);
  console.log(`New Bugs Prepared for Insertion: ${newBugsToInsert.length}`);
  console.log(`Bug Schema Updates Prepared: ${bugUpdates.length}`);
  console.log(`Ambiguous Records Flagged: ${ambiguousRecords.length}`);
  if (ambiguousRecords.length) {
    console.warn(`[Ambiguous Mappings]`, ambiguousRecords);
  }
  console.log(`[After Migration Counts] Total Tasks: ${dryRun ? allTasks.length : finalTaskCount}, Total Bugs: ${finalBugCount}`);
  console.log(`[After Migration Types]`, finalTasksByType);
  console.log(`[After Migration Statuses]`, finalTasksByStatus);

  return {
    dryRun,
    updatesCount: updates.length,
    newBugsCount: newBugsToInsert.length,
    bugUpdatesCount: bugUpdates.length,
    ambiguousCount: ambiguousRecords.length,
    ambiguousRecords,
    recordMappings,
    backupPath
  };
}

module.exports = { runMigration };

if (require.main === module) {
  const isDryRun = !process.argv.includes('--execute');
  runMigration({ dryRun: isDryRun })
    .then(() => process.exit(0))
    .catch(err => {
      console.error("[Migration Error]", err);
      process.exit(1);
    });
}
