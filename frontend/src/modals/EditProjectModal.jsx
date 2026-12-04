import { useState } from 'react';
import { FolderKanban } from 'lucide-react';
import CustomSelectDropdown from '../components/CustomSelectDropdown';
import toast from '../utils/toast';

const API_BASE = import.meta.env.VITE_API_BASE || 'https://kaizensprint.onrender.com/api';
const labelClass = 'block text-xs font-semibold text-[#475569] uppercase tracking-wide mb-1.5';
const inputClass = 'w-full rounded-xl border border-slate-300 hover:border-slate-400 bg-white p-3 text-sm text-[#0F172A] focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-slate-900/10 transition-all';

export default function EditProjectModal({ project, users = [], token, onClose, onUpdated }) {
  const safeUsers = Array.isArray(users) ? users : [];

  const [name, setName] = useState(project?.name || '');
  const [key, setKey] = useState(project?.key || '');
  const [description, setDescription] = useState(project?.description || '');
  const [lead, setLead] = useState(project?.lead?._id || project?.lead || safeUsers[0]?._id || '');
  const [status, setStatus] = useState(project?.status || 'Active');
  const [startDate, setStartDate] = useState(project?.startDate || new Date().toISOString().slice(0, 10));
  const [endDate, setEndDate] = useState(project?.endDate || new Date(Date.now() + 90 * 86400000).toISOString().slice(0, 10));
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const leadOptions = safeUsers.map(u => ({
    id: u._id,
    title: u.name,
    subtitle: u.designation || 'Software Engineer'
  }));

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (!name.trim() || !key.trim()) {
      const msg = 'Project name and key are required.';
      setError(msg);
      toast.warning(msg);
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch(`${API_BASE}/projects/${project._id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          name: name.trim(),
          key: key.trim().toUpperCase(),
          description: description.trim(),
          lead: lead || null,
          status,
          startDate,
          endDate
        })
      });
      const data = await res.json();

      if (res.ok) {
        toast.success('Project updated successfully!');
        if (onUpdated) await onUpdated();
        onClose();
      } else {
        const msg = data.error || 'Failed to update project.';
        setError(msg);
        toast.error(msg);
      }
    } catch {
      const msg = 'Network error while updating project. Please try again.';
      setError(msg);
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-950/40 p-4 backdrop-blur-sm">
      <div className="relative flex flex-col max-h-[90vh] w-full max-w-2xl rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden font-sans">
        {/* Fixed Header */}
        <div className="p-6 md:p-8 pb-4 border-b border-slate-200 shrink-0 flex items-center gap-3 bg-white">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#2563EB] text-white">
            <FolderKanban className="h-5 w-5" />
          </span>
          <div>
            <h3 className="text-xl font-bold text-[#0F172A]">Edit Project ({project?.key})</h3>
            <p className="text-xs text-[#475569]">Update project details, lead, timeline, and status.</p>
          </div>
        </div>

        {/* Scrollable Form Body */}
        <div className="flex-1 overflow-y-auto p-6 md:p-8 space-y-4 text-xs">
          {error && (
            <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm font-medium text-rose-700">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} id="edit-project-form" className="space-y-4">
            <div className="grid grid-cols-3 gap-4">
              <div className="col-span-2">
                <label className={labelClass}>Project Name *</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={e => setName(e.target.value)}
                  className={inputClass}
                />
              </div>

              <div>
                <label className={labelClass}>Project Key *</label>
                <input
                  type="text"
                  required
                  value={key}
                  onChange={e => setKey(e.target.value)}
                  className={`${inputClass} uppercase font-mono`}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className={labelClass}>Project Lead</label>
                <CustomSelectDropdown
                  options={leadOptions}
                  value={lead}
                  onChange={setLead}
                  placeholder="Select project lead..."
                />
              </div>

              <div>
                <label className={labelClass}>Status</label>
                <select
                  value={status}
                  onChange={e => setStatus(e.target.value)}
                  className={inputClass}
                >
                  <option value="Active">Active</option>
                  <option value="Completed">Completed</option>
                  <option value="On Hold">On Hold</option>
                  <option value="Planning">Planning</option>
                </select>
              </div>
            </div>

            <div>
              <label className={labelClass}>Description</label>
              <textarea
                rows={3}
                value={description}
                onChange={e => setDescription(e.target.value)}
                className={inputClass}
              />
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className={labelClass}>Start Date *</label>
                <input
                  type="date"
                  required
                  value={startDate}
                  onChange={e => setStartDate(e.target.value)}
                  className={inputClass}
                />
              </div>

              <div>
                <label className={labelClass}>End Date *</label>
                <input
                  type="date"
                  required
                  value={endDate}
                  onChange={e => setEndDate(e.target.value)}
                  className={inputClass}
                />
              </div>
            </div>
          </form>
        </div>

        {/* Fixed Footer */}
        <div className="p-6 md:p-8 pt-4 border-t border-slate-200 shrink-0 flex items-center justify-end gap-3 bg-white">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-300 bg-white px-5 py-2.5 text-xs font-semibold text-[#475569] hover:bg-slate-50 cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            form="edit-project-form"
            disabled={submitting}
            className="rounded-xl bg-[#2563EB] hover:bg-indigo-700 text-white px-6 py-2.5 text-xs font-semibold shadow-sm cursor-pointer disabled:opacity-60"
          >
            {submitting ? 'Saving...' : 'Save Changes'}
          </button>
        </div>
      </div>
    </div>
  );
}
