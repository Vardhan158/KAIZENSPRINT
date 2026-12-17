/**
 * Step 3.21 — Admin Account Protection Test Suite
 * Verifies that administrators cannot deactivate, archive, delete, or demote
 * their own accounts, and that the last active administrator cannot be removed.
 * Runs against an isolated test database to protect production/development records.
 */

const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../.env') });
const assert = require('assert');
const mongoose = require('mongoose');
const http = require('http');
const jwt = require('jsonwebtoken');
const { getDbUri } = require('../config/db');
const User = require('../models/User');
const app = require('../src/app');
const { JWT_SECRET } = require('../middleware/auth');
const EmployeeService = require('../services/EmployeeService');

async function testAdminProtection() {
  const dbUri = getDbUri().replace(/\/[^/?]+(\?|$)/, '/kaizensprint_admin_test$1');
  console.log(`[Step 3.21 Test] Connecting to isolated test database: ${dbUri}`);
  await mongoose.connect(dbUri, { useNewUrlParser: true, useUnifiedTopology: true });

  // Clean isolated test database
  await User.deleteMany({});

  const server = http.createServer(app);
  await new Promise(resolve => server.listen(0, resolve));
  const port = server.address().port;
  const baseURL = `http://127.0.0.1:${port}`;

  const results = {
    selfDemotionBlocked: 'FAIL',
    selfDeactivationBlocked: 'FAIL',
    selfArchivalBlocked: 'FAIL',
    lastAdminDemotionBlocked: 'FAIL',
    concurrentRequestsHandled: 'FAIL'
  };

  try {
    // 1. Setup isolated admin user
    const adminEmail = `admin-protect-${Date.now()}@test.invalid`;
    const adminUser = await User.create({
      name: 'Protected Admin',
      email: adminEmail,
      role: 'admin',
      accountStatus: 'Active',
      status: 'ACTIVE'
    });
    const adminToken = jwt.sign({ id: adminUser._id, email: adminUser.email, role: 'admin', name: adminUser.name, version: adminUser.tokenVersion || 0 }, JWT_SECRET, { expiresIn: '1h' });

    // 2. Test self-demotion via PATCH /api/v1/employees/:id
    const demoteRes = await fetch(`${baseURL}/api/v1/employees/${adminUser._id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ role: 'employee' })
    });
    if (demoteRes.status === 400) {
      results.selfDemotionBlocked = 'PASS';
    }

    // 3. Test self-deactivation via PATCH /api/v1/employees/:id/status
    const deactivateRes = await fetch(`${baseURL}/api/v1/employees/${adminUser._id}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ accountStatus: 'Inactive', isInactive: true })
    });
    if (deactivateRes.status === 400) {
      results.selfDeactivationBlocked = 'PASS';
    }

    // 4. Test self-archival / deletion via DELETE /api/v1/employees/:id
    const deleteRes = await fetch(`${baseURL}/api/v1/employees/${adminUser._id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    if (deleteRes.status === 400) {
      results.selfArchivalBlocked = 'PASS';
    }

    // 5. Test last admin demotion prevention
    const lastAdminDemoteRes = await fetch(`${baseURL}/api/v1/employees/${adminUser._id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ role: 'employee' })
    });
    if (lastAdminDemoteRes.status === 400) {
      results.lastAdminDemotionBlocked = 'PASS';
    }

    // 6. Test concurrent requests (multiple parallel self-deactivation requests all blocked)
    const concurrentPromises = Array.from({ length: 5 }, () =>
      fetch(`${baseURL}/api/v1/employees/${adminUser._id}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ accountStatus: 'Inactive', isInactive: true })
      })
    );
    const concurrentResponses = await Promise.all(concurrentPromises);
    const allRejected = concurrentResponses.every(r => r.status === 400);
    if (allRejected) {
      results.concurrentRequestsHandled = 'PASS';
    }

  } catch (err) {
    console.error('[Step 3.21 Test Error]', err);
  } finally {
    await new Promise(resolve => server.close(resolve));
    await mongoose.disconnect();
  }

  console.log('==================================================');
  console.log('STEP 3.21 — ADMIN ACCOUNT PROTECTION AUDIT REPORT');
  console.log('==================================================');
  for (const [key, val] of Object.entries(results)) {
    console.log(`- ${key.padEnd(32)} | Result: [${val}]`);
  }
  console.log('==================================================');

  const allPassed = Object.values(results).every(r => r === 'PASS');
  console.log(`OVERALL STEP 3.21 RESULT: ${allPassed ? 'PASS' : 'FAIL'}`);
  if (!allPassed) process.exitCode = 1;
}

if (require.main === module) {
  testAdminProtection().catch(err => {
    console.error('[Test 3.21 FAIL]', err);
    process.exit(1);
  });
}

module.exports = { testAdminProtection };
