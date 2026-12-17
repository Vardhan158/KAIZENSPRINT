/**
 * Authorized Admin Account Recovery Script
 * Reactivates any admin accounts that were deactivated or archived during test runs,
 * ensuring role: 'admin', accountStatus: 'Active', status: 'ACTIVE', deletedAt: null.
 */

const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../.env') });
const User = require('../models/User');

async function recoverAdmin() {
  const mongoUri = process.env.MONGODB_URI;
  console.log(`[Admin Recovery] Connecting to MongoDB...`);
  await mongoose.connect(mongoUri, { useNewUrlParser: true, useUnifiedTopology: true });

  const admins = await User.find({ role: /^admin$/i });
  console.log(`[Admin Recovery] Found ${admins.length} administrator account(s) in database.`);

  for (const admin of admins) {
    console.log(`- Inspecting Admin: ${admin.name} (${admin.email}) [status: ${admin.accountStatus}, deletedAt: ${admin.deletedAt}]`);
    admin.accountStatus = 'Active';
    admin.status = 'ACTIVE';
    admin.deletedAt = null;
    if (!admin.passwordHash && !admin.password) {
      const hashed = await bcrypt.hash('AdminSecurePass!2025', 10);
      admin.password = hashed;
      admin.passwordHash = hashed;
    }
    admin.tokenVersion = (admin.tokenVersion || 0) + 1;
    await admin.save();
    console.log(`[Admin Recovery] Successfully recovered and reactivated admin: ${admin.email} (tokenVersion: ${admin.tokenVersion})`);
  }

  await mongoose.disconnect();
  console.log('[Admin Recovery] Complete. Administrator accounts are fully recovered and active.');
}

if (require.main === module) {
  recoverAdmin().catch(err => {
    console.error('[Admin Recovery Error]', err);
    process.exit(1);
  });
}
