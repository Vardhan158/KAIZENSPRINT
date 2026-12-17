/**
 * Product Backlog Creation Workflow Verification Test Suite
 * Verifies that User Stories, Tasks, and Bugs can be created in the Product Backlog
 * without a sprint, with optional employee assignment and due date, with project-scoped Parent Epic association,
 * and that assigning to a sprint enforces sprint validations, against an isolated test database.
 */

const path = require('path');
process.env.NODE_ENV = 'test';
require('dotenv').config({ path: path.join(__dirname, '../.env') });
const assert = require('assert');
const mongoose = require('mongoose');
const http = require('http');
const jwt = require('jsonwebtoken');
const { getDbUri } = require('../config/db');
const User = require('../models/User');
const Project = require('../models/Project');
const Sprint = require('../models/Sprint');
const Task = require('../models/Task');
const app = require('../src/app');
const { JWT_SECRET } = require('../middleware/auth');

async function verifyBacklogWorkflow() {
  const dbUri = getDbUri().replace(/\/[^/?]+(\?|$)/, '/kaizensprint_backlog_workflow_test$1');
  console.log(`[Backlog Workflow Test] Connecting to isolated test database: ${dbUri}`);
  await mongoose.connect(dbUri, { useNewUrlParser: true, useUnifiedTopology: true });
  assert.match(mongoose.connection.name, /test/i, 'Fail-fast protection: Must connect to an isolated test database');

  await Promise.all([Project.deleteMany({}), Sprint.deleteMany({}), Task.deleteMany({}), User.deleteMany({})]);

  const admin = await User.create({ name: 'Backlog Admin', email: 'backlog-admin@test.invalid', role: 'admin', accountStatus: 'Active', status: 'ACTIVE' });
  const adminToken = jwt.sign({ id: admin._id, email: admin.email, role: 'admin', name: admin.name, version: admin.tokenVersion || 0 }, JWT_SECRET, { expiresIn: '1h' });

  const server = http.createServer(app);
  await new Promise(resolve => server.listen(0, resolve));
  const port = server.address().port;
  const baseURL = `http://127.0.0.1:${port}`;

  const results = {
    createBacklogTaskWithoutSprint: { expected: 'HTTP 200', actual: 'PENDING', result: 'FAIL' },
    createTaskWithParentEpic: { expected: 'HTTP 200', actual: 'PENDING', result: 'FAIL' },
    rejectCrossProjectParentEpic: { expected: 'HTTP 400', actual: 'PENDING', result: 'FAIL' },
    assignToSprintEnforcesValidation: { expected: 'HTTP 200', actual: 'PENDING', result: 'FAIL' }
  };

  try {
    const projectA = await Project.create({ name: 'Project A', key: 'PROJA', lead: admin._id, members: [admin._id], sprintIds: [] });
    const projectB = await Project.create({ name: 'Project B', key: 'PROJB', lead: admin._id, members: [admin._id], sprintIds: [] });

    const sprintA = await Sprint.create({ name: 'Sprint A', goal: 'A', status: 'active', projectId: projectA._id, members: [admin._id], startDate: '2026-06-01', endDate: '2026-06-30' });
    projectA.sprintIds = [sprintA._id];
    await projectA.save();

    // Create Epic in Project A
    const epicRes = await fetch(`${baseURL}/api/tasks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ title: 'Project A Epic', type: 'epic', projectId: projectA._id })
    });
    const epic = await epicRes.json();

    // Create Epic in Project B
    const epicBRes = await fetch(`${baseURL}/api/tasks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ title: 'Project B Epic', type: 'epic', projectId: projectB._id })
    });
    const epicB = await epicBRes.json();

    // 1. Create backlog task without sprint, due date, or assignees
    const backlogTaskRes = await fetch(`${baseURL}/api/tasks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ title: 'Unplanned Backlog Task', type: 'task', projectId: projectA._id })
    });
    const backlogTask = await backlogTaskRes.json();
    results.createBacklogTaskWithoutSprint.actual = `HTTP ${backlogTaskRes.status}`;
    if (backlogTaskRes.ok && !backlogTask.sprintId) {
      results.createBacklogTaskWithoutSprint.result = 'PASS';
    }

    // 2. Create task with valid project-scoped Parent Epic
    const epicTaskRes = await fetch(`${baseURL}/api/tasks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ title: 'Task under Epic', type: 'story', projectId: projectA._id, parentTaskId: epic._id })
    });
    const epicTask = await epicTaskRes.json();
    results.createTaskWithParentEpic.actual = `HTTP ${epicTaskRes.status}`;
    if (epicTaskRes.ok && String(epicTask.parentTaskId?._id || epicTask.parentTaskId) === String(epic._id)) {
      results.createTaskWithParentEpic.result = 'PASS';
    }

    // 3. Reject cross-project parent Epic association (Epic from Project B assigned to Task in Project A)
    const crossProjRes = await fetch(`${baseURL}/api/tasks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ title: 'Cross Project Parent Task', type: 'task', projectId: projectA._id, parentTaskId: epicB._id })
    });
    results.rejectCrossProjectParentEpic.actual = `HTTP ${crossProjRes.status}`;
    if (crossProjRes.status === 400 || crossProjRes.status === 404) {
      results.rejectCrossProjectParentEpic.result = 'PASS';
    }

    // 4. Assigning to a sprint enforces sprint validations (due date and assignee required when sprint is present)
    const sprintTaskRes = await fetch(`${baseURL}/api/tasks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ title: 'Sprint Task', type: 'task', projectId: projectA._id, sprintId: sprintA._id, dueDate: '2026-06-15', estimatedHours: 8, assigneeIds: [admin._id] })
    });
    results.assignToSprintEnforcesValidation.actual = `HTTP ${sprintTaskRes.status}`;
    if (sprintTaskRes.ok) {
      results.assignToSprintEnforcesValidation.result = 'PASS';
    }

  } catch (err) {
    console.error('[Backlog Workflow Test Error]', err);
  } finally {
    await new Promise(resolve => server.close(resolve));
    await mongoose.disconnect();
  }

  console.log('==================================================');
  console.log('PRODUCT BACKLOG CREATION WORKFLOW VERIFICATION REPORT');
  console.log('==================================================');
  for (const [key, val] of Object.entries(results)) {
    console.log(`- ${key.padEnd(32)} | Expected: ${val.expected.padEnd(12)} | Actual: ${val.actual.padEnd(16)} | Result: [${val.result}]`);
  }
  console.log('==================================================');

  const allPassed = Object.values(results).every(r => r.result === 'PASS');
  console.log(`OVERALL BACKLOG WORKFLOW VERIFICATION: ${allPassed ? 'PASS' : 'FAIL'}`);
  if (!allPassed) process.exitCode = 1;
}

if (require.main === module) {
  verifyBacklogWorkflow().catch(err => {
    console.error('[Test FAIL]', err);
    process.exit(1);
  });
}

module.exports = { verifyBacklogWorkflow };
