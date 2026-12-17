/**
 * Epic Parent-Child Validation & Progress Verification Test Suite
 * Verifies Epic-to-Epic rejection, cross-project parent rejection,
 * and 0% -> 50% -> 100% progress tracking against an isolated test database.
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

async function verifyEpicParentChild() {
  const dbUri = getDbUri().replace(/\/[^/?]+(\?|$)/, '/kaizensprint_epic_parent_child_test$1');
  console.log(`[Epic Parent-Child Test] Connecting to isolated test database: ${dbUri}`);
  await mongoose.connect(dbUri, { useNewUrlParser: true, useUnifiedTopology: true });
  assert.match(mongoose.connection.name, /test/i, 'Fail-fast protection: Must connect to an isolated test database');

  await Promise.all([Project.deleteMany({}), Sprint.deleteMany({}), Task.deleteMany({}), User.deleteMany({})]);

  const admin = await User.create({ name: 'ParentChild Admin', email: 'pc-admin@test.invalid', role: 'admin', accountStatus: 'Active', status: 'ACTIVE' });
  const adminToken = jwt.sign({ id: admin._id, email: admin.email, role: 'admin', name: admin.name, version: admin.tokenVersion || 0 }, JWT_SECRET, { expiresIn: '1h' });

  const server = http.createServer(app);
  await new Promise(resolve => server.listen(0, resolve));
  const port = server.address().port;
  const baseURL = `http://127.0.0.1:${port}`;

  const results = {
    rejectEpicToEpicCreation: { expected: 'HTTP 400', actual: 'PENDING', result: 'FAIL' },
    rejectEpicToEpicUpdate: { expected: 'HTTP 400', actual: 'PENDING', result: 'FAIL' },
    rejectCrossProjectParent: { expected: 'HTTP 400', actual: 'PENDING', result: 'FAIL' },
    progressTracking0Percent: { expected: '0%', actual: 'PENDING', result: 'FAIL' },
    progressTracking50Percent: { expected: '50%', actual: 'PENDING', result: 'FAIL' },
    progressTracking100Percent: { expected: '100%', actual: 'PENDING', result: 'FAIL' }
  };

  try {
    const projectA = await Project.create({ name: 'Project A', key: 'PROJA', lead: admin._id, members: [admin._id], sprintIds: [] });
    const projectB = await Project.create({ name: 'Project B', key: 'PROJB', lead: admin._id, members: [admin._id], sprintIds: [] });

    const sprintA = await Sprint.create({ name: 'Sprint A', goal: 'A', status: 'active', projectId: projectA._id, members: [admin._id], startDate: '2026-06-01', endDate: '2026-06-30' });
    projectA.sprintIds = [sprintA._id];
    await projectA.save();

    // 1. Create Epic 1
    const epic1Res = await fetch(`${baseURL}/api/tasks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ title: 'Epic One', type: 'epic', projectId: projectA._id })
    });
    const epic1 = await epic1Res.json();

    // 2. Reject Epic-to-Epic nesting during creation (Epic 2 parented to Epic 1)
    const epic2Res = await fetch(`${baseURL}/api/tasks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ title: 'Epic Two', type: 'epic', projectId: projectA._id, parentTaskId: epic1._id })
    });
    results.rejectEpicToEpicCreation.actual = `HTTP ${epic2Res.status}`;
    if (epic2Res.status === 400) results.rejectEpicToEpicCreation.result = 'PASS';

    // Create a regular task
    const regularTaskRes = await fetch(`${baseURL}/api/tasks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ title: 'Regular Task', type: 'task', projectId: projectA._id, sprintId: sprintA._id, dueDate: '2026-06-15', estimatedHours: 8, assigneeIds: [admin._id] })
    });
    const regularTask = await regularTaskRes.json();
    assert.ok(regularTaskRes.ok, `Regular task creation failed: ${JSON.stringify(regularTask)}`);

    // 3. Reject Epic-to-Epic nesting during editing (updating regularTask type to epic with parent Epic 1)
    const updateToEpicRes = await fetch(`${baseURL}/api/tasks/${regularTask._id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ type: 'epic', parentTaskId: epic1._id })
    });
    results.rejectEpicToEpicUpdate.actual = `HTTP ${updateToEpicRes.status}`;
    if (updateToEpicRes.status === 400) results.rejectEpicToEpicUpdate.result = 'PASS';

    // 4. Reject cross-project parent associations (Task in Project B parented to Epic in Project A)
    const crossProjTaskRes = await fetch(`${baseURL}/api/tasks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ title: 'Cross Project Task', type: 'task', projectId: projectB._id, sprintId: sprintA._id, dueDate: '2026-06-15', estimatedHours: 8, assigneeIds: [admin._id], parentTaskId: epic1._id })
    });
    results.rejectCrossProjectParent.actual = `HTTP ${crossProjTaskRes.status}`;
    if (crossProjTaskRes.status === 400 || crossProjTaskRes.status === 404) results.rejectCrossProjectParent.result = 'PASS';

    // 5. Link two valid child issues to Epic 1 and verify progress: 0% -> 50% -> 100%
    const child1Res = await fetch(`${baseURL}/api/tasks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ title: 'Child 1', type: 'task', projectId: projectA._id, sprintId: sprintA._id, dueDate: '2026-06-15', estimatedHours: 8, assigneeIds: [admin._id], parentTaskId: epic1._id })
    });
    const child1 = await child1Res.json();
    assert.ok(child1Res.ok, `Child 1 creation failed: ${JSON.stringify(child1)}`);

    const child2Res = await fetch(`${baseURL}/api/tasks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ title: 'Child 2', type: 'task', projectId: projectA._id, sprintId: sprintA._id, dueDate: '2026-06-15', estimatedHours: 8, assigneeIds: [admin._id], parentTaskId: epic1._id })
    });
    const child2 = await child2Res.json();
    assert.ok(child2Res.ok, `Child 2 creation failed: ${JSON.stringify(child2)}`);

    // Fetch tasks to calculate progress
    let allTasks = await Task.find({ projectId: projectA._id }).lean();
    let epicChildren = allTasks.filter(t => String(t.parentTaskId?._id || t.parentTaskId || '') === String(epic1._id));
    let completedCount = epicChildren.filter(t => String(t.status || '').toLowerCase() === 'done').length;
    let progress = epicChildren.length ? Math.round((completedCount / epicChildren.length) * 100) : 0;

    results.progressTracking0Percent.actual = `${progress}% (${completedCount}/${epicChildren.length})`;
    if (progress === 0 && completedCount === 0 && epicChildren.length === 2) {
      results.progressTracking0Percent.result = 'PASS';
    }

    // Complete Child 1 -> 50%
    await fetch(`${baseURL}/api/tasks/${child1._id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ status: 'done' })
    });

    allTasks = await Task.find({ projectId: projectA._id }).lean();
    epicChildren = allTasks.filter(t => String(t.parentTaskId?._id || t.parentTaskId || '') === String(epic1._id));
    completedCount = epicChildren.filter(t => String(t.status || '').toLowerCase() === 'done').length;
    progress = epicChildren.length ? Math.round((completedCount / epicChildren.length) * 100) : 0;

    results.progressTracking50Percent.actual = `${progress}% (${completedCount}/${epicChildren.length})`;
    if (progress === 50 && completedCount === 1) {
      results.progressTracking50Percent.result = 'PASS';
    }

    // Complete Child 2 -> 100%
    await fetch(`${baseURL}/api/tasks/${child2._id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ status: 'done' })
    });

    allTasks = await Task.find({ projectId: projectA._id }).lean();
    epicChildren = allTasks.filter(t => String(t.parentTaskId?._id || t.parentTaskId || '') === String(epic1._id));
    completedCount = epicChildren.filter(t => String(t.status || '').toLowerCase() === 'done').length;
    progress = epicChildren.length ? Math.round((completedCount / epicChildren.length) * 100) : 0;

    results.progressTracking100Percent.actual = `${progress}% (${completedCount}/${epicChildren.length})`;
    if (progress === 100 && completedCount === 2) {
      results.progressTracking100Percent.result = 'PASS';
    }

  } catch (err) {
    console.error('[Epic Parent-Child Test Error]', err);
  } finally {
    await new Promise(resolve => server.close(resolve));
    await mongoose.disconnect();
  }

  console.log('==================================================');
  console.log('EPIC PARENT-CHILD & PROGRESS VERIFICATION REPORT');
  console.log('==================================================');
  for (const [key, val] of Object.entries(results)) {
    console.log(`- ${key.padEnd(30)} | Expected: ${val.expected.padEnd(12)} | Actual: ${val.actual.padEnd(16)} | Result: [${val.result}]`);
  }
  console.log('==================================================');

  const allPassed = Object.values(results).every(r => r.result === 'PASS');
  console.log(`OVERALL EPIC PARENT-CHILD VERIFICATION: ${allPassed ? 'PASS' : 'FAIL'}`);
  if (!allPassed) process.exitCode = 1;
}

if (require.main === module) {
  verifyEpicParentChild().catch(err => {
    console.error('[Test FAIL]', err);
    process.exit(1);
  });
}

module.exports = { verifyEpicParentChild };
