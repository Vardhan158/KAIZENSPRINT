import { useCallback, useEffect, useState, useRef } from "react";
import {
  Mail,
  Eye,
  Pencil,
  Search,
  UserMinus,
  UserPlus,
  Users,
  UserCheck,
  UserX,
  X,
  Trash2,
} from "lucide-react";
import { useNavigate } from "react-router-dom";
import { io } from "socket.io-client";
import EditUserModal from "../modals/EditUserModal";
import ConfirmModal from "../modals/ConfirmModal";
import toast from "../utils/toast";

const API_BASE = import.meta.env.VITE_API_BASE || "http://localhost:5000/api";
const SOCKET_URL =
  import.meta.env.VITE_SOCKET_URL || "https://kaizensprint.onrender.com";
const emptySummary = { total: 0, active: 0, inactive: 0, pendingInvitation: 0 };

const initials = (name = "") =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase() || "?";

const statusStyle = {
  "Pending Invitation": "bg-amber-50 text-amber-700 border-amber-200",
  Active: "bg-emerald-50 text-emerald-700 border-emerald-200",
  Inactive: "bg-slate-100 text-slate-600 border-slate-200",
};

const selfMessage = "You cannot deactivate or archive your own account.";

function AccountAction({ locked, label, onClick, colors, children }) {
  return (
    <span
      className="group/action relative inline-flex"
      tabIndex={locked ? 0 : undefined}
      aria-label={locked ? label : undefined}
      aria-description={locked ? selfMessage : undefined}
    >
      <button
        type="button"
        disabled={locked}
        onClick={locked ? undefined : onClick}
        title={locked ? undefined : label}
        aria-label={label}
        className={`p-2 rounded-xl transition-colors ${locked ? "cursor-not-allowed text-slate-400 bg-slate-100" : "cursor-pointer " + colors}`}
      >
        {children}
      </button>
      {locked && (
        <span
          role="tooltip"
          className="pointer-events-none absolute right-full top-1/2 z-20 mr-2 hidden w-56 -translate-y-1/2 whitespace-normal rounded-lg bg-slate-900 px-3 py-1.5 text-left text-xs font-medium text-white shadow-md group-hover/action:block group-focus/action:block"
        >
          {selfMessage}
        </span>
      )}
    </span>
  );
}

