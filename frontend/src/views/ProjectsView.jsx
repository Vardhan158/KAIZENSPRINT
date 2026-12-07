import { useState, useEffect } from 'react';
import { Plus, Search, FolderPlus, Eye, Pencil, Trash2, CheckCircle2, Clock, Layers, FolderKanban } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { io } from 'socket.io-client';
import CreateProjectModal from '../modals/CreateProjectModal';
import EditProjectModal from '../modals/EditProjectModal';
import ConfirmModal from '../modals/ConfirmModal';
import toast from '../utils/toast';

const API_BASE = import.meta.env.VITE_API_BASE || 'https://kaizensprint.onrender.com/api';
const SOCKET_URL = import.meta.env.VITE_SOCKET_URL || 'https://kaizensprint.onrender.com';

const statusStyle = {
  Active: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  Completed: 'bg-blue-50 text-blue-700 border-blue-200',
  'On Hold': 'bg-amber-50 text-amber-700 border-amber-200',
  Planning: 'bg-purple-50 text-purple-700 border-purple-200'
};

const getInitials = (name = '') => String(name).split(/\s+/).filter(Boolean).slice(0, 2).map(part => part[0]).join('').toUpperCase() || '?';

export default function ProjectsView({ projects = [], users = [], tasks = [], currentUser, token, fetchAllData, loading = false }) {
  const navigate = useNavigate();
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('All');
  const [showCreateProjectModal, setShowCreateProjectModal] = useState(false);
  const [editingProject, setEditingProject] = useState(null);
  const [deletingProject, setDeletingProject] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const safeProjects = Array.isArray(projects) ? projects : [];
  const safeUsers = Array.isArray(users) ? users : [];

  // Real-time Socket.io Sync for projects
  useEffect(() => {
    if (!token) return;
    const socket = io(SOCKET_URL, { auth: { token } });
    socket.on('project_created', fetchAllData);
    socket.on('project_updated', fetchAllData);
    socket.on('project_deleted', fetchAllData);
    return () => socket.disconnect();
  }, [token, fetchAllData]);

  // Compute KPI metrics dynamically from MongoDB records
  const totalProjects = safeProjects.length;
  const activeProjects = safeProjects.filter(p => String(p.status || '').toLowerCase() === 'active').length;
  const completedProjects = safeProjects.filter(p => String(p.status || '').toLowerCase() === 'completed').length;
  const onHoldProjects = safeProjects.filter(p => {
    const st = String(p.status || '').toLowerCase();
    return st === 'on hold' || st === 'on_hold' || st === 'planning';
  }).length;

  // Filter projects by search and status
  const filteredProjects = safeProjects.filter(p => {
    const matchesSearch =
      String(p.name || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
      String(p.key || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
      String(p.description || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
      String(p.lead?.name || '').toLowerCase().includes(searchTerm.toLowerCase());

    const matchesStatus =
      statusFilter === 'All' ||
      String(p.status || '').toLowerCase() === statusFilter.toLowerCase();

    return matchesSearch && matchesStatus;
  });

  const handleDeleteConfirm = async () => {
    if (!deletingProject) return;
    setDeleting(true);

    try {
      const response = await fetch(`${API_BASE}/projects/${deletingProject._id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` }
      });

      if (!response.ok) {
        const payload = await response.json();
        throw new Error(payload.error || 'Failed to delete project.');
      }

      toast.success(`${deletingProject.name} deleted successfully.`);
      setDeletingProject(null);
      await fetchAllData();
    } catch (err) {
      toast.error(err.message || 'Failed to delete project.');
    } finally {
      setDeleting(false);
    }
  };

  const metrics = [
    { label: 'Total Projects', value: totalProjects, icon: FolderKanban, iconClass: 'bg-blue-50 text-[#2563EB]', filterValue: 'All' },
    { label: 'Active', value: activeProjects, icon: Layers, iconClass: 'bg-emerald-50 text-emerald-600', filterValue: 'Active' },
    { label: 'Completed', value: completedProjects, icon: CheckCircle2, iconClass: 'bg-blue-50 text-blue-600', filterValue: 'Completed' },
    { label: 'On Hold', value: onHoldProjects, icon: Clock, iconClass: 'bg-amber-50 text-amber-600', filterValue: 'On Hold' }
  ];

  return (
    <section className="space-y-6 font-sans">
      {/* Header Section */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-2xl font-extrabold tracking-tight text-[#0F172A]">Project Management</h2>
          <p className="mt-1 text-sm text-[#475569]">Create, manage, and track enterprise projects across workspace teams.</p>
        </div>
        {currentUser?.role === 'admin' && (
          <button
            type="button"
            onClick={() => setShowCreateProjectModal(true)}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#2563EB] px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700 focus:outline-none focus:ring-4 focus:ring-blue-100 cursor-pointer"
          >
            <Plus className="h-4 w-4" /> Create Project
          </button>
        )}
      </div>

      {/* Clickable KPI Cards Grid with Active Filter Indicators & Hover Effects */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {metrics.map(({ label, value, icon: Icon, iconClass, filterValue }) => {
          const isActive = statusFilter === filterValue;
          return (
            <article
              key={label}
              onClick={() => setStatusFilter(filterValue)}
              role="button"
              tabIndex={0}
              className={`rounded-2xl border bg-white p-5 shadow-sm transition-all duration-300 hover:-translate-y-1 hover:shadow-md cursor-pointer group relative overflow-hidden focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] ${
                isActive ? 'border-[#2563EB] bg-blue-50/40 shadow-xs' : 'border-slate-200 hover:border-blue-300'
              }`}
            >
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-xs font-bold uppercase tracking-wider text-[#475569] group-hover:text-[#0F172A] transition-colors">{label}</p>
                  <p className="mt-2 text-3xl font-extrabold text-[#0F172A]">
                    {loading ? '—' : value}
                  </p>
                </div>
                <span className={`rounded-xl p-3 transition-transform duration-300 group-hover:scale-110 shadow-xs ${iconClass}`}>
                  <Icon className="h-5 w-5" />
                </span>
              </div>
            </article>
          );
        })}
      </div>

      {/* Main Table Container */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        {/* Controls Bar */}
        <div className="flex flex-col gap-3 border-b border-slate-200 p-5 md:flex-row md:items-center">
          <label className="relative flex-1">
            <span className="sr-only">Search projects</span>
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchTerm}
              onChange={e => setSearchTerm(e.target.value)}
              placeholder="Search by project name, key, lead or description..."
              className="w-full rounded-xl border border-slate-300 bg-white py-2.5 pl-10 pr-4 text-sm text-[#0F172A] placeholder:text-slate-400 focus:border-[#2563EB] focus:outline-none focus:ring-4 focus:ring-blue-100"
            />
          </label>
          <label>
            <span className="sr-only">Filter by status</span>
            <select
              value={statusFilter}
              onChange={e => setStatusFilter(e.target.value)}
              className="w-full min-w-48 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm text-[#0F172A] focus:border-indigo-600 focus:outline-none focus:ring-4 focus:ring-indigo-100"
            >
              <option value="All">All Statuses</option>
              <option value="Active">Active</option>
              <option value="Completed">Completed</option>
              <option value="On Hold">On Hold</option>
              <option value="Planning">Planning</option>
            </select>
          </label>
        </div>

        {/* Skeleton Loading State */}
        {loading && (
          <div className="p-6 space-y-4 animate-pulse">
            <div className="h-10 bg-slate-100 rounded-xl w-full" />
            {[...Array(4)].map((_, i) => (
              <div key={i} className="flex items-center justify-between py-4 border-b border-slate-100">
                <div className="flex items-center gap-4">
                  <div className="w-10 h-10 rounded-full bg-slate-200" />
                  <div className="space-y-2">
                    <div className="h-4 bg-slate-200 rounded w-36" />
                    <div className="h-3 bg-slate-100 rounded w-24" />
                  </div>
                </div>
                <div className="h-4 bg-slate-200 rounded w-28" />
                <div className="h-6 bg-slate-200 rounded-full w-20" />
                <div className="h-8 bg-slate-200 rounded-xl w-24" />
              </div>
            ))}
          </div>
        )}

        {/* Empty State */}
        {!loading && safeProjects.length === 0 && (
          <div className="px-6 py-16 text-center">
            <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-indigo-50 text-[#2563EB]">
              <FolderPlus className="h-6 w-6" />
            </span>
            <h3 className="mt-4 text-lg font-bold text-[#0F172A]">No projects yet</h3>
            <p className="mx-auto mt-2 max-w-md text-sm text-[#475569]">
              Add the first project to start building your organization workspace.
            </p>
            {currentUser?.role === 'admin' && (
              <button
                type="button"
                onClick={() => setShowCreateProjectModal(true)}
                className="mt-5 inline-flex items-center gap-2 rounded-xl bg-[#2563EB] px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 cursor-pointer"
              >
                <Plus className="h-4 w-4" /> Create Project
              </button>
            )}
          </div>
        )}

        {/* Search / Filter Empty State (No Results) */}
        {!loading && safeProjects.length > 0 && filteredProjects.length === 0 && (
          <div className="px-6 py-16 text-center">
            <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-indigo-50 text-[#2563EB]">
              <FolderKanban className="h-6 w-6" />
            </span>
            <h3 className="mt-4 text-lg font-bold text-[#0F172A]">No matching projects</h3>
            <p className="mx-auto mt-2 max-w-md text-sm text-[#475569]">
              Adjust search or status filter to find another project.
            </p>
            <button
              type="button"
              onClick={() => { setSearchTerm(''); setStatusFilter('All'); }}
              className="mt-3 font-bold text-[#2563EB] hover:underline cursor-pointer text-xs"
            >
              Reset filters
            </button>
          </div>
        )}

        {/* Project Records Table */}
        {!loading && filteredProjects.length > 0 && (
          <div className="w-full">
            <table className="w-full table-fixed text-left">
              <colgroup>
                <col className="w-[9%]" />
                <col className="w-[19%]" />
                <col className="w-[16%]" />
                <col className="w-[19%]" />
                <col className="w-[13%]" />
                <col className="w-[11%]" />
                <col className="w-[13%]" />
              </colgroup>
              <thead className="bg-slate-50 text-xs font-bold uppercase tracking-wide text-[#475569]">
                <tr>
                  <th className="px-2 py-3">Project Key</th>
                  <th className="px-2 py-3">Project Name</th>
                  <th className="px-2 py-3">Project Lead</th>
                  <th className="px-2 py-3">Team Members</th>
                  <th className="px-2 py-3">Progress</th>
                  <th className="px-2 py-3">Status</th>
                  <th className="px-2 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredProjects.map(project => {
                  const projStatus = project.status || 'Active';
                  const projTasks = Array.isArray(tasks) ? tasks.filter(t => String(t.projectId?._id || t.projectId) === String(project._id)) : [];
                  const doneCount = projTasks.filter(t => t.status === 'done').length;
                  const ratio = projTasks.length ? Math.round((doneCount / projTasks.length) * 100) : 0;
                  const projectMembers = Array.isArray(project.members) ? project.members : [];
                  const memberDetails = projectMembers.map(member => {
                    if (member && typeof member === 'object') return member;
                    return safeUsers.find(user => String(user._id) === String(member)) || null;
                  }).filter(Boolean);
                  const visibleMembers = memberDetails.slice(0, 3);
                  return (
                    <tr key={project._id} tabIndex={0} className="h-[68px] hover:bg-blue-50/50 focus-within:bg-blue-50/60 transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-inset">
                      <td className="px-2 py-3 align-middle">
                        <span className="inline-flex w-fit max-w-full items-center whitespace-nowrap rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 font-mono text-xs font-bold uppercase text-[#2563EB]">
                          {project.key}
                        </span>
                      </td>
                      <td className="px-2 py-3 align-middle">
                        <span className="block truncate text-sm font-semibold text-[#0F172A]" title={project.name}>{project.name}</span>
                      </td>
                      <td className="px-2 py-3 align-middle">
                        <div className="flex min-w-0 items-center gap-2">
                          {project.lead?.avatar ? (
                            <img src={project.lead.avatar} alt="" className="h-8 w-8 shrink-0 rounded-full object-cover ring-1 ring-slate-200" />
                          ) : (
                            <span aria-hidden="true" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-blue-50 text-[10px] font-bold text-[#2563EB] ring-1 ring-slate-200">{getInitials(project.lead?.name || 'Lead')}</span>
                          )}
                          <span className="truncate whitespace-nowrap text-sm font-medium text-[#0F172A]" title={project.lead?.name || 'Unassigned'}>
                            {project.lead?.name || 'Unassigned'}
                          </span>
                        </div>
                      </td>
                      <td className="px-2 py-3 align-middle">
                        <div className="flex min-w-0 items-center gap-2">
                          <div className="flex shrink-0 items-center pl-1">
                            {visibleMembers.map((member, index) => (
                              <span
                                key={member._id || `${member.email || member.name}-${index}`}
                                title={[member.name, member.email, member.designation].filter(Boolean).join(' · ')}
                                className="relative -ml-2 flex h-7 w-7 shrink-0 items-center justify-center overflow-hidden rounded-full border-2 border-white bg-blue-50 text-[9px] font-bold text-[#2563EB] shadow-sm first:ml-0"
                                style={{ zIndex: visibleMembers.length - index }}
                              >
                                {member.avatar ? <img src={member.avatar} alt="" className="h-full w-full object-cover" /> : getInitials(member.name)}
                              </span>
                            ))}
                            {projectMembers.length > visibleMembers.length && (
                              <span
                                title={memberDetails.slice(3).map(member => [member.name, member.email].filter(Boolean).join(' · ')).join('\n') || `${projectMembers.length - visibleMembers.length} more team members`}
                                className="relative -ml-2 flex h-7 min-w-7 shrink-0 items-center justify-center rounded-full border-2 border-white bg-slate-100 px-1 text-[9px] font-bold text-slate-600 shadow-sm"
                              >
                                +{projectMembers.length - visibleMembers.length}
                              </span>
                            )}
                          </div>
                          <span className="flex h-6 min-w-6 shrink-0 items-center justify-center rounded-full bg-blue-50 px-1.5 text-[10px] font-bold text-[#2563EB]" title={`${projectMembers.length} team ${projectMembers.length === 1 ? 'member' : 'members'}`} aria-label={`${projectMembers.length} team ${projectMembers.length === 1 ? 'member' : 'members'}`}>{projectMembers.length}</span>
                        </div>
                      </td>
                      <td className="px-2 py-3 align-middle">
                        <div className="space-y-1">
                          <div className="flex justify-between text-[11px] font-medium text-[#475569]">
                            <span>{doneCount}/{projTasks.length} done</span>
                            <span className="font-bold text-[#2563EB]">{ratio}%</span>
                          </div>
                          <div className="w-full bg-slate-200 h-2 rounded-full overflow-hidden">
                            <div className="h-full bg-gradient-to-r from-[#2563EB] to-[#4F46E5] rounded-full" style={{ width: `${ratio}%` }} />
                          </div>
                        </div>
                      </td>
                      <td className="px-2 py-3 align-middle">
                        <span className={`inline-flex max-w-full truncate rounded-full border px-2 py-1 text-[11px] font-semibold ${statusStyle[projStatus] || statusStyle.Active}`} title={projStatus}>
                          {projStatus}
                        </span>
                      </td>
                      <td className="px-1 py-3 align-middle text-right">
                        <div className="flex justify-end gap-1">
                          <button
                            type="button"
                            title="View project workspace"
                            onClick={() => navigate(`/admin/projects/${project._id}`)}
                            className="rounded-lg p-1.5 text-[#2563EB] hover:bg-blue-50 cursor-pointer"
                          >
                            <Eye className="h-4 w-4" />
                          </button>
                          {currentUser?.role === 'admin' && (
                            <>
                              <button
                                type="button"
                                title="Edit project"
                                onClick={() => setEditingProject(project)}
                                className="rounded-lg p-1.5 text-indigo-600 hover:bg-indigo-50 cursor-pointer"
                              >
                                <Pencil className="h-4 w-4" />
                              </button>
                              <button
                                type="button"
                                title="Delete project"
                                onClick={() => setDeletingProject(project)}
                                className="rounded-lg p-1.5 text-rose-600 hover:bg-rose-50 cursor-pointer"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modals */}
      {showCreateProjectModal && (
        <CreateProjectModal
          users={safeUsers}
          token={token}
          onClose={() => setShowCreateProjectModal(false)}
          onCreated={fetchAllData}
        />
      )}

      {editingProject && (
        <EditProjectModal
          project={editingProject}
          users={safeUsers}
          token={token}
          onClose={() => setEditingProject(null)}
          onUpdated={fetchAllData}
        />
      )}

      {deletingProject && (
        <ConfirmModal
          isOpen={Boolean(deletingProject)}
          title="Delete Project"
          itemName={deletingProject.name}
          message={`Are you sure you want to delete ${deletingProject.name}?`}
          warning="All associated tasks, sprints, and project records will be permanently removed."
          confirmLabel="Delete Project"
          cancelLabel="Cancel"
          confirmVariant="danger"
          loading={deleting}
          onConfirm={handleDeleteConfirm}
          onClose={() => setDeletingProject(null)}
        />
      )}
    </section>
  );
}
