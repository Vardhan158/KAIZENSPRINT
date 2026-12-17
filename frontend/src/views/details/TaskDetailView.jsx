import { useParams, Link } from 'react-router-dom';
import { ArrowLeft, Lock, Crown, BookOpen, CheckSquare, Bug, GitCommit, Sparkles } from 'lucide-react';
import { getTaskAssignees } from '../../utils/taskAssignees';

const priorityColors = {
  low: 'bg-slate-100 text-slate-700 border-slate-200',
  medium: 'bg-blue-50 text-blue-700 border-blue-200',
  high: 'bg-amber-50 text-amber-700 border-amber-200',
  urgent: 'bg-rose-50 text-rose-700 border-rose-200',
  critical: 'bg-purple-50 text-purple-700 border-purple-200'
};

const statusColors = {
  todo: 'bg-slate-100 text-slate-700 border-slate-200',
  in_progress: 'bg-blue-50 text-blue-700 border-blue-200',
  review: 'bg-amber-50 text-amber-700 border-amber-200',
  testing: 'bg-purple-50 text-purple-700 border-purple-200',
  done: 'bg-emerald-50 text-emerald-700 border-emerald-200'
};

const issueTypeConfig = {
  epic: { label: 'Epic', icon: Crown, style: 'border-purple-200 bg-purple-50 text-purple-700' },
  story: { label: 'Story', icon: BookOpen, style: 'border-blue-200 bg-blue-50 text-blue-700' },
  task: { label: 'Task', icon: CheckSquare, style: 'border-slate-200 bg-slate-50 text-slate-700' },
  bug: { label: 'Bug', icon: Bug, style: 'border-rose-200 bg-rose-50 text-rose-700' },
  subtask: { label: 'Subtask', icon: GitCommit, style: 'border-indigo-200 bg-indigo-50 text-indigo-700' },
  improvement: { label: 'Improvement', icon: Sparkles, style: 'border-emerald-200 bg-emerald-50 text-emerald-700' }
};

