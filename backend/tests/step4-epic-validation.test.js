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
const Task = require('../models/Task');
const app = require('../src/app');
const { JWT_SECRET } = require('../middleware/auth');

async function verifyEpicValidation() {
  const dbUri = getDbUri().replace(/\/[^/?]+(\?|$)/, '/kaizensprint_epic_validation_test$1');
  console.log(`[Epic Validation Test] Connecting to isolated test database: ${dbUri}`);
  await mongoose.connect(dbUri, { useNewUrlParser: true, useUnifiedTopology: true });
  assert.match(mongoose.connection.name, /test/i, 'Fail-fast protection: Must connect to an isolated test database');

  await Promise.all([Project.deleteMany({}), Task.deleteMany({}), User.deleteMany({})]);

  const admin = await User.create({ name: 'Validation Admin', email: 'valid-admin@test.invalid', role: 'admin', accountStatus: 'Active', status: 'ACTIVE' });
  const adminToken = jwt.sign({ id: admin._id, email: admin.email, role: 'admin', name: admin.name, version: admin.tokenVersion || 0 }, JWT_SECRET, { expiresIn: '1h' });

  const server = http.createServer(app);
  await new Promise(resolve => server.listen(0, resolve));
  const port = server.address().port;
  const baseURL = `http://127.0.0.1:${port}`;

  const results = {
    rejectEmptyTitle: { expected: 'HTTP 400', actual: 'PENDING', result: 'FAIL' },
    rejectWhitespaceTitle: { expected: 'HTTP 400', actual: 'PENDING', result: 'FAIL' },
    rejectMissingProject: { expected: 'HTTP 400', actual: 'PENDING', result: 'FAIL' },
    rejectInvalidProject: { expected: 'HTTP 404/400', actual: 'PENDING', result: 'FAIL' },
    acceptValidEpic: { expected: 'HTTP 200', actual: 'PENDING', result: 'FAIL' },
    noRecordsOnRejection: { expected: '0 Records', actual: 'PENDING', result: 'FAIL' },
    regularTaskValidationUnaffected: { expected: 'HTTP 400', actual: 'PENDING', result: 'FAIL' }
  };

  try {
    const project = await Project.create({
      name: 'Validation Project',
      key: 'VAL',
      lead: admin._id,
      sprintIds: []
    });

    // 1. Reject empty Epic title
    const res1 = await fetch(`${baseURL}/api/tasks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ title: '', type: 'epic', projectId: project._id })
    });
    results.rejectEmptyTitle.actual = `HTTP ${res1.status}`;
    if (res1.status === 400) results.rejectEmptyTitle.result = 'PASS';

    // 2. Reject whitespace-only title
    const res2 = await fetch(`${baseURL}/api/tasks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ title: '   ', type: 'epic', projectId: project._id })
    });
    results.rejectWhitespaceTitle.actual = `HTTP ${res2.status}`;
    if (res2.status === 400) results.rejectWhitespaceTitle.result = 'PASS';

    // 3. Reject missing project ID
    const res3 = await fetch(`${baseURL}/api/tasks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ title: 'Valid Epic', type: 'epic' })
    });
    results.rejectMissingProject.actual = `HTTP ${res3.status}`;
    if (res3.status === 400) results.rejectMissingProject.result = 'PASS';

    // 4. Reject invalid or nonexistent project ID
    const fakeId = new mongoose.Types.ObjectId();
    const res4 = await fetch(`${baseURL}/api/tasks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ title: 'Valid Epic', type: 'epic', projectId: fakeId })
    });
    results.rejectInvalidProject.actual = `HTTP ${res4.status}`;
    if (res4.status === 400 || res4.status === 404) results.rejectInvalidProject.result = 'PASS';

    // 5. Accept valid Epic creation without sprint, employees, description, story points or estimated hours
    const res5 = await fetch(`${baseURL}/api/tasks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ title: 'Completely Minimal Epic', type: 'epic', projectId: project._id })
    });
    results.acceptValidEpic.actual = `HTTP ${res5.status}`;
    if (res5.ok) results.acceptValidEpic.result = 'PASS';

    // 6. Ensure rejected requests do not create database records
    const taskCount = await Task.countDocuments({});
    results.noRecordsOnRejection.actual = `${taskCount} Record(s) in DB`;
    // Only the 1 valid epic should be in DB (plus any created by test)
    if (taskCount === 1) results.noRecordsOnRejection.result = 'PASS';

    // 7. Verify existing regular task validation remains unaffected (regular task missing sprint -> rejected)
    const res7 = await fetch(`${baseURL}/api/tasks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ title: 'Regular Task Missing Sprint', type: 'task', projectId: project._id, dueDate: '2026-12-31', estimatedHours: 8 })
    });
    results.regularTaskValidationUnaffected.actual = `HTTP ${res7.status}`;
    if (res7.status === 400) results.regularTaskValidationUnaffected.result = 'PASS';

  } catch (err) {
    console.error('[Epic Validation Test Error]', err);
  } finally {
    await new Promise(resolve => server.close(resolve));
    await mongoose.disconnect();
  }

  console.log('==================================================');
  console.log('EPIC CREATION VALIDATION VERIFICATION REPORT');
  console.log('==================================================');
  for (const [key, val] of Object.entries(results)) {
    console.log(`- ${key.padEnd(32)} | Expected: ${val.expected.padEnd(12)} | Actual: ${val.actual.padEnd(16)} | Result: [${val.result}]`);
  }
  console.log('==================================================');

  const allPassed = Object.values(results).every(r => r.result === 'PASS');
  console.log(`OVERALL EPIC VALIDATION VERIFICATION: ${allPassed ? 'PASS' : 'FAIL'}`);
  if (!allPassed) process.exitCode = 1;
}

if (require.main === module) {
  verifyEpicValidation().catch(err => {
    console.error('[Test FAIL]', err);
    process.exit(1);
  });
}

module.exports = { verifyEpicValidation };
