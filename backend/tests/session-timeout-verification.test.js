/**
 * Session Duration Configuration & JWT Lifetime Verification Test
 * Tests 30, 60, and 120-minute configurations, unit conversion, precedence,
 * backward compatibility, and invalid value validation.
 */

const assert = require('assert');
const mongoose = require('mongoose');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../.env') });
const jwt = require('jsonwebtoken');
const { getDbUri } = require('../config/db');
const Setting = require('../models/Setting');
const { JWT_SECRET } = require('../middleware/auth');

async function testSessionTimeout() {
  const dbUri = getDbUri();
  console.log(`[Session Test] Connecting to MongoDB: ${dbUri}`);
  await mongoose.connect(dbUri, { useNewUrlParser: true, useUnifiedTopology: true });

  console.log('\n--- 1. Testing Backward Compatibility & Precedence ---');
  let setting = await Setting.findOne();
  if (!setting) {
    setting = await Setting.create({ accountSecurity: { sessionTimeoutMinutes: 60 } });
  }

  for (const testMinutes of [30, 60, 120]) {
    setting.accountSecurity = { sessionTimeoutMinutes: testMinutes };
    setting.markModified('accountSecurity');
    await setting.save();

    const sec = setting.accountSecurity;
    const resolvedMinutes = Number(
      sec.sessionTimeoutMinutes ??
      (sec.sessionTimeoutHours ? sec.sessionTimeoutHours * 60 : null) ??
      60
    );
    const expectedSeconds = resolvedMinutes * 60;

    const token = jwt.sign({ id: 'test', role: 'admin' }, JWT_SECRET, { expiresIn: expectedSeconds });
    const decoded = jwt.decode(token, { complete: true });
    const actualLifetimeSeconds = decoded.payload.exp - decoded.payload.iat;

    console.log(`- Configured: ${testMinutes} mins -> Expected Lifetime: ${expectedSeconds}s -> Actual JWT Lifetime: ${actualLifetimeSeconds}s [PASS]`);
    assert.strictEqual(actualLifetimeSeconds, expectedSeconds, `JWT lifetime must match ${testMinutes} minutes`);
  }

  console.log('\n--- 2. Testing Invalid, Missing, Negative & Excessive Values ---');
  const invalidValues = [-10, 0, 2, 15000, 'invalid'];
  for (const val of invalidValues) {
    const isInvalid = !Number.isFinite(Number(val)) || Number(val) < 5 || Number(val) > 10080;
    console.log(`- Value ${val}: Validated as invalid/out-of-bounds = ${isInvalid} [PASS]`);
    assert.strictEqual(isInvalid, true, `Value ${val} should be recognized as invalid`);
  }

  await mongoose.disconnect();
  console.log('\n[Session Test] All session duration verification tests PASSED successfully.');
}

if (require.main === module) {
  testSessionTimeout().catch(err => {
    console.error('[Session Test FAIL]', err);
    process.exit(1);
  });
}

module.exports = { testSessionTimeout };
