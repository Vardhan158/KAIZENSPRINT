import { useParams, Link } from 'react-router-dom';
import { Briefcase, Kanban, CheckSquare, Zap, ArrowLeft, ListTodo, CircleCheck, Users, Rocket, CalendarDays, Gauge, Mail, Hash } from 'lucide-react';
import KanbanBoardView from '../KanbanBoardView';
import TaskBacklogView from '../TaskBacklogView';
import { formatDate } from '../../utils/dateFormatter';

const getInitials = (name = '') => String(name).split(/\s+/).filter(Boolean).slice(0, 2).map(part => part[0]).join('').toUpperCase() || '?';

function ProjectOverviewSkeleton() {
  return (
    <div className="space-y-5 animate-pulse" aria-label="Loading project overview" role="status">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[...Array(4)].map((_, index) => <div key={index} className="h-28 rounded-2xl border border-slate-200 bg-gradient-to-br from-slate-100 to-white" />)}
      </div>
      <div className="h-32 rounded-2xl border border-slate-200 bg-white p-6"><div className="h-4 w-40 rounded bg-slate-100" /><div className="mt-5 h-3 rounded-full bg-slate-100" /></div>
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-3"><div className="h-64 rounded-2xl border border-slate-200 bg-white xl:col-span-2" /><div className="h-64 rounded-2xl border border-slate-200 bg-white" /></div>
    </div>
  );
}

function InfoItem({ icon: Icon, label, value }) {
  return (
    <div className="flex min-w-0 items-start gap-3 rounded-xl border border-slate-100 bg-slate-50/70 p-3">
      <span className="mt-0.5 rounded-lg bg-white p-2 text-[#2563EB] shadow-sm ring-1 ring-slate-100"><Icon className="h-4 w-4" /></span>
      <div className="min-w-0">
        <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">{label}</p>
        <p className="mt-1 break-words text-xs font-semibold text-slate-800">{value || 'Not specified'}</p>
      </div>
    </div>
  );
}

const statusStyle = {
  Active: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  Completed: 'bg-blue-50 text-blue-700 border-blue-200',
  'On Hold': 'bg-amber-50 text-amber-700 border-amber-200',
  Planning: 'bg-purple-50 text-purple-700 border-purple-200'
};
const priorityStyle = {
  Low: 'bg-slate-50 text-slate-600 border-slate-200',
  Medium: 'bg-blue-50 text-blue-700 border-blue-200',
  High: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  Critical: 'bg-violet-50 text-violet-700 border-violet-200',
  'Not set': 'bg-slate-50 text-slate-600 border-slate-200'
};

