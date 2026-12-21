const { isPendingInvitation } = require("../utils/accountStatus");
const mongoose = require("mongoose");

const userSchema = new mongoose.Schema(
  {
    employeeId: { type: String, unique: true, sparse: true },
    name: { type: String, default: "User" },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    password: { type: String, default: "" },
    passwordHash: { type: String, default: "" },
    role: {
      type: String,
      enum: ["admin", "employee", "ADMIN", "EMPLOYEE"],
      default: "employee",
    },
    mobileNumber: { type: String, default: "" },
    designation: { type: String, default: "" },
    department: { type: String, default: "" },
    reportingManager: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    skills: { type: [{ type: String, trim: true }], default: [] },
    joiningDate: {
      type: String,
      default: () => new Date().toISOString().split("T")[0],
    },
    workingHoursPerDay: { type: Number, default: null },
    workloadCapacity: { type: Number, default: null },
    availabilityPercentage: { type: Number, min: 0, max: 100, default: 100 },
    avatar: { type: String, default: "" },
    accountStatus: { type: String, default: "Active" },
    status: { type: String, default: "ACTIVE" },
    deletedAt: { type: Date, default: null },
    googleId: { type: String, select: false },
    emailVerified: { type: Boolean, default: true },
    tokenVersion: { type: Number, default: 0 },
    activationTokenHash: { type: String, default: null, select: false },
    activationTokenExpiresAt: { type: Date, default: null, select: false },
    invitationSentAt: { type: Date, default: null },
    lastLoginAt: { type: Date, default: Date.now },
  },
  { timestamps: true },
);

userSchema.pre("save", function (next) {
  if (this.password && !this.passwordHash) {
    this.passwordHash = this.password;
  }
  if (this.passwordHash && !this.password) {
    this.password = this.passwordHash;
  }
  if (this.role) {
    this.role = this.role.toLowerCase();
  }
  if (
    String(this.accountStatus || this.status || "").toLowerCase() ===
      "archived" ||
    String(this.status || "").toLowerCase() === "archived"
  ) {
    this.accountStatus = "Archived";
    this.status = "ARCHIVED";
    next();
    return;
  }
  if (isPendingInvitation(this)) {
    this.accountStatus = "Pending Invitation";
    this.status = "PENDING_INVITATION";
    this.emailVerified = false;
    return next();
  }
  const statusStr = String(
    this.accountStatus || this.status || "Active",
  ).toLowerCase();
  if (statusStr.includes("inactive")) {
    this.accountStatus = "Inactive";
    this.status = "INACTIVE";
  } else {
    this.accountStatus = "Active";
    this.status = "ACTIVE";
  }
  next();
});

userSchema.plugin(require("../middleware/organizationScope").organizationScope);

module.exports =
  mongoose.models.User || mongoose.model("User", userSchema, "users");
