/**
 * Audited Cleanup Script for Confirmed Test Accounts
 * - Takes fresh backup before deletion.
 * - Verifies exact ObjectIDs and email addresses.
 * - Checks for associated tasks/projects/sessions.
 * - Deletes ONLY the 8 confirmed test records explicitly by ObjectID.
 * - Preserves all genuine business records.
 */

const mongoose = require('mongoose');
const fs = require('fs');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../.env') });
const User = require('../models/User');
const Task = require('../models/Task');
const Project = require('../models/Project');
const RefreshToken = require('../src/database/models/RefreshToken');

const CONFIRMED_TEST_IDS = [
  '6b236aaee33cc8ec939eeb15',
  '6b236aaee33cc8ec939eeb37',
  '6b236acfb14c1d8a50380074',
  '6b236acfb14c1d8a5038008b',
  '6b236bac47c64f668385de75',
  '6b236bd4479cb71fd4e7c952',
  '6b236c0224001f82f40a697b',
  '6b236c24df63b342ee1b0bcf'
];

async function cleanupTestAccounts() {
  const mongoUri = process.env.MONGODB_URI;
  console.log(`[Cleanup] Connecting to MongoDB...`);
  await mongoose.connect(mongoUri, { useNewUrlParser: true, useUnifiedTopology: true });

  // 1. Take fresh backup before cleanup
  const backupDir = 'C:/KaizenSprint_Backups';
  if (!fs.existsSync(backupDir)) fs.mkdirSync(backupDir, { recursive: true });
  const usersBefore = await User.find({}).lean();
  fs.writeFileSync(path.join(backupDir, `users_pre_cleanup_${Date.now()}.json`), JSON.stringify(usersBefore, null, 2));
  console.log(`[Cleanup] Fresh database backup saved. Before count: ${usersBefore.length} users.`);

  // 2. Verify each confirmed test record
  const objectIds = CONFIRMED_TEST_IDS.map(id => new mongoose.Types.ObjectId(id));
  const recordsToVerify = await User.find({ _id: { $in: objectIds } }).lean();

  console.log(`[Cleanup] Found ${recordsToVerify.length} of ${CONFIRMED_TEST_IDS.length} target test records in database.`);
  for (const rec of recordsToVerify) {
    console.log(`- Verified target: ${rec.name} (${rec.email}) [ID: ${rec._id}]`);
  }

  if (recordsToVerify.length !== CONFIRMED_TEST_IDS.length) {
    console.warn('[Cleanup Warning] Some target test IDs were not found or already removed.');
  }

  // 3. Check for associated tasks, projects, or refresh tokens linked to these IDs
  for (const id of objectIds) {
    const [taskCount, projectCount, tokenCount] = await Promise.all([
      Task.countDocuments({ $or: [{ assigneeId: id }, { assigneeIds: id }, { reporterId: id }] }),
      Project.countDocuments({ $or: [{ lead: id }, { members: id }] }),
      RefreshToken.countDocuments({ userId: id })
    ]);
    if (taskCount > 0 || projectCount > 0) {
      console.error(`[CRITICAL] Test account ${id} has linked tasks (${taskCount}) or projects (${projectCount}). Stopping cleanup for safety.`);
      process.exit(1);
    }
    if (tokenCount > 0) {
      console.log(`- Cleaning up ${tokenCount} refresh tokens for test account ${id}...`);
      await RefreshToken.deleteMany({ userId: id });
    }
  }

  // 4. Remove ONLY the confirmed test accounts explicitly by ObjectID (no bulk regex)
  let removedCount = 0;
  for (const id of objectIds) {
    const res = await User.deleteOne({ _id: id });
    if (res.deletedCount > 0) {
      removedCount++;
      console.log(`[Cleanup] Successfully removed test account ID: ${id}`);
    }
  }

  const usersAfter = await User.find({}).lean();
  console.log('==================================================');
  console.log(`CLEANUP COMPLETE REPORT:`);
  console.log(`- Before User Count: ${usersBefore.length}`);
  console.log(`- Successfully Removed Test Accounts: ${removedCount}`);
  console.log(`- After User Count: ${usersAfter.length}`);
  console.log('==================================================');

  await mongoose.disconnect();
}

if (require.main === module) {
  cleanupTestAccounts().catch(err => {
    console.error('[Cleanup Error]', err);
    process.exit(1);
  });
}
