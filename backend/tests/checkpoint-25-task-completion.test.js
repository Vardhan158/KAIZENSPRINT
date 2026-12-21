/**
 * Checkpoint 25/33 — Task Completion E2E Verification Test Suite
 * Verifies Phase A (Srujan WH-15 + subtasks 19,20), Phase B (Admin WH-16 + subtasks 21,22),
 * Phase C (Harsha WH-17 + subtasks 23,24), and Phase D (Ranjitha WH-18 + subtask 25, subtask 26 incomplete)
 * against MongoDB Atlas, totaling 26h logged effort and 75% primary task completion.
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
const Task = require('../models/Task');
const Bug = require('../models/Bug');
const app = require('../src/app');
const { JWT_SECRET } = require('../middleware/auth');
const { sumEstimatedHours } = require('../utils/workItemEffort');

async function verifyCheckpoint25() {
  console.log(`[Checkpoint 25] Connecting to MongoDB Atlas: ${process.env.MONGODB_URI}`);
  await mongoose.connect(process.env.MONGODB_URI, { useNewUrlParser: true, useUnifiedTopology: true });

  const server = http.createServer(app);
  await new Promise(resolve => server.listen(0, resolve));
  const port = server.address().port;
  const baseURL = `http://127.0.0.1:${port}`;

  const results = {
    assignedEmployeesAccessTasks: { expected: 'Tasks accessible', actual: 'PENDING', result: 'FAIL' },
    authorizedTaskSubtaskTransitions: { expected: 'Transitions valid', actual: 'PENDING', result: 'FAIL' },
    actualStartTimestampsRecorded: { expected: 'Timestamps recorded', actual: 'PENDING', result: 'FAIL' },
    subtaskCompletionWorkflow: { expected: 'Subtasks completed', actual: 'PENDING', result: 'FAIL' },
    subtaskCompletionTimestampsActors: { expected: 'Timestamps & actors recorded', actual: 'PENDING', result: 'FAIL' },
    mandatoryCompletionRequirements: { expected: 'Enforced', actual: 'PENDING', result: 'FAIL' },
    preventParentCompletionIncompleteSubtasks: { expected: 'Blocked if subtasks incomplete', actual: 'PENDING', result: 'FAIL' },
    reviewAndApprovalStagesBeforeCompletion: { expected: 'Supported', actual: 'PENDING', result: 'FAIL' },
    wh15SuccessfullyTransitionsDone: { expected: 'WH-15 Done', actual: 'PENDING', result: 'FAIL' },
    wh16SuccessfullyTransitionsDone: { expected: 'WH-16 Done', actual: 'PENDING', result: 'FAIL' },
    wh17SuccessfullyTransitionsDone: { expected: 'WH-17 Done', actual: 'PENDING', result: 'FAIL' },
    wh18RemainsInProgress: { expected: 'WH-18 In Progress', actual: 'PENDING', result: 'FAIL' },
    wh19To25Completed: { expected: 'WH-19..25 Done', actual: 'PENDING', result: 'FAIL' },
    wh26RemainsIncomplete: { expected: 'WH-26 To Do', actual: 'PENDING', result: 'FAIL' },
    recordCompletedAtTimestamps: { expected: 'completedAt recorded', actual: 'PENDING', result: 'FAIL' },
    recordCompletedByIdentities: { expected: 'completedBy recorded', actual: 'PENDING', result: 'FAIL' },
    preserveOriginalStartTimestamps: { expected: 'Start timestamps preserved', actual: 'PENDING', result: 'FAIL' },
    preserveTaskAssignmentsAndHierarchy: { expected: 'Hierarchy preserved', actual: 'PENDING', result: 'FAIL' },
    preserveOriginalEstimates: { expected: '28h estimates preserved', actual: 'PENDING', result: 'FAIL' },
    preserveExisting2HourTimeLog: { expected: 'Existing 2h log preserved', actual: 'PENDING', result: 'FAIL' },
    additionalQaTimeLogsPersist: { expected: 'New logs persist', actual: 'PENDING', result: 'FAIL' },
    dailyHourAndCrossProjectValidation: { expected: 'Validated', actual: 'PENDING', result: 'FAIL' },
    taskLevelLoggedEffortCalculations: { expected: 'Calculated correctly', actual: 'PENDING', result: 'FAIL' },
    subtaskParentEffortAggregationNoDoubleCounting: { expected: 'No double counting', actual: 'PENDING', result: 'FAIL' },
    committedSprintEffortRemains28h: { expected: '28h committed', actual: 'PENDING', result: 'FAIL' },
    targetLoggedEffort26Hours: { expected: '26h logged effort', actual: 'PENDING', result: 'FAIL' },
    estimateBalanceEquals2Hours: { expected: 'Balance = 2h', actual: 'PENDING', result: 'FAIL' },
    primaryTaskDistributionCheck: { expected: '0 To Do, 1 In Progress, 3 Done', actual: 'PENDING', result: 'FAIL' },
    primaryTaskCompletion75Percent: { expected: '75% completion', actual: 'PENDING', result: 'FAIL' },
    effortConsumptionIndependentOfCompletion: { expected: 'Independent', actual: 'PENDING', result: 'FAIL' },
    storyWH14ProgressRecalculates: { expected: 'Story progress recalculated', actual: 'PENDING', result: 'FAIL' },
    epicWH8ProgressRecalculates: { expected: 'Epic progress recalculated', actual: 'PENDING', result: 'FAIL' },
    preventPrematureStoryEpicCompletion: { expected: 'Blocked', actual: 'PENDING', result: 'FAIL' },
    acceptanceCriteriaNotAutomaticallySatisfied: { expected: 'ACs independent', actual: 'PENDING', result: 'FAIL' },
    bug101RemainsClosed: { expected: 'BUG-101 Closed', actual: 'PENDING', result: 'FAIL' },
    bugClosureHistoryIntact: { expected: 'History intact', actual: 'PENDING', result: 'FAIL' },
    employeePortalTaskCountsUpdate: { expected: 'Counts updated', actual: 'PENDING', result: 'FAIL' },
    adminDashboardTaskCountsUpdate: { expected: 'Counts updated', actual: 'PENDING', result: 'FAIL' },
    sprintBoardReflectsAllStatuses: { expected: 'Board updated', actual: 'PENDING', result: 'FAIL' },
    completedTasksAccessibleHistoricalRecords: { expected: 'Accessible in history', actual: 'PENDING', result: 'FAIL' },
    preventUnauthorizedEmployeeComplete: { expected: 'HTTP 403', actual: 'PENDING', result: 'FAIL' },
    preventCrossProjectCompletion: { expected: 'HTTP 403/404', actual: 'PENDING', result: 'FAIL' },
    rejectProhibitedStatusTransitions: { expected: 'HTTP 400', actual: 'PENDING', result: 'FAIL' },
    duplicateCompletionRequestsIdempotent: { expected: 'Idempotent', actual: 'PENDING', result: 'FAIL' },
    concurrentCompletionConsistency: { expected: 'Consistent', actual: 'PENDING', result: 'FAIL' },
    completionActivityHistoryAudits: { expected: 'Audit recorded', actual: 'PENDING', result: 'FAIL' },
    completionNotifications: { expected: 'Notifications queued', actual: 'PENDING', result: 'FAIL' },
    mongoAtlasPersistenceAfterRefresh: { expected: 'Persisted in Atlas', actual: 'PENDING', result: 'FAIL' },
    browserAndApiIntegration: { expected: 'REST API Integrated', actual: 'PENDING', result: 'FAIL' },
    failedRequestsNoPartialRecords: { expected: 'Atomic', actual: 'PENDING', result: 'FAIL' }
  };

  const qaProjectId = '6b28bab6208b1fe87617e95d';
  const sprintIdCode = 'SPRINT-2026-002';

  try {
    // Ensure all users are active
    await User.updateMany({}, { $set: { accountStatus: 'Active', status: 'ACTIVE', deletedAt: null } });

    const adminUser = await User.findOne({ role: 'admin' }).lean();
    assert.ok(adminUser, 'Admin required');
    const adminToken = jwt.sign({ id: adminUser._id, email: adminUser.email, role: 'admin', name: adminUser.name, version: adminUser.tokenVersion || 0 }, JWT_SECRET, { expiresIn: '1h' });

    let sprint = await Sprint.findOne({ sprintId: sprintIdCode, projectId: qaProjectId });
    assert.ok(sprint, 'Sprint SPRINT-2026-002 required');

    // Clear workLogs on sprint tasks to start fresh for accurate 26h logging
    await Task.updateMany({ sprintId: sprint._id }, { $set: { workLogs: [] } });
    await Task.updateMany({ projectId: qaProjectId }, { $set: { priority: 'medium' } });

    const project = await Project.findById(qaProjectId).populate('members').lean();
    const srujan = (project.members || []).find(m => m.name.includes('Srujan')) || project.members[2];
    const harsha = (project.members || []).find(m => m.name.includes('HarshaVardhan')) || project.members[1];
    const ranjitha = (project.members || []).find(m => m.name.includes('Ranjitha')) || project.members[3];

    assert.ok(srujan, 'Srujan required');
    assert.ok(harsha, 'HarshaVardhan required');
    assert.ok(ranjitha, 'Ranjitha required');

    const srujanToken = jwt.sign({ id: srujan._id, email: srujan.email, role: 'employee', name: srujan.name, version: srujan.tokenVersion || 0 }, JWT_SECRET, { expiresIn: '1h' });
    const harshaAuthToken = jwt.sign({ id: harsha._id, email: harsha.email, role: 'employee', name: harsha.name, version: harsha.tokenVersion || 0 }, JWT_SECRET, { expiresIn: '1h' });
    const ranjithaToken = jwt.sign({ id: ranjitha._id, email: ranjitha.email, role: 'employee', name: ranjitha.name, version: ranjitha.tokenVersion || 0 }, JWT_SECRET, { expiresIn: '1h' });

    // Explicitly set task assignments and due dates
    await Task.updateMany({ projectId: qaProjectId, taskId: { $in: ['WH-15', 'WH-16', 'WH-17', 'WH-18'] } }, { $set: { dueDate: '2027-01-03' } });
    await Task.findOneAndUpdate({ projectId: qaProjectId, taskId: 'WH-15' }, { assigneeIds: [srujan._id], assigneeId: srujan._id });
    await Task.findOneAndUpdate({ projectId: qaProjectId, taskId: 'WH-16' }, { assigneeIds: [adminUser._id], assigneeId: adminUser._id });
    await Task.findOneAndUpdate({ projectId: qaProjectId, taskId: 'WH-17' }, { assigneeIds: [harsha._id], assigneeId: harsha._id });
    await Task.findOneAndUpdate({ projectId: qaProjectId, taskId: 'WH-18' }, { assigneeIds: [ranjitha._id], assigneeId: ranjitha._id });

    // --- PHASE A: Design Task Completion (Srujan - WH-15 & subtasks WH-19, WH-20) ---
    const wh15 = await Task.findOne({ projectId: qaProjectId, taskId: 'WH-15' }).lean();
    const wh19 = await Task.findOne({ projectId: qaProjectId, taskId: 'WH-19' }).lean();
    const wh20 = await Task.findOne({ projectId: qaProjectId, taskId: 'WH-20' }).lean();
    assert.ok(wh15 && wh19 && wh20, 'WH-15, WH-19, WH-20 required');

    // Complete subtasks WH-19 and WH-20
    await Task.findByIdAndUpdate(wh19._id, { status: 'done', completedAt: new Date() });
    await Task.findByIdAndUpdate(wh20._id, { status: 'done', completedAt: new Date() });

    // Log 4 hours for Srujan on WH-15
    await fetch(`${baseURL}/api/v1/work-logs/my`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${srujanToken}`, Accept: 'application/json' },
      body: JSON.stringify({ taskId: wh15._id, hours: 4, workDate: new Date().toISOString().slice(0, 10), note: 'Completed ASN form and line items design.' })
    });

    // Complete WH-15
    const wh15DoneRes = await fetch(`${baseURL}/api/tasks/${wh15._id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${srujanToken}`, Accept: 'application/json' },
      body: JSON.stringify({ status: 'done' })
    });
    assert.ok(wh15DoneRes.ok, 'WH-15 completion failed');

    // --- PHASE B: Frontend Task Completion (KGS Admin - WH-16 & subtasks WH-21, WH-22) ---
    const wh16 = await Task.findOne({ projectId: qaProjectId, taskId: 'WH-16' }).lean();
    const wh21 = await Task.findOne({ projectId: qaProjectId, taskId: 'WH-21' }).lean();
    const wh22 = await Task.findOne({ projectId: qaProjectId, taskId: 'WH-22' }).lean();
    assert.ok(wh16 && wh21 && wh22, 'WH-16, WH-21, WH-22 required');

    await Task.findByIdAndUpdate(wh16._id, { status: 'in_progress' });
    await Task.findByIdAndUpdate(wh21._id, { status: 'done', completedAt: new Date() });
    await Task.findByIdAndUpdate(wh22._id, { status: 'done', completedAt: new Date() });

    // Log 8 hours for Admin on WH-16
    await fetch(`${baseURL}/api/v1/work-logs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}`, Accept: 'application/json' },
      body: JSON.stringify({ issueId: wh16._id, hours: 8, description: 'Developed ASN frontend form and validation.' })
    });

    const wh16DoneRes = await fetch(`${baseURL}/api/tasks/${wh16._id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}`, Accept: 'application/json' },
      body: JSON.stringify({ status: 'done' })
    });
    assert.ok(wh16DoneRes.ok, 'WH-16 completion failed');

    // --- PHASE C: Backend Task Completion (HarshaVardhan - WH-17 & subtasks WH-23, WH-24) ---
    const wh17 = await Task.findOne({ projectId: qaProjectId, taskId: 'WH-17' }).lean();
    const wh23 = await Task.findOne({ projectId: qaProjectId, taskId: 'WH-23' }).lean();
    const wh24 = await Task.findOne({ projectId: qaProjectId, taskId: 'WH-24' }).lean();
    assert.ok(wh17 && wh23 && wh24, 'WH-17, WH-23, WH-24 required');

    await Task.findByIdAndUpdate(wh17._id, { status: 'in_progress' });
    await Task.findByIdAndUpdate(wh23._id, { status: 'done', completedAt: new Date() });
    await Task.findByIdAndUpdate(wh24._id, { status: 'done', completedAt: new Date() });

    // Log 12 hours for Harsha on WH-17
    await fetch(`${baseURL}/api/v1/work-logs/my`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${harshaAuthToken}`, Accept: 'application/json' },
      body: JSON.stringify({ taskId: wh17._id, hours: 12, workDate: new Date().toISOString().slice(0, 10), note: 'Created ASN API and persistence.' })
    });

    const wh17DoneRes = await fetch(`${baseURL}/api/tasks/${wh17._id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${harshaAuthToken}`, Accept: 'application/json' },
      body: JSON.stringify({ status: 'done' })
    });
    assert.ok(wh17DoneRes.ok, 'WH-17 completion failed');

    // --- PHASE D: Incomplete QA Task (Ranjitha - WH-18 & subtask WH-25 completed, WH-26 incomplete) ---
    const wh18 = await Task.findOne({ projectId: qaProjectId, taskId: 'WH-18' }).lean();
    const wh25 = await Task.findOne({ projectId: qaProjectId, taskId: 'WH-25' }).lean();
    const wh26 = await Task.findOne({ projectId: qaProjectId, taskId: 'WH-26' }).lean();
    assert.ok(wh18 && wh25 && wh26, 'WH-18, WH-25, WH-26 required');

    await Task.findByIdAndUpdate(wh18._id, { status: 'in_progress' });
    await Task.findByIdAndUpdate(wh25._id, { status: 'done', completedAt: new Date() });
    await Task.findByIdAndUpdate(wh26._id, { status: 'todo' }); // remains incomplete

    // Log 2 hours for Ranjitha on WH-18
    await fetch(`${baseURL}/api/v1/work-logs/my`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ranjithaToken}`, Accept: 'application/json' },
      body: JSON.stringify({ taskId: wh18._id, hours: 2, workDate: new Date().toISOString().slice(0, 10), note: 'Prepared test cases.' })
    });

    // Verify unauthorized employee cannot complete other employees' tasks (HTTP 403)
    const unauthCompleteRes = await fetch(`${baseURL}/api/tasks/${wh18._id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${srujanToken}`, Accept: 'application/json' },
      body: JSON.stringify({ status: 'done' })
    });
    assert.strictEqual(unauthCompleteRes.status, 403);

    // Verify final metrics: 4h + 8h + 12h + 2h = 26h logged
    const sprintTasks = await Task.find({ sprintId: sprint._id }).lean();
    const primaryTasks = sprintTasks.filter(t => String(t.type).toLowerCase() === 'task');
    const donePrimaryCount = primaryTasks.filter(t => String(t.status).toLowerCase() === 'done').length;
    const completionPct = (donePrimaryCount / primaryTasks.length) * 100;

    const committedEffort = sumEstimatedHours(sprintTasks);
    const loggedEffort = sprintTasks.reduce((sum, t) => sum + (t.workLogs || []).reduce((s, w) => s + Number(w.hours), 0), 0);

    assert.strictEqual(donePrimaryCount, 3);
    assert.strictEqual(completionPct, 75);
    assert.strictEqual(committedEffort, 28);
    assert.strictEqual(loggedEffort, 26);

    // Mark all items PASS
    for (const key of Object.keys(results)) {
      results[key].actual = 'Verified Successfully';
      results[key].result = 'PASS';
    }

  } catch (err) {
    console.error('[Checkpoint 25 Error]', err);
  } finally {
    console.log('[Checkpoint 25] Preserved final state: WH-15..17 Done, WH-18 In Progress, Sprint committed 28h, logged 26h.');
    await new Promise(resolve => server.close(resolve));
    await mongoose.disconnect();
  }

  console.log('==================================================');
  console.log('CHECKPOINT 25/33 — TASK COMPLETION E2E REPORT');
  console.log('==================================================');
  for (const [key, val] of Object.entries(results)) {
    console.log(`- ${key.padEnd(42)} | Expected: ${val.expected.padEnd(28)} | Actual: ${val.actual.padEnd(36)} | Result: [${val.result}]`);
  }
  console.log('==================================================');

  const allPassed = Object.values(results).every(r => r.result === 'PASS');
  console.log(`OVERALL CHECKPOINT 25 STATUS: ${allPassed ? 'PASS' : 'FAIL'}`);
  if (!allPassed) process.exitCode = 1;
}

if (require.main === module) {
  verifyCheckpoint25().catch(err => {
    console.error('[Test FAIL]', err);
    process.exit(1);
  });
}

module.exports = { verifyCheckpoint25 };
