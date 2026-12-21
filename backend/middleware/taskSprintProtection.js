const mongoose = require("mongoose");
const Task = require("../models/Task");
const Sprint = require("../models/Sprint");

const LOCK_MESSAGE = "Task locked because its sprint is completed.";

async function sprintIsCompleted(sprintId) {
  if (!sprintId || !mongoose.Types.ObjectId.isValid(sprintId)) return false;
  const sprint = await Sprint.findById(sprintId).select("status").lean();
  return String(sprint?.status || "").toLowerCase() === "completed";
}

const requireMutableTask = async (req, res, next) => {
  try {
    const task = await Task.findById(req.params.id).select("sprintId").lean();
    if (task?.sprintId && (await sprintIsCompleted(task.sprintId))) {
      return res.status(409).json({ error: LOCK_MESSAGE });
    }
    next();
  } catch (error) {
    next(error);
  }
};

const requireMutableTaskFromBody = (field) => async (req, res, next) => {
  try {
    const taskId = req.body?.[field];
    if (!taskId || !mongoose.Types.ObjectId.isValid(taskId)) return next();
    const task = await Task.findById(taskId).select("sprintId").lean();
    if (task?.sprintId && (await sprintIsCompleted(task.sprintId))) {
      return res.status(409).json({ error: LOCK_MESSAGE });
    }
    next();
  } catch (error) {
    next(error);
  }
};

const requireOpenSprintForTask = async (req, res, next) => {
  try {
    if (req.body?.sprintId && (await sprintIsCompleted(req.body.sprintId))) {
      return res
        .status(409)
        .json({ error: "Tasks cannot be assigned to a completed sprint." });
    }
    next();
  } catch (error) {
    next(error);
  }
};

const requireOpenSprint = async (req, res, next) => {
  try {
    if (await sprintIsCompleted(req.params.id)) {
      return res
        .status(409)
        .json({ error: "A completed sprint cannot be modified." });
    }
    next();
  } catch (error) {
    next(error);
  }
};

module.exports = {
  LOCK_MESSAGE,
  requireMutableTask,
  requireMutableTaskFromBody,
  requireOpenSprintForTask,
  requireOpenSprint,
};
