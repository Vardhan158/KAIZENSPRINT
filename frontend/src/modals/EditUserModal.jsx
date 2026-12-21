import { useEffect, useState } from "react";
import {
  ImagePlus,
  Pencil,
  ShieldCheck,
  Eye,
  EyeOff,
  X,
  Loader2,
} from "lucide-react";
import toast from "../utils/toast";
import ConfirmModal from "./ConfirmModal";

const API_BASE = import.meta.env.VITE_API_BASE || "http://localhost:5000/api";
const labelClass =
  "block text-xs font-semibold text-[#475569] uppercase tracking-wide mb-1.5";
const inputClass =
  "w-full rounded-xl border border-slate-300 hover:border-slate-400 bg-white p-3 text-sm text-[#0F172A] focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-slate-900/10 transition-all";
const mobilePattern = /^\+?[1-9]\d{7,14}$/;

const readPayload = async (response) => {
  const text = await response.text();
  try {
    return text ? JSON.parse(text) : {};
  } catch {
    return {};
  }
};

export default function EditUserModal({
  token,
  currentUser,
  employee,
  onClose,
  onUpdated,
}) {
  const isSelf =
    String(employee?._id || employee?.id) ===
    String(currentUser?.id || currentUser?._id);

  const [form, setForm] = useState({
    name: employee?.name || "",
    email: employee?.email || "",
    password: "",
    mobileNumber: employee?.mobileNumber || "",
    designation: employee?.designation || "Software Engineer",
    department: employee?.department || "",
    joiningDate: employee?.joiningDate || "",
    reportingManager:
      employee?.reportingManager?._id || employee?.reportingManager || "",
    skills: Array.isArray(employee?.skills) ? employee.skills.join(", ") : "",
    workingHoursPerDay: employee?.workingHoursPerDay || "8",
    role:
      String(employee?.role || "employee").toLowerCase() === "admin"
        ? "admin"
        : "employee",
    accountStatus:
      employee?.accountStatus === "Inactive" ? "Inactive" : "Active",
  });
  const [formOptions, setFormOptions] = useState({
    departments: [],
    designations: [],
    reportingManagers: [],
  });

  useEffect(() => {
    if (!token) return;
    fetch(`${API_BASE}/v1/employees/form-options`, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then((response) => (response.ok ? response.json() : null))
      .then((options) => {
        if (options) setFormOptions(options);
      })
      .catch(() => {});
  }, [token]);

  const [showPassword, setShowPassword] = useState(false);
  const [photo, setPhoto] = useState(null);
  const [preview, setPreview] = useState(employee?.avatar || "");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [confirmState, setConfirmState] = useState(null);

  const update = (field, value) =>
    setForm((current) => ({ ...current, [field]: value }));

  const handlePhotoChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      toast.error("Profile photo must be a valid JPEG, PNG or WebP image.");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast.error("Profile photo must be 5 MB or smaller.");
      return;
    }

    setPhoto(file);
    setPreview(URL.createObjectURL(file));
    toast.success("Photo preview updated successfully.");
  };

  const pwd = form.password;
  const hasLength = pwd.length >= 8;
  const hasUpper = /[A-Z]/.test(pwd);
  const hasLower = /[a-z]/.test(pwd);
  const hasNumber = /[0-9]/.test(pwd);
  const hasSpecial = /[^A-Za-z0-9]/.test(pwd);

  const hasChanges =
    form.name !== (employee?.name || "") ||
    form.email !== (employee?.email || "") ||
    Boolean(form.password) ||
    form.mobileNumber !== (employee?.mobileNumber || "") ||
    form.designation !== (employee?.designation || "Software Engineer") ||
    form.department !== (employee?.department || "") ||
    form.joiningDate !== (employee?.joiningDate || "") ||
    form.reportingManager !==
      String(
        employee?.reportingManager?._id || employee?.reportingManager || "",
      ) ||
    form.skills !==
      (Array.isArray(employee?.skills) ? employee.skills.join(", ") : "") ||
    String(form.workingHoursPerDay) !==
      String(employee?.workingHoursPerDay || "8") ||
    form.role !==
      (String(employee?.role || "employee").toLowerCase() === "admin"
        ? "admin"
        : "employee") ||
    form.accountStatus !==
      (employee?.accountStatus === "Inactive" ? "Inactive" : "Active") ||
    Boolean(photo);

  const validate = () => {
    if (!form.name.trim() || !form.email.trim()) {
      return "Complete all required fields (Name, Email).";
    }
    if (form.password) {
      if (!hasLength) return "Password must be at least 8 characters long.";
      if (!hasUpper)
        return "Password must contain at least one uppercase letter.";
      if (!hasLower)
        return "Password must contain at least one lowercase letter.";
      if (!hasNumber) return "Password must contain at least one number.";
      if (!hasSpecial)
        return "Password must contain at least one special character.";
    }
    const mobile = form.mobileNumber.replace(/[\s()-]/g, "");
    if (mobile && !mobilePattern.test(mobile)) {
      return "Enter a valid mobile number with 8 to 15 digits.";
    }
    const hours = Number(form.workingHoursPerDay);
    if (!Number.isFinite(hours) || hours < 1 || hours > 24) {
      return "Working hours must be between 1 and 24.";
    }
    if (photo) {
      if (!["image/jpeg", "image/png", "image/webp"].includes(photo.type)) {
        return "Profile photo replacement must be a JPEG, PNG or WebP image.";
      }
      if (photo.size > 5 * 1024 * 1024) {
        return "Profile photo must be 5 MB or smaller.";
      }
    }
    return "";
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    const validationError = validate();
    if (validationError) return setError(validationError);

    const originalRole = String(employee?.role || "employee").toLowerCase();
    const originalStatus =
      employee?.accountStatus === "Inactive" ? "Inactive" : "Active";

    const roleChanged = form.role !== originalRole;
    const statusChanged = form.accountStatus !== originalStatus;

    if (isSelf && (roleChanged || statusChanged)) {
      setError(
        "You cannot change your own role or deactivate your own account.",
      );
      toast.warning(
        "You cannot change your own role or deactivate your own account.",
      );
      return;
    }

    if (statusChanged && form.accountStatus === "Inactive") {
      setConfirmState({
        title: "Confirm Account Deactivation",
        itemName: employee?.name,
        message: `You are about to set this account status to Inactive. The employee will lose workspace access.`,
        warning: "This action restricts login access immediately.",
        variant: "danger",
        confirmLabel: "Deactivate Account",
      });
      return;
    }

    if (roleChanged) {
      setConfirmState({
        title: "Confirm Role Modification",
        itemName: employee?.name,
        message: `You are changing this user's role from ${originalRole.toUpperCase()} to ${form.role.toUpperCase()}.`,
        warning:
          form.role === "admin"
            ? "Granting Admin role provides full administrative permissions."
            : "Downgrading role will restrict administrative privileges.",
        variant: form.role === "admin" ? "danger" : "primary",
        confirmLabel: "Update Role",
      });
      return;
    }

    await executeSubmit();
  };

  const executeSubmit = async () => {
    setSubmitting(true);
    setError("");
    setConfirmState(null);

    try {
      const body = new FormData();
      Object.entries(form).forEach(([key, value]) => {
        if (key === "password" && !value) return; // Do not send empty password
        if (key === "reportingManager" && (!value || value === "null" || value === "undefined")) return;
        if (key === "skills") {
          const skillsList = typeof value === "string"
            ? value.split(",").map((skill) => skill.trim()).filter(Boolean)
            : Array.isArray(value)
            ? value
            : [];
          body.append("skills", skillsList.join(","));
          return;
        }
        body.append(key, value);
      });
      if (photo) {
        body.append("profilePhoto", photo);
      }

      const response = await fetch(`${API_BASE}/v1/employees/${employee._id}`, {
        method: "PATCH",
        headers: { Authorization: `Bearer ${token}` },
        body,
      });
      const payload = await readPayload(response);
      if (!response.ok)
        throw new Error(payload.error || "Unable to update employee profile.");

      toast.success("Employee profile updated successfully!");
      await onUpdated();
      onClose();
    } catch (requestError) {
      setError(requestError.message);
      toast.error(requestError.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-950/40 p-4 backdrop-blur-[2px]">
      <div className="relative max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-8 shadow-2xl">
        <button
          type="button"
          onClick={onClose}
          className="absolute right-5 top-5 p-2 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
          title="Close modal"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="mb-6 flex items-center gap-3 border-b border-slate-200 pb-4">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#2563EB] text-white">
            <Pencil className="h-5 w-5" />
          </span>
          <div>
            <h3 className="text-xl font-bold text-[#0F172A]">
              Edit Employee ({employee?.employeeId || "EMP"})
            </h3>
            <p className="text-xs text-[#475569]">
              Update profile details, contact info, working hours, and security
              settings.
            </p>
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="mb-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm font-medium text-rose-700"
          >
            {error}
          </div>
        )}

        {isSelf && (
          <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs font-medium text-amber-800">
            You cannot change your own role or deactivate your own account.
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="block">
              <span className={labelClass}>Role *</span>
              <select
                value={form.role}
                disabled={isSelf}
                onChange={(e) => update("role", e.target.value)}
                className={`${inputClass} ${isSelf ? "opacity-60 cursor-not-allowed bg-slate-100" : ""}`}
                title={isSelf ? "You cannot change your own role." : undefined}
              >
                <option value="employee">Employee</option>
                <option value="admin">Admin</option>
              </select>
            </label>

            <label className="block">
              <span className={labelClass}>Account Status *</span>
              <select
                value={form.accountStatus}
                disabled={isSelf}
                onChange={(e) => update("accountStatus", e.target.value)}
                className={`${inputClass} ${isSelf ? "opacity-60 cursor-not-allowed bg-slate-100" : ""}`}
                title={
                  isSelf ? "You cannot deactivate your own account." : undefined
                }
              >
                <option value="Active">Active</option>
                <option value="Inactive">Inactive</option>
              </select>
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="block">
              <span className={labelClass}>Department</span>
              <select
                value={form.department}
                onChange={(e) => update("department", e.target.value)}
                className={inputClass}
              >
                <option value="">Select department</option>
                {formOptions.departments.map((department, index) => (
                  <option
                    key={department._id || department.name || index}
                    value={department.name || department}
                  >
                    {department.name || department}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className={labelClass}>Joining Date</span>
              <input
                type="date"
                value={String(form.joiningDate).slice(0, 10)}
                onChange={(e) => update("joiningDate", e.target.value)}
                className={inputClass}
              />
            </label>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="block">
              <span className={labelClass}>Reporting Manager</span>
              <select
                value={form.reportingManager}
                onChange={(e) => update("reportingManager", e.target.value)}
                className={inputClass}
              >
                <option value="">No reporting manager</option>
                {formOptions.reportingManagers
                  .filter(
                    (manager) => String(manager._id) !== String(employee?._id),
                  )
                  .map((manager) => (
                    <option key={manager._id} value={manager._id}>
                      {manager.name} · {manager.designation || manager.role}
                    </option>
                  ))}
              </select>
            </label>
            <label className="block">
              <span className={labelClass}>Skills (comma separated)</span>
              <input
                value={form.skills}
                onChange={(e) => update("skills", e.target.value)}
                className={inputClass}
                placeholder="React, TypeScript, UX"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="block">
              <span className={labelClass}>Username (Full Name) *</span>
              <input
                required
                value={form.name}
                onChange={(e) => update("name", e.target.value)}
                className={inputClass}
              />
            </label>

            <label className="block">
              <span className={labelClass}>Email Address *</span>
              <input
                required
                type="email"
                value={form.email}
                onChange={(e) => update("email", e.target.value)}
                className={inputClass}
              />
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="block">
              <span className={labelClass}>Mobile Number</span>
              <input
                value={form.mobileNumber}
                onChange={(e) => update("mobileNumber", e.target.value)}
                className={inputClass}
                placeholder="+1 (555) 019-2834"
              />
            </label>

            <label className="block">
              <span className={labelClass}>Designation</span>
              <input
                value={form.designation}
                onChange={(e) => update("designation", e.target.value)}
                className={inputClass}
              />
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="block">
              <span className={labelClass}>Working Hours Per Day (1–24)</span>
              <input
                type="number"
                min="1"
                max="24"
                value={form.workingHoursPerDay}
                onChange={(e) => update("workingHoursPerDay", e.target.value)}
                className={inputClass}
              />
            </label>

            <label className="block relative">
              <span className={labelClass}>New Password (Optional)</span>
              <div className="relative">
                <input
                  type={showPassword ? "text" : "password"}
                  value={form.password}
                  onChange={(e) => update("password", e.target.value)}
                  className={inputClass}
                  placeholder="Leave blank to keep current"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 focus:outline-none p-1 cursor-pointer"
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
            </label>
          </div>

          {form.password && (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
              <span className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                Password Complexity Requirements
              </span>
              <div className="grid grid-cols-2 gap-1.5 text-[11px] font-medium">
                <span
                  className={`flex items-center gap-1.5 ${hasLength ? "text-emerald-600 font-semibold" : "text-slate-400"}`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${hasLength ? "bg-emerald-500" : "bg-slate-300"}`}
                  />
                  At least 8 characters
                </span>
                <span
                  className={`flex items-center gap-1.5 ${hasUpper ? "text-emerald-600 font-semibold" : "text-slate-400"}`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${hasUpper ? "bg-emerald-500" : "bg-slate-300"}`}
                  />
                  One uppercase letter
                </span>
                <span
                  className={`flex items-center gap-1.5 ${hasLower ? "text-emerald-600 font-semibold" : "text-slate-400"}`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${hasLower ? "bg-emerald-500" : "bg-slate-300"}`}
                  />
                  One lowercase letter
                </span>
                <span
                  className={`flex items-center gap-1.5 ${hasNumber ? "text-emerald-600 font-semibold" : "text-slate-400"}`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${hasNumber ? "bg-emerald-500" : "bg-slate-300"}`}
                  />
                  One number
                </span>
                <span
                  className={`flex items-center gap-1.5 ${hasSpecial ? "text-emerald-600 font-semibold" : "text-slate-400"}`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${hasSpecial ? "bg-emerald-500" : "bg-slate-300"}`}
                  />
                  One special character
                </span>
              </div>
            </div>
          )}

          {/* Profile Photo Replacement */}
          <div className="space-y-2 pt-2">
            <span className={labelClass}>Profile Photo</span>
            <div className="flex items-center gap-4">
              <img
                src={
                  preview ||
                  "https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150"
                }
                alt="Avatar preview"
                className="w-14 h-14 rounded-xl object-cover ring-2 ring-blue-500/30 border border-slate-200 shrink-0"
                onError={(e) => {
                  e.target.src =
                    "https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150";
                }}
              />
              <label className="flex-1">
                <div className="flex items-center gap-2 cursor-pointer rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-semibold text-[#475569] hover:bg-slate-50 transition-colors">
                  <ImagePlus className="w-4 h-4 text-[#2563EB]" />
                  <span>Choose new profile photo...</span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={handlePhotoChange}
                    className="sr-only"
                  />
                </div>
              </label>
            </div>
          </div>

          <div className="flex justify-end gap-3 border-t border-slate-200 pt-6 mt-6">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-[#475569] hover:bg-slate-50 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!hasChanges || submitting}
              className="flex items-center gap-2 rounded-xl bg-[#2563EB] px-6 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer transition-all"
            >
              {submitting ? (
                <Loader2 className="h-4 w-4 animate-spin shrink-0" />
              ) : (
                <ShieldCheck className="h-4 w-4 shrink-0" />
              )}
              <span>{submitting ? "Saving Changes…" : "Save Changes"}</span>
            </button>
          </div>
        </form>
      </div>

      {confirmState && (
        <ConfirmModal
          isOpen={Boolean(confirmState)}
          title={confirmState.title}
          itemName={confirmState.itemName}
          message={confirmState.message}
          warning={confirmState.warning}
          confirmLabel={confirmState.confirmLabel || "Confirm"}
          cancelLabel="Cancel"
          confirmVariant={confirmState.variant || "primary"}
          loading={submitting}
          onConfirm={executeSubmit}
          onClose={() => setConfirmState(null)}
        />
      )}
    </div>
  );
}
