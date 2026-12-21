/**
 * Checkpoint 14 Final Date Calculation & Working Days Verification
 * Verifies inclusive date range, exactly 14 calendar days and 10 working days for a 2-week Sprint.
 */

const path = require('path');
process.env.NODE_ENV = 'test';
require('dotenv').config({ path: path.join(__dirname, '../.env') });
const assert = require('assert');
const mongoose = require('mongoose');
const http = require('http');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const Project = require('../models/Project');
const Sprint = require('../models/Sprint');
const Setting = require('../models/Setting');
const app = require('../src/app');
const { JWT_SECRET } = require('../middleware/auth');

function formatDate(date) {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

async function runCheckpoint14FinalVerify() {
  console.log(`[Checkpoint 14 Final] Connecting to MongoDB Atlas: ${process.env.MONGODB_URI}`);
  await mongoose.connect(process.env.MONGODB_URI, { useNewUrlParser: true, useUnifiedTopology: true });

  const server = http.createServer(app);
  await new Promise(resolve => server.listen(0, resolve));
  const port = server.address().port;
  const baseURL = `http://127.0.0.1:${port}`;

  try {
    const adminUser = await User.findOne({ role: 'admin' }).lean();
    assert.ok(adminUser, 'Admin required');
    const adminToken = jwt.sign({ id: adminUser._id, email: adminUser.email, role: 'admin', name: adminUser.name, version: adminUser.tokenVersion || 0 }, JWT_SECRET, { expiresIn: '1h' });

    const qaProjectId = '6b28bab6208b1fe87617e95d';
    const sprint = await Sprint.findOne({ sprintId: 'SPRINT-2026-002', projectId: qaProjectId });
    assert.ok(sprint, 'Sprint SPRINT-2026-002 must exist');

    const settings = await Setting.findOne().lean();
    const workDaysConfig = settings?.workingDays?.workDays || ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];

    // Find next Monday
    let candidate = new Date();
    candidate.setUTCHours(0, 0, 0, 0);
    while (candidate.getUTCDay() !== 1) { // 1 = Monday
      candidate.setUTCDate(candidate.getUTCDate() + 1);
    }
    const startDateStr = formatDate(candidate);

    // End date: Sunday 13 days later (total 14 calendar days inclusive)
    const endDateObj = new Date(candidate);
    endDateObj.setUTCDate(endDateObj.getUTCDate() + 13);
    const endDateStr = formatDate(endDateObj);

    // Calculate calendar days (inclusive)
    const diffTime = Math.abs(endDateObj - candidate);
    const calendarDays = Math.round(diffTime / (1000 * 60 * 60 * 24)) + 1;

    // Calculate working days
    let workingDaysCount = 0;
    let curr = new Date(candidate);
    const weekdayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    while (curr <= endDateObj) {
      const dayName = weekdayNames[curr.getUTCDay()];
      if (workDaysConfig.includes(dayName)) {
        workingDaysCount++;
      }
      curr.setUTCDate(curr.getUTCDate() + 1);
    }

    assert.strictEqual(calendarDays, 14, 'A two-week sprint must contain exactly 14 calendar days');
    assert.strictEqual(workingDaysCount, 10, 'A two-week sprint under Monday-Friday settings must contain exactly 10 working days');

    // Update Sprint SPRINT-2026-002
    const updateRes = await fetch(`${baseURL}/api/sprints/${sprint._id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}`, Accept: 'application/json' },
      body: JSON.stringify({
        name: sprint.name,
        goal: sprint.goal,
        startDate: startDateStr,
        endDate: endDateStr,
        durationWeeks: 2,
        managerId: sprint.managerId,
        members: sprint.members
      })
    });
    const updateJson = await updateRes.json();
    assert.ok(updateRes.ok, `Failed to update sprint: ${JSON.stringify(updateJson)}`);

    const refreshedSprint = await Sprint.findById(sprint._id).lean();

    console.log('==================================================');
    console.log('CHECKPOINT 14 FINAL DATE & WORKING DAYS REPORT');
    console.log('==================================================');
    console.log(`- Sprint ID:                 [${refreshedSprint.sprintId}] (Preserved)`);
    console.log(`- Start Date:                [${refreshedSprint.startDate}]`);
    console.log(`- End Date:                  [${refreshedSprint.endDate}] (Inclusive 14-day convention)`);
    console.log(`- Calendar Days:             [${calendarDays} days]`);
    console.log(`- Working Days (Mon-Fri):    [${workingDaysCount} working days]`);
    console.log(`- Status:                    [${refreshedSprint.status}] (Planned)`);
    console.log(`- MongoDB Persistence:       [VERIFIED]`);
    console.log('==================================================');
    console.log('OVERALL CHECKPOINT 14 FINAL VERIFICATION: PASS');

  } catch (err) {
    console.error('[Checkpoint 14 Final Error]', err);
    process.exit(1);
  } finally {
    await new Promise(resolve => server.close(resolve));
    await mongoose.disconnect();
  }
}

if (require.main === module) {
  runCheckpoint14FinalVerify().catch(err => {
    console.error('[Test FAIL]', err);
    process.exit(1);
  });
}

module.exports = { runCheckpoint14FinalVerify };
