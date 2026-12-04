import { useState } from 'react';
import { ShieldCheck, UserPlus, Eye, EyeOff } from 'lucide-react';
import toast from '../utils/toast';

const API_BASE = import.meta.env.VITE_API_BASE || 'http://localhost:5000/api';
const labelClass = 'block text-xs font-semibold text-[#475569] uppercase tracking-wide mb-1.5';
const inputClass = 'w-full rounded-xl border border-slate-300 hover:border-slate-400 bg-white p-3 text-sm text-[#0F172A] focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-slate-900/10 transition-all';

const readPayload = async response => {
  const text = await response.text();
  try { return text ? JSON.parse(text) : {}; } catch { return {}; }
};

export default function CreateUserModal({ token, onClose, onCreated }) {
  const [form, setForm] = useState({
    name: '',
    email: '',
    password: '',
    role: 'employee'
  });
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const update = (field, value) => setForm(current => ({ ...current, [field]: value }));

  const validate = () => {
    if (!form.name.trim() || !form.email.trim() || !form.password.trim()) {
      return 'All fields (Username, Email, Password) are required.';
    }
    if (form.password.length < 8) {
      return 'Password must be at least 8 characters long.';
    }
    if (!/[A-Z]/.test(form.password)) {
      return 'Password must contain at least one uppercase letter.';
    }
    if (!/[a-z]/.test(form.password)) {
      return 'Password must contain at least one lowercase letter.';
    }
    if (!/[0-9]/.test(form.password)) {
      return 'Password must contain at least one number.';
    }
    if (!/[^A-Za-z0-9]/.test(form.password)) {
      return 'Password must contain at least one special character.';
    }
    return '';
  };

  const handleSubmit = async event => {
    event.preventDefault();
    const validationError = validate();
    if (validationError) return setError(validationError);
    setSubmitting(true);
    setError('');
    try {
      const response = await fetch(`${API_BASE}/v1/employees`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(form)
      });
      const payload = await readPayload(response);
      if (!response.ok) throw new Error(payload.error || 'Unable to create employee.');
      toast.success('Employee account created successfully!');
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
    <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-950/40 p-4 backdrop-blur-sm">
      <div className="relative max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white p-8 shadow-2xl">
        <div className="mb-6 flex items-center gap-3 border-b border-slate-200 pb-4">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#2563EB] text-white">
            <UserPlus className="h-5 w-5" />
          </span>
          <div>
            <h3 className="text-xl font-bold text-[#0F172A]">Add Employee</h3>
            <p className="text-xs text-[#475569]">Set role, username, email, and password for immediate sign-in access.</p>
          </div>
        </div>

        {error && (
          <div role="alert" className="mb-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm font-medium text-rose-700">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <label>
            <span className={labelClass}>Role *</span>
            <select
              value={form.role}
              onChange={e => update('role', e.target.value)}
              className={inputClass}
            >
              <option value="employee">Employee</option>
              <option value="admin">Admin</option>
            </select>
          </label>

          <label>
            <span className={labelClass}>Username (Full Name) *</span>
            <input
              required
              value={form.name}
              onChange={e => update('name', e.target.value)}
              className={inputClass}
              placeholder="e.g. Sarah Connor"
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
              placeholder="sarah@kaizensprint.io"
            />
          </label>

          <label className="relative">
            <span className={labelClass}>Password *</span>
            <div className="relative">
              <input
                required
                type={showPassword ? 'text' : 'password'}
                value={form.password}
                onChange={e => update('password', e.target.value)}
                className={inputClass}
                placeholder="••••••••"
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 focus:outline-none p-1"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
            <p className="mt-1.5 text-[11px] text-slate-500 font-medium">Must be 8+ chars with uppercase, lowercase, number & special char.</p>
          </label>

          <div className="flex justify-end gap-3 border-t border-slate-200 pt-6">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-[#475569] hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              disabled={submitting}
              className="flex items-center gap-2 rounded-xl bg-[#2563EB] px-6 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60 cursor-pointer"
            >
              <ShieldCheck className="h-4 w-4" />
              {submitting ? 'Creating Employee…' : 'Create Employee Account'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
