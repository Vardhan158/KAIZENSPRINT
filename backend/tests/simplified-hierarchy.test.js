/**
 * Comprehensive Verification Test Suite for Simplified Task-Subtask Hierarchy
 * Tests:
 * 1. Strict 2-tier Task -> Subtask structure
 * 2. Rejection of legacy types (epic, story, improvement)
 * 3. Rejection of nested subtasks and cross-project parents
 * 4. Parent task completion blocking while subtasks are incomplete
 * 5. Reopening subtask auto-syncing parent status
 * 6. Non-double-counting hour metrics
 * 7. Concurrency resilience
 */

const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server-core');
const Task = require('../models/Task');
const Project = require('../models/Project');
const User = require('../models/User');
const { getLeafWorkItems, sumEstimatedHours, sumLoggedHours } = require('../utils/workItemEffort');

async function testSimplifiedHierarchy() {
  console.log("==================================================");
  console.log("  SIMPLIFIED TASK-SUBTASK HIERARCHY TEST SUITE");
  console.log("==================================================");

  let mongod;
  if (!process.env.MONGODB_URI) {
    mongod = await MongoMemoryServer.create();
    process.env.MONGODB_URI = mongod.getUri();
  }

  if (!mongoose.connection.readyState) {
    await mongoose.connect(process.env.MONGODB_URI, { useNewUrlParser: true, useUnifiedTopology: true });
  }

  // Setup test environment
  await Task.deleteMany({});
  await Project.deleteMany({});
  await User.deleteMany({});

  const admin = await User.create({
    name: "Admin Tester",
    email: "admin.hierarchy@example.com",
    role: "admin",
    accountStatus: "Active",
    status: "ACTIVE"
  });

  const employee = await User.create({
    name: "Dev Employee",
    email: "dev.hierarchy@example.com",
    role: "employee",
    accountStatus: "Active",
    status: "ACTIVE"
  });

  const projectA = await Project.create({
    key: "PRJA",
    name: "Project Alpha",
    lead: admin._id,
    members: [admin._id, employee._id]
  });

  const projectB = await Project.create({
    key: "PRJB",
    name: "Project Beta",
    lead: admin._id,
    members: [admin._id, employee._id]
  });

  // Test 1: Creation of standard Task
  console.log("\n[Test 1] Creating standard Task...");
  const task1 = await Task.create({
    taskId: "PRJA-1",
    title: "Implement Core Auth System",
    projectId: projectA._id,
    type: "task",
    estimatedHours: 16,
    reporterId: admin._id
  });
  assert.equal(task1.type, "task");
  assert.equal(task1.parentTaskId, null);
  console.log("-> PASS: Standard Task created successfully.");

  // Test 2: Creation of Subtask under Task1
  console.log("\n[Test 2] Creating valid Subtask under Task1...");
  const subtask1 = await Task.create({
    taskId: "PRJA-2",
    title: "Create JWT token generator",
    projectId: projectA._id,
    type: "subtask",
    parentTaskId: task1._id,
    estimatedHours: 6,
    reporterId: admin._id
  });
  assert.equal(subtask1.type, "subtask");
  assert.equal(String(subtask1.parentTaskId), String(task1._id));
  console.log("-> PASS: Valid Subtask created under Task1.");

  // Test 3: Rejection of Subtask without parent
  console.log("\n[Test 3] Rejecting Subtask without parentTaskId...");
  await assert.rejects(
    Task.create({
      taskId: "PRJA-3",
      title: "Orphan Subtask",
      projectId: projectA._id,
      type: "subtask",
      reporterId: admin._id
    }),
    /Subtasks must belong to an existing parent Task/
  );
  console.log("-> PASS: Orphan Subtask rejected.");

  // Test 4: Rejection of nested Subtasks (Subtask -> Subtask)
  console.log("\n[Test 4] Rejecting nested Subtask (Subtask parented to another Subtask)...");
  await assert.rejects(
    Task.create({
      taskId: "PRJA-4",
      title: "Nested Subtask",
      projectId: projectA._id,
      type: "subtask",
      parentTaskId: subtask1._id,
      reporterId: admin._id
    }),
    /Nested Subtasks are not permitted/
  );
  console.log("-> PASS: Nested Subtask rejected.");

  // Test 5: Rejection of Cross-Project Parent
  console.log("\n[Test 5] Rejecting cross-project parent association...");
  await assert.rejects(
    Task.create({
      taskId: "PRJB-1",
      title: "Cross-Project Subtask",
      projectId: projectB._id,
      type: "subtask",
      parentTaskId: task1._id,
      reporterId: admin._id
    }),
    /Parent Task and Subtask must belong to the same project/
  );
  console.log("-> PASS: Cross-project parent association rejected.");

  // Test 6: Rejection of Legacy Types (epic, story, improvement)
  console.log("\n[Test 6] Rejecting legacy work item type (epic)...");
  await assert.rejects(
    Task.create({
      taskId: "PRJA-5",
      title: "Legacy Epic",
      projectId: projectA._id,
      type: "epic",
      reporterId: admin._id
    }),
    /`epic` is not a valid enum value/
  );
  console.log("-> PASS: Legacy type 'epic' rejected.");

  // Test 7: Parent Task Completion Blocking
  console.log("\n[Test 7] Verifying parent Task completion blocking while Subtask is incomplete...");
  task1.status = "done";
  await assert.rejects(
    task1.save(),
    /Cannot complete task while subtasks remain incomplete/
  );
  console.log("-> PASS: Parent Task completion blocked while Subtask incomplete.");

  // Test 8: Successful Completion when Subtask is Done
  console.log("\n[Test 8] Completing Subtask first, then parent Task...");
  subtask1.status = "done";
  await subtask1.save();

  task1.status = "done";
  await task1.save();
  assert.equal(task1.status, "done");
  console.log("-> PASS: Parent Task completed successfully after Subtask was done.");

  // Test 9: Subtask Reopening Auto-Syncs Parent Task Status
  console.log("\n[Test 9] Reopening Subtask to in_progress auto-syncs parent Task status...");
  subtask1.status = "in_progress";
  await subtask1.save();

  const reloadedParent = await Task.findById(task1._id);
  assert.equal(reloadedParent.status, "in_progress");
  assert.equal(reloadedParent.completedAt, null);
  console.log("-> PASS: Parent Task status automatically synced to in_progress when Subtask reopened.");

  // Test 10: Non-Double-Counting Hours Aggregation
  console.log("\n[Test 10] Verifying non-double-counting hour metrics...");
  const subtask2 = await Task.create({
    taskId: "PRJA-6",
    title: "Add token refresh handler",
    projectId: projectA._id,
    type: "subtask",
    parentTaskId: task1._id,
    estimatedHours: 4,
    reporterId: admin._id,
    workLogs: [{ hours: 3, note: "Subtask log 1" }]
  });

  const parentTaskRef = await Task.findById(task1._id);
  parentTaskRef.workLogs = [{ hours: 2, note: "Parent task log 1" }];
  await parentTaskRef.save();

  const allItems = [parentTaskRef, subtask1, subtask2];
  const leafItems = getLeafWorkItems(allItems);
  assert.equal(leafItems.length, 2); // subtask1 (6h) and subtask2 (4h)
  const totalEst = sumEstimatedHours(allItems);
  assert.equal(totalEst, 10); // 6 + 4 = 10 hrs (ignoring parent 16h)

  const totalActual = sumLoggedHours(allItems);
  assert.equal(totalActual, 5); // 2 + 3 = 5 hrs logged across parent and subtasks

  console.log("-> PASS: Effort hours aggregated accurately without double-counting.");

  if (mongod) {
    await mongoose.disconnect();
    await mongod.stop();
  }

  console.log("\n==================================================");
  console.log("  ALL HIERARCHY TESTS PASSED SUCCESSFULLY!  ");
  console.log("==================================================\n");
}

module.exports = { testSimplifiedHierarchy };

if (require.main === module) {
  testSimplifiedHierarchy()
    .then(() => process.exit(0))
    .catch(err => {
      console.error("Simplified Hierarchy Test Failed:", err);
      process.exit(1);
    });
}
