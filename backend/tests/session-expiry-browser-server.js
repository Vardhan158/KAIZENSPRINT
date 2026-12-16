const crypto = require('node:crypto');
const readline = require('node:readline');
const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server-core');

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = crypto.randomBytes(48).toString('hex');
process.env.MONGOMS_VERSION = process.env.MONGOMS_VERSION || '8.2.6';
process.env.CORS_ORIGINS = Array.from({ length: 32 }, (_, index) => 5173 + index)
  .flatMap(port => [`http://127.0.0.1:${port}`, `http://localhost:${port}`]).join(',');

const User = require('../models/User');
const Setting = require('../models/Setting');
const RefreshToken = require('../src/database/models/RefreshToken');
const app = require('../src/app');

async function main() {
  const mongo = await MongoMemoryServer.create({ instance: { ip: '127.0.0.1' } });
  process.env.MONGODB_URI = mongo.getUri('kaizen_sprint_test');
  await mongoose.connect(process.env.MONGODB_URI);
  await Setting.create({ accountSecurity: { sessionTimeoutHours: 0.002 } });
  const password = 'AuditPassword123!';
  const passwordHash = await bcrypt.hash(password, 10);
  const accounts = {};
  for (const role of ['admin', 'employee']) {
    const email = `${role}-${crypto.randomBytes(4).toString('hex')}@session-audit.test`;
    const user = await User.create({ name: `Session Audit ${role}`, email, role, password: passwordHash });
    accounts[role] = { user, email };
  }
  const port = Number(process.env.SESSION_AUDIT_PORT || 5050);
  const server = app.listen(port, '127.0.0.1', () => {
    console.log(`AUDIT API http://127.0.0.1:${port}/api; database=${mongoose.connection.name}; isolated=in-memory`);
    console.log(`AUDIT accessLifetime=${0.002 * 3600}s; refreshLifetime=604800s`);
    for (const role of ['admin', 'employee']) console.log(`AUDIT account ${role}: ${accounts[role].email} / ${password}`);
    console.log('AUDIT command: expire-refresh admin|employee');
  });

  const input = readline.createInterface({ input: process.stdin, output: process.stdout });
  input.on('line', async line => {
    const match = /^expire-refresh\s+(admin|employee)$/i.exec(line.trim());
    if (!match) return;
    const role = match[1].toLowerCase();
    const { user } = accounts[role];
    const result = await RefreshToken.updateMany({ userId: user._id }, { $set: { expiresAt: new Date(Date.now() - 1000) } });
    console.log(`AUDIT expired ${result.modifiedCount} refresh token(s) for ${role} in isolated DB`);
  });

  const shutdown = async () => {
    input.close();
    await new Promise(resolve => server.close(resolve));
    await mongoose.disconnect();
    await mongo.stop();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch(error => { console.error(error); process.exitCode = 1; });
