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

async function verifyEpicCreation() {
  const dbUri = getDbUri().replace(/\/[^/?]+(\?|$)/, '/kaizensprint_epic_test$1');
  console.log(`[Epic Creation Test] Connecting to isolated test database: ${dbUri}`);
  await mongoose.connect(dbUri, { useNewUrlParser: true, useUnifiedTopology: true });
  assert.match(mongoose.connection.name, /test/i, 'Fail-fast protection: Must connect to an isolated test database');

  await Promise.all([Project.deleteMany({}), Task.deleteMany({}), User.deleteMany({})]);

  const admin = await User.create({ name: 'Epic Admin', email: 'epic-admin@test.invalid', role: 'admin', accountStatus: 'Active', status: 'ACTIVE' });
  const adminToken = jwt.sign({ id: admin._id, email: admin.email, role: 'admin', name: admin.name, version: admin.tokenVersion || 0 }, JWT_SECRET, { expiresIn: '1h' });

  const server = http.createServer(app);
  await new Promise(resolve => server.listen(0, resolve));
  const port = server.address().port;
  const baseURL = `http://127.0.0.1:${port}`;

  const results = {
    independentEpicCreation: { expected: 'HTTP 200', actual: 'PENDING', result: 'FAIL' },
    epicWithoutSprint: { expected: 'Success', actual: 'PENDING', result: 'FAIL' },
    epicWithoutAssignee: { expected: 'Success', actual: 'PENDING', result: 'FAIL' }
  };

  try {
    const project = await Project.create({
      name: 'Epic Test Project',
      key: 'EPC',
      lead: admin._id,
      sprintIds: []
    });

    const epicPayload = {
      title: 'Core Platform Architecture Epic',
      type: 'epic',
      projectId: project._id,
      description: 'Independent epic created before sprint planning.',
      priority: 'high',
      storyPoints: 21,
      estimatedHours: 40
    };

    const createRes = await fetch(`${baseURL}/api/tasks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify(epicPayload)
    });
    const createJson = await createRes.json();
    console.log('createRes status:', createRes.status, createJson);

    results.independentEpicCreation.actual = `HTTP ${createRes.status}`;
    if (createRes.ok && createJson.type === 'epic' && !createJson.sprintId) {
      results.independentEpicCreation.result = 'PASS';
      results.epicWithoutSprint.actual = 'No Sprint required';
      results.epicWithoutSprint.result = 'PASS';
      results.epicWithoutAssignee.actual = 'No Assignees required';
      results.epicWithoutAssignee.result = 'PASS';
    }

  } catch (err) {
    console.error('[Epic Creation Test Error]', err);
  } finally {
    await new Promise(resolve => server.close(resolve));
    await mongoose.disconnect();
  }

  console.log('==================================================');
  console.log('EPIC CREATION VERIFICATION REPORT');
  console.log('==================================================');
  for (const [key, val] of Object.entries(results)) {
    console.log(`- ${key.padEnd(30)} | Expected: ${val.expected.padEnd(12)} | Actual: ${val.actual.padEnd(20)} | Result: [${val.result}]`);
  }
  console.log('==================================================');

  const allPassed = Object.values(results).every(r => r.result === 'PASS');
  console.log(`OVERALL EPIC CREATION VERIFICATION: ${allPassed ? 'PASS' : 'FAIL'}`);
  if (!allPassed) process.exitCode = 1;
}

if (require.main === module) {
  verifyEpicCreation().catch(err => {
    console.error('[Test FAIL]', err);
    process.exit(1);
  });
}

module.exports = { verifyEpicCreation };
