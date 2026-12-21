/**
 * Diagnostic script to inspect getIndexes() and $indexStats for all collections.
 */
const path = require('path');
process.env.NODE_ENV = 'test';
require('dotenv').config({ path: path.join(__dirname, '../.env') });
const mongoose = require('mongoose');

async function inspectIndexStats() {
  await mongoose.connect(process.env.MONGODB_URI, { useNewUrlParser: true, useUnifiedTopology: true });
  const db = mongoose.connection.db;
  const collections = await db.listCollections().toArray();

  for (const colInfo of collections) {
    const name = colInfo.name;
    const col = db.collection(name);
    const indexes = await col.indexes();
    const statsCursor = await col.aggregate([{ $indexStats: {} }]);
    const stats = await statsCursor.toArray();
    const statsMap = {};
    stats.forEach(s => { statsMap[s.name] = s.accesses?.ops || 0; });

    console.log(`\n=== Collection: ${name} ===`);
    indexes.forEach(idx => {
      const usage = statsMap[idx.name] || 0;
      console.log(`  - Index: ${idx.name} | Fields: ${JSON.stringify(idx.key)} | Unique: ${!!idx.unique} | Usage Count: ${usage}`);
    });
  }

  await mongoose.disconnect();
}

inspectIndexStats().catch(err => {
  console.error('Index stats inspection error:', err);
  process.exit(1);
});
