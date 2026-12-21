import { useState } from "react";
import {
  Bug,
  Plus,
  Search,
  ShieldCheck,
  Clock3,
  AlertTriangle,
  Eye,
} from "lucide-react";
import toast from "../utils/toast";
import BugDetailModal from "../modals/BugDetailModal";

const API_BASE =
  import.meta.env.VITE_API_BASE || "https://kaizensprint.onrender.com/api";
const workflowSteps = [
  "Open",
  "Reported",
  "Triaged",
  "Assigned",
  "In Progress",
  "Resolved",
  "Retesting",
  "Verified",
  "Closed",
  "Reopened",
  "Duplicate",
  "Rejected",
];

const severityStyle = {
  Minor: "bg-slate-100 text-slate-700 border-slate-200 font-medium",
  Major: "bg-blue-50 text-blue-700 border-blue-200 font-medium",
  Critical: "bg-amber-50 text-amber-700 border-amber-200 font-medium",
  Blocker: "bg-rose-50 text-rose-700 border-rose-200 font-semibold",
};

const statusStyle = {
  Reported: "bg-slate-100 text-slate-700 border-slate-200 font-medium",
  Triaged: "bg-blue-50 text-blue-700 border-blue-200 font-medium",
  Assigned: "bg-indigo-50 text-indigo-700 border-indigo-200 font-medium",
  "In Progress": "bg-purple-50 text-purple-700 border-purple-200 font-medium",
  Retesting: "bg-amber-50 text-amber-700 border-amber-200 font-medium",
  Resolved: "bg-cyan-50 text-cyan-700 border-cyan-200 font-medium",
  Verified: "bg-teal-50 text-teal-700 border-teal-200 font-medium",
  Closed: "bg-emerald-50 text-emerald-700 border-emerald-200 font-medium",
  Reopened: "bg-rose-50 text-rose-700 border-rose-200 font-medium",
  Duplicate: "bg-slate-100 text-slate-600 border-slate-200 font-medium",
  Rejected: "bg-slate-100 text-slate-600 border-slate-200 font-medium",
};

