import { useState } from 'react';
import { ImagePlus, Pencil, ShieldCheck, Eye, EyeOff, X, Loader2 } from 'lucide-react';
import toast from '../utils/toast';
import ConfirmModal from './ConfirmModal';

const API_BASE = import.meta.env.VITE_API_BASE || 'http://localhost:5000/api';
const labelClass = 'block text-xs font-semibold text-[#475569] uppercase tracking-wide mb-1.5';
const inputClass = 'w-full rounded-xl border border-slate-300 hover:border-slate-400 bg-white p-3 text-sm text-[#0F172A] focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-slate-900/10 transition-all';
const mobilePattern = /^\+?[1-9]\d{7,14}$/;

const readPayload = async response => {
  const text = await response.text();
  try { return text ? JSON.parse(text) : {}; } catch { return {}; }
};

export default function EditUserModal({ token, employee, onClose, onUpdated }) {
  const [form, setForm] = useState({
    name: employee?.name || '',
    email: employee?.email || '',
    password: '',
    mobileNumber: employee?.mobileNumber || '',
    designation: employee?.designation || 'Software Engineer',
    workingHoursPerDay: employee?.workingHoursPerDay || '8',
    role: String(employee?.role || 'employee').toLowerCase() === 'admin' ? 'admin' : 'employee',
    accountStatus: employee?.accountStatus === 'Inactive' ? 'Inactive' : 'Active'
  });

  const [showPassword, setShowPassword] = useState(false);
  const [photo, setPhoto] = useState(null);
  const [preview, setPreview] = useState(employee?.avatar || '');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [confirmState, setConfirmState] = useState(null);

  const update = (field, value) => setForm(current => ({ ...current, [field]: value }));

  const handlePhotoChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      toast.error('Profile photo must be a valid JPEG, PNG or WebP image.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast.error('Profile photo must be 5 MB or smaller.');
      return;
    }

    setPhoto(file);
    setPreview(URL.createObjectURL(file));
    toast.success('Photo preview updated successfully.');
  };

  const pwd = form.password;
  const hasLength = pwd.length >= 8;
  const hasUpper = /[A-Z]/.test(pwd);
  const hasLower = /[a-z]/.test(pwd);
  const hasNumber = /[0-9]/.test(pwd);
  const hasSpecial = /[^A-Za-z0-9]/.test(pwd);

  const hasChanges =
    form.name !== (employee?.name || '') ||
    form.email !== (employee?.email || '') ||
    Boolean(form.password) ||
    form.mobileNumber !== (employee?.mobileNumber || '') ||
    form.designation !== (employee?.designation || 'Software Engineer') ||
    String(form.workingHoursPerDay) !== String(employee?.workingHoursPerDay || '8') ||
    form.role !== (String(employee?.role || 'employee').toLowerCase() === 'admin' ? 'admin' : 'employee') ||
    form.accountStatus !== (employee?.accountStatus === 'Inactive' ? 'Inactive' : 'Active') ||
    Boolean(photo);

  const validate = () => {
    if (!form.name.trim() || !form.email.trim()) {
      return 'Complete all required fields (Name, Email).';
    }
    if (form.password) {
      if (!hasLength) return 'Password must be at least 8 characters long.';
      if (!hasUpper) return 'Password must contain at least one uppercase letter.';
      if (!hasLower) return 'Password must contain at least one lowercase letter.';
      if (!hasNumber) return 'Password must contain at least one number.';
      if (!hasSpecial) return 'Password must contain at least one special character.';
    }
    const mobile = form.mobileNumber.replace(/[\s()-]/g, '');
    if (mobile && !mobilePattern.test(mobile)) {
      return 'Enter a valid mobile number with 8 to 15 digits.';
    }
    const hours = Number(form.workingHoursPerDay);
    if (!Number.isFinite(hours) || hours < 1 || hours > 24) {
      return 'Working hours must be between 1 and 24.';
    }
    if (photo) {
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(photo.type)) {
        return 'Profile photo replacement must be a JPEG, PNG or WebP image.';
      }
      if (photo.size > 5 * 1024 * 1024) {
        return 'Profile photo must be 5 MB or smaller.';
      }
    }
    return '';
  };

  const handleSubmit = async event => {
    event.preventDefault();
    const validationError = validate();
    if (validationError) return setError(validationError);

    const originalRole = String(employee?.role || 'employee').toLowerCase();
    const originalStatus = employee?.accountStatus === 'Inactive' ? 'Inactive' : 'Active';

    const roleChanged = form.role !== originalRole;
    const statusChanged = form.accountStatus !== originalStatus;

    if (statusChanged && form.accountStatus === 'Inactive') {
      setConfirmState({
        title: 'Confirm Account Deactivation',
        itemName: employee?.name,
        message: `You are about to set this account status to Inactive. The employee will lose workspace access.`,
        warning: 'This action restricts login access immediately.',
        variant: 'danger',
        confirmLabel: 'Deactivate Account'
      });
      return;
    }

    if (roleChanged) {
      setConfirmState({
        title: 'Confirm Role Modification',
        itemName: employee?.name,
        message: `You are changing this user's role from ${originalRole.toUpperCase()} to ${form.role.toUpperCase()}.`,
        warning: form.role === 'admin' ? 'Granting Admin role provides full administrative permissions.' : 'Downgrading role will restrict administrative privileges.',
        variant: form.role === 'admin' ? 'danger' : 'primary',
        confirmLabel: 'Update Role'
      });
      return;
    }

    await executeSubmit();
  };

  const executeSubmit = async () => {
    setSubmitting(true);
    setError('');
    setConfirmState(null);

    try {
      const body = new FormData();
      Object.entries(form).forEach(([key, value]) => {
        if (key === 'password' && !value) return; // Do not send empty password
        body.append(key, value);
      });
      if (photo) body.append('profilePhoto', photo);

      const response = await fetch(`${API_BASE}/users/${employee._id}`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${token}` },
        body
      });
      const payload = await readPayload(response);
      if (!response.ok) throw new Error(payload.error || 'Unable to update employee details.');
      toast.success('Employee profile and photo updated successfully!');
      await onUpdated();
      onClose();
    } catch (requestError) {
      setError(requestError.message);
      toast.error(requestError.message);
      // Preserve old photo and state on failure
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4 backdrop-blur-sm">
        <div className="relative flex flex-col max-h-[90vh] w-full max-w-2xl rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden font-sans">
          {/* Fixed Header */}
          <div className="p-5 md:p-6 pb-3 border-b border-slate-200 shrink-0 flex items-center gap-3 bg-white relative">
            <button
              type="button"
              onClick={onClose}
              className="absolute right-5 top-5 p-2 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#2563EB] text-white">
              <Pencil className="h-5 w-5" />
            </span>
            <div>
              <h3 className="text-xl font-bold text-[#0F172A]">Edit Employee ({employee?.employeeId})</h3>
              <p className="text-xs text-[#475569]">Update employee profile, credentials and access parameters in real-time.</p>
            </div>
          </div>

          {/* Scrollable Body */}
          <div className="flex-1 overflow-y-auto p-5 md:p-6 space-y-4 scroll-smooth">
            {error && (
              <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm font-medium text-rose-700">
                {error}
              </div>
            )}

            <form id="edit-user-form" onSubmit={handleSubmit} className="space-y-4">
              <div className="grid gap-4 md:grid-cols-2">
                <label>
                  <span className={labelClass}>Username (Full Name) *</span>
                  <input
                    required
                    value={form.name}
                    onChange={e => update('name', e.target.value)}
                    className={inputClass}
                  />
                </label>
                <label>
                  <span className={labelClass}>Email Address *</span>
                  <input
                    required
                    type="email"
                    value={form.email}
                    onChange={e => update('email', e.target.value)}
                    className={inputClass}
                  />
                </label>
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                <label className="relative">
                  <span className={labelClass}>New Password (Optional Reset)</span>
                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      value={form.password}
                      onChange={e => update('password', e.target.value)}
                      className={`${inputClass} pr-12`}
                      placeholder="Leave blank to keep current"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 focus:outline-none p-1"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>

                  {/* Live Password Requirement Indicators */}
                  {form.password && (
                    <div className="mt-2 grid grid-cols-2 gap-1.5 text-[11px] font-medium">
                      <span className={`flex items-center gap-1.5 ${hasLength ? 'text-emerald-600 font-semibold' : 'text-slate-400'}`}>
                        <span className={`w-1.5 h-1.5 rounded-full ${hasLength ? 'bg-emerald-500' : 'bg-slate-300'}`} />
                        At least 8 characters
                      </span>
                      <span className={`flex items-center gap-1.5 ${hasUpper ? 'text-emerald-600 font-semibold' : 'text-slate-400'}`}>
                        <span className={`w-1.5 h-1.5 rounded-full ${hasUpper ? 'bg-emerald-500' : 'bg-slate-300'}`} />
                        One uppercase letter
                      </span>
                      <span className={`flex items-center gap-1.5 ${hasLower ? 'text-emerald-600 font-semibold' : 'text-slate-400'}`}>
                        <span className={`w-1.5 h-1.5 rounded-full ${hasLower ? 'bg-emerald-500' : 'bg-slate-300'}`} />
                        One lowercase letter
                      </span>
                      <span className={`flex items-center gap-1.5 ${hasNumber ? 'text-emerald-600 font-semibold' : 'text-slate-400'}`}>
                        <span className={`w-1.5 h-1.5 rounded-full ${hasNumber ? 'bg-emerald-500' : 'bg-slate-300'}`} />
                        One number
                      </span>
                      <span className={`flex items-center gap-1.5 ${hasSpecial ? 'text-emerald-600 font-semibold' : 'text-slate-400'}`}>
                        <span className={`w-1.5 h-1.5 rounded-full ${hasSpecial ? 'bg-emerald-500' : 'bg-slate-300'}`} />
                        One special character
                      </span>
                    </div>
                  )}
                </label>
                <label>
                  <span className={labelClass}>Designation</span>
                  <input
                    value={form.designation}
                    onChange={e => update('designation', e.target.value)}
                    className={inputClass}
                  />
                </label>
              </div>

              <div className="grid gap-4 md:grid-cols-3">
                <label>
                  <span className={labelClass}>Mobile Number</span>
                  <input
                    type="tel"
                    value={form.mobileNumber}
                    onChange={e => update('mobileNumber', e.target.value)}
                    className={inputClass}
                  />
                </label>
                <label>
                  <span className={labelClass}>Working Hours / Day *</span>
                  <input
                    required
                    type="number"
                    min="1"
                    max="24"
                    step="0.5"
                    value={form.workingHoursPerDay}
                    onChange={e => update('workingHoursPerDay', e.target.value)}
                    className={inputClass}
                  />
                </label>
                <label>
                  <span className={labelClass}>Role</span>
                  <select
                    value={form.role}
                    onChange={e => update('role', e.target.value)}
                    className={inputClass}
                  >
                    <option value="employee">Employee</option>
                    <option value="admin">Admin</option>
                  </select>
                </label>
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                <label>
                  <span className={labelClass}>Account Status</span>
                  <select
                    value={form.accountStatus}
                    onChange={e => update('accountStatus', e.target.value)}
                    className={inputClass}
                  >
                    <option value="Active">Active</option>
                    <option value="Inactive">Inactive</option>
                  </select>
                </label>
                <div>
                  <span className={labelClass}>Current Profile Photo</span>
                  <div className="flex items-center gap-3 p-2 bg-slate-50 border border-slate-200 rounded-xl">
                    <img
                      src={preview || employee?.avatar || 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150'}
                      alt={employee?.name}
                      className="h-9 w-9 rounded-full object-cover ring-2 ring-indigo-500/20"
                    />
                    <span className="text-xs text-slate-500 truncate">{preview ? 'New Photo Selected' : (employee?.avatar ? 'Uploaded Avatar' : 'Default Avatar')}</span>
                  </div>
                </div>
              </div>

              <label className="block">
                <span className={labelClass}>Replace Profile Photo (Optional)</span>
                <span className={`flex cursor-pointer items-center gap-3 rounded-xl border border-dashed p-4 text-sm ${photo ? 'border-emerald-400 bg-emerald-50/50 text-emerald-800' : 'border-indigo-300 bg-indigo-50/50 text-[#475569] hover:bg-indigo-50'}`}>
                  {preview && photo ? (
                    <img src={preview} alt="Selected preview" className="h-10 w-10 rounded-full object-cover shrink-0 ring-2 ring-emerald-500/20" />
                  ) : (
                    <ImagePlus className={`h-5 w-5 ${photo ? 'text-emerald-600' : 'text-indigo-600'}`} />
                  )}
                  <div className="flex flex-col">
                    <span>{photo ? photo.name : 'Choose a JPEG, PNG or WebP profile photo to replace'}</span>
                    <span className="text-[11px] text-slate-400 mt-0.5">Maximum file size: 5 MB (JPEG, PNG, WebP)</span>
                  </div>
                  <input
                    className="sr-only"
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={handlePhotoChange}
                  />
                </span>
              </label>
            </form>
          </div>

          {/* Fixed Footer */}
          <div className="p-5 md:p-6 pt-3 border-t border-slate-200 shrink-0 bg-white flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-[#475569] hover:bg-slate-50 cursor-pointer"
            >
              Cancel
            </button>
            <button
              form="edit-user-form"
              type="submit"
              disabled={!hasChanges || submitting}
              className="flex items-center gap-2 rounded-xl bg-[#2563EB] px-6 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer transition-all"
            >
              {submitting ? <Loader2 className="h-4 w-4 animate-spin shrink-0" /> : <ShieldCheck className="h-4 w-4 shrink-0" />}
              <span>{submitting ? (photo ? 'Uploading photo to Cloudinary & saving…' : 'Saving Changes…') : 'Save Employee Changes'}</span>
            </button>
          </div>
        </div>
      </div>

      {confirmState && (
        <ConfirmModal
          isOpen={true}
          title={confirmState.title}
          itemName={confirmState.itemName}
          message={confirmState.message}
          warning={confirmState.warning}
          confirmVariant={confirmState.variant}
          confirmLabel={confirmState.confirmLabel}
          loading={submitting}
          onConfirm={executeSubmit}
          onClose={() => setConfirmState(null)}
        />
      )}
    </>
  );
}
