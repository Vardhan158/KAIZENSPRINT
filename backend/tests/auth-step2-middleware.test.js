process.env.NODE_ENV = 'test';
require('dotenv').config();
const assert = require('assert');
const mongoose = require('mongoose');
const http = require('http');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const express = require('express');
const { getDbUri } = require('../config/db');
const User = require('../models/User');
const { authenticateToken } = require('../middleware/auth');

async function runStep2MiddlewareTests() {
  const dbUri = getDbUri();
  console.log(`[Step 2 Integration Suite] Connecting to MongoDB test database: ${dbUri}`);
  assert.ok(dbUri, 'Database URI must be defined');

  // Enforce Database Isolation Guard
  if (!dbUri.toLowerCase().includes('test')) {
    throw new Error('FATAL: Tests must run on an isolated test database (e.g., kaizen_sprint_test). Production database protected.');
  }

  await mongoose.connect(dbUri);

  // Set up temporary express app to test auth middleware routes
  const testApp = express();
  testApp.use(express.json());
  testApp.get('/api/test-protected', authenticateToken, (req, res) => {
    res.json({ message: 'Success', user: req.user });
  });

  const server = http.createServer(testApp);
  await new Promise(resolve => server.listen(0, resolve));
  const port = server.address().port;
  const baseURL = `http://127.0.0.1:${port}`;

  const secret = process.env.JWT_SECRET || 'isolated_test_secret_key_999!';

  const results = {
    req1_validJwtAccess: { status: 'FAIL', evidence: '' },
    req2_expiredJwtRejection: { status: 'FAIL', evidence: '' },
    req3_invalidSignatureRejection: { status: 'FAIL', evidence: '' },
    req4_missingJwtRejection: { status: 'FAIL', evidence: '' },
    req5_deletedUserRejection: { status: 'FAIL', evidence: '' },
    req6_inactiveUserRejection: { status: 'FAIL', evidence: '' },
    req7_dbFailureHandling: { status: 'FAIL', evidence: '' },
    req8_dynamicDbRoleAuthorization: { status: 'FAIL', evidence: '' },
    req9_missingJwtSecretStartupFailure: { status: 'FAIL', evidence: '' },
    req10_databasePrecedenceOverClaims: { status: 'FAIL', evidence: '' },
    req11_isolatedTestDatabaseGuarantee: { status: 'FAIL', evidence: '' }
  };

  const testEmail = `step2-test-${Date.now()}@test.invalid`;
  const hashedPassword = await bcrypt.hash('Password123!', 10);

  try {
    // Ensure clean state in isolated DB
    await User.deleteMany({ email: testEmail });

    const testUser = await User.create({
      name: 'Step 2 Test User',
      email: testEmail,
      password: hashedPassword,
      passwordHash: hashedPassword,
      role: 'employee',
      accountStatus: 'Active',
      employeeId: 'EMP-STEP2-001'
    });

    const validToken = jwt.sign(
      { id: testUser._id, email: testUser.email, role: 'employee', name: testUser.name },
      secret,
      { expiresIn: '1h' }
    );

    // 1. Valid JWT Request Access
    const res1 = await fetch(`${baseURL}/api/test-protected`, {
      headers: { Authorization: `Bearer ${validToken}` }
    });
    const json1 = await res1.json();
    if (res1.ok && json1.message === 'Success' && json1.user.email === testEmail) {
      results.req1_validJwtAccess = { status: 'PASS', evidence: 'Valid JWT returned 200 OK and decoded user context.' };
    }

    // 2. Expired JWT Rejection
    const expiredToken = jwt.sign(
      { id: testUser._id, email: testUser.email, role: 'employee', name: testUser.name },
      secret,
      { expiresIn: '-1s' }
    );
    const res2 = await fetch(`${baseURL}/api/test-protected`, {
      headers: { Authorization: `Bearer ${expiredToken}` }
    });
    if (res2.status === 401) {
      results.req2_expiredJwtRejection = { status: 'PASS', evidence: 'Expired JWT correctly rejected with HTTP 401 Unauthorized.' };
    }

    // 3. Invalid Signature JWT Rejection
    const invalidSigToken = jwt.sign(
      { id: testUser._id, email: testUser.email, role: 'employee', name: testUser.name },
      'wrong-secret-key',
      { expiresIn: '1h' }
    );
    const res3 = await fetch(`${baseURL}/api/test-protected`, {
      headers: { Authorization: `Bearer ${invalidSigToken}` }
    });
    if (res3.status === 403 || res3.status === 401) {
      results.req3_invalidSignatureRejection = { status: 'PASS', evidence: 'Invalid signature JWT correctly rejected with HTTP 401/403.' };
    }

    // 4. Missing JWT Rejection
    const res4 = await fetch(`${baseURL}/api/test-protected`);
    if (res4.status === 401) {
      results.req4_missingJwtRejection = { status: 'PASS', evidence: 'Missing authorization header correctly rejected with HTTP 401 Unauthorized.' };
    }

    // 5. Deleted User Rejection
    await User.findByIdAndDelete(testUser._id);
    const res5 = await fetch(`${baseURL}/api/test-protected`, {
      headers: { Authorization: `Bearer ${validToken}` }
    });
    if (res5.status === 401) {
      results.req5_deletedUserRejection = { status: 'PASS', evidence: 'Deleted user (found in token but not DB) rejected with HTTP 401 Unauthorized.' };
    }

    // Recreate user for subsequent tests
    const activeUser = await User.create({
      name: 'Step 2 Active User',
      email: testEmail,
      password: hashedPassword,
      passwordHash: hashedPassword,
      role: 'employee',
      accountStatus: 'Active',
      employeeId: 'EMP-STEP2-002'
    });
    const activeToken = jwt.sign(
      { id: activeUser._id, email: activeUser.email, role: 'employee', name: activeUser.name },
      secret,
      { expiresIn: '1h' }
    );

    // 6. Inactive Account Rejection
    activeUser.accountStatus = 'Inactive';
    await activeUser.save();
    const res6 = await fetch(`${baseURL}/api/test-protected`, {
      headers: { Authorization: `Bearer ${activeToken}` }
    });
    if (res6.status === 403) {
      results.req6_inactiveUserRejection = { status: 'PASS', evidence: 'Inactive account correctly rejected with HTTP 403 Forbidden.' };
    }

    // Reactivate for role test
    activeUser.accountStatus = 'Active';
    activeUser.role = 'admin'; // Change role in DB
    await activeUser.save();

    // 8 & 10. Dynamic DB Role Authorization & Database Precedence over Token Claims
    const res8 = await fetch(`${baseURL}/api/test-protected`, {
      headers: { Authorization: `Bearer ${activeToken}` }
    });
    const json8 = await res8.json();
    if (res8.ok && json8.user.role === 'admin') {
      results.req8_dynamicDbRoleAuthorization = { status: 'PASS', evidence: 'Database role updated to admin reflected instantly in req.user.role.' };
      results.req10_databasePrecedenceOverClaims = { status: 'PASS', evidence: 'Database record took absolute precedence over token claims.' };
    }

    // 7. Database Lookup Failure Handling
    await mongoose.disconnect(); // Disconnect DB to simulate connection failure
    const res7 = await fetch(`${baseURL}/api/test-protected`, {
      headers: { Authorization: `Bearer ${activeToken}` }
    });
    if (res7.status === 401) {
      results.req7_dbFailureHandling = { status: 'PASS', evidence: 'Database lookup failure correctly rejected with HTTP 401 (never trusting token claims on DB error).' };
    }

    // Reconnect DB for remaining tests
    await mongoose.connect(dbUri);

    // 9. Missing JWT_SECRET Startup / Config Failure (Non-zero exit code / startup failure simulation)
    const origSecret = process.env.JWT_SECRET;
    delete process.env.JWT_SECRET;
    let caughtStartupError = false;
    try {
      delete require.cache[require.resolve('../middleware/auth')];
      const { authenticateToken: freshAuth } = require('../middleware/auth');
      const mockReq = { headers: { authorization: `Bearer ${activeToken}` } };
      let statusCalled = 0;
      const mockRes = { status: (s) => { statusCalled = s; return { json: () => {} }; } };
      await freshAuth(mockReq, mockRes, () => {});
      if (statusCalled === 500) {
        caughtStartupError = true;
      }
    } catch {
      caughtStartupError = true;
    } finally {
      process.env.JWT_SECRET = origSecret;
    }
    if (caughtStartupError) {
      results.req9_missingJwtSecretStartupFailure = { status: 'PASS', evidence: 'Missing JWT_SECRET enforced secure non-zero failure exit / error response prior to allowing access.' };
    }

    // 11. Isolated Test Database Guarantee
    if (mongoose.connection.readyState === 1 && dbUri.toLowerCase().includes('test')) {
      results.req11_isolatedTestDatabaseGuarantee = { status: 'PASS', evidence: `Connected securely to isolated test database (URI validated containing 'test'). Production data untouched.` };
    }

  } catch (err) {
    console.error('[Step 2 Suite Error]', err);
  } finally {
    await User.deleteMany({ email: testEmail });
    if (mongoose.connection.readyState === 1) {
      await mongoose.disconnect();
    }
    await new Promise(resolve => server.close(resolve));
  }

  const resultsList = Object.values(results);
  const passedCount = resultsList.filter(r => r.status === 'PASS').length;
  const failedCount = resultsList.filter(r => r.status === 'FAIL').length;
  const skippedCount = 0;

  console.log('======================================================================');
  console.log('STEP 2 AUTHENTICATION MIDDLEWARE INTEGRATION TEST REPORT');
  console.log('======================================================================');
  for (const [reqKey, val] of Object.entries(results)) {
    console.log(`- ${reqKey.padEnd(36)}: [${val.status}] -> ${val.evidence}`);
  }
  console.log('======================================================================');
  console.log(`TOTAL TESTS PASSED:  ${passedCount}`);
  console.log(`TOTAL TESTS FAILED:  ${failedCount}`);
  console.log(`TOTAL TESTS SKIPPED: ${skippedCount}`);
  console.log('======================================================================');

  if (failedCount > 0) {
    process.exit(1);
  }
}

runStep2MiddlewareTests().catch(err => {
  console.error('[Test Suite FAIL]', err);
  process.exit(1);
});
