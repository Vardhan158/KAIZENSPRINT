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

async function verifyEpicAssociation() {
  const dbUri = getDbUri().replace(/\/[^/?]+(\?|$)/, '/kaizensprint_epic_association_test$1');
  console.log(`[Epic Association Test] Connecting to isolated test database: ${dbUri}`);
  await mongoose.connect(dbUri, { useNewUrlParser: true, useUnifiedTopology: true });
  assert.match(mongoose.connection.name, /test/i, 'Fail-fast protection: Must connect to an isolated test database');

  await Promise.all([Project.deleteMany({}), Sprint.deleteMany({}), Task.deleteMany({}), User.deleteMany({})]);

  const admin = await User.create({ name: 'Assoc Admin', email: 'assoc-admin@test.invalid', role: 'admin', accountStatus: 'Active', status: 'ACTIVE' });
  const employeeA = await User.create({ name: 'Employee A', email: 'emp-a@test.invalid', role: 'employee', accountStatus: 'Active', status: 'ACTIVE' });
  const employeeB = await User.create({ name: 'Employee B', email: 'emp-b@test.invalid', role: 'employee', accountStatus: 'Active', status: 'ACTIVE' });

  const adminToken = jwt.sign({ id: admin._id, email: admin.email, role: 'admin', name: admin.name, version: admin.tokenVersion || 0 }, JWT_SECRET, { expiresIn: '1h' });

  const server = http.createServer(app);
  await new Promise(resolve => server.listen(0, resolve));
  const port = server.address().port;
  const baseURL = `http://127.0.0.1:${port}`;

  const results = {
    epicProjectBacklogScoped: { expected: 'Scoped correctly', actual: 'PENDING', result: 'FAIL' },
    rejectUnrelatedEmployee: { expected: 'HTTP 400', actual: 'PENDING', result: 'FAIL' },
    rejectCrossProjectSprint: { expected: 'HTTP 400', actual: 'PENDING', result: 'FAIL' },
    rejectNonexistentProject: { expected: 'HTTP 404/400', actual: 'PENDING', result: 'FAIL' },
    projectSpecificIdGeneration: { expected: 'PRJ-1 format', actual: 'PENDING', result: 'FAIL' },
    noOrphanRecordsOnRejection: { expected: 'No Extra Records', actual: 'PENDING', result: 'FAIL' }
  };

  try {
    const projectA = await Project.create({ name: 'Project A', key: 'PROJA', lead: admin._id, members: [admin._id, employeeA._id], sprintIds: [] });
    const projectB = await Project.create({ name: 'Project B', key: 'PROJB', lead: admin._id, members: [admin._id, employeeB._id], sprintIds: [] });

    const sprintB = await Sprint.create({ name: 'Sprint B', goal: 'B', status: 'planned', projectId: projectB._id, members: [admin._id, employeeB._id] });
    projectB.sprintIds = [sprintB._id];
    await projectB.save();

    // 1. Verify Epic ID generation (PRJ prefix) and project association
    const epicRes = await fetch(`${baseURL}/api/tasks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ title: 'Project A Epic', type: 'epic', projectId: projectA._id })
    });
    const epicJson = await epicRes.json();
    if (epicRes.ok && epicJson.taskId.startsWith('PROJA-') && String(epicJson.projectId) === String(projectA._id)) {
      results.projectSpecificIdGeneration.result = 'PASS';
      results.projectSpecificIdGeneration.actual = epicJson.taskId;
    }

    // Verify backlog scoping (Epic in Project A does not appear when querying Project B tasks)
    const tasksRes = await fetch(`${baseURL}/api/tasks`, {
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    const tasksJson = await tasksRes.json();
    const projATasks = tasksJson.filter(t => String(t.projectId?._id || t.projectId) === String(projectA._id));
    const projBTasks = tasksJson.filter(t => String(t.projectId?._id || t.projectId) === String(projectB._id));
    if (projATasks.length === 1 && projBTasks.length === 0) {
      results.epicProjectBacklogScoped.result = 'PASS';
      results.epicProjectBacklogScoped.actual = 'Correctly scoped';
    }

    // 2. Reject employee assignments from unrelated projects (Employee B is in Project B, assigning to Project A epic)
    const empRes = await fetch(`${baseURL}/api/tasks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ title: 'Invalid Assignee Epic', type: 'epic', projectId: projectA._id, assigneeIds: [employeeB._id] })
    });
    results.rejectUnrelatedEmployee.actual = `HTTP ${empRes.status}`;
    if (empRes.status === 400) results.rejectUnrelatedEmployee.result = 'PASS';

    // 3. Reject sprint assignments belonging to another project (Sprint B belongs to Project B, assigned to Project A task/epic)
    const sprintRes = await fetch(`${baseURL}/api/tasks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ title: 'Invalid Sprint Task', type: 'task', projectId: projectA._id, sprintId: sprintB._id, dueDate: '2026-12-31', estimatedHours: 8, assigneeIds: [employeeA._id] })
    });
    results.rejectCrossProjectSprint.actual = `HTTP ${sprintRes.status}`;
    if (sprintRes.status === 400) results.rejectCrossProjectSprint.result = 'PASS';

    // 4. Reject nonexistent project references
    const fakeProjId = new mongoose.Types.ObjectId();
    const projRes = await fetch(`${baseURL}/api/tasks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ title: 'Fake Project Epic', type: 'epic', projectId: fakeProjId })
    });
    results.rejectNonexistentProject.actual = `HTTP ${projRes.status}`;
    if (projRes.status === 404 || projRes.status === 400) results.rejectNonexistentProject.result = 'PASS';

    // 6. Verify rejected requests do not create or modify database records (only 1 valid epic should exist)
    const totalTasksInDb = await Task.countDocuments({});
    results.noOrphanRecordsOnRejection.actual = `${totalTasksInDb} record(s)`;
    if (totalTasksInDb === 1) results.noOrphanRecordsOnRejection.result = 'PASS';

  } catch (err) {
    console.error('[Epic Association Test Error]', err);
  } finally {
    await new Promise(resolve => server.close(resolve));
    await mongoose.disconnect();
  }

  console.log('==================================================');
  console.log('EPIC ASSOCIATION & ISOLATION VERIFICATION REPORT');
  console.log('==================================================');
  for (const [key, val] of Object.entries(results)) {
    console.log(`- ${key.padEnd(30)} | Expected: ${val.expected.padEnd(16)} | Actual: ${val.actual.padEnd(20)} | Result: [${val.result}]`);
  }
  console.log('==================================================');

  const allPassed = Object.values(results).every(r => r.result === 'PASS');
  console.log(`OVERALL EPIC ASSOCIATION VERIFICATION: ${allPassed ? 'PASS' : 'FAIL'}`);
  if (!allPassed) process.exitCode = 1;
}

if (require.main === module) {
  verifyEpicAssociation().catch(err => {
    console.error('[Test FAIL]', err);
    process.exit(1);
  });
}

module.exports = { verifyEpicAssociation };
