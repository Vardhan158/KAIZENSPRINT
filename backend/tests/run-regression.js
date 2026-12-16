const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const execFile = require('node:util').promisify(require('node:child_process').execFile);
const { MongoMemoryServer } = require('mongodb-memory-server-core');
const { MongoClient, ObjectId } = require('mongodb');
const reservedPorts = new Set();
const acquirePort = async () => {
  const net = require('node:net');
  for (let attempt = 0; attempt < 40; attempt++) {
    const server = net.createServer();
    await new Promise((resolve, reject) => server.listen(0, '127.0.0.1', resolve).once('error', reject));
    const port = server.address().port;
    await new Promise(resolve => server.close(resolve));
    if (!reservedPorts.has(port)) { reservedPorts.add(port); return port; }
  }
  throw new Error('Unable to allocate a unique test port');
};

async function seed(db, file) {

  const admin = new ObjectId(), employee = new ObjectId();
  const project = new ObjectId(), sprint = new ObjectId();
  await db.collection('users').insertMany(['admin', 'employee'].map((role, i) => ({
    _id: i ? employee : admin, role, name: role, employeeId: 'EMP-' + i,
    email: (file === 'auth-comprehensive-verification.test.js' ? 'fixture-' : '') + role + '@example.invalid', accountStatus: 'Active', status: 'ACTIVE'
  })));
  await db.collection('sprints').insertOne({
    _id: sprint, name: 'Plan', goal: 'Delivery', status: 'active', projectId: project,
    members: [employee], startDate: '2026-12-01', endDate: '2026-12-31'
  });
  await db.collection('projects').insertOne({
    _id: project, key: 'TEST', name: 'Demo', lead: employee, members: [employee], sprintIds: [sprint]
  });
  if (file === 'reports-comprehensive.test.js') {
    await db.collection('tasks').insertMany(['todo', 'done'].map((status, index) => ({
      taskId: 'TEST-' + index, title: 'Report fixture ' + index, projectId: project, sprintId: sprint,
      status, assigneeId: employee, assigneeIds: [employee], estimatedHours: 3 + index,
      storyPoints: 3, dueDate: '2025-01-01', workLogs: [{ hours: index + 1 }]
    })));
  }
}

async function run(files) {
  const queue = [...files];
  let passed = 0;
  let failed = 0;
  // A clean working directory prevents legacy dotenv calls from loading application credentials.
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'planner-tests-'));
  async function worker() {
    const port = await acquirePort();
    const mongo = await MongoMemoryServer.create({ instance: { ip: '127.0.0.1', port } });
    const uri = mongo.getUri('kaizen_sprint_test');
    const client = new MongoClient(uri);
    try {
      await client.connect();
      while (queue.length) {
        const file = queue.shift();
        await client.db().dropDatabase();
        await seed(client.db(), file);
        const env = {
          ...process.env, NODE_ENV: 'test', MONGODB_URI: uri, PLANNER_TEST_WORKER: '1', PLANNER_INTEGRATION_RUNNER: '1',
          JWT_SECRET: crypto.randomBytes(48).toString('hex'), SMTP_HOST: '', BREVO_API_KEY: '',
          GOOGLE_CLIENT_ID: '744543574666-oqivljk6b1ds7g587a60r6d3bsonqlur.apps.googleusercontent.com'
        };
        const result = await execFile(process.execPath, [path.join(__dirname, file)], {
          cwd, env, timeout: 60000
        }).catch(error => error);
        const output = [result.stdout, result.stderr].join('\n');
        // Older verification programs can log a failed assertion and still exit zero.
        const errors = output.split(/\r?\n/).filter(line =>
          /\[FAIL\]|\[NO\]|OVERALL.*\bFAIL\b|TOTAL TESTS FAILED:\s*[1-9]|TOTAL TESTS SKIPPED:\s*[1-9]/i.test(line));
        if (result instanceof Error || errors.length) {
          console.error(output.slice(-900));
          failed++;
          console.error('FAIL', file, result.code || '', errors.map(line => line.split('->')[0]).slice(0, 4));
          continue;
        }
        if (file === 'rbac.integration.js') {
          const counts = [200, 401, 403, 404].map(status =>
            output.split(/\r?\n/).filter(line => line.endsWith(' ' + status) && / (GET|POST|PATCH|PUT|DELETE) /.test(line)).length);
          assert.deepEqual(counts, [42, 48, 37, 12]);
          console.log('RBAC: 139 HTTP checks passed', counts);
        }
        console.log('PASS', file);
        passed++;
      }
    } finally {
      await client.close();
      await mongo.stop();
    }
  }
  try {
    await Promise.all(Array.from({ length: Math.min(files.length, 2) }, worker));
  } finally {
    fs.rmdirSync(cwd);
  }
  console.log({ files: files.length, passed, failed, skipped: 0 });
  if (passed + failed !== files.length || failed) process.exitCode = 1;
}

function start(files) {
  run(files).catch(error => { console.error(error); process.exitCode = 1; });
}

// Direct invocation of a converted verification file gets the same disposable environment.
exports.isolate = filename => {
  if (process.env.PLANNER_TEST_WORKER === '1') {
    assert.equal(process.env.NODE_ENV, 'test');
    assert.match(process.env.MONGODB_URI, /^mongodb:\/\/127\.0\.0\.1:\d+\/kaizen_sprint_test$/);
    return false;
  }
  start([path.basename(filename)]);
  return true;
};

if (require.main === module) {
  start(fs.readdirSync(__dirname).filter(name => /\.(test|integration)\.js$/.test(name)));
}
