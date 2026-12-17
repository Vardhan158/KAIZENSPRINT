/**
 * Employee Archive & Session Invalidation Verification Test
 * Verifies that archiving an employee correctly invalidates their sessions and protects data.
 */

const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../.env') });
const assert = require('assert');
const mongoose = require('mongoose');
const http = require('http');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const { getDbUri } = require('../config/db');
const User = require('../models/User');
const RefreshToken = require('../src/database/models/RefreshToken');
const app = require('../src/app');
const { JWT_SECRET } = require('../middleware/auth');
const EmployeeService = require('../services/EmployeeService');

async function verifyEmployeeArchive() {
  const dbUri = getDbUri();
  console.log(`[Archive Verification] Connecting to MongoDB: ${dbUri}`);
  await mongoose.connect(dbUri, { useNewUrlParser: true, useUnifiedTopology: true });

  const admin = await User.findOne({ role: /^admin$/i });
  assert.ok(admin, 'Admin user required');
  const adminToken = jwt.sign({ id: admin._id, email: admin.email, role: 'admin', name: admin.name, version: admin.tokenVersion || 0 }, JWT_SECRET, { expiresIn: '1h' });

  const server = http.createServer(app);
  await new Promise(resolve => server.listen(0, resolve));
  const port = server.address().port;
  const baseURL = `http://127.0.0.1:${port}`;

  const results = {
    tokenRejectedAfterArchive: { expected: 'HTTP 403/401', actual: 'PENDING', result: 'FAIL' },
    refreshRejectedAfterArchive: { expected: 'HTTP 401', actual: 'PENDING', result: 'FAIL' },
    loginBlockedAfterArchive: { expected: 'HTTP 403', actual: 'PENDING', result: 'FAIL' },
    historicalDataPreserved: { expected: 'Record Preserved', actual: 'PENDING', result: 'FAIL' },
    otherSessionsUnaffected: { expected: 'HTTP 200', actual: 'PENDING', result: 'FAIL' }
  };

  try {
    // 1. Create a test employee
    const testEmail = `archive-test-${Date.now()}@test.invalid`;
    const passwordHash = await bcrypt.hash('Password123!', 10);
    const targetEmployee = await User.create({
      name: 'Archive Test Employee',
      email: testEmail,
      password: passwordHash,
      passwordHash: passwordHash,
      role: 'employee',
      accountStatus: 'Active',
      status: 'ACTIVE'
    });

    // 2. Login as test employee to get token & refresh token
    const loginRes = await fetch(`${baseURL}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: testEmail, password: 'Password123!' })
    });
    const loginData = await loginRes.json();
    assert.ok(loginRes.ok && loginData.token, 'Employee login must succeed initially');
    const empToken = loginData.token;
    const refreshToken = loginData.refreshToken;

    // Create another active employee to test unrelated session preservation
    const otherEmail = `other-emp-${Date.now()}@test.invalid`;
    const otherEmployee = await User.create({
      name: 'Other Active Employee',
      email: otherEmail,
      password: passwordHash,
      passwordHash: passwordHash,
      role: 'employee',
      accountStatus: 'Active',
      status: 'ACTIVE'
    });
    const otherLoginRes = await fetch(`${baseURL}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: otherEmail, password: 'Password123!' })
    });
    const otherLoginData = await otherLoginRes.json();
    const otherToken = otherLoginData.token;

    // 3. Archive target employee via EmployeeService.deleteEmployee
    await EmployeeService.deleteEmployee(targetEmployee._id, { id: admin._id, name: admin.name });

    // 4. Verify access token is rejected (HTTP 403/401)
    const accessCheck = await fetch(`${baseURL}/api/users/profile`, {
      headers: { Authorization: `Bearer ${empToken}` }
    });
    results.tokenRejectedAfterArchive.actual = `HTTP ${accessCheck.status}`;
    if (accessCheck.status === 403 || accessCheck.status === 401) {
      results.tokenRejectedAfterArchive.result = 'PASS';
    }

    // 5. Verify refresh token cannot generate new access token
    const refreshCheck = await fetch(`${baseURL}/api/v1/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken })
    });
    results.refreshRejectedAfterArchive.actual = `HTTP ${refreshCheck.status}`;
    if (refreshCheck.status === 401) {
      results.refreshRejectedAfterArchive.result = 'PASS';
    }

    // 6. Verify archived employee cannot authenticate again (Login blocked with HTTP 403)
    const reloginRes = await fetch(`${baseURL}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: testEmail, password: 'Password123!' })
    });
    results.loginBlockedAfterArchive.actual = `HTTP ${reloginRes.status}`;
    if (reloginRes.status === 403) {
      results.loginBlockedAfterArchive.result = 'PASS';
    }

    // 7. Verify historical data remains preserved in MongoDB (deletedAt set, accountStatus 'Archived')
    const dbRecord = await User.findById(targetEmployee._id).lean();
    if (dbRecord && dbRecord.deletedAt && dbRecord.accountStatus === 'Archived') {
      results.historicalDataPreserved.actual = 'Preserved (deletedAt set)';
      results.historicalDataPreserved.result = 'PASS';
    }

    // 8. Verify other employees' sessions remain unaffected
    const otherAccessCheck = await fetch(`${baseURL}/api/users/profile`, {
      headers: { Authorization: `Bearer ${otherToken}` }
    });
    results.otherSessionsUnaffected.actual = `HTTP ${otherAccessCheck.status}`;
    if (otherAccessCheck.ok) {
      results.otherSessionsUnaffected.result = 'PASS';
    }

  } catch (err) {
    console.error('[Archive Test Error]', err);
  } finally {
    await new Promise(resolve => server.close(resolve));
    await mongoose.disconnect();
  }

  console.log('==================================================');
  console.log('EMPLOYEE ARCHIVE & SESSION INVALIDATION REPORT');
  console.log('==================================================');
  for (const [key, val] of Object.entries(results)) {
    console.log(`- ${key.padEnd(32)} | Expected: ${val.expected.padEnd(22)} | Actual: ${val.actual.padEnd(22)} | Result: [${val.result}]`);
  }
  console.log('==================================================');

  const allPassed = Object.values(results).every(r => r.result === 'PASS');
  console.log(`OVERALL ARCHIVE VERIFICATION RESULT: ${allPassed ? 'PASS' : 'FAIL'}`);
  if (!allPassed) process.exitCode = 1;
}

if (require.main === module) {
  verifyEmployeeArchive().catch(err => {
    console.error('[Test Suite FAIL]', err);
    process.exit(1);
  });
}

module.exports = { verifyEmployeeArchive };
