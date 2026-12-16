const assert = require('node:assert/strict');
const { test } = require('node:test');
const { randomBytes, createHash } = require('node:crypto');
const { MongoMemoryServer } = require('mongodb-memory-server-core');
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

test('RBAC, tenant isolation and authorized dashboard access', async t => {
  process.env.NODE_ENV = 'test';
  process.env.JWT_SECRET = randomBytes(48).toString('hex');
  const db = await MongoMemoryServer.create({ instance: { ip: '127.0.0.1' } });
  process.env.MONGODB_URI = db.getUri('rbac_test');
  let server;
  t.after(async () => {
    server?.close();
    await mongoose.disconnect();
    await db.stop();
  });
  const app = require('../src/app');
  const User = require('../models/User');
  const Task = require('../models/Task');
  const Project = require('../models/Project');
  const Sprint = require('../models/Sprint');
  await mongoose.connect(process.env.MONGODB_URI);
  server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  const base = 'http://127.0.0.1:' + server.address().port + '/api/';
  const id = () => new mongoose.Types.ObjectId();
  const org = id(), outside = id();
  const password = 'Aa!7' + randomBytes(16).toString('hex');
  const hash = await bcrypt.hash(password, 10);
  const [admin, alice, bob, remote, legacy] = await User.create(
    ['admin', 'alice', 'bob', 'remote', 'legacy'].map((name, i) => ({
      name, employeeId: 'EMP-' + i, email: name + '@example.invalid', password: hash,
      role: i ? 'employee' : 'admin', organizationId: [org, org, org, outside, undefined][i]
    }))
  );
  const sprint = await Sprint.create({ name: 'Local sprint', organizationId: org, members: [alice._id] });
  const project = await Project.create({
    name: 'Local project', key: 'LOCAL', organizationId: org,
    lead: admin._id, members: [alice._id, bob._id], sprintIds: [sprint._id]
  });
  const [own, other, foreign] = await Task.insertMany([alice, bob, remote, legacy].map((user, i) => ({
    title: 'Fixture-' + i, taskId: 'T-' + i, dueDate: '2020-01-01',
    projectId: project._id, sprintId: sprint._id, organizationId: user.organizationId,
    assigneeIds: [user._id], assigneeId: user._id, storyPoints: 1, estimatedHours: 1
  })));

  await Sprint.collection.updateOne({ _id: sprint._id }, { $set: {
    closureSnapshot: { committedTasks: [own, other].map(task => ({
      title: task.title, assigneeIds: task.assigneeIds
    })) }
  } });

  const tokens = {};
  async function request(actor, method, path, expected, body) {
    const headers = { 'Content-Type': 'application/json' };
    if (actor) headers.Authorization = 'Bearer ' + tokens[actor];
    const res = await fetch(base + path, { method, headers, body: JSON.stringify(body) });
    const label = [actor || 'anonymous', method, path.replace(/[a-f0-9]{24}/g, ':id')].join(' ');
    assert.equal(res.status, expected, label + ' returned ' + res.status);
    t.diagnostic(label + ' ' + res.status);
    return res.json();
  }
  for (const user of [admin, alice, legacy]) {
    const session = await request(null, 'POST', 'v1/auth/login', 200, { email: user.email, password });
    assert.equal(session.user.role, user.role);
    tokens[user.name] = session.token;
  }

  // Compare every collection, including audit and notification records, across rejected writes.
  async function snapshot() {
    const digest = createHash('sha256');
    const collections = await mongoose.connection.db.collections();
    for (const collection of collections.sort((a, b) => a.collectionName.localeCompare(b.collectionName))) {
      const rows = await collection.find().sort({ _id: 1 }).toArray();
      if (rows.length) digest.update(collection.collectionName).update(JSON.stringify(rows));
    }
    return digest.digest('hex');
  }
  const before = await snapshot();
  const employee = { name: 'New employee', email: 'new@example.invalid', password, role: 'employee', organizationId: outside };
  const plan = { name: 'Plan', goal: 'Test', startDate: '2030-02-01', endDate: '2030-02-10', members: [] };
  const createProject = { name: 'Project', key: 'PRJ', lead: alice.id, sprintIds: [sprint.id] };
  const writes = [
    ['DELETE', 'users/' + bob.id],
    ['DELETE', 'sprints/' + sprint.id],
    ['PATCH', 'sprints/' + sprint.id + '/status'],
    ...['start', 'complete', 'issues', 'retrospective'].map(action => ['POST', 'v1/sprints/' + sprint.id + '/' + action])
  ];
  for (const prefix of ['', 'v1/']) {
    const users = prefix ? 'v1/employees' : 'users';
    writes.push(['POST', users, employee], ['PATCH', users + '/' + bob.id, { name: 'Changed' }],
      ['PATCH', users + '/' + bob.id + '/status', { isInactive: true }],
      ['POST', prefix + 'projects', createProject], ['POST', prefix + 'sprints', plan],
      ['PATCH', prefix + 'sprints/' + sprint.id, plan]);
  }
  for (const [method, path, body = {}] of writes) {
    await request(null, method, path, 401, body);
    await request('alice', method, path, 403, { ...body, role: 'admin' });
  }
  for (const prefix of ['', 'v1/']) {
    await request('admin', 'POST', prefix + 'projects', 404, { ...createProject, lead: remote.id });
    const users = prefix ? 'v1/employees' : 'users';
    await request('admin', 'PATCH', users + '/' + remote.id, 404, { name: 'Changed' });
  }
  assert.equal(await snapshot(), before, 'denied mutations changed database contents');

  const reports = ['burndown', 'burnup', 'velocity', 'workload', 'project-progress', 'overdue', 'bugs', 'time-tracking', 'cycle-time'];
  for (const path of ['v1/employees/directory', 'v1/dashboard/admin', 'analytics/workload', 'export/tasks',
    'audit-logs', ...reports.map(name => 'v1/reports/' + name)]) {
    await request(null, 'GET', path, 401);
    await request('alice', 'GET', path, 403);
    const result = await request('admin', 'GET', path, 200);
    assert.doesNotMatch(JSON.stringify(result), /Fixture-[23]|remote@example|passwordHash/);
    if (['v1/reports/workload', 'v1/reports/overdue', 'export/tasks'].includes(path)) assert.equal(result.length, 2);
    if (path === 'v1/reports/time-tracking') assert.equal(result.estimatedHours, 2);
  }
  const ownTasks = 'v1/employees/' + alice.id + '/tasks';
  for (const path of ['users/profile', 'tasks', 'tasks/' + own.id, ownTasks, 'sprints',
    'sprints/employee-board', 'v1/sprints', 'v1/sprints/' + sprint.id, 'v1/dashboard/employee', 'v1/reports/employee', 'v1/calendar']) {
    await request(null, 'GET', path, 401);
    const data = await request('alice', 'GET', path, 200);
    assert.doesNotMatch(JSON.stringify(data), /Fixture-[123]|passwordHash/);
    if (['tasks', ownTasks, 'tasks/' + own.id, 'v1/dashboard/employee', 'v1/reports/employee'].includes(path)) {
      assert.match(JSON.stringify(data), /Fixture-0/);
    }
  }
  assert.deepEqual((await request('legacy', 'GET', 'tasks', 200)).map(task => task.title), ['Fixture-3']);
  await request(null, 'GET', 'tasks/' + other.id, 401);
  await request('alice', 'GET', 'tasks/' + other.id, 404);
  for (const suffix of ['', '/comments', '/activity']) {
    await request('alice', 'GET', 'v1/issues/' + other.id + suffix, 404);
    await request('alice', 'GET', 'v1/issues/' + own.id + suffix, 200);
  }
  const profile = await request('alice', 'PUT', 'users/profile', 200, {
    name: 'Alice', role: 'admin', organizationId: outside, employeeId: bob.employeeId
  });
  assert.equal(profile.role, 'employee');
  assert.equal(profile.employeeId, alice.employeeId);
  assert.equal(profile.organizationId, String(org));
  await request('admin', 'GET', 'tasks/' + foreign.id, 404);
  for (const field of ['tasks', 'workload', 'projects']) {
    const path = 'v1/employees/' + bob.id + '/' + field;
    await request(null, 'GET', path, 401);
    await request('alice', 'GET', path + '?role=admin&employeeId=' + alice.id, 403);
    const result = await request('admin', 'GET', path, 200);
    if (field === 'tasks') assert.deepEqual(result.map(task => task.title), [other.title]);
    await request('admin', 'GET', 'v1/employees/' + remote.id + '/' + field, 404);
  }
  for (const path of ['users', 'v1/employees']) {
    const email = path.replace('/', '-') + '@example.invalid';
    await request('admin', 'POST', path, 200, { ...employee, email });
    assert.equal(String((await User.findOne({ email })).organizationId), String(org));
  }
  await request('admin', 'POST', 'sprints', 200, plan);
  await request('admin', 'POST', 'projects', 200, createProject);
  const created = await request('admin', 'POST', 'v1/projects', 200, { ...createProject, key: 'VONE' });
  await request('admin', 'POST', 'v1/sprints', 200, { ...plan, name: 'Second plan', projectId: created._id });

  // The next request must honor the database role even with an older admin session.
  await User.updateOne({ _id: admin._id }, { role: 'employee' });
  await request('admin', 'GET', 'v1/reports/workload', 403);
});
