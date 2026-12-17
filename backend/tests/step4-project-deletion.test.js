/**
 * Project Deletion Dependency Protection Verification Test Suite
 * Verifies that projects without dependencies can be deleted (HTTP 200),
 * while projects with active sprints or tasks are protected (HTTP 409),
 * running exclusively against an isolated test database.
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

async function verifyProjectDeletion() {
  const dbUri = getDbUri().replace(/\/[^/?]+(\?|$)/, '/kaizensprint_project_delete_test$1');
  console.log(`[Project Deletion Test] Connecting to isolated test database: ${dbUri}`);
  await mongoose.connect(dbUri, { useNewUrlParser: true, useUnifiedTopology: true });
  assert.match(mongoose.connection.name, /test/i, 'Fail-fast protection: Must connect to an isolated test database');

  // Clean test database
  await Promise.all([Project.deleteMany({}), Sprint.deleteMany({}), Task.deleteMany({}), User.deleteMany({})]);

  const admin = await User.create({ name: 'Delete Admin', email: 'delete-admin@test.invalid', role: 'admin', accountStatus: 'Active', status: 'ACTIVE' });
  const adminToken = jwt.sign({ id: admin._id, email: admin.email, role: 'admin', name: admin.name, version: admin.tokenVersion || 0 }, JWT_SECRET, { expiresIn: '1h' });

  const server = http.createServer(app);
  await new Promise(resolve => server.listen(0, resolve));
  const port = server.address().port;
  const baseURL = `http://127.0.0.1:${port}`;

  const results = {
    deleteCleanProject: { expected: 'HTTP 200', actual: 'PENDING', result: 'FAIL' },
    protectProjectWithSprint: { expected: 'HTTP 409', actual: 'PENDING', result: 'FAIL' },
    protectProjectWithTask: { expected: 'HTTP 409', actual: 'PENDING', result: 'FAIL' },
    employeesUnaffected: { expected: 'Unaffected', actual: 'PENDING', result: 'FAIL' }
  };

  try {
    // 1. Create clean project (no tasks, no sprints)
    const cleanProj = await Project.create({
      name: 'Clean Project',
      key: 'CLN',
      lead: admin._id,
      sprintIds: []
    });

    const delCleanRes = await fetch(`${baseURL}/api/projects/${cleanProj._id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    results.deleteCleanProject.actual = `HTTP ${delCleanRes.status}`;
    if (delCleanRes.ok) {
      results.deleteCleanProject.result = 'PASS';
    }

    // 2. Create project with sprint
    const sprintProj = await Project.create({
      name: 'Sprint Protected Project',
      key: 'SPR',
      lead: admin._id,
      sprintIds: []
    });
    const sprint = await Sprint.create({
      name: 'Active Sprint',
      goal: 'Delivery',
      status: 'active',
      projectId: sprintProj._id,
      startDate: '2026-06-01',
      endDate: '2026-06-15'
    });
    sprintProj.sprintIds = [sprint._id];
    await sprintProj.save();

    const delSprintProjRes = await fetch(`${baseURL}/api/projects/${sprintProj._id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    results.protectProjectWithSprint.actual = `HTTP ${delSprintProjRes.status}`;
    if (delSprintProjRes.status === 409) {
      results.protectProjectWithSprint.result = 'PASS';
    }

    // 3. Create project with task
    const taskProj = await Project.create({
      name: 'Task Protected Project',
      key: 'TSK',
      lead: admin._id,
      sprintIds: []
    });
    const taskSprint = await Sprint.create({
      name: 'Task Sprint',
      goal: 'Task Delivery',
      status: 'active',
      projectId: taskProj._id,
      startDate: '2026-06-01',
      endDate: '2026-06-15'
    });
    taskProj.sprintIds = [taskSprint._id];
    await taskProj.save();

    await Task.create({
      taskId: 'TSK-1',
      title: 'Unfinished Task',
      projectId: taskProj._id,
      sprintId: taskSprint._id,
      status: 'todo',
      assigneeId: admin._id,
      storyPoints: 3,
      dueDate: '2026-12-31'
    });

    const delTaskProjRes = await fetch(`${baseURL}/api/projects/${taskProj._id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    results.protectProjectWithTask.actual = `HTTP ${delTaskProjRes.status}`;
    if (delTaskProjRes.status === 409) {
      results.protectProjectWithTask.result = 'PASS';
    }

    // 4. Verify employee accounts remain unaffected
    const adminExists = await User.findById(admin._id);
    if (adminExists) {
      results.employeesUnaffected.actual = 'Admin/Employee intact';
      results.employeesUnaffected.result = 'PASS';
    }

  } catch (err) {
    console.error('[Project Deletion Test Error]', err);
  } finally {
    await new Promise(resolve => server.close(resolve));
    await mongoose.disconnect();
  }

  console.log('==================================================');
  console.log('PROJECT DELETION DEPENDENCY PROTECTION REPORT');
  console.log('==================================================');
  for (const [key, val] of Object.entries(results)) {
    console.log(`- ${key.padEnd(28)} | Expected: ${val.expected.padEnd(14)} | Actual: ${val.actual.padEnd(14)} | Result: [${val.result}]`);
  }
  console.log('==================================================');

  const allPassed = Object.values(results).every(r => r.result === 'PASS');
  console.log(`OVERALL PROJECT DELETION VERIFICATION: ${allPassed ? 'PASS' : 'FAIL'}`);
  if (!allPassed) process.exitCode = 1;
}

if (require.main === module) {
  verifyProjectDeletion().catch(err => {
    console.error('[Test FAIL]', err);
    process.exit(1);
  });
}

module.exports = { verifyProjectDeletion };
