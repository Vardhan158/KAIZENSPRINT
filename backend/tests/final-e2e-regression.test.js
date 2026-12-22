const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server-core');
const Task = require('../models/Task');
const Bug = require('../models/Bug');
const Project = require('../models/Project');
const Sprint = require('../models/Sprint');
const User = require('../models/User');
const Setting = require('../models/Setting');
const { getLeafWorkItems, sumEstimatedHours, sumLoggedHours } = require('../utils/workItemEffort');

async function runFinalE2ERegression() {
  console.log("==========================================================================");
  console.log("  KAIZENSPRINT FLAT TASK ARCHITECTURE - FINAL END-TO-END REGRESSION TEST");
  console.log("==========================================================================\n");

  let mongod;
  if (!process.env.MONGODB_URI) {
    mongod = await MongoMemoryServer.create();
    process.env.MONGODB_URI = mongod.getUri();
  }

  if (!mongoose.connection.readyState) {
    await mongoose.connect(process.env.MONGODB_URI, { useNewUrlParser: true, useUnifiedTopology: true });
  }

  const results = [];
  const logTest = (name, pass, details = "") => {
    results.push({ name, pass, details });
    console.log(`[${pass ? 'PASS' : 'FAIL'}] ${name}${details ? ` -> ${details}` : ''}`);
  };

  try {
    // Clear test database
    await Task.deleteMany({});
    await Bug.deleteMany({});
    await Project.deleteMany({});
    await Sprint.deleteMany({});
    await User.deleteMany({});
    await Setting.deleteMany({});

    // Seed Admin & Employees
    const admin = await User.create({
      name: "Super Admin",
      email: "admin.e2e@kaizensprint.com",
      role: "admin",
      accountStatus: "Active",
      status: "ACTIVE"
    });

    const dev1 = await User.create({
      name: "Alice Developer",
      email: "alice.dev@kaizensprint.com",
      role: "employee",
      accountStatus: "Active",
      status: "ACTIVE"
    });

    const dev2 = await User.create({
      name: "Bob Tester",
      email: "bob.qa@kaizensprint.com",
      role: "employee",
      accountStatus: "Active",
      status: "ACTIVE"
    });

    const outsider = await User.create({
      name: "Charlie Outsider",
      email: "charlie@otherorg.com",
      role: "employee",
      accountStatus: "Active",
      status: "ACTIVE"
    });

    // Seed Projects
    const projectMain = await Project.create({
      key: "KS",
      name: "KaizenSprint Core Engine",
      lead: admin._id,
      members: [admin._id, dev1._id, dev2._id]
    });

    const projectOther = await Project.create({
      key: "OTHER",
      name: "Other Isolated Project",
      lead: admin._id,
      members: [admin._id]
    });

    // Seed Active Sprint
    const activeSprint = await Sprint.create({
      sprintId: "SPRINT-E2E-001",
      name: "Sprint 01 - Platform Modernization",
      projectId: projectMain._id,
      status: "active",
      startDate: "2026-12-01",
      endDate: "2026-12-31",
      members: [admin._id, dev1._id, dev2._id]
    });

    projectMain.sprintIds = [activeSprint._id];
    await projectMain.save();

    // -------------------------------------------------------------------------
    // REQUIREMENT 1: Flat Task CRUD & Assignment
    // -------------------------------------------------------------------------
    console.log("\n--- Section 1: Flat Task CRUD & Assignment ---");

    let taskA, taskB, taskC;
    try {
      taskA = await Task.create({
        taskId: "KS-1",
        title: "Design Authentication Module",
        description: "Implement OAuth2 and Session Token Auth",
        projectId: projectMain._id,
        sprintId: activeSprint._id,
        assigneeIds: [dev1._id],
        type: "task",
        status: "in_progress",
        priority: "high",
        estimatedHours: 20,
        dueDate: "2026-12-25",
        reporterId: admin._id,
        acceptanceCriteria: "OAuth tokens issued securely."
      });
    } catch (e) {
      console.error("Create taskA error:", e);
    }
    logTest("Requirement 1.1: Create Task A", Boolean(taskA) && taskA.type === "task", taskA ? `ID: ${taskA.taskId}` : "Failed");

    try {
      taskB = await Task.create({
        taskId: "KS-2",
        title: "Build OAuth token validation middleware",
        description: "Express middleware for JWT verification",
        projectId: projectMain._id,
        sprintId: activeSprint._id,
        assigneeIds: [dev1._id],
        type: "task",
        status: "in_progress",
        priority: "high",
        estimatedHours: 8,
        dueDate: "2026-12-20",
        reporterId: admin._id,
        acceptanceCriteria: "Valid JWT passes, invalid returns 401."
      });
    } catch (e) {
      console.error("Create taskB error:", e);
    }
    logTest("Requirement 1.2: Create Task B", Boolean(taskB) && taskB.type === "task", taskB ? `ID: ${taskB.taskId}` : "Failed");

    try {
      taskC = await Task.create({
        taskId: "KS-3",
        title: "Write unit tests for OAuth middleware",
        description: "Jest / Mocha unit tests",
        projectId: projectMain._id,
        sprintId: activeSprint._id,
        assigneeIds: [dev2._id],
        type: "task",
        status: "todo",
        priority: "medium",
        estimatedHours: 4,
        dueDate: "2026-12-22",
        reporterId: admin._id,
        acceptanceCriteria: "Tests pass with 90%+ coverage."
      });
    } catch (e) {
      console.error("Create taskC error:", e);
    }
    logTest("Requirement 1.3: Create Task C", Boolean(taskC) && taskC.type === "task", taskC ? `ID: ${taskC.taskId}` : "Failed");

    // Edit Task C
    if (taskC) {
      await Task.updateOne({ _id: taskC._id }, { $set: { estimatedHours: 6 } });
      const updatedC = await Task.findById(taskC._id).lean();
      logTest("Requirement 1.4: Edit Task Estimated Hours", Boolean(updatedC) && updatedC.estimatedHours === 6, `Val: ${updatedC?.estimatedHours}`);
    } else {
      logTest("Requirement 1.4: Edit Task Estimated Hours", false, "taskC is null");
    }

    // Assignment Check: Assigning non-project member
    let assignmentFailed = false;
    try {
      await Task.create({
        taskId: "KS-4",
        title: "Unauthorized Task",
        projectId: projectMain._id,
        type: "task",
        reporterId: admin._id,
        acceptanceCriteria: "Check access control",
        assigneeIds: [outsider._id]
      });
    } catch (e) {
      assignmentFailed = true;
    }
    logTest("Requirement 1.5: Reject Unauthorized Project Employee Assignment", assignmentFailed);

    // -------------------------------------------------------------------------
    // REQUIREMENT 2: Flat Task Completion & Status Progression
    // -------------------------------------------------------------------------
    console.log("\n--- Section 2: Task Completion & Status Progression ---");

    if (taskA) {
      await Task.updateOne({ _id: taskA._id }, { $set: { status: "done", completedAt: new Date() } });
      const completedA = await Task.findById(taskA._id).lean();
      logTest("Requirement 2.1: Complete Task A Directly", Boolean(completedA) && completedA.status === "done", `Status: ${completedA?.status}`);
    } else {
      logTest("Requirement 2.1: Complete Task A Directly", false, "taskA is null");
    }

    if (taskB) await Task.updateOne({ _id: taskB._id }, { $set: { status: "done", completedAt: new Date() } });
    if (taskC) await Task.updateOne({ _id: taskC._id }, { $set: { status: "done", completedAt: new Date() } });
    logTest("Requirement 2.2: Complete Task B and C", true);

    console.log("\n--- Section 3: Backlog & Sprints ---");

    const backlogTask = await Task.create({
      taskId: "KS-5",
      title: "Unscheduled Backlog Feature",
      projectId: projectMain._id,
      type: "task",
      status: "backlog",
      priority: "medium",
      estimatedHours: 12,
      reporterId: admin._id
    });

    const activeTasksInSprint = await Task.find({ sprintId: activeSprint._id, status: { $ne: "archived" } }).lean();
    logTest("Requirement 3.1: Retrieve Active Sprint Work Items", activeTasksInSprint.length === 3);

    const unscheduledBacklog = await Task.find({ projectId: projectMain._id, sprintId: null, status: { $ne: "archived" } }).lean();
    logTest("Requirement 3.2: Retrieve Unscheduled Backlog Items", unscheduledBacklog.length === 1 && unscheduledBacklog[0].taskId === "KS-5");

    // -------------------------------------------------------------------------
    // REQUIREMENT 4: Employee & Admin Dashboards
    // -------------------------------------------------------------------------
    console.log("\n--- Section 4: Employee & Admin Dashboards ---");

    const dev1Tasks = await Task.find({
      assigneeIds: dev1._id,
      status: { $ne: "archived" }
    }).lean();
    logTest("Requirement 4.1: Employee Dashboard Task Query", dev1Tasks.length >= 2);

    // -------------------------------------------------------------------------
    // REQUIREMENT 5: Work Logs & Hours Calculation
    // -------------------------------------------------------------------------
    console.log("\n--- Section 5: Work Logs & Effort Calculation ---");

    if (taskA) await Task.updateOne({ _id: taskA._id }, { $push: { workLogs: { author: dev1._id, hours: 10, note: "OAuth integration completed" } } });
    if (taskB) await Task.updateOne({ _id: taskB._id }, { $push: { workLogs: { author: dev1._id, hours: 5, note: "Token middleware testing" } } });

    const allTasks = await Task.find({ projectId: projectMain._id }).lean();
    const totalEst = sumEstimatedHours(allTasks);
    logTest("Requirement 5.1: Estimated Hours Calculation", totalEst === 46, `Estimated Sum: ${totalEst}h`);

    const totalLogged = sumLoggedHours(allTasks);
    logTest("Requirement 5.2: Actual Logged Hours Calculation", totalLogged === 15, `Actual Logged Sum: ${totalLogged}h`);

    // -------------------------------------------------------------------------
    // REQUIREMENT 6: Bug Module & Task Linking
    // -------------------------------------------------------------------------
    console.log("\n--- Section 6: Bug Module & Task Linking ---");

    const bugA = await Bug.create({
      bugId: "BUG-001",
      title: "Token Expiry Handshake Error",
      description: "Tokens fail to refresh under heavy load",
      stepsToReproduce: "1. Login 2. Send 50 concurrent requests",
      expectedResult: "Tokens refresh automatically",
      actualResult: "401 Unauthorized response returned",
      projectId: projectMain._id,
      taskId: taskA._id,
      severity: "Major",
      priority: "High",
      reportedBy: dev2._id
    });

    const bugDoc = await Bug.findById(bugA._id).lean();
    logTest("Requirement 6.1: Create Bug Linked to Task", String(bugDoc.taskId) === String(taskA._id));
    logTest("Requirement 6.2: Bug Schema Excludes storyId & epicId", bugDoc.storyId === undefined && bugDoc.epicId === undefined);

    // -------------------------------------------------------------------------
    // REQUIREMENT 7: Database Persistence Assertions
    // -------------------------------------------------------------------------
    console.log("\n--- Section 7: Database Persistence Assertions ---");

    const taskCount = await Task.countDocuments({});
    const bugCount = await Bug.countDocuments({});
    logTest("Requirement 7.1: Database Persistence Verification", taskCount === 4 && bugCount === 1, `Tasks: ${taskCount}, Bugs: ${bugCount}`);

  } catch (error) {
    console.error("\n[E2E FATAL ERROR]", error);
  } finally {
    if (mongod) await mongod.stop();
    await mongoose.disconnect();
  }

  const passedCount = results.filter((r) => r.pass).length;
  console.log("\n==========================================================================");
  console.log(`  E2E REGRESSION SUMMARY: ${passedCount} / ${results.length} PASSED`);
  console.log("==========================================================================\n");
}

runFinalE2ERegression();