export default function EmployeeDirectoryView({
  token,
  currentUser,
  onAddEmployee,
  refreshKey = 0,
}) {
  const currentId = currentUser?.id || currentUser?._id;
  const isSelf = (employee) =>
    String(employee._id || employee.id) === String(currentId);
  const navigate = useNavigate();
  const [employees, setEmployees] = useState([]);
  const [summary, setSummary] = useState(emptySummary);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("All");
  const [roleFilter, setRoleFilter] = useState("All");
  const [departmentFilter, setDepartmentFilter] = useState("All");
  const [departments, setDepartments] = useState([]);
  const [state, setState] = useState("loading");
  const [error, setError] = useState("");
  const [editingEmployee, setEditingEmployee] = useState(null);
  const [isFetching, setIsFetching] = useState(false);

  // Sorting & Pagination state
  const [sortField, setSortField] = useState("name");
  const [sortOrder, setSortOrder] = useState("asc");
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [serverPages, setServerPages] = useState(1);
  const [serverTotal, setServerTotal] = useState(0);

  useEffect(() => {
    setCurrentPage(1);
  }, [search, status, roleFilter, departmentFilter, pageSize]);

  useEffect(() => {
    if (!token) return;
    fetch(`${API_BASE}/v1/employees/form-options`, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then((response) => (response.ok ? response.json() : null))
      .then((options) =>
        setDepartments(
          (options?.departments || [])
            .map((item) => item.name || item)
            .filter(Boolean),
        ),
      )
      .catch(() => {});
  }, [token]);

  const handleSort = (field) => {
    if (sortField === field) {
      setSortOrder(sortOrder === "asc" ? "desc" : "asc");
    } else {
      setSortField(field);
      setSortOrder("asc");
    }
  };

  const filteredEmployees = employees; // Server already filters by role, status, and search

  const sortedEmployees = [...filteredEmployees].sort((a, b) => {
    let aVal = "";
    let bVal = "";
    if (sortField === "employeeId") {
      aVal = a.employeeId || "";
      bVal = b.employeeId || "";
    } else if (sortField === "name") {
      aVal = a.name || "";
      bVal = b.name || "";
    } else if (sortField === "email") {
      aVal = a.email || "";
      bVal = b.email || "";
    } else if (sortField === "role") {
      aVal = a.role || "";
      bVal = b.role || "";
    } else if (sortField === "accountStatus") {
      aVal = a.accountStatus || "Active";
      bVal = b.accountStatus || "Active";
    }
    const cmp = String(aVal).localeCompare(String(bVal));
    return sortOrder === "asc" ? cmp : -cmp;
  });

  const totalPages = serverPages;
  const paginatedEmployees = sortedEmployees;

  // Deactivation confirmation modal state
  const [deactivatingEmployee, setDeactivatingEmployee] = useState(null);
  const [deactivating, setDeactivating] = useState(false);
  const cacheRef = useRef(new Map());
  const requestVersionRef = useRef(0);
  const deletedIdsRef = useRef(new Set());

  const [deletingEmployee, setDeletingEmployee] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const deletingRef = useRef(false);

  const handleConfirmDelete = async () => {
    if (!deletingEmployee || isSelf(deletingEmployee) || deletingRef.current)
      return;
    deletingRef.current = true;
    setDeleting(true);

    try {
      const response = await fetch(
        `${API_BASE}/users/${deletingEmployee._id}`,
        {
          method: "DELETE",
          headers: { Authorization: `Bearer ${token}` },
        },
      );
      const payload = await response.json();
      if (!response.ok)
        throw new Error(payload.error || "Unable to delete employee.");

      deletedIdsRef.current.add(String(deletingEmployee._id));
      requestVersionRef.current += 1;
      cacheRef.current.clear();
      setEmployees((prev) =>
        prev.filter((emp) => String(emp._id) !== String(deletingEmployee._id)),
      );
      setSummary((prev) => ({
        ...prev,
        total: Math.max(0, prev.total - 1),
        active: Math.max(
          0,
          prev.active - (deletingEmployee.accountStatus === "Active" ? 1 : 0),
        ),
        pendingInvitation: Math.max(
          0,
          prev.pendingInvitation -
            (deletingEmployee.accountStatus === "Pending Invitation" ? 1 : 0),
        ),
        inactive: Math.max(
          0,
          prev.inactive -
            (deletingEmployee.accountStatus === "Inactive" ? 1 : 0),
        ),
      }));
      toast.success(`Employee account archived successfully.`);
      setDeletingEmployee(null);
      await loadDirectory();
    } catch (requestError) {
      toast.error(requestError.message);
    } finally {
      deletingRef.current = false;
      setDeleting(false);
    }
  };

  const loadDirectory = useCallback(
    async (signal) => {
      const requestVersion = ++requestVersionRef.current;
      setError("");
      const cacheKey = `search:${search.trim()}|status:${status}|role:${roleFilter}|department:${departmentFilter}|page:${currentPage}|limit:${pageSize}`;
      const cached = cacheRef.current.get(cacheKey);

      if (cached) {
        if (requestVersion !== requestVersionRef.current) return;
        setEmployees(
          (cached.employees || []).filter(
            (emp) => !deletedIdsRef.current.has(String(emp._id)),
          ),
        );
        setSummary(cached.summary || emptySummary);
        setServerPages(cached.pagination?.pages || 1);
        setServerTotal(cached.pagination?.total || 0);
        setState("ready");
        setIsFetching(false);
        return;
      }

      if (employees.length > 0) {
        setIsFetching(true);
      } else {
        setState("loading");
      }

      try {
        const params = new URLSearchParams();
        if (search.trim()) params.set("search", search.trim());
        if (status !== "All") params.set("status", status);
        if (roleFilter !== "All") params.set("role", roleFilter);
        if (departmentFilter !== "All")
          params.set("department", departmentFilter);
        params.set("page", String(currentPage));
        params.set("limit", String(pageSize));
        const response = await fetch(
          `${API_BASE}/v1/employees/directory?${params}`,
          {
            headers: { Authorization: `Bearer ${token}` },
            signal,
          },
        );
        const payload = await response.json();
        if (!response.ok)
          throw new Error(
            payload.error || "Unable to load the employee directory.",
          );

        const resultData = {
          employees: (payload.employees || []).filter(
            (emp) => !deletedIdsRef.current.has(String(emp._id)),
          ),
          summary: payload.summary || emptySummary,
          pagination: payload.pagination || { pages: 1 },
        };
        if (requestVersion !== requestVersionRef.current) return;
        cacheRef.current.set(cacheKey, resultData);

        setEmployees(resultData.employees);
        setSummary(resultData.summary);
        setServerPages(resultData.pagination.pages || 1);
        setServerTotal(resultData.pagination.total || 0);
        setState("ready");
      } catch (requestError) {
        if (requestError.name !== "AbortError") {
          if (requestVersion !== requestVersionRef.current) return;
          setError(requestError.message);
          if (employees.length === 0) setState("error");
        }
      } finally {
        if (requestVersion === requestVersionRef.current) {
          setIsFetching(false);
        }
      }
    },
    [
      search,
      status,
      roleFilter,
      departmentFilter,
      token,
      employees.length,
      currentPage,
      pageSize,
    ],
  );

  useEffect(() => {
    cacheRef.current.clear();
  }, [refreshKey]);

  useEffect(() => {
    if (!token) return;
    const socket = io(SOCKET_URL, { auth: { token } });
    const handleDeleted = ({ _id } = {}) => {
      if (!_id) return;
      if (deletedIdsRef.current.has(String(_id))) return;
      deletedIdsRef.current.add(String(_id));
      requestVersionRef.current += 1;
      cacheRef.current.clear();
      setEmployees((prev) =>
        prev.filter((emp) => String(emp._id) !== String(_id)),
      );
      setSummary((prev) => ({ ...prev, total: Math.max(0, prev.total - 1) }));
      loadDirectory();
    };
    socket.on("user_deleted", handleDeleted);
    socket.on("employee_deleted", handleDeleted);
    return () => socket.disconnect();
  }, [token, loadDirectory]);

  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => loadDirectory(controller.signal), 250);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [loadDirectory, refreshKey]);

  useEffect(() => {
    if (!token) return;
    const socket = io(SOCKET_URL, { auth: { token } });
    socket.on("user_updated", () => {
      cacheRef.current.clear();
      loadDirectory();
    });
    socket.on("employee_updated", () => {
      cacheRef.current.clear();
      loadDirectory();
    });
    return () => socket.disconnect();
  }, [token, loadDirectory]);

  const deactivatingRef = useRef(false);

  const handleConfirmDeactivate = async () => {
    if (
      !deactivatingEmployee ||
      isSelf(deactivatingEmployee) ||
      deactivatingRef.current
    )
      return;
    deactivatingRef.current = true;
    setDeactivating(true);

    const isCurrentlyInactive =
      deactivatingEmployee.accountStatus === "Inactive";
    const newStatus = isCurrentlyInactive ? "Active" : "Inactive";

    try {
      const response = await fetch(
        `${API_BASE}/v1/employees/${deactivatingEmployee._id}/status`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            accountStatus: newStatus,
            isInactive: newStatus === "Inactive",
          }),
        },
      );
      const payload = await response.json();
      if (!response.ok)
        throw new Error(payload.error || "Unable to update employee status.");

      cacheRef.current.clear();

      setEmployees((prev) => {
        const updated = prev.map((emp) =>
          emp._id === deactivatingEmployee._id
            ? { ...emp, accountStatus: newStatus }
            : emp,
        );
        const activeCount = updated.filter(
          (e) => (e.accountStatus || "Active") === "Active",
        ).length;
        const inactiveCount = updated.filter(
          (e) => (e.accountStatus || "Active") === "Inactive",
        ).length;
        setSummary((s) => ({
          ...s,
          active: activeCount,
          inactive: inactiveCount,
        }));
        return updated;
      });

      toast.success(
        `${deactivatingEmployee.name} account ${newStatus === "Inactive" ? "deactivated" : "reactivated"} successfully.`,
      );
      setDeactivatingEmployee(null);
      await loadDirectory();
    } catch (requestError) {
      setError(requestError.message);
      toast.error(requestError.message);
      setState("error");
    } finally {
      deactivatingRef.current = false;
      setDeactivating(false);
    }
  };

  const metrics = [
    {
      label: "Total Employees",
      value: summary.total,
      icon: Users,
      iconClass: "bg-blue-50 text-[#2563EB]",
      filterValue: "All",
    },
    {
      label: "Active",
      value: summary.active,
      icon: UserCheck,
      iconClass: "bg-emerald-50 text-emerald-600",
      filterValue: "Active",
    },
    {
      label: "Pending Invitation",
      value: summary.pendingInvitation,
      icon: Mail,
      iconClass: "bg-amber-50 text-amber-700",
      filterValue: "Pending Invitation",
    },
    {
      label: "Inactive",
      value: summary.inactive,
      icon: UserX,
      iconClass: "bg-slate-100 text-slate-600",
      filterValue: "Inactive",
    },
  ];

  return (
    <section className="space-y-6 font-sans">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-2xl font-extrabold tracking-tight text-[#0F172A]">
            Employee Directory
          </h2>
          <p className="mt-1 text-sm text-[#475569]">
            Manage employee accounts, roles and access permissions.
          </p>
        </div>
        {onAddEmployee && (
          <button
            type="button"
            onClick={onAddEmployee}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#2563EB] px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700 focus:outline-none focus:ring-4 focus:ring-blue-100 cursor-pointer"
          >
            <UserPlus className="h-4 w-4" /> Add Employee
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {metrics.map((metric) => (
          <MetricCardItem
            key={metric.label}
            {...metric}
            status={status}
            setStatus={setStatus}
            state={state}
          />
        ))}
      </div>

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-col gap-3 border-b border-slate-200 p-5 md:flex-row md:items-center justify-between">
          <label className="relative flex-1">
            <span className="sr-only">Search employees</span>
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search by Employee ID, Username or Email..."
              className="w-full rounded-xl border border-slate-300 bg-white py-2.5 pl-10 pr-10 text-sm text-[#0F172A] placeholder:text-slate-400 focus:border-[#2563EB] focus:outline-none focus:ring-4 focus:ring-blue-100"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch("")}
                title="Clear search"
                aria-label="Clear search"
                className="absolute right-3 top-1/2 -translate-y-1/2 p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </label>
          <div className="flex items-center gap-3 flex-wrap">
            <label className="flex-1 md:flex-none">
              <span className="sr-only">Filter by role</span>
              <select
                value={roleFilter}
                onChange={(event) => setRoleFilter(event.target.value)}
                className="w-full min-w-36 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm text-[#0F172A] focus:border-indigo-600 focus:outline-none focus:ring-4 focus:ring-indigo-100"
              >
                <option value="All">All Roles</option>
                <option value="Admin">Admin</option>
                <option value="Employee">Employee</option>
              </select>
            </label>
            <label className="flex-1 md:flex-none">
              <span className="sr-only">Filter by department</span>
              <select
                value={departmentFilter}
                onChange={(event) => setDepartmentFilter(event.target.value)}
                className="w-full min-w-40 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm text-[#0F172A] focus:border-indigo-600 focus:outline-none focus:ring-4 focus:ring-indigo-100"
              >
                <option value="All">All Departments</option>
                {departments.map((department) => (
                  <option key={department} value={department}>
                    {department}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex-1 md:flex-none">
              <span className="sr-only">Filter by status</span>
              <select
                value={status}
                onChange={(event) => setStatus(event.target.value)}
                className="w-full min-w-40 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm text-[#0F172A] focus:border-indigo-600 focus:outline-none focus:ring-4 focus:ring-indigo-100"
              >
                <option value="All">All Statuses</option>
                <option value="Active">Active</option>
                <option value="Inactive">Inactive</option>
                <option value="Pending Invitation">Pending Invitation</option>
              </select>
            </label>
          </div>
        </div>

        {/* Responsive Search Feedback Banner */}
        {(search ||
          status !== "All" ||
          roleFilter !== "All" ||
          departmentFilter !== "All") && (
          <div className="px-6 py-2.5 bg-blue-50/60 border-b border-blue-100 flex items-center justify-between text-xs text-blue-900">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-semibold">Active filters:</span>
              {search && (
                <span className="bg-white px-2 py-0.5 rounded-md border border-blue-200 font-mono">
                  search: &ldquo;{search}&rdquo;
                </span>
              )}
              {roleFilter !== "All" && (
                <span className="bg-white px-2 py-0.5 rounded-md border border-blue-200">
                  role: {roleFilter}
                </span>
              )}
              {status !== "All" && (
                <span className="bg-white px-2 py-0.5 rounded-md border border-blue-200">
                  status: {status}
                </span>
              )}
              {departmentFilter !== "All" && (
                <span className="bg-white px-2 py-0.5 rounded-md border border-blue-200">
                  department: {departmentFilter}
                </span>
              )}
              <span className="text-slate-500 font-medium">
                ({sortedEmployees.length} results found)
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                setSearch("");
                setStatus("All");
                setRoleFilter("All");
                setDepartmentFilter("All");
              }}
              className="font-bold text-[#2563EB] hover:underline cursor-pointer"
            >
              Reset filters
            </button>
          </div>
        )}

        {state === "loading" && (
          <div className="p-6 space-y-4 animate-pulse">
            <div className="h-10 bg-slate-100 rounded-xl w-full" />
            {[...Array(5)].map((_, i) => (
              <div
                key={i}
                className="flex items-center justify-between py-4 border-b border-slate-100"
              >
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
        {state === "error" && (
          <div className="p-12 text-center">
            <p className="text-sm font-semibold text-rose-700">{error}</p>
            <button
              type="button"
              onClick={() => loadDirectory()}
              className="mt-4 text-sm font-semibold text-[#2563EB]"
            >
              Try again
            </button>
          </div>
        )}
        {state === "ready" && employees.length === 0 && (
          <div className="px-6 py-16 text-center">
            <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600">
              <Users className="h-6 w-6" />
            </span>
            <h3 className="mt-4 text-lg font-bold text-[#0F172A]">
              {search || status !== "All" || roleFilter !== "All"
                ? "No matching employees"
                : "No employees yet"}
            </h3>
            <p className="mx-auto mt-2 max-w-md text-sm text-[#475569]">
              {search || status !== "All" || roleFilter !== "All"
                ? "Adjust the search, role or status filter to find another employee."
                : "Add the first employee to start building your organization directory."}
            </p>
            {!search && status === "All" && roleFilter === "All" && (
              <button
                type="button"
                onClick={onAddEmployee}
                className="mt-5 inline-flex items-center gap-2 rounded-xl bg-[#2563EB] px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700"
              >
                <UserPlus className="h-4 w-4" /> Add Employee
              </button>
            )}
          </div>
        )}
        {state === "ready" &&
          !isFetching &&
          employees.length > 0 &&
          sortedEmployees.length === 0 && (
            <div className="px-6 py-16 text-center space-y-3">
              <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600">
                <Users className="h-6 w-6" />
              </span>
              <h3 className="text-lg font-bold text-[#0F172A]">
                No matching employees found
              </h3>
              <p className="mx-auto max-w-md text-sm text-[#475569]">
                No employee records match your current search, role, or status
                filters. Try clearing your filters.
              </p>
              <button
                type="button"
                onClick={() => {
                  setSearch("");
                  setStatus("All");
                  setRoleFilter("All");
                }}
                className="mt-2 inline-flex items-center gap-2 rounded-xl bg-[#2563EB] px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 cursor-pointer"
              >
                Reset filters
              </button>
            </div>
          )}
        {state === "ready" && sortedEmployees.length > 0 && (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[800px] text-left">
                <thead className="bg-slate-50/80 text-xs font-bold uppercase tracking-wider text-slate-500 border-b border-slate-200">
                  <tr>
                    <th
                      className="px-6 py-3.5 cursor-pointer hover:bg-slate-100/80 transition-colors select-none"
                      onClick={() => handleSort("employeeId")}
                    >
                      <div className="flex items-center gap-2">
                        <span>Employee ID</span>
                        {sortField === "employeeId" && (
                          <span className="text-[#2563EB] font-bold">
                            {sortOrder === "asc" ? "▲" : "▼"}
                          </span>
                        )}
                      </div>
                    </th>
                    <th
                      className="px-6 py-3.5 cursor-pointer hover:bg-slate-100/80 transition-colors select-none"
                      onClick={() => handleSort("name")}
                    >
                      <div className="flex items-center gap-2">
                        <span>Employee / User</span>
                        {sortField === "name" && (
                          <span className="text-[#2563EB] font-bold">
                            {sortOrder === "asc" ? "▲" : "▼"}
                          </span>
                        )}
                      </div>
                    </th>
                    <th
                      className="px-6 py-3.5 cursor-pointer hover:bg-slate-100/80 transition-colors select-none"
                      onClick={() => handleSort("email")}
                    >
                      <div className="flex items-center gap-2">
                        <span>Email Address</span>
                        {sortField === "email" && (
                          <span className="text-[#2563EB] font-bold">
                            {sortOrder === "asc" ? "▲" : "▼"}
                          </span>
                        )}
                      </div>
                    </th>
                    <th
                      className="px-6 py-3.5 cursor-pointer hover:bg-slate-100/80 transition-colors select-none"
                      onClick={() => handleSort("role")}
                    >
                      <div className="flex items-center gap-2">
                        <span>Role</span>
                        {sortField === "role" && (
                          <span className="text-[#2563EB] font-bold">
                            {sortOrder === "asc" ? "▲" : "▼"}
                          </span>
                        )}
                      </div>
                    </th>
                    <th
                      className="px-6 py-3.5 cursor-pointer hover:bg-slate-100/80 transition-colors select-none"
                      onClick={() => handleSort("accountStatus")}
                    >
                      <div className="flex items-center gap-2">
                        <span>Status</span>
                        {sortField === "accountStatus" && (
                          <span className="text-[#2563EB] font-bold">
                            {sortOrder === "asc" ? "▲" : "▼"}
                          </span>
                        )}
                      </div>
                    </th>
                    <th className="px-6 py-3.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {paginatedEmployees.map((employee) => {
                    const employeeStatus = employee.accountStatus || "Active";
                    const locked = isSelf(employee);
                    const roleLabel =
                      String(employee.role || "employee").toLowerCase() ===
                      "admin"
                        ? "Admin"
                        : "Employee";
                    return (
                      <tr
                        key={employee._id}
                        tabIndex={0}
                        className="group hover:bg-blue-50/60 focus-within:bg-blue-50/70 transition-all duration-200 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-inset"
                      >
                        <td className="px-6 py-4">
                          <span className="font-mono text-xs font-bold px-2.5 py-1 rounded-lg bg-blue-50 text-[#2563EB] border border-blue-200/60 group-hover:bg-blue-100/60 transition-colors">
                            {employee.employeeId || "Not assigned"}
                          </span>
                        </td>
                        <td className="px-6 py-4">
                          <div className="flex items-center gap-3">
                            {employee.avatar ? (
                              <img
                                src={employee.avatar}
                                alt={employee.name}
                                onError={(e) => {
                                  e.target.onerror = null;
                                  e.target.src =
                                    "https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150";
                                }}
                                className="w-10 h-10 rounded-full object-cover ring-2 ring-indigo-500/20 shrink-0"
                              />
                            ) : (
                              <span className="flex h-10 w-10 items-center justify-center rounded-full bg-indigo-50 font-bold text-indigo-700 ring-2 ring-indigo-500/20 shrink-0 text-xs">
                                {initials(employee.name)}
                              </span>
                            )}
                            <div className="min-w-0">
                              <button
                                type="button"
                                onClick={() =>
                                  navigate(`/admin/employees/${employee._id}`)
                                }
                                className="font-bold text-sm text-[#0F172A] hover:text-[#2563EB] transition-colors truncate block text-left cursor-pointer"
                                title={`View profile for ${employee.name}`}
                              >
                                {employee.name}
                              </button>
                              {employee.designation && (
                                <span className="text-xs text-[#475569] truncate block">
                                  {employee.designation}
                                </span>
                              )}
                            </div>
                          </div>
                        </td>
                        <td className="px-6 py-4 text-slate-600 font-medium truncate max-w-[200px]">
                          {employee.email}
                        </td>
                        <td className="px-6 py-4">
                          <span className="font-semibold text-slate-700">
                            {roleLabel}
                          </span>
                        </td>
                        <td className="px-6 py-4">
                          <span
                            className={`inline-flex rounded-full border px-3 py-1 text-xs font-bold uppercase ${statusStyle[employeeStatus] || statusStyle.Active}`}
                          >
                            {employeeStatus}
                          </span>
                        </td>
                        <td className="px-6 py-4 text-right">
                          <div className="flex items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={() =>
                                navigate(`/admin/employees/${employee._id}`)
                              }
                              title="View employee profile"
                              aria-label="View employee profile"
                              className="p-2 rounded-xl text-slate-500 hover:text-[#2563EB] hover:bg-blue-50 transition-colors cursor-pointer"
                            >
                              <Eye className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingEmployee(employee)}
                              title="Edit employee details"
                              aria-label="Edit employee details"
                              className="p-2 rounded-xl text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 transition-colors cursor-pointer"
                            >
                              <Pencil className="w-4 h-4" />
                            </button>
                            <AccountAction
                              locked={locked}
                              onClick={() => setDeactivatingEmployee(employee)}
                              label={
                                employeeStatus === "Inactive"
                                  ? "Reactivate account"
                                  : "Deactivate account"
                              }
                              colors={
                                employeeStatus === "Inactive"
                                  ? "text-emerald-600 hover:bg-emerald-50"
                                  : "text-amber-600 hover:bg-amber-50"
                              }
                            >
                              {employeeStatus === "Inactive" ? (
                                <UserCheck className="w-4 h-4" />
                              ) : (
                                <UserX className="w-4 h-4" />
                              )}
                            </AccountAction>
                            <AccountAction
                              locked={locked}
                              onClick={() => setDeletingEmployee(employee)}
                              label="Delete / Archive employee account"
                              colors="text-rose-500 hover:bg-rose-50"
                            >
                              <Trash2 className="w-4 h-4" />
                            </AccountAction>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Pagination */}
            <div className="flex flex-col gap-4 border-t border-slate-200 px-6 py-4 sm:flex-row sm:items-center sm:justify-between bg-slate-50/50">
              <div className="flex items-center gap-3 text-xs text-[#475569]">
                <span>
                  Showing{" "}
                  <strong className="text-[#0F172A]">
                    {serverTotal ? (currentPage - 1) * pageSize + 1 : 0}
                  </strong>{" "}
                  to{" "}
                  <strong className="text-[#0F172A]">
                    {Math.min(currentPage * pageSize, serverTotal)}
                  </strong>{" "}
                  of <strong className="text-[#0F172A]">{serverTotal}</strong>{" "}
                  entries
                </span>
                <select
                  value={pageSize}
                  onChange={(e) => setPageSize(Number(e.target.value))}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs text-[#0F172A] focus:border-[#2563EB] focus:outline-none"
                >
                  <option value={10}>10 per page</option>
                  <option value={25}>25 per page</option>
                </select>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={currentPage === 1}
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  className="rounded-xl border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-colors"
                >
                  Previous
                </button>
                <span className="text-xs font-semibold text-[#475569] px-2">
                  Page {currentPage} of {totalPages}
                </span>
                <button
                  type="button"
                  disabled={currentPage >= totalPages}
                  onClick={() =>
                    setCurrentPage((p) => Math.min(totalPages, p + 1))
                  }
                  className="rounded-xl border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-colors"
                >
                  Next
                </button>
              </div>
            </div>
          </>
        )}
      </div>

      {editingEmployee && (
        <EditUserModal
          currentUser={currentUser}
          token={token}
          employee={editingEmployee}
          onClose={() => setEditingEmployee(null)}
          onUpdated={() => loadDirectory()}
        />
      )}

      {deactivatingEmployee && !isSelf(deactivatingEmployee) && (
        <ConfirmModal
          isOpen={Boolean(deactivatingEmployee)}
          title={
            deactivatingEmployee.accountStatus === "Inactive"
              ? "Reactivate Account"
              : "Deactivate Account"
          }
          itemName={deactivatingEmployee.name}
          message={`Are you sure you want to ${deactivatingEmployee.accountStatus === "Inactive" ? "reactivate" : "deactivate"} ${deactivatingEmployee.name}?`}
          warning={
            deactivatingEmployee.accountStatus === "Inactive"
              ? "This user will regain access to KaizenSprint workspace features."
              : "This user will be unable to sign in until reactivated."
          }
          confirmLabel={
            deactivatingEmployee.accountStatus === "Inactive"
              ? "Reactivate Account"
              : "Deactivate Account"
          }
          cancelLabel="Cancel"
          confirmVariant={
            deactivatingEmployee.accountStatus === "Inactive"
              ? "success"
              : "warning"
          }
          loading={deactivating}
          onConfirm={handleConfirmDeactivate}
          onClose={() => setDeactivatingEmployee(null)}
        />
      )}

      {deletingEmployee && !isSelf(deletingEmployee) && (
        <ConfirmModal
          isOpen={Boolean(deletingEmployee)}
          title="Archive Employee Account"
          itemName={deletingEmployee?.name}
          message={`Are you sure you want to archive ${deletingEmployee?.name}?`}
          warning="This action marks the account as archived and removes active access."
          confirmLabel="Archive Account"
          cancelLabel="Cancel"
          confirmVariant="danger"
          loading={deleting}
          onConfirm={handleConfirmDelete}
          onClose={() => setDeletingEmployee(null)}
        />
      )}
    </section>
  );
}

function MetricCardItem({
  label,
  value,
  icon: Icon,
  iconClass,
  status,
  setStatus,
  filterValue,
}) {
  const active = status === filterValue;
  return (
    <button
      type="button"
      onClick={() => setStatus(filterValue)}
      className={`rounded-2xl border p-5 text-left transition-all duration-300 cursor-pointer w-full flex items-center justify-between ${
        active
          ? "border-[#2563EB] bg-blue-50/50 shadow-md ring-2 ring-blue-500/20"
          : "border-slate-200 bg-white hover:-translate-y-1 hover:border-blue-300 hover:shadow-md"
      }`}
    >
      <div>
        <p className="text-xs font-semibold text-[#475569] uppercase tracking-wider">
          {label}
        </p>
        <p className="mt-2 text-3xl font-extrabold text-[#0F172A]">{value}</p>
      </div>
      <div
        className={`p-3 rounded-xl border border-blue-100 shadow-xs ${iconClass}`}
      >
        <Icon className="w-5 h-5" />
      </div>
    </button>
  );
}
