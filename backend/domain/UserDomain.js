class UserDomain {
  static calculateWorkloadCapacity(workingHoursPerDay) {
    const hours = Number(workingHoursPerDay);
    return Number.isFinite(hours) && hours > 0 ? hours * 5 : null;
  }

  static isAdmin(role) {
    return role === "admin";
  }
}

module.exports = UserDomain;
