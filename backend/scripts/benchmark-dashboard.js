/**
 * Dashboard Performance Benchmark Script
 * Measures 5 consecutive dashboard/refresh data fetching cycles and reports timings.
 */

const mongoose = require('mongoose');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../.env') });

const Project = require('../models/Project');
const Task = require('../models/Task');
const Sprint = require('../models/Sprint');
const User = require('../models/User');
const Bug = require('../models/Bug');
const Progress = require('../models/Progress');
const { getProjectMetrics } = require('../services/projectMetrics');

async function benchmark() {
  const mongoUri = process.env.MONGODB_URI;
  console.log(`[Benchmark] Connecting to MongoDB...`);
  const connStart = Date.now();
  await mongoose.connect(mongoUri, { useNewUrlParser: true, useUnifiedTopology: true });
  console.log(`[Benchmark] Connection established in ${Date.now() - connStart}ms.`);

  const timings = [];
  const runs = 5;

  console.log(`\n[Benchmark] Running ${runs} consecutive refresh simulation cycles...`);

  for (let i = 1; i <= runs; i++) {
    const cycleStart = Date.now();

    // Simulate parallel dashboard data loading (users, projects, sprints, tasks, bugs, progress, project metrics)
    const [users, projects, sprints, tasks, bugs, progress] = await Promise.all([
      User.find({}).lean(),
      Project.find({}).lean(),
      Sprint.find({}).lean(),
      Task.find({}).lean(),
      Bug.find({}).lean(),
      Progress.find({}).lean()
    ]);

    // Compute project metrics (previously had N+1 query bottleneck)
    const projectIds = projects.map(p => p._id);
    await getProjectMetrics(projectIds);

    const duration = Date.now() - cycleStart;
    timings.push(duration);
    console.log(`- Refresh Run ${i}: ${duration}ms`);
  }

  const avg = Math.round(timings.reduce((a, b) => a + b, 0) / timings.length);
  console.log(`\n--- Benchmark Summary ---`);
  console.log(`Timings (ms):`, timings);
  console.log(`Average Refresh Time: ${avg}ms (${(avg / 1000).toFixed(2)}s)`);
  console.log(`Target: < 2000ms (Under 2 seconds) -> ${avg < 2000 ? 'PASSED' : 'NEEDS ATTENTION'}`);

  await mongoose.disconnect();
}

benchmark().catch(err => {
  console.error('Benchmark error:', err);
  process.exit(1);
});
