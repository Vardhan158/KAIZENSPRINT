/**
 * Epic Status Management Verification Test Suite
 * Verifies that Epics can only be marked as Done when at least one child issue exists
 * and all linked child issues are completed against an isolated test database.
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

async function verifyEpicStatus() {
  const dbUri = getDbUri().replace(/\/[^/?]+(\?|$)/, '/kaizensprint_epic_status_test$1');
  console.log(`[Epic Status Test] Connecting to isolated test database: ${dbUri}`);
  await mongoose.connect(dbUri, { useNewUrlParser: true, useUnifiedTopology: true });
  assert.match(mongoose.connection.name, /test/i, 'Fail-fast protection: Must connect to an isolated test database');

  await Promise.all([Project.deleteMany({}), Sprint.deleteMany({}), Task.deleteMany({}), User.deleteMany({})]);

  const admin = await User.create({ name: 'Status Admin', email: 'status-admin@test.invalid', role: 'admin', accountStatus: 'Active', status: 'ACTIVE' });
  const adminToken = jwt.sign({ id: admin._id, email: admin.email, role: 'admin', name: admin.name, version: admin.tokenVersion || 0 }, JWT_SECRET, { expiresIn: '1h' });

  const server = http.createServer(app);
  await new Promise(resolve => server.listen(0, resolve));
  const port = server.address().port;
  const baseURL = `http://127.0.0.1:${port}`;

  const results = {
    rejectDoneNoChildren: { expected: 'HTTP 400', actual: 'PENDING', result: 'FAIL' },
    rejectDoneUnfinishedChildren: { expected: 'HTTP 400', actual: 'PENDING', result: 'FAIL' },
    acceptDoneAllChildrenCompleted: { expected: 'HTTP 200', actual: 'PENDING', result: 'FAIL' }
  };

  try {
    const project = await Project.create({ name: 'Status Project', key: 'STAT', lead: admin._id, members: [admin._id], sprintIds: [] });
    const sprint = await Sprint.create({ name: 'Sprint S', goal: 'S', status: 'active', projectId: project.id, members: [admin._id], startDate: '2026-06-01', endDate: '2026-06-30' });
    project.sprintIds = [sprint._id];
    await project.save();

    // Create Epic
    const epicRes = await fetch(`${baseURL}/api/tasks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ title: 'Status Epic', type: 'epic', projectId: project._id })
    });
    const epic = await epicRes.json();

    // 1. Attempt to mark Epic as Done with 0 children -> Expected HTTP 400
    const doneNoChildRes = await fetch(`${baseURL}/api/tasks/${epic._id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ status: 'done' })
    });
    results.rejectDoneNoChildren.actual = `HTTP ${doneNoChildRes.status}`;
    if (doneNoChildRes.status === 400) results.rejectDoneNoChildren.result = 'PASS';

    // Create child task (todo)
    const childRes = await fetch(`${baseURL}/api/tasks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ title: 'Child Task', type: 'task', projectId: project._id, sprintId: sprint._id, dueDate: '2026-06-15', estimatedHours: 8, assigneeIds: [admin._id], parentTaskId: epic._id })
    });
    const child = await childRes.json();

    // 2. Attempt to mark Epic as Done with unfinished child -> Expected HTTP 400
    const doneUnfinishedRes = await fetch(`${baseURL}/api/tasks/${epic._id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ status: 'done' })
    });
    results.rejectDoneUnfinishedChildren.actual = `HTTP ${doneUnfinishedRes.status}`;
    if (doneUnfinishedRes.status === 400) results.rejectDoneUnfinishedChildren.result = 'PASS';

    // Complete child task
    await fetch(`${baseURL}/api/tasks/${child._id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ status: 'done' })
    });

    // 3. Attempt to mark Epic as Done with completed child -> Expected HTTP 200
    const doneValidRes = await fetch(`${baseURL}/api/tasks/${epic._id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ status: 'done' })
    });
    results.acceptDoneAllChildrenCompleted.actual = `HTTP ${doneValidRes.status}`;
    if (doneValidRes.ok) {
      results.acceptDoneAllChildrenCompleted.result = 'PASS';
    }

  } catch (err) {
    console.error('[Epic Status Test Error]', err);
  } finally {
    await new Promise(resolve => server.close(resolve));
    await mongoose.disconnect();
  }

  console.log('==================================================');
  console.log('EPIC STATUS MANAGEMENT VERIFICATION REPORT');
  console.log('==================================================');
  for (const [key, val] of Object.entries(results)) {
    console.log(`- ${key.padEnd(32)} | Expected: ${val.expected.padEnd(12)} | Actual: ${val.actual.padEnd(16)} | Result: [${val.result}]`);
  }
  console.log('==================================================');

  const allPassed = Object.values(results).every(r => r.result === 'PASS');
  console.log(`OVERALL EPIC STATUS VERIFICATION: ${allPassed ? 'PASS' : 'FAIL'}`);
  if (!allPassed) process.exitCode = 1;
}

if (require.main === module) {
  verifyEpicStatus().catch(err => {
    console.error('[Test FAIL]', err);
    process.exit(1);
  });
}

module.exports = { verifyEpicStatus };
