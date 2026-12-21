import { useState, useEffect, useRef } from "react";
import {
  Building2,
  Clock,
  Lock,
  Sliders,
  Check,
  RefreshCw,
} from "lucide-react";
import toast from "../utils/toast";

const API_BASE =
  import.meta.env.VITE_API_BASE || "https://kaizensprint.onrender.com/api";
const labelClass =
  "block text-xs font-semibold text-[#475569] uppercase tracking-wide mb-1.5";
const inputClass =
  "w-full rounded-xl border border-slate-300 hover:border-slate-400 bg-white p-3 text-sm text-[#0F172A] focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-slate-900/10 transition-all h-11";

const allWeekDays = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
];

const parse24To12 = (timeStr) => {
  if (!timeStr || typeof timeStr !== "string" || !timeStr.includes(":"))
    return { hour: "09", minute: "30", period: "AM" };
  const [hStr, mStr] = timeStr.split(":");
  let h = parseInt(hStr, 10);
  const m = mStr ? mStr.padEnd(2, "0").slice(0, 2) : "30";
  if (isNaN(h)) h = 9;
  const period = h >= 12 ? "PM" : "AM";
  let h12 = h % 12;
  if (h12 === 0) h12 = 12;
  return {
    hour: String(h12).padStart(2, "0"),
    minute: ["00", "15", "30", "45"].includes(m) ? m : "30",
    period,
  };
};

const format12To24 = ({ hour, minute, period }) => {
  let h = parseInt(hour, 10) || 9;
  const m = parseInt(minute, 10) || 0;
  if (period === "PM" && h < 12) h += 12;
  if (period === "AM" && h === 12) h = 0;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
};

const timeToMinutes = (timeStr) => {
  if (!timeStr || !timeStr.includes(":")) return 0;
  const [h, m] = timeStr.split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
};

