/**
 * Step 4.2 — Project Creation Hierarchy Test Suite
 * Verifies independent project creation without a sprint, multiple sprint associations,
 * and existing project compatibility against an isolated test database.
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
const app = require('../src/app');
const { JWT_SECRET } = require('../middleware/auth');

async function testProjectHierarchy() {
  const dbUri = getDbUri();
  console.log(`[Step 4.2 Test] Connecting to isolated test database: ${dbUri}`);
  await mongoose.connect(dbUri, { useNewUrlParser: true, useUnifiedTopology: true });
  assert.match(mongoose.connection.name, /test/i, 'Fail-fast protection: Must connect to an isolated test database');

  // Clean isolated test database collections
  await Promise.all([Project.deleteMany({}), Sprint.deleteMany({}), User.deleteMany({})]);

  let admin = await User.create({ name: 'Hierarchy Admin', email: 'hierarchy-admin@test.invalid', role: 'admin', accountStatus: 'Active', status: 'ACTIVE' });
  const adminToken = jwt.sign({ id: admin._id, email: admin.email, role: 'admin', name: admin.name, version: admin.tokenVersion || 0 }, JWT_SECRET, { expiresIn: '1h' });

  const server = http.createServer(app);
  await new Promise(resolve => server.listen(0, resolve));
  const port = server.address().port;
  const baseURL = `http://127.0.0.1:${port}`;

  const results = {
    independentProjectCreation: 'FAIL',
    multiSprintAssociation: 'FAIL',
    existingProjectCompatibility: 'FAIL'
  };

  try {
    // 1. Independent project creation without an existing sprint
    const independentPayload = {
      name: 'Independent Platform Engine',
      key: 'IND',
      description: 'Project created without mandatory parent sprint.',
      lead: admin._id,
      sprintIds: []
    };

    const createRes = await fetch(`${baseURL}/api/projects`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify(independentPayload)
    });
    const createJson = await createRes.json();
    if (createRes.ok && createJson.key === 'IND' && Array.isArray(createJson.sprintIds) && createJson.sprintIds.length === 0) {
      results.independentProjectCreation = 'PASS';
    }

    // 2. Multiple sprints association
    const sprint1 = await Sprint.create({ name: 'Sprint Alpha', goal: 'Alpha', status: 'planned', projectId: createJson._id, startDate: '2026-06-01', endDate: '2026-06-15' });
    const sprint2 = await Sprint.create({ name: 'Sprint Beta', goal: 'Beta', status: 'planned', projectId: createJson._id, startDate: '2026-06-16', endDate: '2026-06-30' });

    const multiSprintRes = await fetch(`${baseURL}/api/projects/${createJson._id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ sprintIds: [sprint1._id, sprint2._id] })
    });
    const multiSprintJson = await multiSprintRes.json();
    if (multiSprintRes.ok && multiSprintJson.sprintIds.length === 2) {
      results.multiSprintAssociation = 'PASS';
    }

    // 3. Existing project compatibility (fetching projects list)
    const listRes = await fetch(`${baseURL}/api/projects`, {
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    const listJson = await listRes.json();
    if (listRes.ok && Array.isArray(listJson) && listJson.length > 0) {
      results.existingProjectCompatibility = 'PASS';
    }

  } catch (err) {
    console.error('[Step 4.2 Test Error]', err);
  } finally {
    await new Promise(resolve => server.close(resolve));
    await mongoose.disconnect();
  }

  console.log('==================================================');
  console.log('STEP 4.2 — PROJECT CREATION HIERARCHY AUDIT REPORT');
  console.log('==================================================');
  for (const [key, val] of Object.entries(results)) {
    console.log(`- ${key.padEnd(32)} | Result: [${val}]`);
  }
  console.log('==================================================');

  const allPassed = Object.values(results).every(r => r === 'PASS');
  console.log(`OVERALL STEP 4.2 RESULT: ${allPassed ? 'PASS' : 'FAIL'}`);
  if (!allPassed) process.exitCode = 1;
}

if (require.main === module) {
  testProjectHierarchy().catch(err => {
    console.error('[Test 4.2 FAIL]', err);
    process.exit(1);
  });
}

module.exports = { testProjectHierarchy };
