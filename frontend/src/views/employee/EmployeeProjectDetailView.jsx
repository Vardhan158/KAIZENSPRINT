import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, CalendarDays, Briefcase, Hash, UserRound } from 'lucide-react';
import { formatDate } from '../../utils/dateFormatter';

const API_BASE = import.meta.env.VITE_API_BASE || 'https://kaizensprint.onrender.com/api';

export default function EmployeeProjectDetailView({ token }) {
  const { id } = useParams();
  const [project, setProject] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    const loadProject = async () => {
      setLoading(true);
      setError('');
      try {
        const response = await fetch(`${API_BASE}/v1/projects/${encodeURIComponent(id)}`, {
          headers: { Authorization: `Bearer ${token}` },
          signal: controller.signal
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(response.status === 403 ? 'You are not assigned to this project.' : data.error || 'Unable to load this project.');
        setProject(data);
      } catch (loadError) {
        if (loadError.name !== 'AbortError') setError(loadError.message || 'Unable to load this project.');
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    };
    if (id && token) loadProject();
    else {
      setError('Sign in to view this project.');
      setLoading(false);
    }
    return () => controller.abort();
  }, [id, token]);

  if (loading) return <div className="rounded-2xl border border-slate-200 bg-white p-8 text-sm text-slate-500 shadow-sm" role="status">Loading project…</div>;
  if (error || !project) return (
    <section className="rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
      <p className="text-sm font-semibold text-slate-700">{error || 'Project not found.'}</p>
      <Link to="/employee/projects" className="mt-4 inline-flex items-center gap-2 text-sm font-semibold text-blue-600 hover:text-blue-700"><ArrowLeft className="h-4 w-4" />Back to my projects</Link>
    </section>
  );

  const lead = project.lead && typeof project.lead === 'object' ? project.lead : null;
  return (
    <div className="space-y-5 font-sans">
      <Link to="/employee/projects" className="inline-flex items-center gap-2 text-sm font-semibold text-blue-600 hover:text-blue-700"><ArrowLeft className="h-4 w-4" />Back to my projects</Link>
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        <div className="flex flex-wrap items-center gap-3">
          <span className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-1 text-xs font-bold uppercase tracking-wide text-blue-700">{project.key}</span>
          <span className="rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">{project.status || 'Active'}</span>
          {project.priority && <span className="rounded-full border border-indigo-200 bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-700">{project.priority} priority</span>}
        </div>
        <h1 className="mt-4 text-2xl font-extrabold tracking-tight text-slate-900">{project.name}</h1>
        <p className="mt-3 whitespace-pre-wrap break-words text-sm leading-6 text-slate-600">{project.description || 'No project description has been added.'}</p>
        <div className="mt-6 grid gap-3 border-t border-slate-100 pt-5 sm:grid-cols-2">
          <div className="flex items-center gap-3 rounded-xl bg-slate-50 p-4"><CalendarDays className="h-4 w-4 text-blue-600" /><div><p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Project timeline</p><p className="mt-1 text-sm font-semibold text-slate-800">{formatDate(project.startDate)} – {formatDate(project.endDate)}</p></div></div>
          <div className="flex items-center gap-3 rounded-xl bg-slate-50 p-4"><Briefcase className="h-4 w-4 text-blue-600" /><div><p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Methodology</p><p className="mt-1 text-sm font-semibold text-slate-800">{project.methodology || 'Not specified'}</p></div></div>
          <div className="flex items-center gap-3 rounded-xl bg-slate-50 p-4"><Hash className="h-4 w-4 text-blue-600" /><div><p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Project key</p><p className="mt-1 text-sm font-semibold text-slate-800">{project.key}</p></div></div>
          {lead && <div className="flex items-center gap-3 rounded-xl bg-slate-50 p-4"><UserRound className="h-4 w-4 text-blue-600" /><div><p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Project lead</p><p className="mt-1 text-sm font-semibold text-slate-800">{lead.name}</p></div></div>}
        </div>
      </section>
    </div>
  );
}