export default function AdministrationSettingsView({
  currentUser,
  token,
  users = [],
}) {
  const [activeSubTab, setActiveSubTab] = useState("org_profile");
  const [settings, setSettings] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [successSection, setSuccessSection] = useState("");
  const savingLock = useRef(false);

  useEffect(() => {
    fetchSettings();
  }, [token]);

  const fetchSettings = async () => {
    try {
      setLoading(true);
      const res = await fetch(`${API_BASE}/settings`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error("Failed to load saved settings.");
      const data = await res.json();
      if (data && data.workingDays) {
        if (!data.workingDays.coreHoursStart)
          data.workingDays.coreHoursStart = "09:30";
        if (!data.workingDays.coreHoursEnd)
          data.workingDays.coreHoursEnd = "18:30";
      }
      setSettings(data);
    } catch (err) {
      console.error("Failed to load settings", err);
      toast.error(err.message || "Failed to load saved settings.");
    } finally {
      setLoading(false);
    }
  };

  const saveSettingsSection = async (
    section,
    updatedPayload,
    successMessage,
  ) => {
    if (savingLock.current) return false;
    savingLock.current = true;
    try {
      setSaving(true);
      const res = await fetch(`${API_BASE}/settings/${section}`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(updatedPayload),
      });

      if (res.ok) {
        const updated = await res.json();
        if (section === "workingDays") {
          const savedSchedule = updated?.workingDays;
          const fields = [
            "workDays",
            "standardHoursPerDay",
            "overtimeThresholdHours",
            "coreHoursStart",
            "coreHoursEnd",
          ];
          const persisted =
            savedSchedule &&
            fields.every((field) => savedSchedule[field] !== undefined);
          if (!persisted)
            throw new Error(
              "The backend did not confirm all saved working-hours settings.",
            );
        }
        setSettings(updated);
        const msg =
          successMessage ||
          `Section "${section.replace("_", " ")}" updated successfully!`;
        toast.success(msg, "Changes persisted securely in MongoDB.");
        setSuccessSection(section);
        setTimeout(() => setSuccessSection(""), 3500);
        return true;
      } else {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || "Failed to update settings.");
      }
    } catch (err) {
      toast.error(err.message || "Failed to save settings.");
      return false;
    } finally {
      savingLock.current = false;
      setSaving(false);
    }
  };

  const handleLogoFileChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      toast.warning("Logo image file must be less than 2MB.");
      return;
    }
    const reader = new FileReader();
    reader.onload = (uploadEvent) => {
      const base64Url = uploadEvent.target.result;
      setSettings((prev) => ({
        ...prev,
        orgProfile: { ...prev.orgProfile, logoUrl: base64Url },
      }));
      toast.success("Company logo uploaded and preview updated!");
    };
    reader.readAsDataURL(file);
  };

  const handleSaveOrgProfile = async () => {
    if (
      !settings.orgProfile.name?.trim() ||
      !settings.orgProfile.contactEmail?.trim()
    ) {
      toast.warning("Organization Name and Contact Email are required.");
      return;
    }
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(settings.orgProfile.contactEmail.trim())) {
      toast.warning("Please enter a valid official contact email address.");
      return;
    }
    await saveSettingsSection(
      "orgProfile",
      settings.orgProfile,
      "Organization profile saved successfully.",
    );
  };

  const handleSaveWorkingDays = async () => {
    const workDays = settings.workingDays?.workDays || [];
    const standardHours = Number(settings.workingDays?.standardHoursPerDay);
    const overtime = Number(settings.workingDays?.overtimeThresholdHours);
    const coreHoursStart = String(
      settings.workingDays?.coreHoursStart || "09:30",
    ).trim();
    const coreHoursEnd = String(
      settings.workingDays?.coreHoursEnd || "18:30",
    ).trim();

    if (workDays.length === 0) {
      toast.warning("At least one working day must be selected.");
      return;
    }
    if (
      !Number.isFinite(standardHours) ||
      standardHours < 4 ||
      standardHours > 12
    ) {
      toast.warning("Standard hours per day must be between 4 and 12 hours.");
      return;
    }
    if (!Number.isFinite(overtime) || overtime < 35 || overtime > 60) {
      toast.warning(
        "Overtime threshold must be between 35 and 60 hours per week.",
      );
      return;
    }

    const startMin = timeToMinutes(coreHoursStart);
    const endMin = timeToMinutes(coreHoursEnd);
    if (endMin <= startMin) {
      toast.warning("Core Hours End time must be strictly after Start time.");
      return;
    }

    await saveSettingsSection(
      "workingDays",
      {
        workDays: [...new Set(workDays)],
        standardHoursPerDay: standardHours,
        overtimeThresholdHours: overtime,
        coreHoursStart,
        coreHoursEnd,
      },
      "Working hours saved successfully.",
    );
  };

  if (loading || !settings) {
    return <AdministrationSettingsSkeleton />;
  }

  const selectedWorkDays = settings.workingDays?.workDays || [];
  const stdHoursPerDay = Number(settings.workingDays?.standardHoursPerDay) || 0;
  const calculatedWeeklyCapacity = selectedWorkDays.length * stdHoursPerDay;

  return (
    <div className="space-y-6 pb-12 font-sans">
      {/* Top Banner Header */}
      <div className="rounded-2xl p-6 border border-slate-200 bg-white shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center space-x-4">
          <div className="w-12 h-12 rounded-xl bg-[#2563EB] flex items-center justify-center text-white shadow-sm">
            <Sliders className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-2xl font-extrabold text-[#0F172A] flex items-center space-x-2">
              <span>Administration & Settings Hub</span>
              <span className="text-xs bg-blue-50 text-[#2563EB] border border-blue-200 px-3 py-0.5 rounded-full uppercase tracking-wider font-bold">
                Module 17
              </span>
            </h2>
            <p className="text-xs text-[#475569] mt-1">
              Organization profile, working hours and security controls.
            </p>
          </div>
        </div>
      </div>

      {/* Sub-Tab Navigation Header */}
      <div className="flex border-b border-slate-200 bg-white rounded-2xl px-6 pt-4 shadow-sm gap-8">
        <button
          type="button"
          onClick={() => setActiveSubTab("org_profile")}
          className={`pb-4 text-xs font-bold border-b-2 transition cursor-pointer flex items-center space-x-2 ${
            activeSubTab === "org_profile"
              ? "border-[#2563EB] text-[#2563EB]"
              : "border-transparent text-slate-500 hover:text-slate-900"
          }`}
        >
          <Building2 className="w-4 h-4" />
          <span>Org Profile</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveSubTab("working_days")}
          className={`pb-4 text-xs font-bold border-b-2 transition cursor-pointer flex items-center space-x-2 ${
            activeSubTab === "working_days"
              ? "border-[#2563EB] text-[#2563EB]"
              : "border-transparent text-slate-500 hover:text-slate-900"
          }`}
        >
          <Clock className="w-4 h-4" />
          <span>Work Days & Hours</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveSubTab("security")}
          className={`pb-4 text-xs font-bold border-b-2 transition cursor-pointer flex items-center space-x-2 ${
            activeSubTab === "security"
              ? "border-[#2563EB] text-[#2563EB]"
              : "border-transparent text-slate-500 hover:text-slate-900"
          }`}
        >
          <Lock className="w-4 h-4" />
          <span>Account Security</span>
        </button>
      </div>

      {/* SUB-SECTION 1: ORG PROFILE */}
      {activeSubTab === "org_profile" && (
        <div className="rounded-2xl p-8 border border-slate-200 bg-white shadow-sm space-y-6">
          <div className="flex items-center justify-between border-b border-slate-200 pb-4">
            <div>
              <h3 className="text-lg font-bold text-[#0F172A] flex items-center space-x-2">
                <Building2 className="w-5 h-5 text-[#2563EB]" />
                <span>Organization Profile Master</span>
              </h3>
              <p className="text-xs text-[#475569]">
                Configure core organization identity, currency, timezone and
                contact information.
              </p>
            </div>
            <button
              type="button"
              onClick={handleSaveOrgProfile}
              disabled={saving}
              className={`rounded-xl px-5 py-2.5 text-sm font-semibold shadow-sm flex items-center space-x-2 transition cursor-pointer disabled:opacity-60 ${
                successSection === "orgProfile"
                  ? "bg-emerald-600 hover:bg-emerald-700 text-white"
                  : "bg-[#2563EB] hover:bg-indigo-700 text-white"
              }`}
            >
              {saving ? (
                <RefreshCw className="w-4 h-4 animate-spin" />
              ) : (
                <Check className="w-4 h-4" />
              )}
              <span>
                {saving
                  ? "Saving..."
                  : successSection === "orgProfile"
                    ? "Saved Successfully! ✔"
                    : "Save Profile Changes"}
              </span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 text-xs">
            <div>
              <label>
                <span className={labelClass}>Organization Legal Name *</span>
                <input
                  type="text"
                  required
                  value={settings.orgProfile.name}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      orgProfile: {
                        ...settings.orgProfile,
                        name: e.target.value,
                      },
                    })
                  }
                  className={inputClass}
                />
              </label>
            </div>

            <div>
              <label>
                <span className={labelClass}>Official Contact Email *</span>
                <input
                  type="email"
                  required
                  value={settings.orgProfile.contactEmail}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      orgProfile: {
                        ...settings.orgProfile,
                        contactEmail: e.target.value,
                      },
                    })
                  }
                  className={inputClass}
                />
              </label>
            </div>

            <div>
              <label>
                <span className={labelClass}>Default System Timezone *</span>
                <select
                  value={settings.orgProfile.timezone}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      orgProfile: {
                        ...settings.orgProfile,
                        timezone: e.target.value,
                      },
                    })
                  }
                  className={inputClass}
                >
                  <option value="UTC-08:00 (Pacific Time)">
                    UTC-08:00 (Pacific Time)
                  </option>
                  <option value="UTC-05:00 (Eastern Time)">
                    UTC-05:00 (Eastern Time)
                  </option>
                  <option value="UTC+00:00 (London GMT)">
                    UTC+00:00 (London GMT)
                  </option>
                  <option value="UTC+05:30 (India Standard Time IST)">
                    UTC+05:30 (India Standard Time IST)
                  </option>
                  <option value="UTC+09:00 (Tokyo JST)">
                    UTC+09:00 (Tokyo JST)
                  </option>
                </select>
              </label>
            </div>

            <div>
              <label>
                <span className={labelClass}>
                  Default Organization Currency *
                </span>
                <select
                  value={settings.orgProfile.currency}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      orgProfile: {
                        ...settings.orgProfile,
                        currency: e.target.value,
                      },
                    })
                  }
                  className={inputClass}
                >
                  <option value="USD ($)">USD ($)</option>
                  <option value="EUR (€)">EUR (€)</option>
                  <option value="GBP (£)">GBP (£)</option>
                  <option value="INR (₹)">INR (₹)</option>
                  <option value="CAD ($)">CAD ($)</option>
                </select>
              </label>
            </div>

            <div className="md:col-span-2">
              <label>
                <span className={labelClass}>
                  Company Logo (Upload File or Image URL with Live Preview)
                </span>
                <div className="flex items-center space-x-4">
                  <img
                    src={
                      settings.orgProfile.logoUrl ||
                      "https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?w=150"
                    }
                    alt="Company Logo Preview"
                    className="w-14 h-14 rounded-xl object-cover ring-2 ring-blue-500/30 border border-slate-200 shrink-0"
                    onError={(e) => {
                      e.target.src =
                        "https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?w=150";
                    }}
                  />
                  <div className="flex-1 flex flex-col sm:flex-row gap-3">
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleLogoFileChange}
                      className="text-xs text-[#475569] file:mr-4 file:py-2 file:px-4 file:rounded-xl file:border-0 file:text-xs file:font-semibold file:bg-blue-50 file:text-[#2563EB] hover:file:bg-blue-100 cursor-pointer"
                    />
                    <input
                      type="url"
                      value={settings.orgProfile.logoUrl}
                      onChange={(e) =>
                        setSettings({
                          ...settings,
                          orgProfile: {
                            ...settings.orgProfile,
                            logoUrl: e.target.value,
                          },
                        })
                      }
                      className={`flex-1 ${inputClass}`}
                      placeholder="Or paste image URL..."
                    />
                  </div>
                </div>
              </label>
            </div>

            <div className="md:col-span-2">
              <label>
                <span className={labelClass}>Headquarters Address</span>
                <textarea
                  rows={2}
                  value={settings.orgProfile.address}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      orgProfile: {
                        ...settings.orgProfile,
                        address: e.target.value,
                      },
                    })
                  }
                  className={`w-full resize-none ${inputClass}`}
                />
              </label>
            </div>
          </div>
        </div>
      )}

      {/* SUB-SECTION 2: WORKING DAYS & HOURS */}
      {activeSubTab === "working_days" && (
        <div className="rounded-2xl p-8 border border-slate-200 bg-white shadow-sm space-y-6">
          <div className="flex items-center justify-between border-b border-slate-200 pb-4">
            <div>
              <h3 className="text-lg font-bold text-[#0F172A] flex items-center space-x-2">
                <Clock className="w-5 h-5 text-[#2563EB]" />
                <span>Work Days & Standard Operating Hours</span>
              </h3>
              <p className="text-xs text-[#475569]">
                Configure organization working days and daily capacity defaults.
                Employee-specific hours can be set on each employee profile.
              </p>
            </div>
            <button
              type="button"
              onClick={handleSaveWorkingDays}
              disabled={saving}
              aria-busy={saving}
              className={`rounded-xl px-5 py-2.5 text-sm font-semibold shadow-sm flex items-center space-x-2 transition cursor-pointer disabled:opacity-60 ${
                successSection === "workingDays"
                  ? "bg-emerald-600 hover:bg-emerald-700 text-white"
                  : "bg-[#2563EB] hover:bg-indigo-700 text-white"
              }`}
            >
              {saving ? (
                <RefreshCw className="w-4 h-4 animate-spin" />
              ) : (
                <Check className="w-4 h-4" />
              )}
              <span>
                {saving
                  ? "Saving..."
                  : successSection === "workingDays"
                    ? "Saved Successfully! ✔"
                    : "Save Working Hours"}
              </span>
            </button>
          </div>

          <div className="space-y-6 text-xs">
            {/* Live Calculated Capacity Banner */}
            <div className="rounded-xl border border-blue-200 bg-blue-50/50 p-4 flex items-center justify-between shadow-xs">
              <div>
                <span className="font-bold text-[#0F172A] text-sm">
                  Calculated Weekly Working Capacity
                </span>
                <p className="text-xs text-[#475569] mt-0.5">
                  Based on {selectedWorkDays.length} selected working days ×{" "}
                  {stdHoursPerDay} hours per day.
                </p>
              </div>
              <span className="text-xl font-extrabold text-[#2563EB]">
                {calculatedWeeklyCapacity} Hours / Week
              </span>
            </div>

            {/* Monday - Sunday Selectable Working Days */}
            <div className="space-y-2">
              <span className={labelClass}>
                Select Active Working Days (Monday – Sunday)
              </span>
              <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-7 gap-3">
                {allWeekDays.map((day) => {
                  const isChecked = selectedWorkDays.includes(day);
                  return (
                    <button
                      key={day}
                      type="button"
                      onClick={() => {
                        const updatedDays = isChecked
                          ? selectedWorkDays.filter((d) => d !== day)
                          : [...selectedWorkDays, day];
                        setSettings({
                          ...settings,
                          workingDays: {
                            ...settings.workingDays,
                            workDays: updatedDays,
                          },
                        });
                      }}
                      className={`p-3 rounded-xl border text-center font-bold transition cursor-pointer ${
                        isChecked
                          ? "bg-blue-50 text-[#2563EB] border-blue-300 shadow-xs"
                          : "bg-white text-slate-400 border-slate-200 hover:border-slate-300"
                      }`}
                    >
                      {day}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Responsive 4-Column Grid for Desktop Horizontal Alignment */}
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4 pt-2">
              <div>
                <label>
                  <span className={labelClass}>
                    Standard Hours Per Day (4–12)
                  </span>
                  <input
                    type="number"
                    min="4"
                    max="12"
                    value={settings.workingDays?.standardHoursPerDay ?? ""}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        workingDays: {
                          ...settings.workingDays,
                          standardHoursPerDay: Number(e.target.value),
                        },
                      })
                    }
                    className={inputClass}
                  />
                </label>
              </div>

              <div>
                <label>
                  <span className={labelClass}>
                    Overtime Threshold (Hours, 35–60)
                  </span>
                  <input
                    type="number"
                    min="35"
                    max="60"
                    value={settings.workingDays?.overtimeThresholdHours ?? ""}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        workingDays: {
                          ...settings.workingDays,
                          overtimeThresholdHours: Number(e.target.value),
                        },
                      })
                    }
                    className={inputClass}
                  />
                </label>
              </div>

              <div>
                <TimePicker12h
                  label="Core Hours Start"
                  value={settings.workingDays?.coreHoursStart || "09:30"}
                  onChange={(val) =>
                    setSettings({
                      ...settings,
                      workingDays: {
                        ...settings.workingDays,
                        coreHoursStart: val,
                      },
                    })
                  }
                />
              </div>

              <div>
                <TimePicker12h
                  label="Core Hours End"
                  value={settings.workingDays?.coreHoursEnd || "18:30"}
                  onChange={(val) =>
                    setSettings({
                      ...settings,
                      workingDays: {
                        ...settings.workingDays,
                        coreHoursEnd: val,
                      },
                    })
                  }
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* SUB-SECTION 3: SECURITY TAB */}
      {activeSubTab === "security" && (
        <div className="rounded-2xl p-8 border border-slate-200 bg-white shadow-sm space-y-6">
          <div className="flex items-center justify-between border-b border-slate-200 pb-4">
            <div>
              <h3 className="text-lg font-bold text-[#0F172A] flex items-center space-x-2">
                <Lock className="w-5 h-5 text-[#2563EB]" />
                <span>Account Security & Authentication Policy</span>
              </h3>
              <p className="text-xs text-[#475569]">
                Configure password complexity requirements and session timeouts.
              </p>
            </div>
            <button
              type="button"
              onClick={async () => {
                await saveSettingsSection(
                  "accountSecurity",
                  settings.accountSecurity,
                  "Account security settings saved successfully.",
                );
              }}
              disabled={saving}
              className={`rounded-xl px-5 py-2.5 text-sm font-semibold shadow-sm flex items-center space-x-2 transition cursor-pointer disabled:opacity-60 ${
                successSection === "accountSecurity"
                  ? "bg-emerald-600 hover:bg-emerald-700 text-white"
                  : "bg-[#2563EB] hover:bg-indigo-700 text-white"
              }`}
            >
              {saving ? (
                <RefreshCw className="w-4 h-4 animate-spin" />
              ) : (
                <Check className="w-4 h-4" />
              )}
              <span>
                {saving
                  ? "Saving..."
                  : successSection === "accountSecurity"
                    ? "Saved Successfully! ✔"
                    : "Save Security Settings"}
              </span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 text-xs">
            <div>
              <label>
                <span className={labelClass}>Minimum Password Length</span>
                <input
                  type="number"
                  min="6"
                  max="32"
                  value={settings.accountSecurity?.minPasswordLength || 8}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      accountSecurity: {
                        ...settings.accountSecurity,
                        minPasswordLength: Number(e.target.value),
                      },
                    })
                  }
                  className={inputClass}
                />
              </label>
            </div>

            <div>
              <label>
                <span className={labelClass}>Session Timeout (Minutes)</span>
                <input
                  type="number"
                  min="15"
                  max="1440"
                  value={settings.accountSecurity?.sessionTimeoutMinutes || 60}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      accountSecurity: {
                        ...settings.accountSecurity,
                        sessionTimeoutMinutes: Number(e.target.value),
                      },
                    })
                  }
                  className={inputClass}
                />
              </label>
            </div>

            <div className="flex items-center space-x-3 pt-2">
              <input
                type="checkbox"
                id="reqSpecial"
                checked={Boolean(settings.accountSecurity?.requireSpecialChar)}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    accountSecurity: {
                      ...settings.accountSecurity,
                      requireSpecialChar: e.target.checked,
                    },
                  })
                }
                className="rounded border-slate-300 text-[#2563EB] focus:ring-0 h-4 w-4 cursor-pointer"
              />
              <label
                htmlFor="reqSpecial"
                className="text-xs font-semibold text-[#0F172A] cursor-pointer"
              >
                Require Special Characters in Passwords
              </label>
            </div>

            <div className="flex items-center space-x-3 pt-2">
              <input
                type="checkbox"
                id="reqNum"
                checked={Boolean(settings.accountSecurity?.requireNumber)}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    accountSecurity: {
                      ...settings.accountSecurity,
                      requireNumber: e.target.checked,
                    },
                  })
                }
                className="rounded border-slate-300 text-[#2563EB] focus:ring-0 h-4 w-4 cursor-pointer"
              />
              <label
                htmlFor="reqNum"
                className="text-xs font-semibold text-[#0F172A] cursor-pointer"
              >
                Require Numbers in Passwords
              </label>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function TimePicker12h({ label, value, onChange }) {
  const parsed = parse24To12(value || "09:30");
  const [hour, setHour] = useState(parsed.hour);
  const [minute, setMinute] = useState(parsed.minute);
  const [period, setPeriod] = useState(parsed.period);

  useEffect(() => {
    const updated = parse24To12(value || "09:30");
    setHour(updated.hour);
    setMinute(updated.minute);
    setPeriod(updated.period);
  }, [value]);

  const updateTime = (h, m, p) => {
    setHour(h);
    setMinute(m);
    setPeriod(p);
    const time24 = format12To24({ hour: h, minute: m, period: p });
    onChange(time24);
  };

  return (
    <div className="space-y-1.5">
      <span className={labelClass}>{label}</span>
      <div className="flex items-center space-x-1.5">
        <select
          value={hour}
          onChange={(e) => updateTime(e.target.value, minute, period)}
          className="rounded-xl border border-slate-300 hover:border-slate-400 bg-white p-3 text-sm font-mono text-[#0F172A] focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-slate-900/10 transition-all flex-1 h-11"
        >
          {Array.from({ length: 12 }, (_, i) =>
            String(i + 1).padStart(2, "0"),
          ).map((h) => (
            <option key={h} value={h}>
              {h}
            </option>
          ))}
        </select>
        <span className="font-bold text-slate-400 px-0.5">:</span>
        <select
          value={minute}
          onChange={(e) => updateTime(hour, e.target.value, period)}
          className="rounded-xl border border-slate-300 hover:border-slate-400 bg-white p-3 text-sm font-mono text-[#0F172A] focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-slate-900/10 transition-all flex-1 h-11"
        >
          {["00", "15", "30", "45"].map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </select>
        <select
          value={period}
          onChange={(e) => updateTime(hour, minute, e.target.value)}
          className="rounded-xl border border-slate-300 hover:border-slate-400 bg-white p-3 text-sm font-bold text-[#2563EB] focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-slate-900/10 transition-all w-20 h-11"
        >
          <option value="AM">AM</option>
          <option value="PM">PM</option>
        </select>
      </div>
    </div>
  );
}

function AdministrationSettingsSkeleton() {
  return (
    <div className="space-y-6 pb-12 font-sans animate-pulse">
      {/* Top Banner Header */}
      <div className="rounded-2xl p-6 border border-slate-200 bg-white shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center space-x-4">
          <div className="w-12 h-12 rounded-xl bg-slate-200" />
          <div className="space-y-2">
            <div className="h-6 w-64 bg-slate-200 rounded-lg" />
            <div className="h-4 w-48 bg-slate-200 rounded-lg" />
          </div>
        </div>
      </div>

      {/* Sub-Tab Navigation Header */}
      <div className="flex border-b border-slate-200 bg-white rounded-2xl px-6 pt-4 shadow-sm gap-8">
        <div className="h-10 w-28 bg-slate-200 rounded-t-lg" />
        <div className="h-10 w-36 bg-slate-200 rounded-t-lg" />
        <div className="h-10 w-32 bg-slate-200 rounded-t-lg" />
      </div>

      {/* Card Skeleton */}
      <div className="rounded-2xl p-8 border border-slate-200 bg-white shadow-sm space-y-6">
        <div className="flex items-center justify-between border-b border-slate-200 pb-4">
          <div className="space-y-2">
            <div className="h-5 w-56 bg-slate-200 rounded-lg" />
            <div className="h-3 w-80 bg-slate-200 rounded-lg" />
          </div>
          <div className="h-10 w-40 bg-slate-200 rounded-xl" />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-4 gap-4 pt-2">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="space-y-2">
              <div className="h-3 w-32 bg-slate-200 rounded" />
              <div className="h-11 w-full bg-slate-200 rounded-xl" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
