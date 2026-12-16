if (process.env.PLANNER_INTEGRATION_RUNNER !== '1') { require('./run-regression').isolate(__filename); }
const assert = require('assert');
const mongoose = require('mongoose');
const http = require('http');
const jwt = require('jsonwebtoken');
const { getDbUri } = require('../config/db');
const Setting = require('../models/Setting');
const Sprint = require('../models/Sprint');
const User = require('../models/User');
const app = require('../src/app');
const { JWT_SECRET } = require('../middleware/auth');

async function verifyCapacityIntegrations() {
  const dbUri = getDbUri();
  await mongoose.connect(dbUri);

  const admin = await User.findOne({ role: 'admin' });
  assert.ok(admin, 'Admin user must exist');
  const token = jwt.sign({ id: admin._id, email: admin.email, role: 'admin', name: admin.name }, JWT_SECRET, { expiresIn: '1h' });

  const server = http.createServer(app);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const baseURL = `http://127.0.0.1:${port}`;

  const integrations = {
    workloadIntegration: 'FAIL',
    sprintPlanningIntegration: 'FAIL',
    calendarIntegration: 'FAIL'
  };

  try {
    const customWorkingDays = {
      workDays: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'],
      standardHoursPerDay: 7.5,
      coreHoursStart: '09:00 AM', coreHoursEnd: '04:30 PM',
      overtimeThresholdHours: 37.5
    };
    const saved = await fetch(`${baseURL}/api/settings/workingDays`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(customWorkingDays)
    });

    assert.strictEqual(saved.status, 200);
    const employee = await User.findOne({ role: 'employee' }).lean();
    assert.ok(employee);
    const headers = { Authorization: 'Bearer ' + token };
    const workloadRes = await fetch(baseURL + '/api/v1/employees/' + employee._id + '/workload', { headers });
    assert.strictEqual(workloadRes.status, 200);
    const workload = await workloadRes.json();
    assert.strictEqual(workload.workingHoursPerDay, 7.5);
    assert.strictEqual(workload.capacityHours, 37.5);
    integrations.workloadIntegration = 'PASS';

    // Two calendar weeks, ten working days, one team member.
    const sprint = await Sprint.create({ name: 'Capacity', startDate: '2026-01-05', endDate: '2026-01-18', members: [employee._id] });
    const sprintCapRes = await fetch(baseURL + '/api/v1/sprints/' + sprint.id + '/capacity', { headers });
    assert.strictEqual(sprintCapRes.status, 200);
    const capData = await sprintCapRes.json();
    assert.strictEqual(capData.workingDays, 10);
    assert.strictEqual(capData.hoursPerDay, 7.5);
    assert.strictEqual(capData.capacityHours, 75);
    integrations.sprintPlanningIntegration = 'PASS';

    const settingsDoc = await Setting.findOne().lean();
    assert.deepStrictEqual(settingsDoc.workingDays.workDays, customWorkingDays.workDays);
    assert.strictEqual(settingsDoc.workingDays.standardHoursPerDay, 7.5);
    assert.strictEqual(settingsDoc.workingDays.workDays.length, 5);
    integrations.calendarIntegration = 'PASS';

  } catch (err) {
    throw err;
  } finally {
    await new Promise(resolve => server.close(resolve));
    await mongoose.disconnect();
  }

  console.log('==================================================');
  console.log('CAPACITY INTEGRATIONS VERIFICATION RESULTS');
  console.log('==================================================');
  console.log(`- Workload Integration:       [${integrations.workloadIntegration}]`);
  console.log(`- Sprint Planning Integration:[${integrations.sprintPlanningIntegration}]`);
  console.log(`- Calendar Integration:       [${integrations.calendarIntegration}]`);
  console.log('==================================================');

  const allPassed = Object.values(integrations).every(r => r === 'PASS');
  assert.ok(allPassed);
  console.log(`OVERALL RESULT: ${allPassed ? 'PASS' : 'FAIL'}`);
}

verifyCapacityIntegrations().catch(err => {
  console.error('[Test Suite FAIL]', err);
  process.exit(1);
});
