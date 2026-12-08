import { useState, useEffect } from 'react';
import { CheckSquare } from 'lucide-react';
import CustomSelectDropdown from '../components/CustomSelectDropdown';
import toast from '../utils/toast';

const API_BASE = import.meta.env.VITE_API_BASE || 'https://kaizensprint.onrender.com/api';
const labelClass = 'block text-xs font-semibold text-[#475569] uppercase tracking-wide mb-1.5';
const inputClass = 'w-full rounded-xl border border-slate-300 hover:border-slate-400 bg-white p-3 text-sm text-[#0F172A] focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-slate-900/10 transition-all';
const toDateInputValue = value => {
  const raw = String(value || '').trim();
  const iso = raw.match(/^(\d{4}-\d{2}-\d{2})/);
  if (iso) return iso[1];
  const dmy = raw.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  return dmy ? `${dmy[3]}-${dmy[2]}-${dmy[1]}` : '';
};

export default function EditTaskModal({ task, projects = [], sprints = [], users = [], token, onClose, onUpdated }) {
  const [fetchedUsers, setFetchedUsers] = useState(Array.isArray(users) ? users : []);
  const [fetchedProjects, setFetchedProjects] = useState(Array.isArray(projects) ? projects : []);
  const [fetchedSprints, setFetchedSprints] = useState(Array.isArray(sprints) ? sprints : []);

  useEffect(() => {
    let cancelled = false;
    if (!token) return;
    const headers = { Authorization: `Bearer ${token}` };
    Promise.all([
      fetch(`${API_BASE}/users`, { headers }).then(r => r.json()).catch(() => []),
      fetch(`${API_BASE}/projects`, { headers }).then(r => r.json()).catch(() => []),
      fetch(`${API_BASE}/sprints`, { headers }).then(r => r.json()).catch(() => [])
    ]).then(([uData, pData, sData]) => {
      if (cancelled) return;
      const userList = Array.isArray(uData) ? uData : (uData?.users || []);
      if (Array.isArray(userList)) setFetchedUsers(userList);
      if (Array.isArray(pData)) setFetchedProjects(pData);
      if (Array.isArray(sData)) setFetchedSprints(sData);
    });
    return () => { cancelled = true; };
  }, [token]);

  const [title, setTitle] = useState(task?.title || '');
  const [type, setType] = useState(task?.type || 'task');
  const [projectId, setProjectId] = useState(task?.projectId?._id || task?.projectId || fetchedProjects[0]?._id || '');
  const [sprintId, setSprintId] = useState(task?.sprintId?._id || task?.sprintId || '');
  const [assigneeId, setAssigneeId] = useState(task?.assigneeId?._id || task?.assigneeId || '');
  const [description, setDescription] = useState(task?.description || '');
  const [acceptanceCriteria, setAcceptanceCriteria] = useState(task?.acceptanceCriteria || '');
  const [priority, setPriority] = useState(task?.priority || 'high');
  const [storyPoints, setStoryPoints] = useState(task?.storyPoints ?? 3);
  const [estimatedHours, setEstimatedHours] = useState(task?.estimatedHours ?? '');
  const [startDate, setStartDate] = useState(toDateInputValue(task?.startDate));
  const [dueDate, setDueDate] = useState(toDateInputValue(task?.dueDate));
  const [status, setStatus] = useState(task?.status || 'todo');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const projectOptions = fetchedProjects.map(p => ({
    id: p._id,
    title: p.name,
    subtitle: `Project Key: ${p.key}`
  }));

  const eligibleSprints = fetchedSprints.filter(sprint =>
    String(sprint.projectId?._id || sprint.projectId || '') === String(projectId)
    && ['planned', 'active'].includes(String(sprint.status || '').toLowerCase())
  );

  const handleProjectChange = nextProjectId => {
    if (String(nextProjectId) !== String(projectId)) setSprintId('');
    setProjectId(nextProjectId);
  };

  const assigneeOptions = fetchedUsers.map(u => ({
    id: u._id,
    title: u.name,
    subtitle: u.designation || 'Software Engineer'
  }));

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (!title.trim() || !acceptanceCriteria.trim() || !dueDate || (estimatedHours !== '' && (!Number.isFinite(Number(estimatedHours)) || Number(estimatedHours) < 0))) {
      const msg = 'Complete all required fields and enter a valid estimated-hours value.';
      setError(msg);
      toast.warning(msg);
      return;
    }
    if (sprintId && !eligibleSprints.some(sprint => String(sprint._id) === String(sprintId))) {
      const msg = 'Select a planned or active sprint in this project, or choose No Sprint (Backlog).';
      setError(msg);
      toast.warning(msg);
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch(`${API_BASE}/tasks/${task._id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          title: title.trim(),
          type,
          projectId,
          sprintId: sprintId || null,
          assigneeId: assigneeId || null,
          description: description.trim(),
          acceptanceCriteria: acceptanceCriteria.trim(),
          priority,
          storyPoints: Number(storyPoints),
          estimatedHours: Number(estimatedHours) || 0,
          startDate: startDate || '',
          dueDate,
          status
        })
      });
      const data = await res.json();

      if (res.ok) {
        toast.success('Task updated successfully!');
        if (onUpdated) await onUpdated();
        onClose();
      } else {
        const msg = data.error || 'Failed to update task.';
        setError(msg);
        toast.error(msg);
      }
    } catch {
      const msg = 'Network error while updating task. Please try again.';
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
            <h3 className="text-xl font-bold text-[#0F172A]">Edit Task ({task?.taskId})</h3>
            <p className="text-xs text-[#475569]">Update task attributes, assignment, status, and acceptance criteria.</p>
          </div>
        </div>

        {/* Scrollable Form Body */}
        <div className="flex-1 overflow-y-auto p-6 md:p-8 space-y-4 text-xs">
          {error && (
            <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm font-medium text-rose-700">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} id="edit-task-form" className="space-y-4">
            <div>
              <label className={labelClass}>Task Title *</label>
              <input
                type="text"
                required
                value={title}
                onChange={e => setTitle(e.target.value)}
                className={inputClass}
              />
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className={labelClass}>Project *</label>
                <CustomSelectDropdown
                  options={projectOptions}
                  value={projectId}
                  onChange={handleProjectChange}
                  placeholder="Select project..."
                />
              </div>

              <div>
                <label className={labelClass}>Status</label>
                <select
                  value={status}
                  onChange={e => setStatus(e.target.value)}
                  className={inputClass}
                >
                  <option value="todo">To Do</option>
                  <option value="in_progress">In Progress</option>
                  <option value="review">Review</option>
                  <option value="testing">Testing</option>
                  <option value="done">Done</option>
                </select>
              </div>
            </div>

            <div>
              <label className={labelClass}>Sprint</label>
              <select value={sprintId} onChange={event => setSprintId(event.target.value)} className={inputClass}>
                <option value="">No Sprint (Backlog)</option>
                {eligibleSprints.map(sprint => <option key={sprint._id} value={sprint._id}>{sprint.name} Â· {String(sprint.status || '').toLowerCase()}</option>)}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className={labelClass}>Assignee</label>
                <CustomSelectDropdown
                  options={assigneeOptions}
                  value={assigneeId}
                  onChange={setAssigneeId}
                  placeholder="Select assignee..."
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
              />
            </div>

            <div>
              <label className={labelClass}>Acceptance Criteria *</label>
              <textarea
                rows={3}
                required
                value={acceptanceCriteria}
                onChange={e => setAcceptanceCriteria(e.target.value)}
                className={inputClass}
              />
            </div>

            <div className="grid grid-cols-2 gap-4">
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
                <label className={labelClass}>Estimated Hours</label>
                <input type="number" min="0" step="0.25" value={estimatedHours} onChange={event => setEstimatedHours(event.target.value)} className={inputClass} />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className={labelClass}>Start Date</label>
                <input type="date" value={startDate} onChange={event => setStartDate(event.target.value)} className={inputClass} />
              </div>

              <div>
                <label className={labelClass}>Due Date *</label>
                <input
                  type="date"
                  required
                  value={dueDate}
                  onChange={e => setDueDate(e.target.value)}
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
            form="edit-task-form"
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

