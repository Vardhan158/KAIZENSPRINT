import { useState, useEffect } from 'react';
import { CheckSquare } from 'lucide-react';
import SearchableMultiSelect from '../components/SearchableMultiSelect';
import toast from '../utils/toast';
import { API_BASE } from '../config/api';

const labelClass = 'block text-xs font-semibold text-[#475569] uppercase tracking-wide mb-1.5';
const inputClass = 'w-full rounded-xl border border-slate-300 hover:border-slate-400 bg-white p-3 text-sm text-[#0F172A] focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-slate-900/10 transition-all';
const getId = value => String(value?._id || value?.id || value || '');
const toInputDate = value => {
  if (!value) return '';
  const iso = String(value).match(/^(\d{4}-\d{2}-\d{2})/);
  if (iso) return iso[1];
  const dmy = String(value).match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  return dmy ? `${dmy[3]}-${dmy[2]}-${dmy[1]}` : '';
};
const activeEmployee = user => String(user?.role || '').toLowerCase() === 'employee'
  && !user?.deletedAt
  && user?.isActive !== false
  && ![user?.accountStatus, user?.status].filter(Boolean).some(value => ['inactive', 'archived'].includes(String(value).toLowerCase()));
const extractList = payload => {
  const records = Array.isArray(payload) ? payload : (payload?.users || payload?.projects || payload?.sprints || payload?.data?.users || payload?.data?.projects || payload?.data?.sprints || payload?.data);
  return Array.isArray(records) ? records : [];
};

