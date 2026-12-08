import { useState, useEffect } from 'react';
import { Calendar, Plus } from 'lucide-react';
import CustomSelectDropdown from '../components/CustomSelectDropdown';
import toast from '../utils/toast';

const API_BASE = import.meta.env.VITE_API_BASE || 'https://kaizensprint.onrender.com/api';
const labelClass = 'block text-xs font-semibold text-[#475569] uppercase tracking-wide mb-1.5';
const inputClass = 'w-full rounded-xl border border-slate-300 hover:border-slate-400 bg-white p-3 text-sm text-[#0F172A] focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-slate-900/10 transition-all';

export default function CreateSprintModal({ projects = [], users = [], token, onClose, onCreated, fixedProjectId = '', fixedProjectName = '', fixedProjectKey = '', initialMembers = [] }) {
  const [fetchedUsers, setFetchedUsers] = useState(Array.isArray(users) ? users : []);
  const [fetchedProjects, setFetchedProjects] = useState(Array.isArray(projects) ? projects : []);

  useEffect(() => {
    let cancelled = false;
    if (!token) return;
    const headers = { Authorization: `Bearer ${token}` };
    Promise.all([
      fetch(`${API_BASE}/users`, { headers }).then(r => r.json()).catch(() => []),
      fetch(`${API_BASE}/projects`, { headers }).then(r => r.json()).catch(() => [])
    ]).then(([uData, pData]) => {
      if (cancelled) return;
      const userList = Array.isArray(uData) ? uData : (uData?.users || []);
      if (userList.length > 0) setFetchedUsers(userList);
      if (Array.isArray(pData) && pData.length > 0) setFetchedProjects(pData);
    });
    return () => { cancelled = true; };
  }, [token]);

  const initialMemberIds = [...new Set(initialMembers.map(member => String(member?._id || member)).filter(Boolean))];
  const [name, setName] = useState('');
  const [projectId, setProjectId] = useState(fixedProjectId || fetchedProjects[0]?._id || '');
  const [startDate, setStartDate] = useState(new Date().toISOString().split('T')[0]);
  const [endDate, setEndDate] = useState(new Date(Date.now() + 14 * 86400000).toISOString().split('T')[0]);
  const [durationWeeks, setDurationWeeks] = useState(2);
  const [members, setMembers] = useState(() => fixedProjectId
    ? initialMemberIds
    : fetchedUsers.filter(u => u.role === 'employee' || u.role === 'EMPLOYEE').map(u => String(u._id)));
  const [workingDays, setWorkingDays] = useState(10);
  const [hoursPerDay, setHoursPerDay] = useState(6);
  const [plannedStoryPoints, setPlannedStoryPoints] = useState(34);
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const calculatedCapacity = members.length * workingDays * hoursPerDay;

  const projectOptions = fetchedProjects.map(p => ({
    id: p._id,
    title: p.name,
    subtitle: `Project Key: ${p.key}`
  }));
  const allowedMemberIds = new Set(initialMemberIds);
  const availableUsers = fetchedUsers.filter(u =>
    (u.role === 'employee' || u.role === 'EMPLOYEE')
    && (!fixedProjectId || allowedMemberIds.has(String(u._id)))
  );

  const handleMemberToggle = (userId) => {
    const normalizedId = String(userId);
    if (members.includes(normalizedId)) {
      setMembers(members.filter(id => id !== normalizedId));
    } else {
      setMembers([...members, normalizedId]);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (!name.trim()) {
      const msg = 'Sprint name is required.';
      setError(msg);
      toast.warning(msg);
      return;
    }

    if (!projectId || !startDate || !endDate) {
      const msg = 'Project, start date and end date are required.';
      setError(msg);
      toast.warning(msg);
      return;
    }

    if (new Date(startDate) > new Date(endDate)) {
      const msg = 'Sprint start date cannot be later than its end date.';
      setError(msg);
      toast.warning(msg);
      return;
    }

    if (fixedProjectId && !description.trim()) {
      const msg = 'Sprint goal is required.';
      setError(msg);
      toast.warning(msg);
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch(`${API_BASE}/sprints`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          name: name.trim(),
          projectId,
          goal: description.trim() || (fixedProjectId ? '' : 'Sprint Backlog'),
          startDate,
          endDate,
          durationWeeks: Number(durationWeeks),
          members,
          workingDays: Number(workingDays),
          hoursPerDay: Number(hoursPerDay),
          plannedStoryPoints: Number(plannedStoryPoints),
          description: description.trim()
        })
      });
      const data = await res.json();

      if (res.ok) {
        toast.success('Sprint planned successfully!');
        if (onCreated) await onCreated();
        onClose();
      } else {
        const msg = data.error || 'Failed to plan sprint.';
        setError(msg);
        toast.error(msg);
      }
    } catch {
      const msg = 'Network error while planning sprint. Please try again.';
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
            <Calendar className="h-5 w-5" />
          </span>
          <div>
            <h3 className="text-xl font-bold text-[#0F172A]">Plan New Sprint</h3>
            <p className="text-xs text-[#475569]">Configure sprint timeline, capacity, and team members.</p>
          </div>
        </div>

        {/* Scrollable Form Body */}
        <div className="flex-1 overflow-y-auto p-6 md:p-8 space-y-4 text-xs">
          {error && (
            <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm font-medium text-rose-700">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} id="create-sprint-form" className="space-y-4">
            <div>
              <label className={labelClass}>Sprint Name *</label>
              <input
                type="text"
                required
                value={name}
                onChange={e => setName(e.target.value)}
                className={inputClass}
                placeholder="e.g. Sprint 1 - Core Backend"
              />
            </div>

            {fixedProjectId ? (
              <div className="rounded-xl border border-blue-100 bg-blue-50/60 p-3">
                <p className={labelClass}>Project</p>
                <p className="text-sm font-bold text-slate-800">{fixedProjectName}<span className="ml-2 font-mono text-xs text-blue-700">{fixedProjectKey}</span></p>
              </div>
            ) : (
              <div>
                <label className={labelClass}>Project *</label>
                <CustomSelectDropdown
                  options={projectOptions}
                  value={projectId}
                  onChange={setProjectId}
                  placeholder="Select project..."
                />
              </div>
            )}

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

            {!fixedProjectId && <div className="grid grid-cols-3 gap-4">
              <div>
                <label className={labelClass}>Working Days</label>
                <input
                  type="number"
                  min="1"
                  max="30"
                  value={workingDays}
                  onChange={e => setWorkingDays(e.target.value)}
                  className={inputClass}
                />
              </div>
              <div>
                <label className={labelClass}>Hours / Day</label>
                <input
                  type="number"
                  min="1"
                  max="12"
                  value={hoursPerDay}
                  onChange={e => setHoursPerDay(e.target.value)}
                  className={inputClass}
                />
              </div>
              <div>
                <label className={labelClass}>Planned Story Pts</label>
                <input
                  type="number"
                  min="1"
                  max="200"
                  value={plannedStoryPoints}
                  onChange={e => setPlannedStoryPoints(e.target.value)}
                  className={inputClass}
                />
              </div>
            </div>}

            {!fixedProjectId && <div>
              <label className={labelClass}>Team Members ({members.length} Selected • Calculated Capacity: {calculatedCapacity} hrs)</label>
              <div className="max-h-36 overflow-y-auto border border-slate-300 rounded-xl p-2 space-y-1 bg-slate-50">
                {availableUsers.map(u => (
                  <label key={u._id} className="flex items-center space-x-3 p-2 rounded-lg hover:bg-white transition cursor-pointer">
                    <input
                      type="checkbox"
                      checked={members.includes(u._id)}
                      onChange={() => handleMemberToggle(u._id)}
                      className="rounded border-slate-300 text-[#2563EB] focus:ring-blue-100"
                    />
                    <span className="font-semibold text-[#0F172A]">{u.name}</span>
                    <span className="text-slate-400">({u.designation || 'Engineer'})</span>
                  </label>
                ))}
              </div>
            </div>}

            <div>
              <label className={labelClass}>{fixedProjectId ? 'Sprint Goal *' : 'Description'}</label>
              <textarea
                rows={2}
                required={Boolean(fixedProjectId)}
                value={description}
                onChange={e => setDescription(e.target.value)}
                className={inputClass}
                placeholder={fixedProjectId ? 'What should this sprint deliver?' : 'Optional sprint details...'}
              />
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
            form="create-sprint-form"
            disabled={submitting}
            className="rounded-xl bg-[#2563EB] hover:bg-indigo-700 text-white px-6 py-2.5 text-xs font-semibold shadow-sm cursor-pointer disabled:opacity-60"
          >
            {submitting ? 'Planning...' : 'Plan Sprint'}
          </button>
        </div>
      </div>
    </div>
  );
}