export default function ProjectDetailView({ projects = [], tasks = [], sprints = [], users = [], currentUser, fetchAllData, token, subTab = 'overview', loading = false }) {
  const { id } = useParams();
  const project = projects.find(p => p._id === id || p.key === id) || projects[0];

  if (loading && subTab === 'overview') return <ProjectOverviewSkeleton />;

  if (!project) {
    return (
      <div className="p-8 text-center text-[#475569] space-y-4">
        <p>Project not found.</p>
        <Link to="/admin/projects" className="text-[#2563EB] underline text-sm font-semibold">Back to Projects Workspace</Link>
      </div>
    );
  }

  const projectTasks = tasks.filter(t => String(t.projectId?._id || t.projectId) === String(project._id));
  const projectSprints = sprints.filter(s => String(s.projectId?._id || s.projectId) === String(project._id));
  const completedTasks = projectTasks.filter(task => String(task.status || '').toLowerCase() === 'done').length;
  const progress = projectTasks.length ? Math.round((completedTasks / projectTasks.length) * 100) : 0;
  const activeSprints = projectSprints.filter(sprint => String(sprint.status || '').toLowerCase() === 'active').length;
  const projectMembers = (Array.isArray(project.members) ? project.members : []).map(member => {
    if (member && typeof member === 'object') return member;
    return users.find(user => String(user._id) === String(member)) || null;
  }).filter(Boolean);
  const leadId = String(project.lead?._id || project.lead || '');
  const projectLead = project.lead && typeof project.lead === 'object'
    ? project.lead
    : users.find(user => String(user._id) === leadId);
  const teamMembers = projectLead && !projectMembers.some(member => String(member._id) === leadId)
    ? [projectLead, ...projectMembers]
    : projectMembers;
  const projectMetrics = [
    { label: 'Total Tasks', value: projectTasks.length, icon: ListTodo, tone: 'text-blue-600 bg-blue-50', accent: 'from-blue-50/80' },
    { label: 'Completed Tasks', value: completedTasks, icon: CircleCheck, tone: 'text-emerald-600 bg-emerald-50', accent: 'from-emerald-50/80' },
    { label: 'Active Sprints', value: activeSprints, icon: Rocket, tone: 'text-indigo-600 bg-indigo-50', accent: 'from-indigo-50/80' },
    { label: 'Team Members', value: teamMembers.length, icon: Users, tone: 'text-violet-600 bg-violet-50', accent: 'from-violet-50/80' }
  ];

  return (
    <div className="space-y-6 pb-12 font-sans">
      {/* Top Header */}
      <div className="rounded-2xl p-6 border border-slate-200 bg-white shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-2">
          <div className="flex items-center space-x-3">
            <Link to="/admin/projects" className="p-2 rounded-xl bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-slate-900 transition">
              <ArrowLeft className="w-4 h-4" />
            </Link>
            <span className="font-mono text-xs font-bold text-[#2563EB] bg-blue-50 px-3 py-1 rounded-md border border-blue-200 uppercase">
              {project.key}
            </span>
            <h2 className="text-2xl font-extrabold text-[#0F172A]">{project.name}</h2>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className={`rounded-full border px-3 py-1 text-xs font-semibold ${priorityStyle[project.priority] || priorityStyle['Not set']}`}>
            {project.priority || 'Not set'} Priority
          </span>
          <span className={`rounded-full border px-3 py-1 text-xs font-bold ${statusStyle[project.status] || statusStyle.Active}`}>
            {project.status || 'Active'}
          </span>
        </div>
      </div>

      {/* Sub Tab Navigation */}
      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-slate-200 bg-white p-2 shadow-sm">
        <Link
          to={`/admin/projects/${project._id}`}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-semibold transition duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-300 ${
            subTab === 'overview'
              ? 'border border-blue-200 bg-gradient-to-r from-blue-50 to-indigo-50 text-[#2563EB] font-bold shadow-sm'
              : 'text-slate-500 hover:bg-slate-50 hover:text-slate-900'
          }`}
        >
          <Briefcase className="w-4 h-4" />
          <span>Overview</span>
        </Link>
        <Link
          to={`/admin/projects/${project._id}/backlog`}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-semibold transition duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-300 ${
            subTab === 'backlog'
              ? 'border border-blue-200 bg-gradient-to-r from-blue-50 to-indigo-50 text-[#2563EB] font-bold shadow-sm'
              : 'text-slate-500 hover:bg-slate-50 hover:text-slate-900'
          }`}
        >
          <CheckSquare className="w-4 h-4" />
          <span>Project Backlog</span>
        </Link>
        <Link
          to={`/admin/projects/${project._id}/sprints`}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-semibold transition duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-300 ${
            subTab === 'sprints'
              ? 'border border-blue-200 bg-gradient-to-r from-blue-50 to-indigo-50 text-[#2563EB] font-bold shadow-sm'
              : 'text-slate-500 hover:bg-slate-50 hover:text-slate-900'
          }`}
        >
          <Zap className="w-4 h-4" />
          <span>Sprint Planning</span>
        </Link>
        <Link
          to={`/admin/projects/${project._id}/board`}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-semibold transition duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-300 ${
            subTab === 'board'
              ? 'border border-blue-200 bg-gradient-to-r from-blue-50 to-indigo-50 text-[#2563EB] font-bold shadow-sm'
              : 'text-slate-500 hover:bg-slate-50 hover:text-slate-900'
          }`}
        >
          <Kanban className="w-4 h-4" />
          <span>Scrum Board</span>
        </Link>
      </div>

      {/* View Switch */}
      {subTab === 'overview' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {projectMetrics.map(({ label, value, icon: Icon, tone, accent }) => (
              <article key={label} className={`group relative overflow-hidden rounded-2xl border border-slate-200 bg-gradient-to-br ${accent} via-white to-white p-5 shadow-sm transition duration-200 hover:-translate-y-0.5 hover:border-blue-200 hover:shadow-md motion-reduce:transform-none motion-reduce:transition-none`}>
                <div aria-hidden="true" className="absolute -right-7 -top-8 h-24 w-24 rounded-full bg-white/70 blur-2xl" />
                <div className="relative flex items-start justify-between gap-3">
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500">{label}</p>
                    <p className="mt-3 text-3xl font-extrabold tabular-nums tracking-tight text-slate-900">{value}</p>
                  </div>
                  <span className={`rounded-xl p-2.5 ${tone} transition-transform duration-200 group-hover:scale-105 motion-reduce:transform-none`}><Icon className="h-5 w-5" /></span>
                </div>
              </article>
            ))}
          </div>

          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500">Delivery progress</p>
                <h3 className="mt-1 text-base font-bold text-slate-900">Overall project progress</h3>
              </div>
              <div className="text-right">
                <span className="text-2xl font-extrabold tabular-nums text-[#2563EB]">{progress}%</span>
                <p className="text-xs text-slate-500">{completedTasks} of {projectTasks.length} tasks complete</p>
              </div>
            </div>
            <div className="mt-4 h-3 overflow-hidden rounded-full bg-slate-100 ring-1 ring-inset ring-slate-200/80">
              <div className="h-full rounded-full bg-gradient-to-r from-[#2563EB] via-indigo-500 to-violet-500 transition-[width] duration-500 ease-out motion-reduce:transition-none" style={{ width: `${progress}%` }} />
            </div>
            {projectTasks.length === 0 && <p className="mt-3 text-xs text-slate-500">Progress will appear when tasks are added to this project.</p>}
          </section>

          <div className="grid min-w-0 grid-cols-1 gap-5 xl:grid-cols-3">
            <section className="min-w-0 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6 xl:col-span-2">
              <div className="mb-5 flex items-start justify-between gap-3">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#2563EB]">Workspace</p>
                  <h3 className="mt-1 text-base font-bold text-slate-900">Project information</h3>
                </div>
                <span className={`rounded-full border px-3 py-1 text-[11px] font-semibold ${priorityStyle[project.priority] || priorityStyle['Not set']}`}>{project.priority || 'Not set'} priority</span>
              </div>
              <p className="whitespace-pre-wrap break-words text-sm leading-6 text-slate-600">{project.description || 'No project description has been added.'}</p>
              <div className="mt-5 grid grid-cols-1 gap-3 border-t border-slate-100 pt-5 sm:grid-cols-2">
                <InfoItem icon={CalendarDays} label="Project timeline" value={`${formatDate(project.startDate)} – ${formatDate(project.endDate)}`} />
                <InfoItem icon={Gauge} label="Methodology" value={project.methodology || 'Not specified'} />
                <InfoItem icon={Briefcase} label="Project status" value={project.status || 'Active'} />
                <InfoItem icon={Hash} label="Project key" value={project.key} />
              </div>
            </section>

            <section className="min-w-0 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
              <div className="mb-4 flex items-center justify-between gap-3">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-violet-600">People</p>
                  <h3 className="mt-1 text-base font-bold text-slate-900">Project team</h3>
                </div>
                <span className="rounded-full bg-violet-50 px-2.5 py-1 text-xs font-bold tabular-nums text-violet-700">{teamMembers.length} {teamMembers.length === 1 ? 'member' : 'members'}</span>
              </div>
              {teamMembers.length > 0 ? (
                <div className="grid grid-cols-1 gap-3">
                  {teamMembers.map((member, index) => {
                    const isLead = String(member._id) === leadId;
                    return (
                      <article key={member._id || `${member.email || member.name}-${index}`} className={`group flex min-w-0 items-center gap-3 rounded-xl border p-3 transition duration-150 hover:-translate-y-px hover:shadow-sm motion-reduce:transform-none motion-reduce:transition-none ${isLead ? 'border-blue-200 bg-gradient-to-r from-blue-50/80 to-indigo-50/40' : 'border-slate-200 bg-slate-50/60 hover:border-slate-300'}`}>
                        {member.avatar ? <img src={member.avatar} alt="" className="h-10 w-10 shrink-0 rounded-full object-cover ring-2 ring-white shadow-sm" /> : <span aria-hidden="true" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-blue-100 text-xs font-bold text-[#2563EB] ring-2 ring-white shadow-sm">{getInitials(member.name)}</span>}
                        <div className="min-w-0 flex-1">
                          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                            <p className="max-w-full truncate text-xs font-bold text-slate-900">{member.name || 'Team Member'}</p>
                            {isLead && <span className="inline-flex shrink-0 items-center rounded-full border border-blue-200 bg-white px-2 py-0.5 text-[9px] font-bold uppercase tracking-wide text-[#2563EB]">Project Lead</span>}
                          </div>
                          <p className="mt-0.5 truncate text-[10px] text-slate-500">{member.designation || 'Team Member'}{member.employeeId ? ` · ${member.employeeId}` : ''}</p>
                          {member.email && <p className="mt-1 flex min-w-0 items-center gap-1 truncate text-[10px] text-slate-500"><Mail className="h-3 w-3 shrink-0" /><span className="truncate">{member.email}</span></p>}
                        </div>
                      </article>
                    );
                  })}
                </div>
              ) : (
                <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/60 px-4 py-8 text-center text-xs text-slate-500">No team members are assigned yet.</div>
              )}
            </section>
          </div>
        </div>
      )}

      {subTab === 'backlog' && (
        <TaskBacklogView tasks={projectTasks} users={users} sprints={sprints} token={token} fetchAllData={fetchAllData} />
      )}

      {subTab === 'sprints' && (
        <div className="rounded-2xl p-8 border border-slate-200 bg-white shadow-sm space-y-6">
          <h3 className="text-lg font-bold text-[#0F172A]">Sprints for {project.name}</h3>
          {projectSprints.length === 0 ? (
            <p className="text-xs text-[#475569]">No active or planned sprints configured for this project.</p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {projectSprints.map(s => (
                <Link key={s._id} to={`/admin/projects/${project._id}/sprints/${s._id}`} className="block group p-5 rounded-2xl border border-slate-200 bg-slate-50/50 hover:border-[#2563EB] hover:bg-white shadow-xs transition space-y-2">
                  <span className="text-xs font-mono font-bold text-[#2563EB] bg-blue-50 px-2 py-0.5 rounded border border-blue-200">{s.sprintId || 'SPRINT-1'}</span>
                  <h4 className="font-bold text-[#0F172A] text-sm group-hover:text-[#2563EB] transition-colors">{s.name}</h4>
                  <p className="text-xs text-[#475569]">Goal: {s.goal || 'No goal set'}</p>
                  <div className="flex justify-between items-center text-xs pt-2 border-t border-slate-200">
                    <span className="text-[#475569]">{formatDate(s.startDate)} - {formatDate(s.endDate)}</span>
                    <span className="bg-emerald-50 text-emerald-700 border border-emerald-200 px-2.5 py-0.5 rounded-full font-bold uppercase text-[10px]">{s.status || 'Active'}</span>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </div>
      )}

      {subTab === 'board' && (
        <KanbanBoardView tasks={projectTasks} sprints={projectSprints} currentUser={currentUser} fetchAllData={fetchAllData} token={token} />
      )}
    </div>
  );
}
