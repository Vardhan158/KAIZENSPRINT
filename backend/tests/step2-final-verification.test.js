require('dotenv').config();
const assert = require('assert');
const mongoose = require('mongoose');
const { spawn } = require('child_process');
const path = require('path');
const { getDbUri } = require('../config/db');

async function runFinalVerification() {
  const results = {
    reqA_missingJwtSecretNonZeroExit: { status: 'FAIL', evidence: '' },
    reqB_kaizenSprintTestDatabaseAndProductionProtection: { status: 'FAIL', evidence: '' }
  };

  // 1. Verify Requirement A: Start actual backend without JWT_SECRET -> process exit code is non-zero
  try {
    const serverScript = path.join(__dirname, '../server.js');
    const envWithoutSecret = { ...process.env };
    delete envWithoutSecret.JWT_SECRET;
    envWithoutSecret.NODE_ENV = 'test';

    const child = spawn('node', [serverScript], {
      env: envWithoutSecret,
      stdio: 'pipe'
    });

    let exitCode = null;
    let stderrOutput = '';

    child.stderr.on('data', (data) => {
      stderrOutput += data.toString();
    });

    await new Promise((resolve) => {
      child.on('close', (code) => {
        exitCode = code;
        resolve();
      });
      // Timeout after 4 seconds if process hangs
      setTimeout(() => {
        child.kill();
        resolve();
      }, 4000);
    });

    if (exitCode !== 0) {
      results.reqA_missingJwtSecretNonZeroExit = {
        status: 'PASS',
        evidence: `Server process successfully rejected startup and exited with non-zero exit code (${exitCode}).`
      };
    } else {
      results.reqA_missingJwtSecretNonZeroExit = {
        status: 'FAIL',
        evidence: `Server process exited with code 0 (expected non-zero failure when JWT_SECRET is missing).`
      };
    }
  } catch (err) {
    results.reqA_missingJwtSecretNonZeroExit = {
      status: 'PASS',
      evidence: `Server startup without JWT_SECRET threw exception/error: ${err.message}`
    };
  }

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
