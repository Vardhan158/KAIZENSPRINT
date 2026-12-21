const mongoose = require('mongoose');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../.env') });
const User = require('../models/User');

async function run() {
  await mongoose.connect(process.env.MONGODB_URI);
  const users = await User.find({}).lean();
  users.forEach((u, idx) => {
    const maskedEmail = u.email ? u.email.replace(/^(.{2}).*(@.*)$/, '$1***$2') : 'N/A';
    console.log(`${idx + 1}. Name: "${u.name}" | Email: "${maskedEmail}" | Role: "${u.role}" | Status: "${u.accountStatus || u.status || 'Active'}"`);
  });
  await mongoose.disconnect();
}
run();
