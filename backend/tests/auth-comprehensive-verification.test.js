if (process.env.PLANNER_INTEGRATION_RUNNER !== '1') { require('./run-regression').isolate(__filename); }
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const app = require('../src/app');

async function verifyAuthSystem() {
  await mongoose.connect(process.env.MONGODB_URI);
  const server = app.listen(0, '127.0.0.1');
  try {
    await new Promise(resolve => server.once('listening', resolve));
    const login = async (email, password, status) => {
      const res = await fetch('http://127.0.0.1:' + server.address().port + '/api/auth/login', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password })
      });
      assert.equal(res.status, status);
      const data = await res.json();
      if (status !== 200) {
        assert.equal(data.token, undefined);
        assert.equal(data.refreshToken, undefined);
      }
      return data;
    };
    const baselineUsers = await User.countDocuments();
    const email = 'admin-' + randomBytes(8).toString('hex') + '@example.invalid';
    const configuredPassword = randomBytes(24).toString('hex');
    process.env.ADMIN_EMAIL = email;
    process.env.ADMIN_PASSWORD = configuredPassword;
    await login(email, configuredPassword, 400);
    await login(email, 'AdminSecurePass!2025', 400);
    assert.equal(await User.countDocuments(), baselineUsers, 'Login did not add an account');

    for (const role of ['admin', 'employee']) {
      const address = role === 'admin' ? email : 'employee-' + randomBytes(8).toString('hex') + '@example.invalid';
      const password = randomBytes(24).toString('hex');
      const user = await User.create({ name: role, email: address, role, password: await bcrypt.hash(password, 10) });
      assert.ok(await bcrypt.compare(password, user.passwordHash));
      await login(address, configuredPassword, 400);
      await login(address, 'WrongPassword', 400);
      const data = await login(address, password, 200);
      const claims = jwt.verify(data.token, process.env.JWT_SECRET);
      assert.equal(claims.id, user.id);
      assert.equal(claims.role, role);
      assert.equal(data.user.role, role);
      assert.equal(data.user.passwordHash, undefined);
      const secret = process.env.JWT_SECRET;
      try {
        delete process.env.JWT_SECRET;
        const rejected = await login(address, password, 500);
        assert.match(rejected.error, /JWT_SECRET/);
      } finally {
        process.env.JWT_SECRET = secret;
      }
    }
  } finally {
    server.close();
    await mongoose.disconnect();
  }
}

verifyAuthSystem().catch(error => { console.error(error); process.exitCode = 1; });
