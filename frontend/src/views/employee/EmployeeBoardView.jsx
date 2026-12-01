export default function EmployeeBoardView({ currentUser, tasks = [] }) {
  const userId = currentUser?.id || currentUser?._id;
  const myTasks = tasks.filter(task => String(task.assigneeId?._id || task.assigneeId || '') === String(userId || ''));
  const columns = [['To Do', ['todo', 'backlog']], ['In Progress', ['in_progress']], ['In Review', ['review']], ['Completed', ['done']]];
  return <div className="space-y-6 font-sans">
    <div className="rounded-2xl p-6 border border-slate-200 bg-white shadow-sm"><h2 className="text-2xl font-extrabold text-[#0F172A]">Sprint Kanban Board</h2><p className="text-xs text-[#475569] mt-1">View your assigned tasks by workflow stage.</p></div>
    <div className="grid grid-cols-1 md:grid-cols-4 gap-6">{columns.map(([title, statuses]) => { const items = myTasks.filter(task => statuses.includes(task.status)); return <div key={title} className="rounded-2xl p-5 border border-slate-200 bg-white shadow-sm space-y-4"><div className="flex items-center justify-between border-b border-slate-200 pb-3"><h4 className="font-bold text-[#0F172A] text-sm">{title}</h4><span className="text-xs font-mono bg-blue-50 text-[#2563EB] border border-blue-200 px-2.5 py-0.5 rounded-full font-bold">{items.length}</span></div><div className="space-y-3">{items.map(task => <div key={task._id} className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 space-y-2 shadow-xs"><span className="text-xs font-bold text-[#2563EB] bg-blue-50 px-2 py-0.5 rounded border border-blue-200">{task.taskId}</span><h5 className="font-bold text-[#0F172A] text-xs">{task.title}</h5><span className="text-[10px] text-[#475569]">Due: {task.dueDate || '—'}</span></div>)}</div></div>; })}</div>
  </div>;
}
