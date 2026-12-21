/**
 * Database Data Cleanup Script
 * Clears tasks, bugs, sprints, projects, time logs, and audit logs.
 * Preserves admin user account for system access.
 */

const mongoose = require('mongoose');
const path = require('path');
const { backupDatabase } = require('./backup-db');
require('dotenv').config({ path: path.join(__dirname, '../.env') });

async function clearAllData() {
  const mongoUri = process.env.MONGODB_URI || "mongodb://127.0.0.1:27017/kaizen_sprint";
  console.log(`[ClearData] Connecting to MongoDB...`);
  await mongoose.connect(mongoUri, { useNewUrlParser: true, useUnifiedTopology: true });

  console.log(`[ClearData] Creating pre-clearing safety backup snapshot...`);
  const backupDir = await backupDatabase();
  console.log(`[ClearData] Pre-clearing backup stored under: ${backupDir}`);

  const db = mongoose.connection.db;

  const collectionsToClear = [
    'tasks',
    'bugs',
    'sprints',
    'projects',
    'issues',
    'standups',
    'notifications',
    'emailnotifications',
    'auditlogs',
    'progress_logs',
    'leaves',
    'refresh_tokens',
    'account_tokens'
  ];

  const clearResults = {};

  for (const colName of collectionsToClear) {
    if (await db.listCollections({ name: colName }).hasNext()) {
      const res = await db.collection(colName).deleteMany({});
      clearResults[colName] = res.deletedCount;
      console.log(`[ClearData] Collection '${colName}': Deleted ${res.deletedCount} documents.`);
    } else {
      clearResults[colName] = 0;
    }
  }

  // Preserve admin users in `users` collection, remove non-admin test employees if needed
  const adminUsers = await db.collection('users').find({ role: { $in: ['admin', 'ADMIN'] } }).toArray();
  const nonAdminCount = await db.collection('users').countDocuments({ role: { $nin: ['admin', 'ADMIN'] } });

  // Delete non-admin employees from users collection
  const userDelRes = await db.collection('users').deleteMany({ role: { $nin: ['admin', 'ADMIN'] } });
  clearResults['users_non_admin'] = userDelRes.deletedCount;
  console.log(`[ClearData] Collection 'users': Deleted ${userDelRes.deletedCount} non-admin accounts. Preserved ${adminUsers.length} admin account(s).`);

  console.log('\n--- Data Cleanup Summary ---');
  console.log(JSON.stringify({
    database: mongoose.connection.name,
    backupDir,
    deletedCounts: clearResults,
    preservedAdmins: adminUsers.map(u => ({ id: u._id, name: u.name, email: u.email, role: u.role }))
  }, null, 2));

  await mongoose.disconnect();
  console.log(`\n[ClearData] Data cleanup completed successfully.`);
}

if (require.main === module) {
  clearAllData().catch(err => {
    console.error("[ClearData Error]", err);
    process.exit(1);
  });
}

module.exports = { clearAllData };
