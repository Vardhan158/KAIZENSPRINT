const path = require('path');
process.env.NODE_ENV = 'test';
require('dotenv').config({ path: path.join(__dirname, '../.env') });
const mongoose = require('mongoose');
const User = require('../models/User');
const EmployeeService = require('../services/EmployeeService');

async function test() {
  await mongoose.connect(process.env.MONGODB_URI, { useNewUrlParser: true, useUnifiedTopology: true });
  const admin = await User.findOne({ role: 'admin' }).lean();
  try {
    const res = await EmployeeService.createUser({
      name: 'Test Employee',
      email: 'testemployee' + Date.now() + '@example.com',
      password: 'Password123!',
      role: 'employee',
      department: 'Engineering',
      designation: 'Developer'
    }, admin, null);
    console.log('Success created:', res._id);
  } catch (err) {
    console.error('Failed to create user:', err);
  } finally {
    await mongoose.disconnect();
  }
}
test();
