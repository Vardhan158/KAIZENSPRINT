/**
 * Database Rollback Script
 * Restores collections from C:/KaizenSprint_Backups JSON files back into MongoDB.
 */

const mongoose = require('mongoose');
const fs = require('fs');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../.env') });

async function rollbackDatabase() {
  const mongoUri = process.env.MONGODB_URI;
  console.log(`[Rollback] Connecting to MongoDB for restoration...`);
  await mongoose.connect(mongoUri, { useNewUrlParser: true, useUnifiedTopology: true });

  const backupDir = 'C:/KaizenSprint_Backups';
  if (!fs.existsSync(backupDir)) {
    console.error(`[Rollback] ERROR: Backup directory ${backupDir} not found.`);
    process.exit(1);
  }

  const db = mongoose.connection.db;
  const files = fs.readdirSync(backupDir).filter(f => f.endsWith('.json'));

  for (const file of files) {
    const colName = path.basename(file, '.json');
    const filePath = path.join(backupDir, file);
    try {
      const rawData = fs.readFileSync(filePath, 'utf8');
      const docs = JSON.parse(rawData);

      const col = db.collection(colName);
      await col.deleteMany({});
      if (docs.length > 0) {
        // Convert string IDs back to ObjectId where appropriate
        const processedDocs = docs.map(doc => {
          if (doc._id && typeof doc._id === 'string' && doc._id.length === 24) {
            try {
              doc._id = new mongoose.Types.ObjectId(doc._id);
            } catch (e) {}
          }
          return doc;
        });
        await col.insertMany(processedDocs);
      }
      console.log(`[Rollback] Restored ${docs.length} documents into collection '${colName}'.`);
    } catch (err) {
      console.error(`[Rollback] Failed to restore collection '${colName}':`, err.message);
    }
  }

  await mongoose.disconnect();
  console.log('[Rollback] Database restoration completed successfully.');
}

if (require.main === module) {
  rollbackDatabase().catch(err => {
    console.error(err);
    process.exit(1);
  });
}
