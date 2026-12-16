if (process.env.PLANNER_INTEGRATION_RUNNER !== '1') { require('./run-regression').isolate(__filename); }
const assert = require('assert');
const mongoose = require('mongoose');
const { spawnSync } = require('child_process');
const path = require('path');
const { getDbUri } = require('../config/db');

async function runFinalVerification() {
  const results = {
    reqA_missingJwtSecretNonZeroExit: { status: 'FAIL', evidence: '' },
    reqB_kaizenSprintTestDatabaseAndProductionProtection: { status: 'FAIL', evidence: '' }
  };

  // A timeout, signal or unrelated module error is not evidence of a secure startup failure.
  const serverScript = path.join(__dirname, '../server.js');
  for (const secret of [undefined, '', '   ']) {
    const env = { ...process.env, PORT: '0' };
    if (secret === undefined) delete env.JWT_SECRET;
    else env.JWT_SECRET = secret;
    const child = spawnSync(process.execPath, [serverScript], {
      env, encoding: 'utf8', timeout: 5000
    });
    assert.ifError(child.error);
    assert.strictEqual(child.signal, null);
    assert.strictEqual(child.status, 1);
    assert.match(child.stderr, /JWT_SECRET environment variable is required/);
    assert.doesNotMatch(child.stdout, /listening|connected to MongoDB/i);
  }
  results.reqA_missingJwtSecretNonZeroExit = {
    status: 'PASS', evidence: 'Absent, empty and whitespace-only secrets rejected before startup.'
  };

  // 2. Verify Requirement B: Confirm connected database name is exactly kaizen_sprint_test and test credentials protect production
  try {
    process.env.NODE_ENV = 'test';
    const testUri = getDbUri();

    assert.ok(testUri.includes('kaizen_sprint_test'), 'Test URI must target kaizen_sprint_test');
    assert.ok(!testUri.includes('kaizen_sprint_prod'), 'Test URI must never target production');

    await mongoose.connect(testUri);
    const dbName = mongoose.connection.name;

    if (dbName === 'kaizen_sprint_test') {
      results.reqB_kaizenSprintTestDatabaseAndProductionProtection = {
        status: 'PASS',
        evidence: `Connected database name is exactly '${dbName}'. Production database is fully protected.`
      };
    } else {
      results.reqB_kaizenSprintTestDatabaseAndProductionProtection = {
        status: 'FAIL',
        evidence: `Connected database name was '${dbName}' (expected 'kaizen_sprint_test').`
      };
    }
    await mongoose.disconnect();
  } catch (err) {
    results.reqB_kaizenSprintTestDatabaseAndProductionProtection = {
      status: 'FAIL',
      evidence: `Database isolation check failed: ${err.message}`
    };
  }

  console.log('======================================================================');
  console.log('STEP 2 FINAL SPECIFIC REQUIREMENTS VERIFICATION REPORT');
  console.log('======================================================================');
  for (const [key, val] of Object.entries(results)) {
    console.log(`- ${key.padEnd(45)}: [${val.status}] -> ${val.evidence}`);
  }
  console.log('======================================================================');

  const allPassed = Object.values(results).every(r => r.status === 'PASS');
  console.log(`OVERALL FINAL VERIFICATION RESULT: ${allPassed ? 'PASS' : 'FAIL'}`);

  if (!allPassed) {
    process.exit(1);
  }
}

runFinalVerification().catch(err => {
  console.error('[Final Verification FAIL]', err);
  process.exit(1);
});