export default function TaskDetailView({ tasks = [], users = [], sprints = [], token, fetchAllData }) {
  const { id } = useParams();
  const task = tasks.find(t => t._id === id || t.taskId === id) || tasks[0];
  const taskSprint = task && (sprints.find(sprint => String(sprint._id) === String(task.sprintId?._id || task.sprintId || '')) || task.sprintId);
  const assignees = getTaskAssignees(task, users);
  const completionByAssignee = new Map((task?.assigneeCompletions || []).map(item => [String(item.user?._id || item.user), Boolean(item.completed)]));

  if (!task) {
    return (
      <div className="p-12 text-center text-[#475569] space-y-4">
        <p className="text-base font-semibold">Task not found.</p>
        <Link to="/admin/tasks" className="text-[#2563EB] underline text-sm font-semibold">Back to Backlog</Link>
      </div>
    );
  }

  const isEpic = String(task.type || '').toLowerCase() === 'epic';
  const typeConfig = issueTypeConfig[String(task.type || 'task').toLowerCase()] || issueTypeConfig.task;
  const TypeIcon = typeConfig.icon;

  const parentEpic = task.parentTaskId && typeof task.parentTaskId === 'object'
    ? task.parentTaskId
    : tasks.find(t => String(t._id || t.id) === String(task.parentTaskId));

  const childIssues = tasks.filter(t => String(t.parentTaskId?._id || t.parentTaskId || '') === String(task._id));
  const completedChildren = childIssues.filter(t => String(t.status || '').toLowerCase() === 'done').length;
  const epicProgress = childIssues.length ? Math.round((completedChildren / childIssues.length) * 100) : 0;

  const hasStoryPoints = task.storyPoints !== undefined && task.storyPoints !== null && Number(task.storyPoints) > 0;
  const storyPointsDisplay = hasStoryPoints ? `${task.storyPoints} pts` : 'Not set';

  const hasEstimate = task.estimatedHours !== undefined && task.estimatedHours !== null && task.estimatedHours !== '' && Number(task.estimatedHours) > 0;
  const estimateDisplay = hasEstimate ? `${task.estimatedHours}h` : 'Not set';

  return (
    <div className="space-y-6 pb-12 font-sans">
      {/* Header */}
      <div className="rounded-2xl p-6 border border-slate-200 bg-white shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center space-x-4">
          <Link to="/admin/tasks" className="p-2 rounded-xl bg-slate-100 text-slate-600 hover:bg-slate-200 transition">
            <ArrowLeft className="w-4 h-4" />
          </Link>
          <div>
            <div className="flex items-center space-x-3 flex-wrap gap-y-2">
              <span className="font-mono text-xs font-bold text-[#2563EB] bg-blue-50 px-3 py-1 rounded-md border border-blue-200 uppercase">
                {task.taskId || 'TASK'}
              </span>
              <span className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-bold uppercase tracking-wide ${typeConfig.style}`}>
                <TypeIcon className="w-3.5 h-3.5" /> {typeConfig.label}
              </span>
              {!isEpic && (
                <span className={`text-xs px-2.5 py-1 rounded-full font-semibold uppercase border ${statusColors[task.status] || statusColors.todo}`}>
                  {String(task.status || 'todo').replace('_', ' ')}
                </span>
              )}
              {String(taskSprint?.status || '').toLowerCase() === 'completed' && <span title="Task locked because the sprint is completed." aria-label="Task locked because the sprint is completed." className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-1.5 text-slate-500"><Lock className="h-3.5 w-3.5" /></span>}
            </div>
            <h2 className="text-2xl font-extrabold text-[#0F172A] mt-1">{task.title}</h2>
          </div>
        </div>

        <div className="flex items-center space-x-3">
          <span className={`text-xs border px-3 py-1 rounded-full font-bold uppercase ${priorityColors[task.priority] || priorityColors.medium}`}>
            Priority: {task.priority || 'Medium'}
          </span>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {/* Left Column: Description & Acceptance Criteria */}
        <div className="md:col-span-2 space-y-6">
          <div className="rounded-2xl p-6 border border-slate-200 bg-white shadow-sm space-y-4">
            <h3 className="font-bold text-[#0F172A] text-sm uppercase tracking-wider">Description</h3>
            <p className="text-xs text-[#475569] leading-relaxed whitespace-pre-wrap">
              {task.description || 'No description provided for this item.'}
            </p>
          </div>

          {!isEpic && (
            <div className="rounded-2xl p-6 border border-slate-200 bg-white shadow-sm space-y-4">
              <h3 className="font-bold text-[#0F172A] text-sm uppercase tracking-wider">Acceptance Criteria</h3>
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 text-xs text-[#0F172A] leading-relaxed whitespace-pre-wrap">
                {task.acceptanceCriteria || 'No acceptance criteria specified.'}
              </div>
            </div>
          )}

          {isEpic && (
            <div className="rounded-2xl p-6 border border-slate-200 bg-white shadow-sm space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="font-bold text-[#0F172A] text-sm uppercase tracking-wider">Epic Progress & Child Issues</h3>
                <span className="text-xs font-extrabold text-[#2563EB]">{epicProgress}% ({completedChildren}/{childIssues.length} complete)</span>
              </div>
              <div className="h-2.5 overflow-hidden rounded-full bg-slate-100">
                <div className="h-full rounded-full bg-gradient-to-r from-purple-600 to-indigo-600 transition-all duration-300" style={{ width: `${epicProgress}%` }} />
              </div>
              {childIssues.length > 0 ? (
                <div className="space-y-2 pt-2">
                  {childIssues.map(child => (
                    <Link key={child._id} to={`/admin/tasks/${child._id}`} className="flex items-center justify-between p-3 rounded-xl border border-slate-200 bg-slate-50/60 hover:bg-white hover:border-blue-200 transition">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="font-mono text-[10px] font-bold text-[#2563EB]">{child.taskId}</span>
                        <span className="text-xs font-semibold text-slate-800 truncate">{child.title}</span>
                      </div>
                      <span className="text-[10px] uppercase font-bold px-2 py-0.5 rounded-full border border-slate-200 bg-white text-slate-600">{child.status || 'todo'}</span>
                    </Link>
                  ))}
                </div>
              ) : (
                <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/60 px-4 py-8 text-center text-xs text-slate-500">
                  No child issues linked yet.
                </div>
              )}
            </div>
          )}

          {/* Comments & History */}
          <div className="rounded-2xl p-6 border border-slate-200 bg-white shadow-sm space-y-4">
            <h3 className="font-bold text-[#0F172A] text-sm">Activity & Comments ({task.comments?.length || 0})</h3>
            <div className="space-y-3">
              {task.comments && task.comments.length > 0 ? (
                task.comments.map((c, i) => (
                  <div key={i} className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs space-y-1">
                    <div className="flex justify-between items-center text-[10px] text-[#475569]">
                      <span className="font-bold text-[#0F172A]">{c.author?.name || 'User'}</span>
                      <span>{new Date(c.createdAt || Date.now()).toLocaleString()}</span>
                    </div>
                    <p className="text-[#0F172A]">{c.text}</p>
                  </div>
                ))
              ) : (
                <p className="text-xs text-[#475569]">No comments yet.</p>
              )}
            </div>
          </div>
        </div>

        {/* Right Column: Task Metadata & Properties */}
        <div className="space-y-6">
          <div className="rounded-2xl p-6 border border-slate-200 bg-white shadow-sm space-y-4">
            <h3 className="font-bold text-[#0F172A] text-sm">{isEpic ? 'Epic Properties' : 'Task Properties'}</h3>
            <div className="space-y-3 text-xs">
              <div className="flex justify-between pb-2 border-b border-slate-100">
                <span className="text-[#475569]">Project:</span>
                <span className="font-bold text-[#0F172A]">{task.projectId?.name || 'General Project'}</span>
              </div>
              <div className="flex justify-between pb-2 border-b border-slate-100">
                <span className="text-[#475569]">Sprint:</span>
                <span className="font-bold text-[#2563EB]">{task.sprintId?.name || 'Backlog'}</span>
              </div>
              {!isEpic && (
                <div className="flex justify-between pb-2 border-b border-slate-100">
                  <span className="text-[#475569]">Parent Epic:</span>
                  {parentEpic ? (
                    <Link to={`/admin/tasks/${parentEpic._id || parentEpic.id}`} className="font-bold text-[#2563EB] hover:underline truncate max-w-[180px]" title={parentEpic.title}>
                      {parentEpic.taskId}: {parentEpic.title}
                    </Link>
                  ) : (
                    <span className="font-medium text-slate-500">No Parent Epic</span>
                  )}
                </div>
              )}
              {!isEpic && (
                <>
                  <div className="flex justify-between pb-2 border-b border-slate-100">
                    <span className="text-[#475569]">Story Points:</span>
                    <span className="font-bold text-[#0F172A]">{storyPointsDisplay}</span>
                  </div>
                  <div className="flex justify-between pb-2 border-b border-slate-100">
                    <span className="text-[#475569]">Est. Hours:</span>
                    <span className="font-bold text-[#0F172A]">{estimateDisplay}</span>
                  </div>
                </>
              )}
              <div className="flex justify-between pb-2 border-b border-slate-100">
                <span className="text-[#475569]">Due Date:</span>
                <span className="font-bold text-amber-700">{task.dueDate || 'Not set'}</span>
              </div>
              <div className="flex justify-between pb-2 border-b border-slate-100">
                <span className="text-[#475569]">Dependencies:</span>
                <span className="font-mono font-semibold text-rose-600">{task.dependencies || 'None'}</span>
              </div>
            </div>

            <div className="pt-4 border-t border-slate-200 space-y-3">
              <div>
                <span className="text-[11px] font-semibold text-[#475569] uppercase block mb-1">Assignees</span>
                {assignees.length ? <div className="space-y-2">{assignees.map(assignee => {
                  const completed = completionByAssignee.get(String(assignee._id || assignee.id));
                  return <div key={String(assignee._id || assignee.id)} className="flex items-center space-x-2.5 p-2 rounded-xl bg-slate-50 border border-slate-200">
                    <img src={assignee.avatar || 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150'} alt={assignee.name} className="w-7 h-7 rounded-full object-cover" />
                    <div className="min-w-0 flex-1"><p className="text-xs font-bold text-[#0F172A]">{assignee.name}</p><p className="text-[10px] text-[#475569]">{assignee.designation || 'Engineer'}</p></div>
                    <span className={`text-[10px] font-semibold ${completed ? 'text-emerald-600' : 'text-slate-500'}`}>{completed ? 'Complete' : 'Pending'}</span>
                  </div>;
                })}</div> : <span className="text-xs text-[#475569]">{isEpic ? 'No assignees (Optional)' : 'Unassigned'}</span>}
              </div>

              {!isEpic && (
                <div>
                  <span className="text-[11px] font-semibold text-[#475569] uppercase block mb-1">Reviewer</span>
                  {task.reviewerId ? (
                    <div className="flex items-center space-x-2.5 p-2 rounded-xl bg-slate-50 border border-slate-200">
                      <img src={task.reviewerId.avatar || 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150'} alt={task.reviewerId.name} className="w-7 h-7 rounded-full object-cover" />
                      <div>
                        <p className="text-xs font-bold text-[#0F172A]">{task.reviewerId.name}</p>
                        <p className="text-[10px] text-[#475569]">{task.reviewerId.designation || 'Reviewer'}</p>
                      </div>
                    </div>
                  ) : <span className="text-xs text-[#475569]">No Reviewer</span>}
                </div>
              )}

              {task.labels && task.labels.length > 0 && (
                <div>
                  <span className="text-[11px] font-semibold text-[#475569] uppercase block mb-1.5">Labels</span>
                  <div className="flex flex-wrap gap-1.5">
                    {task.labels.map((l, idx) => (
                      <span key={idx} className="text-[10px] bg-indigo-50 text-indigo-700 border border-indigo-200 px-2.5 py-0.5 rounded-md font-medium">
                        {l}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
