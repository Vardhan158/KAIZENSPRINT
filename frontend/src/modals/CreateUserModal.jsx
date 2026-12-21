import { useState, useEffect } from "react";
import {
  ShieldCheck,
  UserPlus,
  Eye,
  EyeOff,
  X,
  Loader2,
  ImagePlus,
} from "lucide-react";
import toast from "../utils/toast";

const API_BASE = import.meta.env.VITE_API_BASE || "http://localhost:5000/api";
const labelClass =
  "block text-xs font-semibold text-[#475569] uppercase tracking-wide mb-1.5";
const inputClass =
  "w-full rounded-xl border border-slate-300 hover:border-slate-400 bg-white p-3 text-sm text-[#0F172A] focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-slate-900/10 transition-all";

const readPayload = async (response) => {
  const text = await response.text();
  try {
    return text ? JSON.parse(text) : {};
  } catch {
    return {};
  }
};

export default function CreateUserModal({ token, onClose, onCreated }) {
  const [form, setForm] = useState({
    name: "",
    email: "",
    password: "",
    role: "employee",
  });
  const [securitySettings, setSecuritySettings] = useState({
    minPasswordLength: 10,
    requireNumber: true,
    requireSpecialChar: true,
  });
  const [formOptions, setFormOptions] = useState({
    departments: [],
    designations: [],
    reportingManagers: [],
  });
  const [organizationDailyHours, setOrganizationDailyHours] = useState(null);
  const [inviteByEmail, setInviteByEmail] = useState(false);
  const [photo, setPhoto] = useState(null);
  const [photoPreview, setPhotoPreview] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!token) return;
    fetch(`${API_BASE}/settings`, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        const configuredHours = Number(data?.workingDays?.standardHoursPerDay);
        if (Number.isFinite(configuredHours) && configuredHours > 0)
          setOrganizationDailyHours(configuredHours);
        if (data?.accountSecurity) {
          setSecuritySettings({
            minPasswordLength: Number(
              data.accountSecurity.minPasswordLength || 10,
            ),
            requireNumber: data.accountSecurity.requireNumber !== false,
            requireSpecialChar:
              data.accountSecurity.requireSpecialChar !== false,
          });
        }
      })
      .catch(() => {});
    fetch(`${API_BASE}/v1/employees/form-options`, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((options) => {
        if (options) setFormOptions(options);
      })
      .catch(() => {});
  }, [token]);

  const update = (field, value) =>
    setForm((current) => ({ ...current, [field]: value }));

  const pwd = form.password;
  const minLen = securitySettings.minPasswordLength || 10;
  const reqNum = securitySettings.requireNumber;
  const reqSpecial = securitySettings.requireSpecialChar;

  const hasLength = pwd.length >= minLen;
  const hasUpper = /[A-Z]/.test(pwd);
  const hasLower = /[a-z]/.test(pwd);
  const hasNumber = !reqNum || /[0-9]/.test(pwd);
  const hasSpecial = !reqSpecial || /[^A-Za-z0-9]/.test(pwd);
  const isFormValid =
    form.name.trim() &&
    form.email.trim() &&
    (inviteByEmail ||
      (hasLength && hasUpper && hasLower && hasNumber && hasSpecial));

  const validate = () => {
    if (
      !form.name.trim() ||
      !form.email.trim() ||
      (!inviteByEmail && !form.password.trim())
    ) {
      return "Name and email are required. Set a password or send an invitation.";
    }
    if (inviteByEmail) return "";
    if (!hasLength)
      return `Password must be at least ${minLen} characters long.`;
    if (!hasUpper)
      return "Password must contain at least one uppercase letter.";
    if (!hasLower)
      return "Password must contain at least one lowercase letter.";
    if (reqNum && !hasNumber)
      return "Password must contain at least one number.";
    if (reqSpecial && !hasSpecial)
      return "Password must contain at least one special character.";
    return "";
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    const validationError = validate();
    if (validationError) return setError(validationError);
    setSubmitting(true);
    setError("");
    try {
      const requestBody = {
        ...form,
        ...(inviteByEmail ? { password: undefined } : {}),
      };
      const body = photo ? new FormData() : JSON.stringify(requestBody);
      if (photo) {
        Object.entries(requestBody).forEach(([key, value]) => {
          if (value !== undefined) body.append(key, value);
        });
        body.append("profilePhoto", photo);
      }
      const response = await fetch(`${API_BASE}/v1/employees`, {
        method: "POST",
        headers: {
          ...(photo ? {} : { "Content-Type": "application/json" }),
          Authorization: `Bearer ${token}`,
        },
        body,
      });
      const payload = await readPayload(response);
      if (!response.ok)
        throw new Error(payload.error || "Unable to create employee.");
      toast.success(
        `Employee "${form.name.trim()}" created successfully.`,
        "Account created and persisted.",
      );
      await onCreated();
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
      <div className="relative max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white p-8 shadow-2xl">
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
            <UserPlus className="h-5 w-5" />
          </span>
          <div>
            <h3 className="text-xl font-bold text-[#0F172A]">Add Employee</h3>
            <p className="text-xs text-[#475569]">
              Set role, username, email, and password for immediate sign-in
              access.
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

        <form onSubmit={handleSubmit} className="space-y-4">
          <label className="block">
            <span className={labelClass}>Role *</span>
            <select
              value={form.role}
              onChange={(e) => update("role", e.target.value)}
              className={inputClass}
            >
              <option value="employee">Employee</option>
              <option value="admin">Admin</option>
            </select>
          </label>

          <label className="block">
            <span className={labelClass}>Username (Full Name) *</span>
            <input
              required
              autoComplete="off"
              value={form.name}
              onChange={(e) => update("name", e.target.value)}
              className={inputClass}
              placeholder="e.g. Sarah Connor"
            />
          </label>

          <label className="block">
            <span className={labelClass}>Email Address *</span>
            <input
              required
              type="email"
              autoComplete="new-email"
              value={form.email}
              onChange={(e) => update("email", e.target.value)}
              className={inputClass}
              placeholder="sarah@kaizensprint.io"
            />
          </label>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="block">
              <span className={labelClass}>Department</span>
              <select
                value={form.department || ""}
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
              <span className={labelClass}>Designation</span>
              <input
                list="employee-designations"
                value={form.designation || ""}
                onChange={(e) => update("designation", e.target.value)}
                className={inputClass}
              />
              <datalist id="employee-designations">
                {formOptions.designations.map((designation, index) => (
                  <option
                    key={designation._id || designation.name || index}
                    value={designation.name || designation}
                  />
                ))}
              </datalist>
            </label>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="block">
              <span className={labelClass}>Joining Date</span>
              <input
                type="date"
                value={form.joiningDate || ""}
                onChange={(e) => update("joiningDate", e.target.value)}
                className={inputClass}
              />
            </label>
            <label className="block">
              <span className={labelClass}>Reporting Manager</span>
              <select
                value={form.reportingManager || ""}
                onChange={(e) => update("reportingManager", e.target.value)}
                className={inputClass}
              >
                <option value="">No reporting manager</option>
                {formOptions.reportingManagers.map((manager) => (
                  <option key={manager._id} value={manager._id}>
                    {manager.name} · {manager.designation || manager.role}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label className="block">
            <span className={labelClass}>Skills (comma separated)</span>
            <input
              value={form.skills || ""}
              onChange={(e) => update("skills", e.target.value)}
              className={inputClass}
              placeholder="React, TypeScript, UX"
            />
          </label>
          <label className="block">
            <span className={labelClass}>Working Hours Per Day</span>
            <input
              type="number"
              min="1"
              max="24"
              value={form.workingHoursPerDay ?? ""}
              placeholder={
                organizationDailyHours
                  ? `Organization default: ${organizationDailyHours}`
                  : "Use organization default"
              }
              onChange={(e) => update("workingHoursPerDay", e.target.value)}
              className={inputClass}
            />
          </label>
          <label className="block">
            <span className={labelClass}>Profile Photo</span>
            <span className="flex items-center gap-3 rounded-xl border border-slate-200 p-3">
              {photoPreview ? (
                <img
                  src={photoPreview}
                  alt="Profile preview"
                  className="h-12 w-12 rounded-xl object-cover"
                />
              ) : (
                <ImagePlus className="h-6 w-6 text-slate-400" />
              )}
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (!file) return;
                  if (
                    file.size > 5 * 1024 * 1024 ||
                    !["image/jpeg", "image/png", "image/webp"].includes(
                      file.type,
                    )
                  ) {
                    setError("Choose a JPEG, PNG or WebP image up to 5 MB.");
                    return;
                  }
                  setPhoto(file);
                  setPhotoPreview(URL.createObjectURL(file));
                }}
              />
            </span>
          </label>
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input
              type="checkbox"
              checked={inviteByEmail}
              onChange={(e) => setInviteByEmail(e.target.checked)}
            />{" "}
            Send invitation email to set up login
          </label>

          {!inviteByEmail && (
            <label className="block relative">
              <span className={labelClass}>Password *</span>
              <div className="relative">
                <input
                  required
                  type={showPassword ? "text" : "password"}
                  autoComplete="new-password"
                  value={form.password}
                  onChange={(e) => update("password", e.target.value)}
                  className={inputClass}
                  placeholder="••••••••"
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

              {/* Live Password Requirement Indicators (Dynamic from settings) */}
              <div className="mt-2 grid grid-cols-2 gap-1.5 text-[11px] font-medium">
                <span
                  className={`flex items-center gap-1.5 ${hasLength ? "text-emerald-600 font-semibold" : "text-slate-400"}`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${hasLength ? "bg-emerald-500" : "bg-slate-300"}`}
                  />
                  At least {minLen} characters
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
                {reqNum && (
                  <span
                    className={`flex items-center gap-1.5 ${hasNumber ? "text-emerald-600 font-semibold" : "text-slate-400"}`}
                  >
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${hasNumber ? "bg-emerald-500" : "bg-slate-300"}`}
                    />
                    One number
                  </span>
                )}
                {reqSpecial && (
                  <span
                    className={`flex items-center gap-1.5 ${hasSpecial ? "text-emerald-600 font-semibold" : "text-slate-400"}`}
                  >
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${hasSpecial ? "bg-emerald-500" : "bg-slate-300"}`}
                    />
                    One special character
                  </span>
                )}
              </div>
            </label>
          )}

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
              disabled={!isFormValid || submitting}
              className="flex items-center gap-2 rounded-xl bg-[#2563EB] px-6 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer transition-all"
            >
              {submitting ? (
                <Loader2 className="h-4 w-4 animate-spin shrink-0" />
              ) : (
                <ShieldCheck className="h-4 w-4 shrink-0" />
              )}
              <span>
                {submitting ? "Creating Employee…" : "Create Employee Account"}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
