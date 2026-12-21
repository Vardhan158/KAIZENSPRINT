/**
 * Diagnostic script to inspect MongoDB collections, document counts, and index stats.
 */
const path = require('path');
process.env.NODE_ENV = 'test';
require('dotenv').config({ path: path.join(__dirname, '../.env') });
const mongoose = require('mongoose');

async function inspectDb() {
  await mongoose.connect(process.env.MONGODB_URI, { useNewUrlParser: true, useUnifiedTopology: true });
  const db = mongoose.connection.db;
  const collections = await db.listCollections().toArray();
  console.log(`[DB Inventory] Total collections: ${collections.length}`);

  for (const colInfo of collections) {
    const name = colInfo.name;
    const col = db.collection(name);
    const count = await col.countDocuments();
    const stats = await db.command({ collStats: name }).catch(() => ({ size: 0, totalIndexSize: 0 }));
    const indexes = await col.indexes();
    console.log(`- Collection: ${name} | Docs: ${count} | Storage: ${Math.round((stats.size || 0) / 1024)} KB | Indexes: ${indexes.length}`);
  }

  await mongoose.disconnect();
}

inspectDb().catch(err => {
  console.error('DB inspection error:', err);
  process.exit(1);
});
