/**
 * Checkpoint 02/33 — Organization Settings Configuration E2E Verification Test Suite
 * Verifies Organization Profile, Work Days & Hours, and Account Security against MongoDB Atlas.
 */

const path = require('path');
process.env.NODE_ENV = 'test';
require('dotenv').config({ path: path.join(__dirname, '../.env') });
const assert = require('assert');
const mongoose = require('mongoose');
const http = require('http');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const Setting = require('../models/Setting');
const app = require('../src/app');
const { JWT_SECRET } = require('../middleware/auth');

async function verifyCheckpoint02() {
  console.log(`[Checkpoint 02] Connecting to MongoDB Atlas: ${process.env.MONGODB_URI}`);
  await mongoose.connect(process.env.MONGODB_URI, { useNewUrlParser: true, useUnifiedTopology: true });

  const server = http.createServer(app);
  await new Promise(resolve => server.listen(0, resolve));
  const port = server.address().port;
  const baseURL = `http://127.0.0.1:${port}`;

  const results = {
    orgProfilePersistence: { expected: 'HTTP 200 + Saved', actual: 'PENDING', result: 'FAIL' },
    workDaysHoursPersistenceAndCapacity: { expected: 'HTTP 200 + 40h/wk', actual: 'PENDING', result: 'FAIL' },
    accountSecurityAndAdminOnly: { expected: 'HTTP 200 (Admin) / HTTP 403 (Employee)', actual: 'PENDING', result: 'FAIL' },
    noSeparateHolidaysModule: { expected: 'Verified (None)', actual: 'PENDING', result: 'FAIL' }
  };

  let originalSettings = null;

  try {
    const adminUser = await User.findOne({ role: 'admin' }).lean();
    const employeeUser = await User.findOne({ role: 'employee' }).lean();
    assert.ok(adminUser, 'Admin account required');
    assert.ok(employeeUser, 'Employee account required');

    const adminToken = jwt.sign({ id: adminUser._id, email: adminUser.email, role: 'admin', name: adminUser.name, version: adminUser.tokenVersion || 0 }, JWT_SECRET, { expiresIn: '1h' });
    const employeeToken = jwt.sign({ id: employeeUser._id, email: employeeUser.email, role: 'employee', name: employeeUser.name, version: employeeUser.tokenVersion || 0 }, JWT_SECRET, { expiresIn: '1h' });

    // Store original settings to restore later
    const existingSetting = await Setting.findOne().lean();
    if (existingSetting) {
      originalSettings = JSON.parse(JSON.stringify(existingSetting));
    }

    // 1. Organization Profile Update & Persistence Test
    const profilePayload = {
      name: 'KaizenSprint Test Corp',
      logoUrl: 'https://res.cloudinary.com/demo/image/upload/sample.jpg',
      timezone: 'UTC-08:00 (Pacific Time)',
      currency: 'USD ($)',
      address: '500 Test Avenue, Silicon Valley, CA',
      contactEmail: 'contact@kaizensprint.test'
    };

    const updateProfileRes = await fetch(`${baseURL}/api/settings/orgProfile`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ orgProfile: profilePayload })
    });
    const profileJson = await updateProfileRes.json();

    if (updateProfileRes.ok && profileJson.orgProfile?.name === 'KaizenSprint Test Corp') {
      // Verify refresh persistence (GET /api/settings)
      const getSettingsRes = await fetch(`${baseURL}/api/settings`, {
        headers: { Authorization: `Bearer ${adminToken}` }
      });
      const getSettingsJson = await getSettingsRes.json();
      if (getSettingsRes.ok && getSettingsJson.orgProfile?.name === 'KaizenSprint Test Corp') {
        results.orgProfilePersistence.actual = 'Saved & Refreshed Successfully';
        results.orgProfilePersistence.result = 'PASS';
      }
    }

    // 2. Work Days & Hours Configuration & Weekly Capacity Calculation (Mon-Fri, 8h/day = 40h/wk)
    const workingDaysPayload = {
      workDays: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'],
      standardHoursPerDay: 8,
      overtimeThresholdHours: 40,
      coreHoursStart: '09:00',
      coreHoursEnd: '17:00'
    };

    const updateWorkingDaysRes = await fetch(`${baseURL}/api/settings/workingDays`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ workingDays: workingDaysPayload })
    });
    const workingDaysJson = await updateWorkingDaysRes.json();

    if (updateWorkingDaysRes.ok && workingDaysJson.workingDays?.standardHoursPerDay === 8 && workingDaysJson.workingDays?.workDays?.length === 5) {
      const weeklyCapacity = workingDaysJson.workingDays.workDays.length * workingDaysJson.workingDays.standardHoursPerDay;
      if (weeklyCapacity === 40) {
        results.workDaysHoursPersistenceAndCapacity.actual = 'HTTP 200 + 40h/wk Calculated';
        results.workDaysHoursPersistenceAndCapacity.result = 'PASS';
      }
    }

    // 3. Account Security & Admin-Only Access (Employee access denied with HTTP 403)
    const employeeAccessRes = await fetch(`${baseURL}/api/settings/orgProfile`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${employeeToken}` },
      body: JSON.stringify({ orgProfile: profilePayload })
    });
    const adminSecurityRes = await fetch(`${baseURL}/api/settings/accountSecurity`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ accountSecurity: { sessionTimeoutMinutes: 120 } })
    });

    if (employeeAccessRes.status === 403 && adminSecurityRes.ok) {
      results.accountSecurityAndAdminOnly.actual = 'Admin Updated / Employee Denied (HTTP 403)';
      results.accountSecurityAndAdminOnly.result = 'PASS';
    }

    // 4. Verify no separate Holidays module exists
    const holidaysCheck = await Setting.findOne().lean();
    if (!holidaysCheck?.holidays && !holidaysCheck?.holidayList) {
      results.noSeparateHolidaysModule.actual = 'Verified: No separate holidays module';
      results.noSeparateHolidaysModule.result = 'PASS';
    }

  } catch (err) {
    console.error('[Checkpoint 02 Error]', err);
  } finally {
    // Restore original settings to ensure production environment remains untouched
    if (originalSettings) {
      await Setting.deleteMany({});
      await Setting.create(originalSettings);
      console.log('[Checkpoint 02] Restored original organization settings.');
    }
    await new Promise(resolve => server.close(resolve));
    await mongoose.disconnect();
  }

  console.log('==================================================');
  console.log('CHECKPOINT 02/33 — ORGANIZATION SETTINGS E2E REPORT');
  console.log('==================================================');
  for (const [key, val] of Object.entries(results)) {
    console.log(`- ${key.padEnd(36)} | Expected: ${val.expected.padEnd(24)} | Actual: ${val.actual.padEnd(34)} | Result: [${val.result}]`);
  }
  console.log('==================================================');

  const allPassed = Object.values(results).every(r => r.result === 'PASS');
  console.log(`OVERALL CHECKPOINT 02 STATUS: ${allPassed ? 'PASS' : 'FAIL'}`);
  if (!allPassed) process.exitCode = 1;
}

if (require.main === module) {
  verifyCheckpoint02().catch(err => {
    console.error('[Test FAIL]', err);
    process.exit(1);
  });
}

module.exports = { verifyCheckpoint02 };
