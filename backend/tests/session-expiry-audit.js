const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');
const crypto = require('node:crypto');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server-core');
const User = require('../models/User');
const Setting = require('../models/Setting');
const RefreshToken = require('../src/database/models/RefreshToken');
const app = require('../src/app');

const secret = crypto.randomBytes(48).toString('hex');
process.env.JWT_SECRET = secret;
process.env.NODE_ENV = 'test';

async function main() {
  console.log('AUDIT starting isolated MongoDB');
  const mongo = await MongoMemoryServer.create({ instance: { ip: '127.0.0.1' } });
  process.env.MONGODB_URI = mongo.getUri('session_expiry_audit_test');
  let server;
  try {
    console.log('AUDIT connecting database', process.env.MONGODB_URI);
    await mongoose.connect(process.env.MONGODB_URI);
    console.log('AUDIT connected database', mongoose.connection.name);
    server = app.listen(0, '127.0.0.1');
    await new Promise((resolve, reject) => server.once('listening', resolve).once('error', reject));
    const base = `http://127.0.0.1:${server.address().port}`;
    console.log('AUDIT listening', base);
    await Setting.create({ accountSecurity: { sessionTimeoutHours: 1 } });
    const accounts = [];
    const passwordHash = await bcrypt.hash('AuditPassword123!', 10);
    for (const role of ['admin', 'employee']) {
      accounts.push(await User.create({ name: role, email: `${role}@expiry.test`, role, password: passwordHash }));
    }

    for (const user of accounts) {
      const loginResponse = await fetch(`${base}/api/v1/auth/login`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: user.email, password: 'AuditPassword123!' })
      });
      console.log('AUDIT login response', user.role, loginResponse.status);
      assert.equal(loginResponse.status, 200, `${user.role} fixture login`);
      const login = await loginResponse.json();
      const claims = jwt.decode(login.token);
      const lifetime = claims.exp - claims.iat;
      const beforeExpiry = jwt.sign({ id: user.id, version: user.tokenVersion }, secret, { expiresIn: '1h' });
      const validResponse = await fetch(`${base}/api/tasks`, { headers: { Authorization: `Bearer ${beforeExpiry}` } });
      const expired = jwt.sign({ id: user.id, version: user.tokenVersion }, secret, { expiresIn: '-1s' });
      const expiredResponse = await fetch(`${base}/api/tasks`, { headers: { Authorization: `Bearer ${expired}` } });
      console.log(`ACCESS ${user.role}: login=${loginResponse.status}, configured=${lifetime}s, validProtected=${validResponse.status}, expiredProtected=${expiredResponse.status}`);
      assert.equal(lifetime, 3600);
      assert.ok(validResponse.status >= 200 && validResponse.status < 300);
      assert.equal(expiredResponse.status, 401);

      const tokenDoc = await RefreshToken.findOne({ userId: user._id });
      assert.ok(tokenDoc);
      const refreshLifetime = Math.round((tokenDoc.expiresAt.getTime() - tokenDoc.createdAt.getTime()) / 1000);
      const expiredRefresh = crypto.randomBytes(40).toString('hex');
      const hash = crypto.createHash('sha256').update(expiredRefresh).digest('hex');
      await RefreshToken.create({ userId: user._id, token: hash, expiresAt: new Date(Date.now() - 1000) });
      const expiredRefreshResponse = await fetch(`${base}/api/v1/auth/refresh`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken: expiredRefresh })
      });
      const replayResponse = await fetch(`${base}/api/v1/auth/refresh`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken: login.refreshToken })
      });
      const rotatedPayload = await replayResponse.json();
      const refreshedSessionResponse = await fetch(`${base}/api/v1/auth/me`, {
        headers: { Authorization: `Bearer ${rotatedPayload.token}` }
      });
      console.log(`REFRESH ${user.role}: lifetime=${refreshLifetime}s, expired=${expiredRefreshResponse.status}, rotated=${replayResponse.status}, refreshedProtected=${refreshedSessionResponse.status}`);
      assert.equal(refreshLifetime, 7 * 24 * 3600);
      assert.equal(expiredRefreshResponse.status, 401);
      assert.equal(replayResponse.status, 200);
      assert.equal(refreshedSessionResponse.status, 200);
      const replayed = await fetch(`${base}/api/v1/auth/refresh`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken: login.refreshToken })
      });
      assert.equal(replayed.status, 401);
    }
    console.log(`DATABASE ${mongoose.connection.name}: isolated in-memory MongoDB; only generated audit fixtures used.`);
  } finally {
    if (mongoose.connection.readyState) await mongoose.disconnect();
    if (server?.listening) await new Promise(resolve => server.close(resolve));
    await mongo.stop();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
