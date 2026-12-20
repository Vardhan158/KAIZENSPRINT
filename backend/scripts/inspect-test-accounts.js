/**
 * Investigation Script: Identifies test accounts in the database.
 * Does NOT delete or modify any records.
 */

const mongoose = require('mongoose');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../.env') });
const User = require('../models/User');

async function inspectTestAccounts() {
  const mongoUri = process.env.MONGODB_URI;
  console.log(`[Investigation] Connecting to MongoDB: ${mongoUri}`);
  await mongoose.connect(mongoUri, { useNewUrlParser: true, useUnifiedTopology: true });

  const allUsers = await User.find({}).lean();
  console.log(`[Investigation] Total users found in database: ${allUsers.length}`);

  const testAccountPatterns = [
    /test\.invalid/,
    /weak-/i,
    /emp1-/i,
    /emp2-/i,
    /other-/i,
    /archive-test-/i,
    /admin-protect-/i,
    /fixture-/i,
    /weak password user/i
  ];

  const testAccounts = allUsers.filter(user => {
    const email = String(user.email || '').toLowerCase();
    const name = String(user.name || '').toLowerCase();
    return testAccountPatterns.some(pattern => pattern.test(email) || pattern.test(name));
  });

  console.log('\n==================================================');
  console.log(`CONFIRMED TEST RECORDS IDENTIFIED (${testAccounts.length} found):`);
  console.log('==================================================');
  testAccounts.forEach((acc, index) => {
    console.log(`${index + 1}. Name: "${acc.name}" | Email: "${acc.email}" | Role: "${acc.role}" | ID: ${acc._id} | Created: ${acc.createdAt || 'N/A'}`);
  });
  console.log('==================================================');

  await mongoose.disconnect();
}

if (require.main === module) {
  inspectTestAccounts().catch(err => {
    console.error('[Investigation Error]', err);
    process.exit(1);
  });
}
