/**
 * MongoDB Extended JSON backup stored at BACKUP_DIR or in a private user directory.
 */

const mongoose = require('mongoose');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { EJSON } = require('bson');
require('dotenv').config({ path: path.join(__dirname, '../.env') });

async function backupDatabase() {
  const mongoUri = process.env.MONGODB_URI;
  console.log(`[Backup] Connecting to MongoDB...`);
  await mongoose.connect(mongoUri, { useNewUrlParser: true, useUnifiedTopology: true });

  const backupRoot = process.env.BACKUP_DIR || path.join(os.homedir(), 'KaizenSprint_Backups');
  const backupDir = path.join(backupRoot, `kaizensprint-${new Date().toISOString().replace(/[:.]/g, '-')}`);
  if (!fs.existsSync(backupDir)) {
    fs.mkdirSync(backupDir, { recursive: true });
  }

  const db = mongoose.connection.db;
  const collections = (await db.listCollections({}, { nameOnly: true }).toArray())
    .map(collection => collection.name)
    .filter(name => !name.startsWith('system.'));
  const failedCollections = [];

  for (const colName of collections) {
    try {
      const col = db.collection(colName);
      const documents = await col.find({}).toArray();
      const filePath = path.join(backupDir, `${colName}.json`);
      fs.writeFileSync(filePath, EJSON.stringify(documents, null, 2, { relaxed: false }), { flag: 'wx' });
      console.log(`[Backup] Securely backed up ${documents.length} documents from collection '${colName}' to ${filePath} (outside Git)`);
    } catch (err) {
      failedCollections.push(colName);
      console.warn(`[Backup] Collection '${colName}' could not be backed up or does not exist:`, err.message);
    }
  }

  fs.writeFileSync(path.join(backupDir, 'backup-manifest.json'), EJSON.stringify({ createdAt: new Date(), collections, failedCollections }, null, 2, { relaxed: false }), { flag: 'wx' });

  await mongoose.disconnect();
  if (failedCollections.length) throw new Error(`Backup incomplete. Failed collections: ${failedCollections.join(', ')}`);
  console.log(`[Backup] Complete database snapshot saved under ${backupDir}.`);
  return backupDir;
}

module.exports = { backupDatabase };

if (require.main === module) {
  backupDatabase().catch(err => {
    console.error(err);
    process.exit(1);
  });
}
