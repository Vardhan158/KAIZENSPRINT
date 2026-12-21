export default function MetricCard({
  title,
  value,
  detail,
  icon,
  iconTone = "blue",
  onClick,
}) {
  const iconStyles = {
    blue: "bg-blue-50 text-blue-600 border-blue-100",
    indigo: "bg-indigo-50 text-indigo-600 border-indigo-100",
    emerald: "bg-emerald-50 text-emerald-600 border-emerald-100",
    amber: "bg-amber-50 text-amber-600 border-amber-100",
    rose: "bg-rose-50 text-rose-600 border-rose-100",
    cyan: "bg-cyan-50 text-cyan-600 border-cyan-100",
  };

  return (
    <div
      onClick={onClick}
      role={onClick ? "button" : undefined}
      tabIndex={onClick ? 0 : undefined}
      className="glass-card p-4 sm:p-5 rounded-2xl relative overflow-hidden bg-white border border-slate-200/80 transition-all duration-300 hover:-translate-y-1 hover:shadow-md hover:border-blue-300 active:scale-[0.99] cursor-pointer group flex flex-col justify-between"
    >
      <div className="flex items-center justify-between mb-3">
        <span className="text-xs font-bold uppercase tracking-wide text-[#475569]">
          {title}
        </span>
        <div
          className={`p-2 rounded-xl border transition-transform duration-300 group-hover:scale-105 ${iconStyles[iconTone] || iconStyles.blue}`}
        >
          {icon}
        </div>
      </div>
      <div>
        <div className="text-2xl sm:text-3xl font-extrabold text-[#0F172A] tracking-tight">
          {value}
        </div>
        <div className="text-[11px] text-[#475569] font-medium mt-0.5">
          {detail}
        </div>
      </div>
    </div>
  );
}
