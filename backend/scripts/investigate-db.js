const mongoose = require('mongoose');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../.env') });

async function investigate() {
  const mongoUri = process.env.MONGODB_URI;
  console.log(`[Investigate] Connecting to MongoDB URI: ${mongoUri}`);

  await mongoose.connect(mongoUri, { useNewUrlParser: true, useUnifiedTopology: true });
  const db = mongoose.connection.db;
  const adminDb = db.admin();

  console.log('\n--- 1. Database & Collections Info ---');
  const dbsList = await adminDb.listDatabases();
  console.log('Databases on cluster:', dbsList.databases.map(d => d.name));

  const collections = await db.listCollections().toArray();
  console.log('Collections in current DB:', collections.map(c => c.name));

  console.log('\n--- 2. Tasks Investigation (Searching for KC-102, KC-103 or any tasks) ---');
  const Task = require('../models/Task');
  const allTasks = await Task.find({}).lean();
  console.log(`Total tasks found in 'tasks' collection: ${allTasks.length}`);
  allTasks.forEach(t => {
    console.log(`- TaskId: ${t.taskId}, Title: ${t.title}, ProjectId: ${t.projectId}, SprintId: ${t.sprintId}`);
  });

  const specificTasks = await Task.find({ taskId: { $in: ['KC-102', 'KC-103'] } }).lean();
  console.log('Search for KC-102 and KC-103 results:', specificTasks);

  console.log('\n--- 3. Projects Investigation (Sprint Associations) ---');
  const Project = require('../models/Project');
  const Sprint = require('../models/Sprint');
  const allProjects = await Project.find({}).lean();
  const allSprints = await Sprint.find({}).lean();

  console.log(`Total Projects: ${allProjects.length}`);
  allProjects.forEach(p => {
    const directSprints = p.sprintIds || [];
    console.log(`- Project: "${p.name}" (${p._id}), sprintIds count: ${directSprints.length}`);
  });

  console.log(`Total Sprints: ${allSprints.length}`);
  allSprints.forEach(s => {
    console.log(`- Sprint: "${s.name}" (${s._id}), projectId ref (legacy): ${s.projectId}`);
  });

  await mongoose.disconnect();
}

investigate().catch(err => {
  console.error('Investigation error:', err);
  process.exit(1);
});