export default function CreateTaskModal({ projects = [], sprints = [], users = [], token, onClose, onCreated }) {
  const [fetchedUsers, setFetchedUsers] = useState(Array.isArray(users) ? users : []);
  const [fetchedProjects, setFetchedProjects] = useState(Array.isArray(projects) ? projects : []);
  const [fetchedSprints, setFetchedSprints] = useState(Array.isArray(sprints) ? sprints : []);

  useEffect(() => {
    let cancelled = false;
    if (!token) return;
    const headers = { Authorization: `Bearer ${token}` };
    Promise.all([
      fetch(`${API_BASE}/users`, { headers }).then(r => r.ok ? r.json() : Promise.reject()).catch(() => null),
      fetch(`${API_BASE}/projects`, { headers }).then(r => r.ok ? r.json() : Promise.reject()).catch(() => null),
      fetch(`${API_BASE}/sprints`, { headers }).then(r => r.ok ? r.json() : Promise.reject()).catch(() => null)
    ]).then(([uData, pData, sData]) => {
      if (cancelled) return;
      if (uData) setFetchedUsers(extractList(uData));
      if (pData) setFetchedProjects(extractList(pData));
      if (sData) setFetchedSprints(extractList(sData));
    });
    return () => { cancelled = true; };
  }, [token]);

  const [title, setTitle] = useState('');
  const [type, setType] = useState('task');
  const [sprintId, setSprintId] = useState('');
  const [projectId, setProjectId] = useState('');
  const [assigneeIds, setAssigneeIds] = useState([]);
  const [description, setDescription] = useState('');
  const [acceptanceCriteria, setAcceptanceCriteria] = useState('');
  const [priority, setPriority] = useState('high');
  const [storyPoints, setStoryPoints] = useState(3);
  const [estimatedHours, setEstimatedHours] = useState('');
  const [startDate, setStartDate] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const selectedSprint = fetchedSprints.find(sprint => getId(sprint) === sprintId);
  const availableSprints = fetchedSprints.filter(sprint => {
    const sprintStatus = String(sprint.status || '').toLowerCase();
    return ['planned', 'active'].includes(sprintStatus);
  });
  const availableProjects = selectedSprint
    ? fetchedProjects.filter(project => (project.sprintIds || []).map(getId).includes(getId(selectedSprint)))
    : [];
  const selectedProject = availableProjects.find(project => getId(project) === projectId);
  const projectMemberIds = new Set([
    ...(Array.isArray(selectedProject?.members) ? selectedProject.members : []),
    ...(selectedProject?.lead ? [selectedProject.lead] : [])
  ].map(getId));
  const sprintMemberIds = new Set((Array.isArray(selectedSprint?.members) ? selectedSprint.members : []).map(getId));
  const eligibleAssignees = fetchedUsers.filter(user => activeEmployee(user)
    && projectMemberIds.has(getId(user))
    && sprintMemberIds.has(getId(user)));
  const assigneeOptions = eligibleAssignees.map(u => ({
    id: u._id,
    title: u.name,
    subtitle: u.designation || ''
  }));

  const sprintStart = toInputDate(selectedSprint?.startDate);
  const sprintEnd = toInputDate(selectedSprint?.endDate);
  const dateValidationError = (() => {
    if (startDate && dueDate && dueDate < startDate) return 'Due date must be on or after the start date.';
    if (!selectedSprint) return '';
    if (!sprintStart || !sprintEnd) return 'The selected sprint does not have a valid date range.';
    if (startDate && (startDate < sprintStart || startDate > sprintEnd)) return 'Start date must fall within the selected sprint timeline.';
    if (dueDate && (dueDate < sprintStart || dueDate > sprintEnd)) return 'Due date must fall within the selected sprint timeline.';
    return '';
  })();
  const formValid = Boolean(sprintId && selectedSprint && projectId && selectedProject && title.trim() && acceptanceCriteria.trim() && dueDate && assigneeIds.length > 0 && String(estimatedHours).trim() !== '' && Number.isFinite(Number(estimatedHours))
    && Number(estimatedHours) >= 0 && !dateValidationError
    && assigneeIds.every(id => eligibleAssignees.some(user => getId(user) === id)));

  const handleSprintChange = nextSprintId => {
    setSprintId(nextSprintId);
    const nextSprint = fetchedSprints.find(sprint => getId(sprint) === nextSprintId);
    const matchingProjects = fetchedProjects.filter(project => (project.sprintIds || []).map(getId).includes(getId(nextSprint)));
    const nextProjectId = matchingProjects.length === 1 ? getId(matchingProjects[0]) : '';
    setProjectId(nextProjectId);
    setAssigneeIds([]);
    setError('');
  };

  const handleProjectChange = nextProjectId => {
    setProjectId(nextProjectId);
    setAssigneeIds([]);
    setError('');
  };

  useEffect(() => {
    setAssigneeIds(current => current.filter(id => eligibleAssignees.some(user => getId(user) === id)));
  }, [projectId, sprintId, fetchedUsers, fetchedProjects, fetchedSprints]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (!formValid) {
      const msg = dateValidationError || 'Enter a task title, project, acceptance criteria, due date and valid estimated hours.';
      setError(msg);
      toast.warning(msg);
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch(`${API_BASE}/tasks`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          title: title.trim(),
          type,
          projectId,
          sprintId,
          assigneeIds,
          description: description.trim(),
          acceptanceCriteria: acceptanceCriteria.trim(),
          priority,
          storyPoints: Number(storyPoints),
          estimatedHours: Number(estimatedHours),
          startDate: startDate || null,
          dueDate,
        })
      });
      const data = await res.json();

      if (res.ok) {
        toast.success('Task created successfully!');
        if (onCreated) await onCreated();
        onClose();
      } else {
        const msg = data.error || 'Failed to create task.';
        setError(msg);
        toast.error(msg);
      }
    } catch {
      const msg = 'Network error while creating task. Please try again.';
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
            <CheckSquare className="h-5 w-5" />
          </span>
          <div>
            <h3 className="text-xl font-bold text-[#0F172A]">Create Task</h3>
            <p className="text-xs text-[#475569]">A task ID is generated from the selected project key.</p>
          </div>
        </div>

        {/* Scrollable Form Body */}
        <div className="flex-1 overflow-y-auto p-6 md:p-8 space-y-4 text-xs">
          {error && (
            <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm font-medium text-rose-700">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} id="create-task-form" className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className={labelClass}>Sprint *</label>
                <select required value={sprintId} onChange={e => handleSprintChange(e.target.value)} className={inputClass}>
                  <option value="">Select planned or active sprint...</option>
                  {availableSprints.map(sprint => <option key={sprint._id} value={sprint._id}>{sprint.name}</option>)}
                </select>
              </div>

              <div>
                <label className={labelClass}>Project *</label>
                <select required value={projectId} onChange={e => handleProjectChange(e.target.value)} className={inputClass} disabled={!sprintId}>
                  <option value="">Select project...</option>
                  {availableProjects.map(project => <option key={project._id} value={project._id}>{project.name} ({project.key})</option>)}
                </select>
              </div>

            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className={labelClass}>Task Title *</label>
                <input type="text" required value={title} onChange={e => setTitle(e.target.value)} className={inputClass} placeholder="e.g. Implement OAuth login flow" />
              </div>
              <div>
                <label className={labelClass}>Task Type</label>
                <select value={type} onChange={e => setType(e.target.value)} className={inputClass}>
                  <option value="task">Task</option>
                  <option value="story">User Story</option>
                  <option value="bug">Bug</option>
                  <option value="epic">Epic</option>
                  <option value="subtask">Subtask</option>
                  <option value="improvement">Improvement</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className={labelClass}>Employees *</label>
                <SearchableMultiSelect
                  options={assigneeOptions}
                  values={assigneeIds}
                  onChange={setAssigneeIds}
                  placeholder="Search eligible project employees..."
                />
              </div>

              <div>
                <label className={labelClass}>Priority</label>
                <select
                  value={priority}
                  onChange={e => setPriority(e.target.value)}
                  className={inputClass}
                >
                  <option value="low">Low</option>
                  <option value="medium">Medium</option>
                  <option value="high">High</option>
                  <option value="urgent">Urgent</option>
                  <option value="critical">Critical</option>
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
                placeholder="Detailed task description..."
              />
            </div>

            <div>
              <label className={labelClass}>Acceptance Criteria *</label>
              <textarea rows={3} required value={acceptanceCriteria} onChange={e => setAcceptanceCriteria(e.target.value)} className={inputClass} />
            </div>

            <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              <div>
                <label className={labelClass}>Story Points</label>
                <select
                  value={storyPoints}
                  onChange={e => setStoryPoints(e.target.value)}
                  className={inputClass}
                >
                  {[1, 2, 3, 5, 8, 13, 21].map(pts => (
                    <option key={pts} value={pts}>{pts} Points</option>
                  ))}
                </select>
              </div>

              <div>
                <label className={labelClass}>Estimated Hours *</label>
                <input
                  type="number"
                  min="0"
                  step="0.25"
                  required
                  value={estimatedHours}
                  onChange={e => setEstimatedHours(e.target.value)}
                  className={inputClass}
                  placeholder="Hours"
                />
              </div>

              <div>
                <label className={labelClass}>Start Date</label>
                <input
                  type="date"
                  value={startDate}
                  min={sprintId ? sprintStart : undefined}
                  max={sprintId ? sprintEnd : undefined}
                  onChange={e => setStartDate(e.target.value)}
                  className={inputClass}
                />
              </div>

              <div>
                <label className={labelClass}>Due Date *</label>
                <input
                  type="date"
                  required
                  value={dueDate}
                  min={sprintId ? sprintStart : startDate || undefined}
                  max={sprintId ? sprintEnd : undefined}
                  onChange={e => setDueDate(e.target.value)}
                  className={inputClass}
                />
              </div>
            </div>
            {dateValidationError && <p role="alert" className="text-xs font-medium text-rose-600">{dateValidationError}</p>}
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
            form="create-task-form"
            disabled={submitting || !formValid}
            className="rounded-xl bg-[#2563EB] hover:bg-indigo-700 text-white px-6 py-2.5 text-xs font-semibold shadow-sm cursor-pointer disabled:cursor-not-allowed disabled:opacity-60"
          >
            {submitting ? 'Creating...' : 'Create Task'}
          </button>
        </div>
      </div>
    </div>
  );
}

