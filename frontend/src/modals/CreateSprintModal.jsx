import { useState, useEffect, useRef } from 'react';
import { Calendar, ChevronDown, Search, UsersRound, X } from 'lucide-react';
import CustomSelectDropdown from '../components/CustomSelectDropdown';
import toast from '../utils/toast';

const API_BASE = import.meta.env.VITE_API_BASE || 'https://kaizensprint.onrender.com/api';
const labelClass = 'block text-xs font-semibold text-[#475569] uppercase tracking-wide mb-1.5';
const inputClass = 'w-full rounded-xl border border-slate-300 hover:border-slate-400 bg-white p-3 text-sm text-[#0F172A] focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-slate-900/10 transition-all';
const recordId = value => String(value?._id || value || '');
const dateInputValue = value => {
  if (!value) return '';
  const raw = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(raw)) return raw.slice(0, 10);
  const dmy = raw.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (dmy) return `${dmy[3]}-${dmy[2]}-${dmy[1]}`;
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return '';
  return `${parsed.getFullYear()}-${String(parsed.getMonth() + 1).padStart(2, '0')}-${String(parsed.getDate()).padStart(2, '0')}`;
};
const todayInputValue = () => {
  const today = new Date();
  return `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
};
const addDays = (dateValue, days) => {
  if (!dateValue) return '';
  const date = new Date(`${dateValue}T00:00:00`);
  date.setDate(date.getDate() + days);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};
const isActiveEmployee = user => user
  && String(user.role || '').toLowerCase() === 'employee'
  && !user.deletedAt
  && (!user.accountStatus || String(user.accountStatus).toLowerCase() === 'active')
  && (!user.status || String(user.status).toLowerCase() === 'active');
const defaultSprintDates = project => {
  const projectStart = dateInputValue(project?.startDate);
  const projectEnd = dateInputValue(project?.endDate);
  const today = todayInputValue();
  let start = projectStart && projectStart > today ? projectStart : today;
  if (projectEnd && start > projectEnd) start = projectStart || projectEnd;
  let end = addDays(start, 14);
  if (projectEnd && end > projectEnd) end = projectEnd;
  return { start, end };
};

const normalizeSprintName = value => String(value || '').normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
const duplicateSprintMessage = 'A sprint with this name already exists in this project.';

export default function CreateSprintModal({ projects = [], users = [], sprints = [], token, onClose, onCreated, fixedProjectId = '', fixedProjectName = '', fixedProjectKey = '', initialMembers = [] }) {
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

  const initialProject = fetchedProjects.find(project => recordId(project) === String(fixedProjectId)) || fetchedProjects[0] || null;
  const initialMemberIds = [...new Set(initialMembers.map(recordId).filter(Boolean))];
  const initialLeadId = recordId(initialProject?.lead);
  const initialDates = defaultSprintDates(initialProject);
  const [name, setName] = useState('');
  const [projectId, setProjectId] = useState(fixedProjectId || recordId(initialProject));
  const [startDate, setStartDate] = useState(initialDates.start);
  const [endDate, setEndDate] = useState(initialDates.end);
  const [durationWeeks, setDurationWeeks] = useState(2);
  const [members, setMembers] = useState(() => initialLeadId ? [initialLeadId] : initialMemberIds);
  const [workingDays, setWorkingDays] = useState(10);
  const [hoursPerDay, setHoursPerDay] = useState(6);
  const [plannedStoryPoints, setPlannedStoryPoints] = useState(34);
  const [goal, setGoal] = useState('');
  const [memberSearch, setMemberSearch] = useState('');
  const [memberSelectOpen, setMemberSelectOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const submitLock = useRef(false);

  const projectOptions = fetchedProjects.map(p => ({
    id: p._id,
    title: p.name,
    subtitle: `Project Key: ${p.key}`
  }));
  const selectedProject = fetchedProjects.find(project => recordId(project) === String(projectId)) || null;
  const duplicateSprint = Boolean(selectedProject && normalizeSprintName(name) && sprints.some(sprint =>
    recordId(sprint.projectId) === recordId(selectedProject) && normalizeSprintName(sprint.name) === normalizeSprintName(name)
  ));
  const projectMemberIds = new Set([
    ...(Array.isArray(selectedProject?.members) ? selectedProject.members : []),
    ...(selectedProject?.lead ? [selectedProject.lead] : [])
  ].map(recordId).filter(Boolean));
  const availableUsers = fetchedUsers.filter(user => isActiveEmployee(user) && projectMemberIds.has(recordId(user)));
  const eligibleMemberIds = new Set(availableUsers.map(recordId));
  const selectedMembers = availableUsers.filter(user => members.includes(recordId(user)));
  const normalizedProjectStart = dateInputValue(selectedProject?.startDate);
  const normalizedProjectEnd = dateInputValue(selectedProject?.endDate);
  const dateError = !startDate || !endDate
    ? 'Select both sprint dates.'
    : endDate <= startDate
      ? 'End date must be after the start date.'
      : normalizedProjectStart && startDate < normalizedProjectStart
        ? 'Sprint start date must be on or after the project start date.'
        : normalizedProjectEnd && endDate > normalizedProjectEnd
          ? 'Sprint end date must be on or before the project end date.'
          : '';
  const formIsValid = Boolean(name.trim() && goal.trim() && selectedProject && !dateError && !duplicateSprint
    && members.every(memberId => eligibleMemberIds.has(memberId)));

  useEffect(() => {
    if (fixedProjectId || projectId || fetchedProjects.length === 0) return;
    const firstProject = fetchedProjects[0];
    const dates = defaultSprintDates(firstProject);
    setProjectId(recordId(firstProject));
    setStartDate(dates.start);
    setEndDate(dates.end);
    const leadId = recordId(firstProject.lead);
    setMembers(leadId ? [leadId] : []);
  }, [fixedProjectId, projectId, fetchedProjects]);

  const handleProjectChange = nextProjectId => {
    const nextProject = fetchedProjects.find(project => recordId(project) === String(nextProjectId));
    const dates = defaultSprintDates(nextProject);
    const leadId = recordId(nextProject?.lead);
    setProjectId(String(nextProjectId));
    setStartDate(dates.start);
    setEndDate(dates.end);
    const eligibleIds = new Set(fetchedUsers.filter(user => isActiveEmployee(user) && (
      (Array.isArray(nextProject?.members) && nextProject.members.some(member => recordId(member) === recordId(user)))
      || recordId(nextProject?.lead) === recordId(user)
    )).map(recordId));
    setMembers(leadId && eligibleIds.has(leadId) ? [leadId] : []);
  };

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
    if (submitLock.current || submitting) return;
    setError('');

    if (duplicateSprint) {
      setError(duplicateSprintMessage);
      toast.warning(duplicateSprintMessage);
      return;
    }

    if (!name.trim() || !goal.trim()) {
      const msg = 'Sprint name and sprint goal are required.';
      setError(msg);
      toast.warning(msg);
      return;
    }

    if (!selectedProject) {
      const msg = 'Select a project for this sprint.';
      setError(msg);
      toast.warning(msg);
      return;
    }

    if (dateError) {
      const msg = dateError;
      setError(msg);
      toast.warning(msg);
      return;
    }
    const selectedEmployeeIds = [...new Set(members.filter(memberId => eligibleMemberIds.has(memberId)))];

    submitLock.current = true;
    setSubmitting(true);
    try {
      const res = await fetch(`${API_BASE}/sprints`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          name: name.trim(),
          projectId: recordId(selectedProject),
          goal: goal.trim(),
          startDate,
          endDate,
          durationWeeks: Number(durationWeeks),
          members: selectedEmployeeIds,
          workingDays: Number(workingDays),
          hoursPerDay: Number(hoursPerDay),
          plannedStoryPoints: Number(plannedStoryPoints),
          description: goal.trim()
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
      submitLock.current = false;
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
            <p className="text-xs text-[#475569]">Set a sprint goal, timeline and project team.</p>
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
                onChange={e => { setName(e.target.value); if (error === duplicateSprintMessage) setError(''); }}
                className={inputClass}
                placeholder="e.g. Sprint 1 - Core Backend"
              />
              {duplicateSprint && <p className="mt-1.5 text-xs font-medium text-rose-600" role="alert">{duplicateSprintMessage}</p>}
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
                  onChange={handleProjectChange}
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
                  min={normalizedProjectStart || undefined}
                  max={normalizedProjectEnd || undefined}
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
                  min={startDate ? addDays(startDate, 1) : normalizedProjectStart || undefined}
                  max={normalizedProjectEnd || undefined}
                  className={inputClass}
                />
              </div>
            </div>
            {dateError && <p className="-mt-2 text-xs font-medium text-rose-600" role="alert">{dateError}</p>}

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

            <div>
              <label className={labelClass}>Team Members ({members.length} selected)</label>
              <button type="button" onClick={() => setMemberSelectOpen(open => !open)} className={`${inputClass} flex items-center justify-between text-left`} aria-expanded={memberSelectOpen}>
                <span className={selectedMembers.length ? 'text-slate-800' : 'text-slate-400'}>{selectedMembers.length ? `${selectedMembers.length} project team member${selectedMembers.length === 1 ? '' : 's'} selected` : 'Select project team members...'}</span>
                <ChevronDown className={`h-4 w-4 text-slate-500 transition-transform ${memberSelectOpen ? 'rotate-180' : ''}`} />
              </button>
              {memberSelectOpen && <div className="mt-2 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
                <div className="relative border-b border-slate-100 p-2">
                  <Search className="absolute left-5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input value={memberSearch} onChange={e => setMemberSearch(e.target.value)} className={`${inputClass} pl-9`} placeholder="Search name or email..." aria-label="Search team members" />
                </div>
                <div className="max-h-44 overflow-y-auto p-1.5">
                  {availableUsers.filter(user => `${user.name || ''} ${user.email || ''} ${user.designation || ''}`.toLowerCase().includes(memberSearch.trim().toLowerCase())).map(user => {
                    const userId = recordId(user);
                    const isLead = userId === recordId(selectedProject?.lead);
                    return <label key={userId} className="flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2.5 hover:bg-blue-50/70">
                      <input type="checkbox" checked={members.includes(userId)} onChange={() => handleMemberToggle(userId)} className="rounded border-slate-300 text-[#2563EB] focus:ring-blue-100" />
                      <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold text-slate-800">{user.name || user.email}</span><span className="block truncate text-xs text-slate-500">{[user.designation, user.email].filter(Boolean).join(' · ')}</span></span>
                      {isLead && <span className="rounded-full bg-violet-50 px-2 py-1 text-[10px] font-semibold text-violet-700">Lead</span>}
                    </label>;
                  })}
                  {availableUsers.length === 0 && <p className="px-3 py-4 text-center text-xs text-slate-500">No active employees assigned to this project.</p>}
                  {availableUsers.length > 0 && !availableUsers.some(user => `${user.name || ''} ${user.email || ''} ${user.designation || ''}`.toLowerCase().includes(memberSearch.trim().toLowerCase())) && <p className="px-3 py-4 text-center text-xs text-slate-500">No employees match your search.</p>}
                </div>
                {selectedMembers.length > 0 && <div className="flex flex-wrap gap-1.5 border-t border-slate-100 p-2">
                  {selectedMembers.map(user => <span key={recordId(user)} className="inline-flex items-center gap-1 rounded-full bg-blue-50 py-1 pl-2.5 pr-1.5 text-[11px] font-medium text-blue-700">{user.name || user.email}<button type="button" onClick={() => handleMemberToggle(recordId(user))} aria-label={`Remove ${user.name || user.email}`} className="rounded-full p-0.5 hover:bg-blue-100"><X className="h-3 w-3" /></button></span>)}
                </div>}
              </div>}
            </div>

            <div>
              <label className={labelClass}>Sprint Goal *</label>
              <textarea
                rows={2}
                required
                value={goal}
                onChange={e => setGoal(e.target.value)}
                className={inputClass}
                placeholder="What should this sprint deliver?"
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
            disabled={!formIsValid || submitting}
            className="rounded-xl bg-[#2563EB] hover:bg-indigo-700 text-white px-6 py-2.5 text-xs font-semibold shadow-sm cursor-pointer disabled:cursor-not-allowed disabled:opacity-60"
          >
            {submitting ? 'Planning...' : 'Plan Sprint'}
          </button>
        </div>
      </div>
    </div>
  );
}


