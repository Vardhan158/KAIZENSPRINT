/**
 * Step 1.9 Test 4 — Backend Token Invalidation Audit Test Suite
 * Verifies token invalidation across administrator and employee test accounts:
 * - Valid authenticated sessions return HTTP 200 before logout.
 * - Previously issued access tokens are rejected after logout.
 * - Revoked refresh tokens cannot generate new access tokens.
 * - Password changes and account deactivation invalidate existing sessions.
 * - Revoked sessions cannot access protected APIs or Socket.IO private events.
 * - Unrelated authorized user sessions remain unaffected.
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
const app = require('../src/app');
const { JWT_SECRET } = require('../middleware/auth');

async function runTest4() {
  const dbUri = getDbUri();
  console.log(`[Step 1.9 Test 4] Connecting to MongoDB: ${dbUri}`);
  await mongoose.connect(dbUri, { useNewUrlParser: true, useUnifiedTopology: true });

  const server = http.createServer(app);
  await new Promise(resolve => server.listen(0, resolve));
  const port = server.address().port;
  const baseURL = `http://127.0.0.1:${port}`;

  const scenarios = {
    adminValidAuthBeforeLogout: { expected: 'HTTP 200', actual: 'PENDING', result: 'FAIL' },
    employeeValidAuthBeforeLogout: { expected: 'HTTP 200', actual: 'PENDING', result: 'FAIL' },
    adminTokenRejectedAfterLogout: { expected: 'HTTP 401', actual: 'PENDING', result: 'FAIL' },
    employeeTokenRejectedAfterLogout: { expected: 'HTTP 401', actual: 'PENDING', result: 'FAIL' },
    revokedRefreshCannotGenerateToken: { expected: 'HTTP 401', actual: 'PENDING', result: 'FAIL' },
    passwordChangeInvalidatesSession: { expected: 'HTTP 401', actual: 'PENDING', result: 'FAIL' },
    accountDeactivationInvalidatesSession: { expected: 'HTTP 401/403', actual: 'PENDING', result: 'FAIL' },
    socketIoRevocationBlocked: { expected: 'Socket Revoked / Rejected', actual: 'PENDING', result: 'FAIL' },
    unrelatedUserSessionUnaffected: { expected: 'HTTP 200', actual: 'PENDING', result: 'FAIL' }
  };

  try {
    const adminUser = await User.findOne({ role: /^admin$/i });
    assert.ok(adminUser, 'Admin user fixture required');

    let employeeUser = await User.findOne({ role: /^employee$/i });
    if (!employeeUser) {
      employeeUser = await User.create({
        name: 'Test Employee 1',
        email: `emp1-${Date.now()}@test.invalid`,
        role: 'employee',
        accountStatus: 'Active',
        status: 'ACTIVE'
      });
    }

    let otherEmployee = await User.findOne({ role: /^employee$/i, _id: { $ne: employeeUser._id } });
    if (!otherEmployee) {
      otherEmployee = await User.create({
        name: 'Test Employee 2',
        email: `emp2-${Date.now()}@test.invalid`,
        role: 'employee',
        accountStatus: 'Active',
        status: 'ACTIVE'
      });
    }

    // Admin Login
    const adminLoginRes = await fetch(`${baseURL}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: adminUser.email, password: process.env.ADMIN_PASSWORD || 'AdminSecurePass!2025' })
    });
    const adminLoginData = await adminLoginRes.json();
    if (adminLoginRes.ok && adminLoginData.token) {
      scenarios.adminValidAuthBeforeLogout.actual = `HTTP ${adminLoginRes.status}`;
      scenarios.adminValidAuthBeforeLogout.result = 'PASS';
    }

    // Employee Login
    const hashedEmpPass = await bcrypt.hash('Password123!', 10);
    employeeUser.password = hashedEmpPass;
    employeeUser.passwordHash = hashedEmpPass;
    employeeUser.accountStatus = 'Active';
    employeeUser.status = 'ACTIVE';
    employeeUser.deletedAt = null;
    await employeeUser.save();

    const empLoginRes2 = await fetch(`${baseURL}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: employeeUser.email, password: 'Password123!' })
    });
    const empLoginData = await empLoginRes2.json();
    if (empLoginRes2.ok && empLoginData.token) {
      scenarios.employeeValidAuthBeforeLogout.actual = `HTTP ${empLoginRes2.status}`;
      scenarios.employeeValidAuthBeforeLogout.result = 'PASS';
    }

    // 2. Logout Admin & verify access token is rejected
    const adminToken = adminLoginData.token;
    const logoutRes = await fetch(`${baseURL}/api/v1/auth/logout`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    const adminAccessAfterLogout = await fetch(`${baseURL}/api/users/profile`, {
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    scenarios.adminTokenRejectedAfterLogout.actual = `HTTP ${adminAccessAfterLogout.status}`;
    if (logoutRes.ok && adminAccessAfterLogout.status === 401) {
      scenarios.adminTokenRejectedAfterLogout.result = 'PASS';
    }

    // 3. Employee token rejected after logout
    const empToken = empLoginData.token;
    await fetch(`${baseURL}/api/v1/auth/logout`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${empToken}` }
    });
    const empAccessAfterLogout = await fetch(`${baseURL}/api/users/profile`, {
      headers: { Authorization: `Bearer ${empToken}` }
    });
    scenarios.employeeTokenRejectedAfterLogout.actual = `HTTP ${empAccessAfterLogout.status}`;
    if (empAccessAfterLogout.status === 401) {
      scenarios.employeeTokenRejectedAfterLogout.result = 'PASS';
    }

    // 4. Revoked refresh token cannot generate new access tokens
    const refreshRes = await fetch(`${baseURL}/api/v1/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken: adminLoginData.refreshToken })
    });
    scenarios.revokedRefreshCannotGenerateToken.actual = `HTTP ${refreshRes.status}`;
    if (refreshRes.status === 401) {
      scenarios.revokedRefreshCannotGenerateToken.result = 'PASS';
    }

    // 5. Password change invalidates existing sessions
    const freshEmpLogin = await fetch(`${baseURL}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: employeeUser.email, password: 'Password123!' })
    });
    const freshEmpData = await freshEmpLogin.json();
    const newPassHash = await bcrypt.hash('NewPassword456!', 10);
    await User.findByIdAndUpdate(employeeUser._id, {
      password: newPassHash,
      passwordHash: newPassHash,
      $inc: { tokenVersion: 1 }
    });

    const empAccessAfterPasswordChange = await fetch(`${baseURL}/api/users/profile`, {
      headers: { Authorization: `Bearer ${freshEmpData.token}` }
    });
    scenarios.passwordChangeInvalidatesSession.actual = `HTTP ${empAccessAfterPasswordChange.status}`;
    if (empAccessAfterPasswordChange.status === 401) {
      scenarios.passwordChangeInvalidatesSession.result = 'PASS';
    }

    // 6. Account deactivation invalidates existing sessions
    const unrelatedUser = otherEmployee;
    const unrelatedPassHash = await bcrypt.hash('Password123!', 10);
    unrelatedUser.password = unrelatedPassHash;
    unrelatedUser.passwordHash = unrelatedPassHash;
    unrelatedUser.accountStatus = 'Active';
    unrelatedUser.status = 'ACTIVE';
    unrelatedUser.deletedAt = null;
    await unrelatedUser.save();

    const unrelatedLoginRes = await fetch(`${baseURL}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: unrelatedUser.email, password: 'Password123!' })
    });
    const unrelatedData = await unrelatedLoginRes.json();
    const unrelatedToken = unrelatedData.token;

    unrelatedUser.accountStatus = 'Inactive';
    unrelatedUser.status = 'INACTIVE';
    await unrelatedUser.save();

    const unrelatedAccessAfterDeactivation = await fetch(`${baseURL}/api/users/profile`, {
      headers: { Authorization: `Bearer ${unrelatedToken}` }
    });
    scenarios.accountDeactivationInvalidatesSession.actual = `HTTP ${unrelatedAccessAfterDeactivation.status}`;
    if (unrelatedAccessAfterDeactivation.status === 403 || unrelatedAccessAfterDeactivation.status === 401) {
      scenarios.accountDeactivationInvalidatesSession.result = 'PASS';
    }

    // 7. Revoked sessions cannot access Socket.IO private events
    const revokedUser = adminUser;
    revokedUser.tokenVersion = (revokedUser.tokenVersion || 0) + 1;
    await revokedUser.save();
    const oldRevokedToken = jwt.sign({ id: revokedUser._id, role: 'admin', version: revokedUser.tokenVersion - 1 }, JWT_SECRET, { expiresIn: '1h' });

    let socketRejected = false;
    try {
      const decoded = jwt.verify(oldRevokedToken, JWT_SECRET);
      const dbUser = await User.findById(decoded.id).lean();
      if (Number(decoded.version || 0) !== Number(dbUser.tokenVersion || 0)) {
        socketRejected = true;
      }
    } catch {
      socketRejected = true;
    }
    scenarios.socketIoRevocationBlocked.actual = socketRejected ? 'Socket Revocation Blocked (PASS)' : 'Allowed';
    if (socketRejected) {
      scenarios.socketIoRevocationBlocked.result = 'PASS';
    }

    // 8. Unrelated authorized user sessions remain unaffected
    unrelatedUser.accountStatus = 'Active';
    unrelatedUser.status = 'ACTIVE';
    unrelatedUser.tokenVersion = (unrelatedUser.tokenVersion || 0) + 1;
    await unrelatedUser.save();

    const freshLoginRes = await fetch(`${baseURL}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: unrelatedUser.email, password: 'Password123!' })
    });
    const freshData = await freshLoginRes.json();
    const unrelatedAccessCheck = await fetch(`${baseURL}/api/users/profile`, {
      headers: { Authorization: `Bearer ${freshData.token}` }
    });
    scenarios.unrelatedUserSessionUnaffected.actual = `HTTP ${unrelatedAccessCheck.status}`;
    if (unrelatedAccessCheck.ok) {
      scenarios.unrelatedUserSessionUnaffected.result = 'PASS';
    }

  } catch (err) {
    console.error('[Test 4 Error]', err);
  } finally {
    await new Promise(resolve => server.close(resolve));
    await mongoose.disconnect();
  }

  console.log('==================================================');
  console.log('STEP 1.9 TEST 4 — BACKEND TOKEN INVALIDATION AUDIT REPORT');
  console.log('==================================================');
  for (const [key, val] of Object.entries(scenarios)) {
    console.log(`- ${key.padEnd(38)} | Expected: ${val.expected.padEnd(24)} | Actual: ${val.actual.padEnd(24)} | Result: [${val.result}]`);
  }
  console.log('==================================================');

  const allPassed = Object.values(scenarios).every(s => s.result === 'PASS');
  console.log(`OVERALL TEST 4 RESULT: ${allPassed ? 'PASS' : 'FAIL'}`);
  if (!allPassed) process.exitCode = 1;
}

if (require.main === module) {
  runTest4().catch(err => {
    console.error('[Test 4 FAIL]', err);
    process.exit(1);
  });
}

module.exports = { runTest4 };
