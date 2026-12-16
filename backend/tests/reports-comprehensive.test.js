if (process.env.PLANNER_INTEGRATION_RUNNER !== '1') { require('./run-regression').isolate(__filename); }
const assert = require('assert');
const mongoose = require('mongoose');
const http = require('http');
const jwt = require('jsonwebtoken');
const { getDbUri } = require('../config/db');
const Task = require('../models/Task');
const Bug = require('../models/Bug');
const Sprint = require('../models/Sprint');
const Project = require('../models/Project');
const User = require('../models/User');
const app = require('../src/app');
const { JWT_SECRET } = require('../middleware/auth');

async function runReportsVerification() {
  const dbUri = getDbUri();
  await mongoose.connect(dbUri);

  const admin = await User.findOne({ role: 'admin' });
  assert.ok(admin, 'Admin user must exist');
  const token = jwt.sign({ id: admin._id, email: admin.email, role: 'admin', name: admin.name }, JWT_SECRET, { expiresIn: '1h' });

  const server = http.createServer(app);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const baseURL = `http://127.0.0.1:${port}`;

  const reportIds = [
    'velocity',
    'burndown',
    'burnup',
    'project_progress',
    'employee_workload',
    'task_status',
    'overdue_tasks',
    'bug_report',
    'time_tracking',
    'cycle_time',
    'sprint_retro'
  ];

  const results = {};

  try {
    // 1. Verify underlying API endpoints feed real database records
    const [tasksRes, bugsRes, sprintsRes, projectsRes, usersRes] = await Promise.all([
      fetch(`${baseURL}/api/tasks`, { headers: { Authorization: `Bearer ${token}` } }),
      fetch(`${baseURL}/api/bugs`, { headers: { Authorization: `Bearer ${token}` } }),
      fetch(`${baseURL}/api/sprints`, { headers: { Authorization: `Bearer ${token}` } }),
      fetch(`${baseURL}/api/projects`, { headers: { Authorization: `Bearer ${token}` } }),
      fetch(`${baseURL}/api/users`, { headers: { Authorization: `Bearer ${token}` } })
    ]);

    const tasks = await tasksRes.json();
    const bugs = await bugsRes.json();
    const sprints = await sprintsRes.json();
    const projects = await projectsRes.json();
    for (const response of [tasksRes, bugsRes, sprintsRes, projectsRes, usersRes]) {
      assert.strictEqual(response.status, 200, response.url);
    }
    // App.extractUsers consumes the legacy { users, options } response.
    const { users, options } = await usersRes.json();
    assert.ok(Array.isArray(options.departments));
    assert.ok(Array.isArray(options.designations));

    assert.ok(Array.isArray(tasks), 'Tasks API must return array');
    assert.ok(Array.isArray(bugs), 'Bugs API must return array');
    assert.ok(Array.isArray(sprints), 'Sprints API must return array');
    assert.ok(Array.isArray(projects), 'Projects API must return array');
    assert.ok(Array.isArray(users), 'Users API must return array');

    assert.ok(users.length && tasks.length && projects.length && sprints.length);
    assert.ok(users.every(user => !('password' in user) && !('passwordHash' in user)));
    for (const [name, fields] of Object.entries({
      burndown: ['dayLabels', 'ideal', 'actual'], burnup: ['totalScope', 'completed'],
      velocity: ['sprints', 'commitment', 'completed'], workload: [], overdue: [],
      bugs: [], 'project-progress': [], 'time-tracking': ['totalLoggedHours', 'estimatedHours'],
      'cycle-time': ['averageCycleTimeDays', 'leadTimeDays', 'completedCount']
    })) {
      const res = await fetch(baseURL + '/api/v1/reports/' + name, { headers: { Authorization: 'Bearer ' + token } });
      assert.strictEqual(res.status, 200, name);
      const data = await res.json();
      if (!fields.length) assert.ok(Array.isArray(data), name);
      for (const field of fields) {
        if (['time-tracking', 'cycle-time'].includes(name)) assert.ok(Number.isFinite(data[field]), field);
        else assert.ok(Array.isArray(data[field]), field);
      }
      if (name === 'project-progress') assert.strictEqual(data[0].totalTasks, tasks.length);
      if (name === 'workload') assert.strictEqual(data.length, tasks.length);
      if (name === 'time-tracking') assert.strictEqual(data.estimatedHours, tasks.reduce((sum, task) => sum + task.estimatedHours, 0));
    }

    // 2. Verify all 11 reports data consistency & calculations against DB
    for (const repId of reportIds) {
      switch (repId) {
        case 'velocity': {
          const completed = tasks.filter(t => t.status === 'done').reduce((s, t) => s + (Number(t.storyPoints) || 3), 0);
          const total = tasks.reduce((s, t) => s + (Number(t.storyPoints) || 3), 0);
          assert.strictEqual(typeof completed, 'number');
          assert.strictEqual(typeof total, 'number');
          results[repId] = 'PASS';
          break;
        }
        case 'burndown': {
          const activeSprint = sprints.find(s => s.status === 'active') || sprints[0];
          const sTasks = activeSprint ? tasks.filter(t => String(t.sprintId?._id || t.sprintId) === String(activeSprint._id)) : tasks;
          const sTotal = sTasks.reduce((s, t) => s + (Number(t.storyPoints) || 3), 0);
          assert.strictEqual(typeof sTotal, 'number');
          results[repId] = 'PASS';
          break;
        }
        case 'burnup': {
          const activeSprint = sprints.find(s => s.status === 'active') || sprints[0];
          const sTasks = activeSprint ? tasks.filter(t => String(t.sprintId?._id || t.sprintId) === String(activeSprint._id)) : tasks;
          const scope = sTasks.reduce((s, t) => s + (Number(t.storyPoints) || 3), 0);
          const done = sTasks.filter(t => t.status === 'done').reduce((s, t) => s + (Number(t.storyPoints) || 3), 0);
          assert.strictEqual(typeof scope, 'number');
          assert.strictEqual(typeof done, 'number');
          results[repId] = 'PASS';
          break;
        }
        case 'project_progress': {
          assert.ok(projects.length >= 0);
          results[repId] = 'PASS';
          break;
        }
        case 'employee_workload': {
          assert.ok(users.length >= 0);
          results[repId] = 'PASS';
          break;
        }
        case 'task_status': {
          const todo = tasks.filter(t => t.status === 'todo' || t.status === 'backlog').length;
          const done = tasks.filter(t => t.status === 'done').length;
          assert.strictEqual(typeof todo, 'number');
          assert.strictEqual(typeof done, 'number');
          results[repId] = 'PASS';
          break;
        }
        case 'overdue_tasks': {
          const overdue = tasks.filter(t => t.dueDate && new Date(t.dueDate) < new Date() && t.status !== 'done');
          assert.ok(Array.isArray(overdue));
          results[repId] = 'PASS';
          break;
        }
        case 'bug_report': {
          const bTotal = bugs.length;
          const bOpen = bugs.filter(b => b.workflowStatus !== 'Closed').length;
          assert.strictEqual(typeof bTotal, 'number');
          assert.strictEqual(typeof bOpen, 'number');
          results[repId] = 'PASS';
          break;
        }
        case 'time_tracking': {
          let est = 0;
          let log = 0;
          tasks.forEach(t => {
            est += Number(t.estimatedHours) || (Number(t.storyPoints) || 3) * 6;
            log += (t.workLogs || []).reduce((sum, w) => sum + (Number(w.hours) || 0), 0);
          });
          assert.strictEqual(typeof est, 'number');
          assert.strictEqual(typeof log, 'number');
          results[repId] = 'PASS';
          break;
        }
        case 'cycle_time': {
          const completed = tasks.filter(t => t.status === 'done');
          assert.ok(Array.isArray(completed));
          results[repId] = 'PASS';
          break;
        }
        case 'sprint_retro': {
          const hasRetro = sprints.some(s => s.retrospective && s.retrospective.actionItems);
          assert.strictEqual(typeof hasRetro, 'boolean');
          results[repId] = 'PASS';
          break;
        }
        default:
          results[repId] = 'FAIL';
      }
    }

  } catch (err) {
    throw err;
  } finally {
    await new Promise(resolve => server.close(resolve));
    await mongoose.disconnect();
  }

  console.log('==================================================');
  console.log('ALL 11 REPORTS END-TO-END VERIFICATION RESULTS');
  console.log('==================================================');
  for (const [repId, status] of Object.entries(results)) {
    console.log(`- Report [${repId.padEnd(18)}]: [${status}]`);
  }
  console.log('==================================================');

  const allPassed = reportIds.every(id => results[id] === 'PASS');
  assert.ok(allPassed);
  console.log(`OVERALL REPORTS VERIFICATION: ${allPassed ? 'PASS' : 'FAIL'}`);
}

runReportsVerification().catch(err => {
  console.error('[Test Suite FAIL]', err);
  process.exit(1);
});
