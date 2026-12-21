/**
 * Checkpoint 02 Live Cloudinary & Dynamic Capacity Verification Script
 * Performs live Cloudinary upload with provided credentials and tests two working schedules.
 */

const path = require('path');
process.env.NODE_ENV = 'test';
require('dotenv').config({ path: path.join(__dirname, '../.env') });
const assert = require('assert');
const mongoose = require('mongoose');
const http = require('http');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const Setting = require('../models/Setting');
const app = require('../src/app');
const { JWT_SECRET } = require('../middleware/auth');
const { cloudinary } = require('../infrastructure/storage/cloudinaryService');

async function runLiveVerification() {
  console.log('[Live Verification] Connecting to MongoDB Atlas...');
  await mongoose.connect(process.env.MONGODB_URI, { useNewUrlParser: true, useUnifiedTopology: true });

  // Configure Cloudinary with provided credentials
  cloudinary.config({
    cloud_name: 'kwqodbni',
    api_key: '925813959833123',
    api_secret: 'GxAj8McXQ2fJ9CQtT3pB5fKQFkc'
  });

  const server = http.createServer(app);
  await new Promise(resolve => server.listen(0, resolve));
  const port = server.address().port;
  const baseURL = `http://127.0.0.1:${port}`;

  const results = {
    liveCloudinaryUpload: { expected: 'Live Secure URL (HTTP 200)', actual: 'PENDING', result: 'FAIL' },
    dynamicCapacitySchedule1: { expected: '40h/wk (5 days @ 8h)', actual: 'PENDING', result: 'FAIL' },
    dynamicCapacitySchedule2: { expected: '30h/wk (5 days @ 6h)', actual: 'PENDING', result: 'FAIL' }
  };

  let originalSettings = null;
  let uploadedPublicId = null;

  try {
    const adminUser = await User.findOne({ role: 'admin' }).lean();
    assert.ok(adminUser, 'Admin account required');
    const adminToken = jwt.sign({ id: adminUser._id, email: adminUser.email, role: 'admin', name: adminUser.name, version: adminUser.tokenVersion || 0 }, JWT_SECRET, { expiresIn: '1h' });

    const existingSetting = await Setting.findOne().lean();
    if (existingSetting) {
      originalSettings = JSON.parse(JSON.stringify(existingSetting));
    }

    // 1. Live Cloudinary Upload Test using a base64 tiny test PNG
    const tinyPngBase64 = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    const uploadResult = await cloudinary.uploader.upload(tinyPngBase64, {
      folder: 'kaizensprint_test_logos',
      public_id: `test_logo_${Date.now()}`
    });

    if (uploadResult && uploadResult.secure_url) {
      uploadedPublicId = uploadResult.public_id;
      results.liveCloudinaryUpload.actual = `Uploaded: ${uploadResult.secure_url}`;
      results.liveCloudinaryUpload.result = 'PASS';

      // Persist to orgProfile logoUrl
      await fetch(`${baseURL}/api/settings/orgProfile`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ orgProfile: { logoUrl: uploadResult.secure_url } })
      });
    }

    // 2. Schedule 1: Monday–Friday, 8 hours/day = 40 hours/week
    const schedule1 = {
      workDays: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'],
      standardHoursPerDay: 8,
      overtimeThresholdHours: 40,
      coreHoursStart: '09:00',
      coreHoursEnd: '17:00'
    };
    const res1 = await fetch(`${baseURL}/api/settings/workingDays`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ workingDays: schedule1 })
    });
    const data1 = await res1.json();
    const cap1 = data1.workingDays.workDays.length * data1.workingDays.standardHoursPerDay;
    if (res1.ok && cap1 === 40) {
      results.dynamicCapacitySchedule1.actual = `${cap1}h/wk (5 days × 8h)`;
      results.dynamicCapacitySchedule1.result = 'PASS';
    }

    // 3. Schedule 2: Monday–Friday, 6 hours/day = 30 hours/week (Dynamic change)
    const schedule2 = {
      workDays: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'],
      standardHoursPerDay: 6,
      overtimeThresholdHours: 35,
      coreHoursStart: '10:00',
      coreHoursEnd: '16:00'
    };
    const res2 = await fetch(`${baseURL}/api/settings/workingDays`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ workingDays: schedule2 })
    });
    const data2 = await res2.json();
    const cap2 = data2.workingDays.workDays.length * data2.workingDays.standardHoursPerDay;
    if (res2.ok && cap2 === 30) {
      results.dynamicCapacitySchedule2.actual = `${cap2}h/wk (5 days × 6h - Dynamic Change Verified)`;
      results.dynamicCapacitySchedule2.result = 'PASS';
    }

  } catch (err) {
    console.error('[Live Verification Error]', err);
  } finally {
    // Clean up temporary uploaded Cloudinary asset
    if (uploadedPublicId) {
      try {
        await cloudinary.uploader.destroy(uploadedPublicId);
        console.log(`[Live Verification] Cleaned up temporary Cloudinary asset: ${uploadedPublicId}`);
      } catch (e) {
        console.error('[Cleanup Error]', e);
      }
    }
    // Restore original settings
    if (originalSettings) {
      await Setting.deleteMany({});
      await Setting.create(originalSettings);
      console.log('[Live Verification] Restored original organization settings.');
    }
    await new Promise(resolve => server.close(resolve));
    await mongoose.disconnect();
  }

  console.log('==================================================');
  console.log('CHECKPOINT 02 LIVE VERIFICATION REPORT');
  console.log('==================================================');
  for (const [key, val] of Object.entries(results)) {
    console.log(`- ${key.padEnd(32)} | Expected: ${val.expected.padEnd(26)} | Actual: ${val.actual.padEnd(40)} | Result: [${val.result}]`);
  }
  console.log('==================================================');

  const allPassed = Object.values(results).every(r => r.result === 'PASS');
  console.log(`OVERALL LIVE VERIFICATION STATUS: ${allPassed ? 'PASS' : 'FAIL'}`);
  if (!allPassed) process.exitCode = 1;
}

if (require.main === module) {
  runLiveVerification().catch(err => {
    console.error('[Test FAIL]', err);
    process.exit(1);
  });
}

module.exports = { runLiveVerification };