export default function BugTrackerView({
  bugs = [],
  users = [],
  projects = [],
  tasks = [],
  sprints = [],
  currentUser,
  token,
  fetchAllData,
  onReportBug,
}) {
  const [filterSeverity, setFilterSeverity] = useState("All");
  const [filterStatus, setFilterStatus] = useState("All");
  const [searchTerm, setSearchTerm] = useState("");
  const [selectedBug, setSelectedBug] = useState(null);

  const safeBugs = Array.isArray(bugs) ? bugs : [];
  const safeUsers = Array.isArray(users) ? users : [];

  const filteredBugs = safeBugs.filter((b) => {
    const matchesSev =
      filterSeverity === "All" || b.severity === filterSeverity;
    const matchesStat =
      filterStatus === "All" || b.workflowStatus === filterStatus;
    const matchesSearch =
      !searchTerm.trim() ||
      String(b.title || "")
        .toLowerCase()
        .includes(searchTerm.toLowerCase()) ||
      String(b.bugId || "")
        .toLowerCase()
        .includes(searchTerm.toLowerCase()) ||
      String(b.description || "")
        .toLowerCase()
        .includes(searchTerm.toLowerCase());
    return matchesSev && matchesStat && matchesSearch;
  });
  const openBugs = safeBugs.filter(
    (bug) =>
      !["Verified", "Closed", "Rejected", "Duplicate"].includes(
        bug.workflowStatus,
      ),
  ).length;
  const criticalBugs = safeBugs.filter(
    (bug) =>
      ["Critical", "Blocker"].includes(bug.severity) &&
      !["Verified", "Closed", "Rejected", "Duplicate"].includes(
        bug.workflowStatus,
      ),
  ).length;
  const averageOpenAge = safeBugs.filter(
    (bug) =>
      !["Verified", "Closed", "Rejected", "Duplicate"].includes(
        bug.workflowStatus,
      ),
  ).length
    ? Math.round(
        safeBugs
          .filter(
            (bug) =>
              !["Verified", "Closed", "Rejected", "Duplicate"].includes(
                bug.workflowStatus,
              ),
          )
          .reduce(
            (sum, bug) =>
              sum +
              Math.max(
                0,
                Date.now() - new Date(bug.createdAt || Date.now()).getTime(),
              ),
            0,
          ) /
          safeBugs.filter(
            (bug) =>
              !["Verified", "Closed", "Rejected", "Duplicate"].includes(
                bug.workflowStatus,
              ),
          ).length /
          86400000,
      )
    : 0;
  const resolvedBugs = safeBugs.filter((bug) => bug.resolvedAt);
  const averageResolutionDays = resolvedBugs.length
    ? (
        resolvedBugs.reduce(
          (sum, bug) =>
            sum +
            Math.max(
              0,
              new Date(bug.resolvedAt).getTime() -
                new Date(bug.createdAt || bug.resolvedAt).getTime(),
            ),
          0,
        ) /
        resolvedBugs.length /
        86400000
      ).toFixed(1)
    : "—";

  const updateBugWorkflow = async (bugId, newStatus) => {
    try {
      const res = await fetch(`${API_BASE}/bugs/${bugId}/status`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ workflowStatus: newStatus }),
      });
      if (res.ok) {
        toast.success(`Bug status updated to ${newStatus}.`);
        if (fetchAllData) fetchAllData();
      } else {
        const data = await res.json();
        toast.error(data.error || "Failed to update bug status.");
      }
    } catch {
      toast.error("Failed to update bug status.");
    }
  };

  const assignDeveloper = async (bugId, developerId) => {
    try {
      const res = await fetch(`${API_BASE}/bugs/${bugId}/work`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ assignedTo: developerId }),
      });
      if (res.ok) {
        toast.success("Developer assigned successfully.");
        if (fetchAllData) fetchAllData();
      } else {
        const data = await res.json();
        toast.error(data.error || "Failed to assign developer.");
      }
    } catch {
      toast.error("Failed to assign developer.");
    }
  };

  return (
    <div className="space-y-6 font-sans">
      {/* Header Banner */}
      <div className="rounded-2xl p-6 border border-slate-200 bg-white shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-extrabold text-[#0F172A] tracking-tight">
            Bug Triage & Defect Management
          </h2>
          <p className="text-xs text-[#475569] mt-1 font-normal">
            Track defects, assign developers, and manage bug lifecycles across
            projects.
          </p>
        </div>
        {onReportBug && (
          <button
            type="button"
            onClick={onReportBug}
            className="rounded-xl bg-rose-600 hover:bg-rose-700 text-white px-4 py-2.5 text-xs font-semibold shadow-sm transition cursor-pointer flex items-center space-x-1.5"
          >
            <Plus className="w-4 h-4" />
            <span>Report Defect</span>
          </button>
        )}
      </div>

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {[
          { label: "Open bugs", value: openBugs, icon: Bug },
          {
            label: "Critical / blocker",
            value: criticalBugs,
            icon: AlertTriangle,
          },
          {
            label: "Average open age",
            value: `${averageOpenAge} days`,
            icon: Clock3,
          },
          {
            label: "Average resolution",
            value: `${averageResolutionDays}${averageResolutionDays === "—" ? "" : " days"}`,
            icon: ShieldCheck,
          },
        ].map((card) => {
          const Icon = card.icon;
          return (
            <article
              key={card.label}
              className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
            >
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span>{card.label}</span>
                <Icon className="h-4 w-4 text-blue-600" />
              </div>
              <p className="mt-2 text-xl font-bold text-slate-900">
                {card.value}
              </p>
            </article>
          );
        })}
      </div>

      {/* Filters Bar */}
      <div className="rounded-2xl p-4 border border-slate-200 bg-white shadow-sm flex flex-col md:flex-row items-center justify-between gap-4">
        <div className="relative flex-1 w-full">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
          <input
            type="text"
            placeholder="Search bugs by ID, title or description..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full pl-10 pr-4 py-2.5 text-xs border border-slate-300 rounded-xl focus:border-[#2563EB] focus:outline-none bg-white text-[#0F172A]"
          />
        </div>

        <div className="flex flex-wrap items-center gap-3 w-full md:w-auto text-xs">
          <select
            value={filterSeverity}
            onChange={(e) => setFilterSeverity(e.target.value)}
            className="border border-slate-300 rounded-xl px-3 py-2 bg-white text-[#0F172A] focus:border-[#2563EB] focus:outline-none font-medium"
          >
            <option value="All">All Severities</option>
            <option value="Minor">Minor</option>
            <option value="Major">Major</option>
            <option value="Critical">Critical</option>
            <option value="Blocker">Blocker</option>
          </select>

          <select
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value)}
            className="border border-slate-300 rounded-xl px-3 py-2 bg-white text-[#0F172A] focus:border-[#2563EB] focus:outline-none font-medium"
          >
            <option value="All">All Workflow Statuses</option>
            {workflowSteps.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Bug Table */}
      <div className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
        {filteredBugs.length === 0 ? (
          <div className="p-16 text-center text-xs text-[#475569] font-normal">
            No bug tickets match your search or filter criteria.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[950px] text-left text-xs align-middle">
              <thead className="bg-slate-50 uppercase font-bold text-[#475569] border-b border-slate-200">
                <tr>
                  <th className="px-4 py-3 whitespace-nowrap">Bug ID</th>
                  <th className="px-4 py-3">Title &amp; Description</th>
                  <th className="px-4 py-3">Project</th>
                  <th className="px-4 py-3 whitespace-nowrap">Severity</th>
                  <th className="px-4 py-3 whitespace-nowrap">Priority</th>
                  <th className="px-4 py-3">Assigned Developer</th>
                  <th className="px-4 py-3 whitespace-nowrap">Status</th>
                  <th className="px-4 py-3 text-right whitespace-nowrap">
                    Details
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredBugs.map((b) => {
                  const sev = b.severity || "Major";
                  const stat = b.workflowStatus || "Reported";
                  const projName = b.projectId?.name || "Kaizen Project";
                  const ageDays = Math.max(
                    0,
                    Math.floor(
                      (Date.now() -
                        new Date(b.createdAt || Date.now()).getTime()) /
                        86400000,
                    ),
                  );
                  return (
                    <tr
                      key={b._id}
                      tabIndex={0}
                      className="hover:bg-blue-50/50 focus-within:bg-blue-50/60 transition-colors align-middle cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-inset"
                    >
                      <td className="px-4 py-3 font-mono font-bold text-rose-600 whitespace-nowrap">
                        {b.bugId || "BUG-101"}
                      </td>
                      <td className="px-4 py-3">
                        <span className="font-bold text-[#0F172A] text-sm block">
                          {b.title}
                        </span>
                        <span className="text-xs text-[#475569] font-normal truncate max-w-xs block mt-0.5">
                          {b.description}
                        </span>
                        <span className="mt-1 block text-[10px] text-slate-400">
                          {ageDays} days old
                          {b.storyId?.title ? ` · ${b.storyId.title}` : ""}
                        </span>
                      </td>
                      <td className="px-4 py-3 font-medium text-[#0F172A] whitespace-nowrap">
                        {projName}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[10px] font-semibold uppercase text-slate-600">
                          {b.priority || "Not set"}
                        </span>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center whitespace-nowrap rounded-full border px-2.5 py-1 text-[10px] font-bold uppercase ${severityStyle[sev] || severityStyle.Major}`}
                        >
                          {sev}
                        </span>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        {String(currentUser?.role || "").toLowerCase() ===
                        "admin" ? (
                          <select
                            value={b.assignedTo?._id || b.assignedTo || ""}
                            onChange={(e) =>
                              assignDeveloper(b._id, e.target.value)
                            }
                            className="bg-white text-xs text-[#0F172A] font-medium rounded-lg px-2.5 py-1.5 border border-slate-300 focus:outline-none focus:border-[#2563EB] cursor-pointer"
                          >
                            <option value="">Unassigned</option>
                            {safeUsers
                              .filter(
                                (u) =>
                                  String(u.role).toLowerCase() === "employee" &&
                                  [
                                    b.projectId?.lead,
                                    ...(b.projectId?.members || []),
                                  ]
                                    .map((member) =>
                                      String(member?._id || member || ""),
                                    )
                                    .includes(String(u._id)),
                              )
                              .map((u) => (
                                <option key={u._id} value={u._id}>
                                  {u.name}
                                </option>
                              ))}
                          </select>
                        ) : (
                          <span>{b.assignedTo?.name || "Unassigned"}</span>
                        )}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center whitespace-nowrap rounded-full border px-2.5 py-1 text-[10px] font-bold uppercase ${statusStyle[stat] || statusStyle.Reported}`}
                        >
                          {stat}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => setSelectedBug(b)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-100"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          Open
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {selectedBug && (
        <BugDetailModal
          bug={selectedBug}
          bugs={safeBugs}
          projects={projects}
          tasks={tasks}
          sprints={sprints}
          users={safeUsers}
          currentUser={currentUser}
          token={token}
          onClose={() => setSelectedBug(null)}
          onUpdated={fetchAllData}
        />
      )}
    </div>
  );
}
