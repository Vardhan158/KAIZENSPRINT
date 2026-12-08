const mongoose = require('mongoose');
const Sprint = require('../models/Sprint');
const Task = require('../models/Task');
const Setting = require('../models/Setting');

const toDateOnly = value => {
  if (!value) return null;
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return new Date(Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate()));
  }
  const raw = String(value).trim();
  const iso = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) {
    const [year, month, day] = iso.slice(1).map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));
    return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? date : null;
  }
  const dmy = raw.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (dmy) {
    const [day, month, year] = dmy.slice(1).map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));
    return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? date : null;
  }
  return null;
};

const configuredWorkingDaysInRange = (startValue, endValue, configuredDays) => {
  const start = toDateOnly(startValue);
  const end = toDateOnly(endValue);
  if (!start || !end || end < start) return null;
  const activeDays = new Set(configuredDays);
  const weekdayNames = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
  let count = 0;
  for (let date = start; date <= end; date.setUTCDate(date.getUTCDate() + 1)) {
    if (activeDays.has(weekdayNames[date.getUTCDay()])) count += 1;
  }
  return count;
};

async function getSprintMetrics(sprintId) {
  if (!mongoose.isValidObjectId(sprintId)) return null;
  const sprint = await Sprint.findById(sprintId).select('members startDate endDate');
  if (!sprint) return null;
  const [settings, tasks] = await Promise.all([
    Setting.findOne().lean(),
    Task.find({ sprintId: sprint._id }).select('storyPoints estimatedHours status').lean()
  ]);
  const configuredDays = Array.isArray(settings?.workingDays?.workDays)
    ? [...new Set(settings.workingDays.workDays.map(day => String(day).trim().toLowerCase()).filter(Boolean))]
    : [];
  const hoursPerDay = Number(settings?.workingDays?.standardHoursPerDay);
  const configuredHoursPerDay = Number.isFinite(hoursPerDay) && hoursPerDay > 0 ? hoursPerDay : null;
  const workingDays = configuredWorkingDaysInRange(sprint.startDate, sprint.endDate, configuredDays);
  const configurationWarnings = [];
  if (!settings || configuredDays.length === 0) configurationWarnings.push('Organization working days are not configured. Update Administration Settings to calculate sprint capacity.');
  if (configuredHoursPerDay === null) configurationWarnings.push('Organization working hours are not configured. Update Administration Settings to calculate sprint capacity.');
  if (workingDays === null) configurationWarnings.push('Sprint dates are not valid, so capacity cannot be calculated.');
  const memberCount = new Set((sprint.members || []).map(member => String(member?._id || member))).size;
  const capacityHours = configurationWarnings.length
    ? null
    : memberCount * workingDays * configuredHoursPerDay;
  const allocatedHours = tasks.reduce((total, task) => total + (Number(task.estimatedHours) || 0), 0);
  const plannedStoryPoints = tasks.reduce((total, task) => total + (Number(task.storyPoints) || 0), 0);
  const completedPoints = tasks.filter(task => String(task.status || '').toLowerCase() === 'done')
    .reduce((total, task) => total + (Number(task.storyPoints) || 0), 0);
  const capacityPercentage = capacityHours > 0 ? Math.round((allocatedHours / capacityHours) * 100) : 0;
  const capacityUtilization = capacityHours === null
    ? null
    : capacityHours > 0
      ? Number(((allocatedHours / capacityHours) * 100).toFixed(2))
      : allocatedHours > 0 ? null : 0;
  const completionPercentage = plannedStoryPoints > 0 ? Math.round((completedPoints / plannedStoryPoints) * 100) : 0;

  return {
    sprintId: String(sprint._id),
    memberCount,
    workingDays,
    hoursPerDay: configuredHoursPerDay,
    capacityHours,
    capacityConfigurationWarning: configurationWarnings.join(' '),
    allocatedHours,
    capacityPercentage,
    capacityUtilization,
    isExceeded: capacityHours !== null && allocatedHours > capacityHours,
    plannedStoryPoints,
    taskCount: tasks.length,
    completedPoints,
    completionPercentage
  };
}

module.exports = { getSprintMetrics };

