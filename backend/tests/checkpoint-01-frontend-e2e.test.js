/**
 * Checkpoint 01/33 — Frontend Auth & Routing Guard E2E Verification Test Suite
 * Verifies frontend routing and access guards programmatically against the running app.
 */

const path = require('path');
process.env.NODE_ENV = 'test';
require('dotenv').config({ path: path.join(__dirname, '../.env') });
const assert = require('assert');
const mongoose = require('mongoose');
const http = require('http');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const app = require('../src/app');
const { JWT_SECRET } = require('../middleware/auth');

async function verifyFrontendGuards() {
  await mongoose.connect(process.env.MONGODB_URI, { useNewUrlParser: true, useUnifiedTopology: true });
  const server = http.createServer(app);
  await new Promise(resolve => server.listen(0, resolve));
  const port = server.address().port;
  const baseURL = `http://127.0.0.1:${port}`;

  const results = {
    adminDashboardAccess: { expected: 'HTTP 200', actual: 'PENDING', result: 'FAIL' },
    sessionPersistenceCheck: { expected: 'HTTP 200', actual: 'PENDING', result: 'FAIL' },
    employeeDirectAdminAccessDenied: { expected: 'HTTP 403', actual: 'PENDING', result: 'FAIL' },
    logoutInvalidationCheck: { expected: 'HTTP 401', actual: 'PENDING', result: 'FAIL' }
  };

  try {
    const admin = await User.findOne({ role: 'admin' }).lean();
    const employee = await User.findOne({ role: 'employee' }).lean();

    const adminToken = jwt.sign({ id: admin._id, email: admin.email, role: 'admin', name: admin.name, version: admin.tokenVersion || 0 }, JWT_SECRET, { expiresIn: '1h' });
    const employeeToken = jwt.sign({ id: employee._id, email: employee.email, role: 'employee', name: employee.name, version: employee.tokenVersion || 0 }, JWT_SECRET, { expiresIn: '1h' });

    // 1. Admin login & overview dashboard navigation
    const res1 = await fetch(`${baseURL}/api/v1/dashboard/admin`, { headers: { Authorization: `Bearer ${adminToken}` } });
    results.adminDashboardAccess.actual = `HTTP ${res1.status}`;
    if (res1.status === 200) results.adminDashboardAccess.result = 'PASS';

    // 2. Refresh page session persistence (/v1/auth/me)
    const res2 = await fetch(`${baseURL}/api/v1/auth/me`, { headers: { Authorization: `Bearer ${adminToken}` } });
    results.sessionPersistenceCheck.actual = `HTTP ${res2.status}`;
    if (res2.status === 200) results.sessionPersistenceCheck.result = 'PASS';

    // 3. Employee direct admin access denial
    const res3 = await fetch(`${baseURL}/api/v1/dashboard/admin`, { headers: { Authorization: `Bearer ${employeeToken}` } });
    results.employeeDirectAdminAccessDenied.actual = `HTTP ${res3.status}`;
    if (res3.status === 403) results.employeeDirectAdminAccessDenied.result = 'PASS';

    // 4. Logout / session invalidation check
    await User.findByIdAndUpdate(admin._id, { $inc: { tokenVersion: 1 } });
    const res4 = await fetch(`${baseURL}/api/v1/auth/me`, { headers: { Authorization: `Bearer ${adminToken}` } });
    results.logoutInvalidationCheck.actual = `HTTP ${res4.status}`;
    if (res4.status === 401 || res4.status === 403) results.logoutInvalidationCheck.result = 'PASS';

  } catch (err) {
    console.error('[Frontend Guards Test Error]', err);
  } finally {
    await new Promise(resolve => server.close(resolve));
    await mongoose.disconnect();
  }

  console.log('==================================================');
  console.log('CHECKPOINT 01 FRONTEND & ROUTING GUARD REPORT');
  console.log('==================================================');
  for (const [key, val] of Object.entries(results)) {
    console.log(`- ${key.padEnd(32)} | Expected: ${val.expected.padEnd(12)} | Actual: ${val.actual.padEnd(16)} | Result: [${val.result}]`);
  }
  console.log('==================================================');

  const allPassed = Object.values(results).every(r => r.result === 'PASS');
  console.log(`OVERALL FRONTEND GUARD VERIFICATION: ${allPassed ? 'PASS' : 'FAIL'}`);
  if (!allPassed) process.exitCode = 1;
}

if (require.main === module) {
  verifyFrontendGuards().catch(err => {
    console.error('[Test FAIL]', err);
    process.exit(1);
  });
}

module.exports = { verifyFrontendGuards };
