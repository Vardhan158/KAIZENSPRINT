/**
 * MongoDB Backup Script: Dumps collections to JSON files stored securely outside Git (C:/KaizenSprint_Backups)
 */

const mongoose = require('mongoose');
const fs = require('fs');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../.env') });

async function backupDatabase() {
  const mongoUri = process.env.MONGODB_URI;
  console.log(`[Backup] Connecting to MongoDB...`);
  await mongoose.connect(mongoUri, { useNewUrlParser: true, useUnifiedTopology: true });

  const backupDir = 'C:/KaizenSprint_Backups';
  if (!fs.existsSync(backupDir)) {
    fs.mkdirSync(backupDir, { recursive: true });
  }

  const collections = ['projects', 'sprints', 'tasks', 'users', 'leaves', 'issues', 'notifications', 'settings', 'auditlogs', 'bugs'];
  const db = mongoose.connection.db;

  for (const colName of collections) {
    try {
      const col = db.collection(colName);
      const documents = await col.find({}).toArray();
      const filePath = path.join(backupDir, `${colName}.json`);
      fs.writeFileSync(filePath, JSON.stringify(documents, null, 2));
      console.log(`[Backup] Securely backed up ${documents.length} documents from collection '${colName}' to ${filePath} (outside Git)`);
    } catch (err) {
      console.warn(`[Backup] Collection '${colName}' could not be backed up or does not exist:`, err.message);
    }
  }

  await mongoose.disconnect();
  console.log('[Backup] Complete database backup stored securely outside Git at C:/KaizenSprint_Backups.');
}

if (require.main === module) {
  backupDatabase().catch(err => {
    console.error(err);
    process.exit(1);
  });
}
