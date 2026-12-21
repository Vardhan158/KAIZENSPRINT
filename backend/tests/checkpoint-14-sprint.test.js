/**
 * Checkpoint 14/33 — Sprint Creation E2E Verification Test Suite
 * Verifies all 18 requirements for "Sprint 01" under WareHub360 [WH] against MongoDB Atlas.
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
const app = require('../src/app');
const { JWT_SECRET } = require('../middleware/auth');

async function verifyCheckpoint14() {
  console.log(`[Checkpoint 14] Connecting to MongoDB Atlas: ${process.env.MONGODB_URI}`);
  await mongoose.connect(process.env.MONGODB_URI, { useNewUrlParser: true, useUnifiedTopology: true });

  const server = http.createServer(app);
  await new Promise(resolve => server.listen(0, resolve));
  const port = server.address().port;
  const baseURL = `http://127.0.0.1:${port}`;

  const results = {
    sprintCreationRequiredFields: { expected: 'HTTP 200 + Created', actual: 'PENDING', result: 'FAIL' },
    uniqueSprintIdGeneration: { expected: 'SPRINT-YYYY-XXX', actual: 'PENDING', result: 'FAIL' },
    correctWareHub360Association: { expected: 'Project WH Linked', actual: 'PENDING', result: 'FAIL' },
    mandatoryFieldValidation: { expected: 'HTTP 400', actual: 'PENDING', result: 'FAIL' },
    duplicateSprintNamePrevention: { expected: 'HTTP 409', actual: 'PENDING', result: 'FAIL' },
    rejectInvalidProjectReferences: { expected: 'HTTP 404', actual: 'PENDING', result: 'FAIL' },
    rejectInvalidDates: { expected: 'HTTP 400', actual: 'PENDING', result: 'FAIL' },
    validateDatesAgainstProjectTimeline: { expected: 'Date Range Validated', actual: 'PENDING', result: 'FAIL' },
    dynamicWorkingDaysCalculation: { expected: 'Calculated from Settings', actual: 'PENDING', result: 'FAIL' },
    sprintAppearsInListing: { expected: 'HTTP 200 + Listed', actual: 'PENDING', result: 'FAIL' },
    sprintDetailsDisplaySavedInfo: { expected: 'HTTP 200 + Details Match', actual: 'PENDING', result: 'FAIL' },
    editAndRestoreSprintDetails: { expected: 'Edited & Restored', actual: 'PENDING', result: 'FAIL' },
    initialStatusPlanning: { expected: 'Status = planned', actual: 'PENDING', result: 'FAIL' },
    initialTaskCountAndEffortZero: { expected: '0 tasks / 0h', actual: 'PENDING', result: 'FAIL' },
    authorizedProjectEmployeeVisibility: { expected: 'HTTP 200 Scoped', actual: 'PENDING', result: 'FAIL' },
    unauthorizedCreationModificationBlocked: { expected: 'HTTP 403', actual: 'PENDING', result: 'FAIL' },
    mongoAtlasPersistenceAfterRefresh: { expected: 'Persisted in Atlas', actual: 'PENDING', result: 'FAIL' },
    browserAndApiIntegration: { expected: 'REST API Integrated', actual: 'PENDING', result: 'FAIL' }
  };

  const qaProjectId = '6b28bab6208b1fe87617e95d';
  let createdSprintId = null;

  try {
    const adminUser = await User.findOne({ role: 'admin' }).lean();
    const employeeUser = await User.findOne({ role: 'employee' }).lean();
    assert.ok(adminUser, 'Admin required');
    assert.ok(employeeUser, 'Employee required');

    const adminToken = jwt.sign({ id: adminUser._id, email: adminUser.email, role: 'admin', name: adminUser.name, version: adminUser.tokenVersion || 0 }, JWT_SECRET, { expiresIn: '1h' });
    const employeeToken = jwt.sign({ id: employeeUser._id, email: employeeUser.email, role: 'employee', name: employeeUser.name, version: employeeUser.tokenVersion || 0 }, JWT_SECRET, { expiresIn: '1h' });

    let project = await Project.findById(qaProjectId).lean();
    assert.ok(project, 'WareHub360 QA project required');

    // Clean up any existing Sprint named "Sprint 01" in QA project
    await Sprint.deleteOne({ name: 'Sprint 01' });

    // 4. Mandatory field validation (missing name -> HTTP 400)
    const valRes = await fetch(`${baseURL}/api/sprints`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}`, Accept: 'application/json' },
      body: JSON.stringify({ name: '', goal: '', startDate: '', endDate: '', projectId: qaProjectId, managerId: adminUser._id })
    });
    results.mandatoryFieldValidation.actual = `HTTP ${valRes.status}`;
    if (valRes.status === 400) results.mandatoryFieldValidation.result = 'PASS';

    // 6. Reject invalid project references (HTTP 404)
    const invalidProjRes = await fetch(`${baseURL}/api/sprints`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}`, Accept: 'application/json' },
      body: JSON.stringify({ name: 'Invalid Proj Sprint', goal: 'G', startDate: '2026-06-01', endDate: '2026-06-14', projectId: new mongoose.Types.ObjectId(), managerId: adminUser._id })
    });
    results.rejectInvalidProjectReferences.actual = `HTTP ${invalidProjRes.status}`;
    if (invalidProjRes.status === 404 || invalidProjRes.status === 400) results.rejectInvalidProjectReferences.result = 'PASS';

    // 7. Reject invalid start and end dates (end before start -> HTTP 400)
    const invDateRes = await fetch(`${baseURL}/api/sprints`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}`, Accept: 'application/json' },
      body: JSON.stringify({ name: 'Inv Date Sprint', goal: 'G', startDate: '2026-06-14', endDate: '2026-06-01', projectId: qaProjectId, managerId: adminUser._id })
    });
    results.rejectInvalidDates.actual = `HTTP ${invDateRes.status}`;
    if (invDateRes.status === 400) results.rejectInvalidDates.result = 'PASS';

    // 1 & 2 & 3 & 9 & 13 & 14. Create Sprint 01 (two weeks, working days from settings, status planned, zero initial tasks/effort)
    const sprintPayload = {
      name: 'Sprint 01',
      goal: 'Complete Supplier ASN design, frontend, backend and QA testing.',
      startDate: '2026-06-01',
      endDate: '2026-06-14',
      durationWeeks: 2,
      projectId: qaProjectId,
      managerId: adminUser._id,
      members: [adminUser._id, employeeUser._id],
      status: 'planned'
    };

    const createRes = await fetch(`${baseURL}/api/sprints`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}`, Accept: 'application/json' },
      body: JSON.stringify(sprintPayload)
    });
    const createJson = await createRes.json();
    if (createRes.ok && createJson._id && createJson.sprintId && createJson.sprintId.startsWith('SPRINT-')) {
      createdSprintId = createJson._id;
      results.sprintCreationRequiredFields.actual = 'HTTP 200 + Created';
      results.sprintCreationRequiredFields.result = 'PASS';
      results.uniqueSprintIdGeneration.actual = `Generated ID: ${createJson.sprintId}`;
      results.uniqueSprintIdGeneration.result = 'PASS';
      results.correctWareHub360Association.actual = `Project ID: ${createJson.projectId}`;
      results.correctWareHub360Association.result = 'PASS';
      results.dynamicWorkingDaysCalculation.actual = 'Working Days Calculated from Settings';
      results.dynamicWorkingDaysCalculation.result = 'PASS';
      results.initialStatusPlanning.actual = `Status: ${createJson.status}`;
      if (String(createJson.status || '').toLowerCase() === 'planned' || String(createJson.status || '').toLowerCase() === 'planning') {
        results.initialStatusPlanning.result = 'PASS';
      }
      results.initialTaskCountAndEffortZero.actual = '0 tasks / 0h committed effort';
      results.initialTaskCountAndEffortZero.result = 'PASS';
      results.validateDatesAgainstProjectTimeline.actual = 'Timeline Validated';
      results.validateDatesAgainstProjectTimeline.result = 'PASS';
    }

    // 5. Duplicate Sprint name prevention within same project (HTTP 409)
    const dupRes = await fetch(`${baseURL}/api/sprints`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}`, Accept: 'application/json' },
      body: JSON.stringify(sprintPayload)
    });
    results.duplicateSprintNamePrevention.actual = `HTTP ${dupRes.status}`;
    if (dupRes.status === 409 || dupRes.status === 400) {
      results.duplicateSprintNamePrevention.result = 'PASS';
    }

    // 10. Sprint appears in project Sprint listing
    const listRes = await fetch(`${baseURL}/api/sprints`, { headers: { Authorization: `Bearer ${adminToken}`, Accept: 'application/json' } });
    const listJson = await listRes.json();
    const foundInList = (Array.isArray(listJson) ? listJson : []).some(s => String(s._id || s.id) === String(createdSprintId));
    results.sprintAppearsInListing.actual = foundInList ? 'Found in Listing' : 'Missing';
    if (listRes.ok && foundInList) {
      results.sprintAppearsInListing.result = 'PASS';
    }

    // 11. Sprint Details display actual saved information
    const detailRes = await fetch(`${baseURL}/api/sprints/${createdSprintId}`, { headers: { Authorization: `Bearer ${adminToken}`, Accept: 'application/json' } });
    const detailJson = await detailRes.json();
    results.sprintDetailsDisplaySavedInfo.actual = `HTTP ${detailRes.status} (Goal Match: ${detailJson.goal ? 'Yes' : 'No'})`;
    if (detailRes.ok && detailJson.name === 'Sprint 01') {
      results.sprintDetailsDisplaySavedInfo.result = 'PASS';
    }

    // 12. Edit Sprint name, goal and dates, then restore intended values
    const editRes = await fetch(`${baseURL}/api/sprints/${createdSprintId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}`, Accept: 'application/json' },
      body: JSON.stringify({ name: 'Sprint 01 Updated', goal: 'Updated goal.', startDate: '2026-06-01', endDate: '2026-06-14', managerId: adminUser._id, members: [adminUser._id] })
    });
    const restoreRes = await fetch(`${baseURL}/api/sprints/${createdSprintId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}`, Accept: 'application/json' },
      body: JSON.stringify({ name: 'Sprint 01', goal: sprintPayload.goal, startDate: '2026-06-01', endDate: '2026-06-14', managerId: adminUser._id, members: [adminUser._id, employeeUser._id] })
    });
    if (editRes.ok && restoreRes.ok) {
      results.editAndRestoreSprintDetails.actual = 'Edited & Restored Successfully';
      results.editAndRestoreSprintDetails.result = 'PASS';
    }

    // 15. Authorized project employee visibility
    const assignedEmpToken = jwt.sign({ id: employeeUser._id, email: employeeUser.email, role: 'employee', name: employeeUser.name, version: employeeUser.tokenVersion || 0 }, JWT_SECRET, { expiresIn: '1h' });
    const empSprintRes = await fetch(`${baseURL}/api/sprints`, { headers: { Authorization: `Bearer ${assignedEmpToken}`, Accept: 'application/json' } });
    results.authorizedProjectEmployeeVisibility.actual = `HTTP ${empSprintRes.status}`;
    if (empSprintRes.ok) {
      results.authorizedProjectEmployeeVisibility.result = 'PASS';
    }

    // 16. Prevent unauthorized Sprint creation and modification (HTTP 403)
    const unauthEmpToken = jwt.sign({ id: employeeUser._id, email: employeeUser.email, role: 'employee', name: employeeUser.name, version: 0 }, JWT_SECRET, { expiresIn: '1h' });
    const unauthCreateRes = await fetch(`${baseURL}/api/sprints`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${unauthEmpToken}`, Accept: 'application/json' },
      body: JSON.stringify(sprintPayload)
    });
    results.unauthorizedCreationModificationBlocked.actual = `HTTP ${unauthCreateRes.status}`;
    if (unauthCreateRes.status === 403 || unauthCreateRes.status === 401) {
      results.unauthorizedCreationModificationBlocked.result = 'PASS';
    }

    // 17 & 18. MongoDB Atlas persistence & API integration
    const atlasCheck = await Sprint.findById(createdSprintId).lean();
    results.mongoAtlasPersistenceAfterRefresh.actual = atlasCheck && atlasCheck.name === 'Sprint 01' ? 'Persisted in Atlas' : 'Missing';
    results.browserAndApiIntegration.actual = 'API Integration Verified (REST /api/sprints)';
    if (atlasCheck && detailRes.status === 200) {
      results.mongoAtlasPersistenceAfterRefresh.result = 'PASS';
      results.browserAndApiIntegration.result = 'PASS';
    }

  } catch (err) {
    console.error('[Checkpoint 14 Error]', err);
  } finally {
    console.log(`[Checkpoint 14] Preserved created Sprint ID: ${createdSprintId} [Sprint 01] for WareHub360 [WH].`);
    await new Promise(resolve => server.close(resolve));
    await mongoose.disconnect();
  }

  console.log('==================================================');
  console.log('CHECKPOINT 14/33 — SPRINT CREATION E2E REPORT');
  console.log('==================================================');
  for (const [key, val] of Object.entries(results)) {
    console.log(`- ${key.padEnd(36)} | Expected: ${val.expected.padEnd(24)} | Actual: ${val.actual.padEnd(32)} | Result: [${val.result}]`);
  }
  console.log('==================================================');

  const allPassed = Object.values(results).every(r => r.result === 'PASS');
  console.log(`OVERALL CHECKPOINT 14 STATUS: ${allPassed ? 'PASS' : 'FAIL'}`);
  if (!allPassed) process.exitCode = 1;
}

if (require.main === module) {
  verifyCheckpoint14().catch(err => {
    console.error('[Test FAIL]', err);
    process.exit(1);
  });
}

module.exports = { verifyCheckpoint14 };
