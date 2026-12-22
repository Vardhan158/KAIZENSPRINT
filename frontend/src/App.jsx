import {
  useState,
  useEffect,
  useCallback,
  useRef,
  lazy,
  Suspense,
} from "react";
import { io } from "socket.io-client";
import {
  Routes,
  Route,
  Navigate,
  useNavigate,
  useLocation,
} from "react-router-dom";
import EmployeeDashboardView from "./views/employee/EmployeeDashboardView";
import toast from "./utils/toast";
import Sidebar from "./components/Sidebar";
import ProtectedRoute from "./components/ProtectedRoute";
import Login from "./Login";
import ActivateAccountView from "./views/auth/ActivateAccountView";
import ForgotPasswordView from "./views/auth/ForgotPasswordView";
import ResetPasswordView from "./views/auth/ResetPasswordView";
import NotificationDropdown from "./components/NotificationDropdown";
import LoadingState from "./components/LoadingState";
import { API_BASE, SOCKET_URL } from "./config/api";
import {
  authenticatedFetch,
  clearPrivateSessionStorage,
  getTokenExpiry,
  refreshAuthSession,
  storeAuthSession,
} from "./utils/authSession";

const DashboardView = lazy(() => import("./views/DashboardView"));
const EmployeesWorkloadView = lazy(
  () => import("./views/EmployeesWorkloadView"),
);
const EmployeeDirectoryView = lazy(
  () => import("./views/EmployeeDirectoryView"),
);
const TaskBacklogView = lazy(() => import("./views/TaskBacklogView"));
const BugTrackerView = lazy(() => import("./views/BugTrackerView"));
const DailyProgressView = lazy(() => import("./views/DailyProgressView"));
const CalendarTimelineView = lazy(() => import("./views/CalendarTimelineView"));
const SprintManagementView = lazy(() => import("./views/SprintManagementView"));
const SprintPlannerView = lazy(() => import("./views/SprintPlannerView"));
const SprintTimelineView = lazy(() => import("./views/SprintTimelineView"));
const ReviewApprovalView = lazy(() => import("./views/ReviewApprovalView"));
const ReportsAnalyticsView = lazy(() => import("./views/ReportsAnalyticsView"));
const AdministrationSettingsView = lazy(
  () => import("./views/AdministrationSettingsView"),
);
const AuditLogsView = lazy(() => import("./views/AuditLogsView"));
const ProjectsView = lazy(() => import("./views/ProjectsView"));
const TimeLogsView = lazy(() => import("./views/TimeLogsView"));
const AdminCapacityView = lazy(() => import("./views/AdminCapacityView"));
const AdminCalendarView = lazy(() => import("./views/AdminCalendarView"));

const EmployeeProjectsView = lazy(
  () => import("./views/employee/EmployeeProjectsView"),
);
const EmployeeProjectDetailView = lazy(
  () => import("./views/employee/EmployeeProjectDetailView"),
);
const EmployeeTasksView = lazy(
  () => import("./views/employee/EmployeeTasksView"),
);
const EmployeeTaskAssignmentView = lazy(
  () => import("./views/employee/EmployeeTaskAssignmentView"),
);
const EmployeeSprintAssignmentView = lazy(
  () => import("./views/employee/EmployeeSprintAssignmentView"),
);
const EmployeeBoardView = lazy(
  () => import("./views/employee/EmployeeBoardView"),
);
const EmployeeStandupView = lazy(
  () => import("./views/employee/EmployeeStandupView"),
);
const EmployeeTimeLogsView = lazy(
  () => import("./views/employee/EmployeeTimeLogsView"),
);
const EmployeeBugsView = lazy(
  () => import("./views/employee/EmployeeBugsView"),
);
const EmployeeCalendarView = lazy(
  () => import("./views/employee/EmployeeCalendarView"),
);
const EmployeeReportsView = lazy(
  () => import("./views/employee/EmployeeReportsView"),
);
const EmployeeProfileView = lazy(
  () => import("./views/employee/EmployeeProfileView"),
);

const ProjectDetailView = lazy(
  () => import("./views/details/ProjectDetailView"),
);
const EmployeeDetailView = lazy(
  () => import("./views/details/EmployeeDetailView"),
);
const TaskDetailView = lazy(() => import("./views/details/TaskDetailView"));
const SprintDetailView = lazy(() => import("./views/details/SprintDetailView"));
const EmployeeWorkloadDetailView = lazy(
  () => import("./views/details/EmployeeWorkloadDetailView"),
);

const CreateTaskModal = lazy(() => import("./modals/CreateTaskModal"));
const CreateProjectModal = lazy(() => import("./modals/CreateProjectModal"));
const CreateUserModal = lazy(() => import("./modals/CreateUserModal"));
const CreateBugModal = lazy(() => import("./modals/CreateBugModal"));
const CreateSprintModal = lazy(() => import("./modals/CreateSprintModal"));
const TaskDetailModal = lazy(() => import("./modals/TaskDetailModal"));

const filterDeletedUsers = (users) =>
  (Array.isArray(users) ? users : []).filter(
    (user) =>
      !user.deletedAt &&
      String(user.accountStatus || "").toLowerCase() !== "archived" &&
      String(user.status || "").toLowerCase() !== "archived",
  );
// The legacy endpoint returns { users, options }, while newer employee routes
// may wrap the same list in data/employees. Normalize the envelope once so a
// valid API response cannot silently turn the project lead dropdown empty.
const extractUsers = (payload) => {
  const candidates = Array.isArray(payload)
    ? payload
    : (payload?.users ??
      payload?.employees ??
      payload?.data?.users ??
      payload?.data?.employees ??
      payload?.data);
  return filterDeletedUsers(candidates);
};

const authChannel =
  typeof BroadcastChannel !== "undefined"
    ? new BroadcastChannel("kaizen_auth_channel")
    : null;

export default function App() {
  const [token, setToken] = useState(
    () => localStorage.getItem("jira_token") || "",
  );
  const [currentUser, setCurrentUser] = useState(() =>
    JSON.parse(localStorage.getItem("jira_user") || "null"),
  );

  // Global Header Search Term
  const [globalSearchTerm, setGlobalSearchTerm] = useState("");
  const [globalSearchResults, setGlobalSearchResults] = useState([]);
  const [globalSearchState, setGlobalSearchState] = useState("idle");

  const navigate = useNavigate();
  const location = useLocation();

  const employeeDashboard = /^\/employee\/dashboard\/?$/i.test(
    location.pathname,
  );
  const [dashboardRevision, setDashboardRevision] = useState(0);
  const refreshEmployeeDashboard = useCallback(
    () => setDashboardRevision((value) => value + 1),
    [],
  );

  // App data state
  const [users, setUsers] = useState([]);
  const [projects, setProjects] = useState([]);
  const [sprints, setSprints] = useState([]);
  const [tasks, setTasks] = useState([]);
  const [bugs, setBugs] = useState([]);
  const [progressLogs, setProgressLogs] = useState([]);
  const [workloadData, setWorkloadData] = useState([]);
  const [dashboardData, setDashboardData] = useState(null);
  const [initialDataLoading, setInitialDataLoading] = useState(Boolean(token));
  const taskFetchVersionRef = useRef(0);

  const bootstrapCacheKey = `planner-bootstrap-${currentUser?.id || currentUser?._id || "workspace"}`;

  // Modals state
  const [showTaskModal, setShowTaskModal] = useState(false);
  const [showCreateProjectModal, setShowCreateProjectModal] = useState(false);
  const [showUserModal, setShowUserModal] = useState(false);
  const [employeeDirectoryVersion, setEmployeeDirectoryVersion] = useState(0);
  const deletedUserIdsRef = useRef(new Set());
  const [showBugModal, setShowBugModal] = useState(false);
  const [showSprintModal, setShowSprintModal] = useState(false);
  const [selectedTaskDetail, setSelectedTaskDetail] = useState(null);
  const authFailureHandledRef = useRef(false);

  const clearPrivateData = useCallback(() => {
    taskFetchVersionRef.current += 1;
    deletedUserIdsRef.current.clear();
    setUsers([]);
    setProjects([]);
    setSprints([]);
    setTasks([]);
    setBugs([]);
    setProgressLogs([]);
    setWorkloadData([]);
    setDashboardData(null);
    setGlobalSearchTerm("");
    setGlobalSearchResults([]);
    setGlobalSearchState("idle");
    setShowTaskModal(false);
    setShowCreateProjectModal(false);
    setShowUserModal(false);
    setShowBugModal(false);
    setShowSprintModal(false);
    setSelectedTaskDetail(null);
    setInitialDataLoading(false);
  }, []);

  useEffect(() => {
    const handleLogoutSync = (event) => {
      if (event.type === "storage") {
        if (event.key === "jira_logout") {
          // Proceed with logout sync
        } else if (event.key === "jira_token" && !event.newValue) {
          // Token explicitly cleared/removed
        } else {
          return;
        }
      }
      if (event.type === "message" && event.data?.type !== "LOGOUT") return;

      clearPrivateSessionStorage();
      clearPrivateData();
      setToken("");
      setCurrentUser(null);
      if (!/^\/login/i.test(window.location.pathname)) {
        navigate("/login", { replace: true });
      }
    };

    authChannel?.addEventListener("message", handleLogoutSync);
    window.addEventListener("storage", handleLogoutSync);
    return () => {
      authChannel?.removeEventListener("message", handleLogoutSync);
      window.removeEventListener("storage", handleLogoutSync);
    };
  }, [clearPrivateData, navigate]);

  const terminateSession = useCallback(
    (message = "") => {
      if (authFailureHandledRef.current) return;
      authFailureHandledRef.current = true;
      authChannel?.postMessage({ type: "LOGOUT" });
      localStorage.setItem("jira_logout", String(Date.now()));
      clearPrivateSessionStorage();
      clearPrivateData();
      setToken("");
      setCurrentUser(null);
      if (message) toast.error(message);
      navigate("/login", { replace: true });
    },
    [clearPrivateData, navigate],
  );

  const authenticatedRequest = useCallback(
    async (url, options = {}) => {
      const response = await authenticatedFetch(url, options, setToken);
      if (response.status === 401) {
        terminateSession(
          "Session expired or unauthorized. Please sign in again.",
        );
      }
      return response;
    },
    [terminateSession],
  );

  const establishSession = useCallback(
    ({ token: nextToken, refreshToken, user }) => {
      const changedUser = storeAuthSession({
        token: nextToken,
        refreshToken,
        user,
      });
      if (changedUser) clearPrivateData();
      authFailureHandledRef.current = false;
      setToken(nextToken);
      setCurrentUser(user);
    },
    [clearPrivateData],
  );

  useEffect(() => {
    if (token) authFailureHandledRef.current = false;
  }, [token]);

  // Refresh at access-token expiry. If the refresh credential is valid,
  // keep the authenticated page alive and schedule against the rotated token.
  useEffect(() => {
    if (!token) return undefined;
    const expiry = getTokenExpiry(token);
    if (!expiry) return undefined;
    let cancelled = false;
    const timer = window.setTimeout(
      async () => {
        const refreshedToken = await refreshAuthSession();
        if (cancelled) return;
        if (refreshedToken) setToken(refreshedToken);
        else
          terminateSession("Your session has expired. Please sign in again.");
      },
      Math.max(0, expiry - Date.now() + 25),
    );
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [token, terminateSession]);

  useEffect(() => {
    const query = globalSearchTerm.trim();
    if (query.length < 2 || !token) {
      setGlobalSearchResults([]);
      setGlobalSearchState("idle");
      return;
    }

    const controller = new AbortController();
    setGlobalSearchState("loading");
    const timer = setTimeout(async () => {
      try {
        const res = await authenticatedRequest(
          `${API_BASE}/v1/search?query=${encodeURIComponent(query)}`,
          {
            signal: controller.signal,
            headers: { Authorization: `Bearer ${token}` },
          },
        );
        if (res.ok) {
          const data = await res.json();
          setGlobalSearchResults(
            Array.isArray(data.results) ? data.results : [],
          );
          setGlobalSearchState("success");
        } else {
          setGlobalSearchResults([]);
          setGlobalSearchState("error");
        }
      } catch (err) {
        if (controller.signal.aborted) return;
        console.error("Global search error", err);
        setGlobalSearchResults([]);
        setGlobalSearchState("error");
      }
    }, 300);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [globalSearchTerm, token, authenticatedRequest]);

  const fetchAllData = async () => {
    if (!token) return;
    const taskFetchVersion = ++taskFetchVersionRef.current;
    try {
      const identityResponse = await authenticatedRequest(
        `${API_BASE}/v1/auth/me`,
        {
          headers: { Authorization: `Bearer ${token}` },
        },
      );
      if (identityResponse.status === 403) {
        terminateSession(
          "This account is no longer authorized. Please sign in again.",
        );
        return;
      }
      if (identityResponse.status === 401) {
        return;
      }
      if (!identityResponse.ok) return;
      const identity = await identityResponse.json();
      const knownUserId = currentUser?.id || currentUser?._id;
      if (knownUserId && String(identity.id) !== String(knownUserId)) {
        terminateSession(
          "The signed-in account changed. Please sign in again.",
        );
        return;
      }
    } catch (error) {
      console.error("Could not verify current session", error);
      setInitialDataLoading(false);
      return;
    }
    const hasData = users.length || projects.length || tasks.length;
    if (!hasData) {
      try {
        const cached = JSON.parse(
          sessionStorage.getItem(bootstrapCacheKey) || "null",
        );
        if (cached) {
          setUsers(
            filterDeletedUsers(cached.users).filter(
              (user) => !deletedUserIdsRef.current.has(String(user._id)),
            ),
          );
          setProjects(cached.projects || []);
          setSprints(cached.sprints || []);
          // Task records can change while offline; hydrate them from the authenticated API.
          setBugs(cached.bugs || []);
          setProgressLogs(cached.progressLogs || []);
          setWorkloadData(cached.workloadData || []);
          setDashboardData(cached.dashboardData || null);
          setInitialDataLoading(false);
        }
      } catch {
        /* Ignore stale or unavailable browser cache. */
      }
    }
    try {
      const headers = { Authorization: `Bearer ${token}` };
      const fetchPromises = [
        authenticatedRequest(`${API_BASE}/users`, { headers }),
        authenticatedRequest(`${API_BASE}/projects`, { headers }),
        authenticatedRequest(`${API_BASE}/sprints`, { headers }),
        authenticatedRequest(`${API_BASE}/tasks`, { headers }),
        authenticatedRequest(`${API_BASE}/bugs`, { headers }),
        authenticatedRequest(`${API_BASE}/progress`, { headers }),
      ];

      if (currentUser?.role === "admin") {
        fetchPromises.push(
          authenticatedRequest(`${API_BASE}/v1/dashboard/admin`, {
            headers,
          }).catch(() => null),
        );
      }

      const responses = await Promise.all(fetchPromises);
      if (responses.some((response) => response?.status === 401)) return;
      const payloads = await Promise.all(
        responses.map((response) => (response?.ok ? response.json() : null)),
      );
      const [
        userPayload,
        projectData,
        sprintData,
        taskData,
        bugData,
        progressData,
        dashboard,
      ] = payloads;
      const nextData = {
        users: extractUsers(userPayload).filter(
          (user) => !deletedUserIdsRef.current.has(String(user._id)),
        ),
        projects: projectData || [],
        sprints: sprintData || [],
        tasks: taskData || [],
        bugs: bugData || [],
        progressLogs: progressData || [],
        workloadData: [],
        dashboardData: dashboard || null,
      };
      setUsers(
        nextData.users.filter(
          (user) => !deletedUserIdsRef.current.has(String(user._id)),
        ),
      );
      setProjects(nextData.projects);
      setSprints(nextData.sprints);
      setTasks(nextData.tasks);
      setBugs(nextData.bugs);
      setProgressLogs(nextData.progressLogs);
      setWorkloadData(nextData.workloadData);
      if (dashboard) setDashboardData(dashboard);
      try {
        sessionStorage.setItem(bootstrapCacheKey, JSON.stringify(nextData));
      } catch {
        /* Cache is optional. */
      }
      if (String(currentUser?.role || "").toLowerCase() === "admin") {
        authenticatedRequest(`${API_BASE}/analytics/workload`, { headers })
          .then((response) => (response.ok ? response.json() : []))
          .then((workload) =>
            setWorkloadData(Array.isArray(workload) ? workload : []),
          )
          .catch(() => {});
      }
    } catch (err) {
      console.error("Failed to fetch application data", err);
    } finally {
      setInitialDataLoading(false);
    }
  };

  // Fetch data only for the current active module/route
  const fetchModuleData = useCallback(
    async (path) => {
      if (!token) return;
      const headers = { Authorization: `Bearer ${token}` };

      try {
        if (path === "/employee/board") {
          // The board loads its own employee-scoped sprint and task data.
        } else if (path.includes("/dashboard")) {
          const taskFetchVersion = ++taskFetchVersionRef.current;
          const [projRes, sprintRes, taskRes, dashRes] = await Promise.all([
            authenticatedRequest(`${API_BASE}/projects`, { headers }),
            authenticatedRequest(`${API_BASE}/sprints`, { headers }),
            authenticatedRequest(`${API_BASE}/tasks`, { headers }),
            currentUser?.role === "admin"
              ? authenticatedRequest(`${API_BASE}/v1/dashboard/admin`, {
                  headers,
                }).catch(() => null)
              : Promise.resolve(null),
          ]);
          if (projRes.ok) setProjects(await projRes.json());
          if (sprintRes.ok) setSprints(await sprintRes.json());
          if (taskRes.ok) {
            const taskData = await taskRes.json();
            if (taskFetchVersion === taskFetchVersionRef.current)
              setTasks(taskData);
          }
          if (dashRes?.ok) {
            const dashboard = await dashRes.json();
            if (taskFetchVersion === taskFetchVersionRef.current)
              setDashboardData(dashboard);
          }
        } else if (path.includes("/employees")) {
          const userRes = await authenticatedRequest(`${API_BASE}/users`, {
            headers,
          });
          if (userRes.ok) setUsers(extractUsers(await userRes.json()));
        } else if (path.includes("/projects")) {
          const taskFetchVersion = ++taskFetchVersionRef.current;
          const [projRes, taskRes, sprintRes] = await Promise.all([
            authenticatedRequest(`${API_BASE}/projects`, { headers }),
            authenticatedRequest(`${API_BASE}/tasks`, { headers }),
            authenticatedRequest(`${API_BASE}/sprints`, { headers }),
          ]);
          if (projRes.ok) setProjects(await projRes.json());
          if (taskRes.ok) {
            const taskData = await taskRes.json();
            if (taskFetchVersion === taskFetchVersionRef.current)
              setTasks(taskData);
          }
          if (sprintRes.ok) setSprints(await sprintRes.json());
        } else if (path.includes("/tasks") || path.includes("/board")) {
          const taskFetchVersion = ++taskFetchVersionRef.current;
          const [taskRes, projRes, sprintRes, userRes] = await Promise.all([
            authenticatedRequest(`${API_BASE}/tasks`, { headers }),
            authenticatedRequest(`${API_BASE}/projects`, { headers }),
            authenticatedRequest(`${API_BASE}/sprints`, { headers }),
            authenticatedRequest(`${API_BASE}/users`, { headers }),
          ]);
          if (taskRes.ok) {
            const taskData = await taskRes.json();
            if (taskFetchVersion === taskFetchVersionRef.current)
              setTasks(taskData);
          }
          if (projRes.ok) setProjects(await projRes.json());
          if (sprintRes.ok) setSprints(await sprintRes.json());
          if (userRes.ok) setUsers(extractUsers(await userRes.json()));
        } else if (path.includes("/bugs")) {
          const [bugRes, projRes, userRes] = await Promise.all([
            authenticatedRequest(`${API_BASE}/bugs`, { headers }),
            authenticatedRequest(`${API_BASE}/projects`, { headers }),
            authenticatedRequest(`${API_BASE}/users`, { headers }),
          ]);
          if (bugRes.ok) setBugs(await bugRes.json());
          if (projRes.ok) setProjects(await projRes.json());
          if (userRes.ok) setUsers(extractUsers(await userRes.json()));
        } else if (path.includes("/standups")) {
          const taskFetchVersion = ++taskFetchVersionRef.current;
          const [progRes, taskRes, projRes, sprintRes, userRes] =
            await Promise.all([
              authenticatedRequest(`${API_BASE}/progress`, { headers }),
              authenticatedRequest(`${API_BASE}/tasks`, { headers }),
              authenticatedRequest(`${API_BASE}/projects`, { headers }),
              authenticatedRequest(`${API_BASE}/sprints`, { headers }),
              authenticatedRequest(`${API_BASE}/users`, { headers }),
            ]);
          if (progRes.ok) setProgressLogs(await progRes.json());
          if (taskRes.ok) {
            const taskData = await taskRes.json();
            if (taskFetchVersion === taskFetchVersionRef.current)
              setTasks(taskData);
          }
          if (projRes.ok) setProjects(await projRes.json());
          if (sprintRes.ok) setSprints(await sprintRes.json());
          if (userRes.ok) setUsers(extractUsers(await userRes.json()));
        } else {
          await fetchAllData();
        }
      } catch (err) {
        console.error("Failed to fetch module data", err);
      } finally {
        setInitialDataLoading(false);
      }
    },
    [token, currentUser?.role, authenticatedRequest],
  );

  useEffect(() => {
    if (token && !employeeDashboard) {
      fetchModuleData(location.pathname);
    }
  }, [token, location.pathname, fetchModuleData, employeeDashboard]);

  // Targeted entity refresh handlers for real-time Socket.io sync
  const refreshTasks = useCallback(async () => {
    try {
      const taskFetchVersion = ++taskFetchVersionRef.current;
      const headers = { Authorization: `Bearer ${token}` };
      const [res, dashboardResponse] = await Promise.all([
        authenticatedRequest(`${API_BASE}/tasks`, { headers }),
        currentUser?.role === "admin"
          ? authenticatedRequest(`${API_BASE}/v1/dashboard/admin`, {
              headers,
            }).catch(() => null)
          : Promise.resolve(null),
      ]);
      if (res.ok) {
        const data = await res.json();
        if (taskFetchVersion === taskFetchVersionRef.current) {
          const nextTasks = Array.isArray(data) ? data : [];
          setTasks(nextTasks);
          try {
            const cached = JSON.parse(
              sessionStorage.getItem(bootstrapCacheKey) || "null",
            );
            if (cached)
              sessionStorage.setItem(
                bootstrapCacheKey,
                JSON.stringify({ ...cached, tasks: nextTasks }),
              );
          } catch {
            /* Cache is optional. */
          }
        }
      }
      if (dashboardResponse?.ok) {
        const dashboard = await dashboardResponse.json();
        if (taskFetchVersion === taskFetchVersionRef.current)
          setDashboardData(dashboard);
      }
    } catch {}
  }, [token, currentUser?.role, bootstrapCacheKey, authenticatedRequest]);

  const refreshSprints = useCallback(async () => {
    try {
      const headers = { Authorization: `Bearer ${token}` };
      const res = await authenticatedRequest(`${API_BASE}/sprints`, {
        headers,
      });
      if (res.ok) {
        const data = await res.json();
        setSprints(data || []);
      }
    } catch {}
  }, [token, authenticatedRequest]);

  const applySprintUpdate = useCallback((updatedSprint) => {
    if (!updatedSprint?._id) return;
    const updatedId = String(updatedSprint._id);
    const updatedProjectId = String(
      updatedSprint.projectId?._id || updatedSprint.projectId || "",
    );
    setSprints((currentSprints) => {
      let found = false;
      const nextSprints = currentSprints.map((sprint) => {
        if (String(sprint._id) === updatedId) {
          found = true;
          return { ...sprint, ...updatedSprint };
        }
        const sprintProjectId = String(
          sprint.projectId?._id || sprint.projectId || "",
        );
        if (
          String(updatedSprint.status || "").toLowerCase() === "active" &&
          sprintProjectId === updatedProjectId &&
          String(sprint.status || "").toLowerCase() === "active"
        ) {
          return { ...sprint, status: "completed" };
        }
        return sprint;
      });
      return found ? nextSprints : [...nextSprints, updatedSprint];
    });
  }, []);

  const refreshBugs = useCallback(async () => {
    try {
      const headers = { Authorization: `Bearer ${token}` };
      const res = await authenticatedRequest(`${API_BASE}/bugs`, { headers });
      if (res.ok) {
        const data = await res.json();
        setBugs(data || []);
      }
    } catch {}
  }, [token, authenticatedRequest]);

  const refreshProgress = useCallback(async () => {
    try {
      const headers = { Authorization: `Bearer ${token}` };
      const res = await authenticatedRequest(`${API_BASE}/progress`, {
        headers,
      });
      if (res.ok) {
        const data = await res.json();
        setProgressLogs(data || []);
      }
    } catch {}
  }, [token, authenticatedRequest]);

  // Real-time Socket.io Sync (refreshes only affected records/collections)
  useEffect(() => {
    if (!token) return;
    const socket = io(SOCKET_URL, { auth: { token } });

    const onTaskChange = employeeDashboard
      ? refreshEmployeeDashboard
      : refreshTasks;
    const onSprintChange = employeeDashboard
      ? refreshEmployeeDashboard
      : refreshSprints;
    socket.on("task_created", onTaskChange);
    socket.on("task_updated", onTaskChange);
    socket.on("task_assigned", onTaskChange);
    socket.on("task_deleted", onTaskChange);
    socket.on("task_reopened", onTaskChange);
    socket.on("sprint_created", onSprintChange);
    socket.on("sprint_updated", onSprintChange);
    socket.on("sprint_deleted", onSprintChange);
    socket.on("bug_created", refreshBugs);
    socket.on("bug_updated", refreshBugs);
    socket.on("progress_logged", refreshProgress);
    const removeDeletedUser = ({ _id } = {}) => {
      if (!_id) return;
      deletedUserIdsRef.current.add(String(_id));
      setUsers((prev) =>
        extractUsers(prev).filter((user) => String(user._id) !== String(_id)),
      );
      try {
        const cached = JSON.parse(
          sessionStorage.getItem(bootstrapCacheKey) || "null",
        );
        if (cached) {
          cached.users = filterDeletedUsers(cached.users).filter(
            (user) => String(user._id) !== String(_id),
          );
          sessionStorage.setItem(bootstrapCacheKey, JSON.stringify(cached));
        }
      } catch {
        /* Ignore unavailable browser cache. */
      }
    };
    socket.on("user_deleted", removeDeletedUser);
    socket.on("employee_deleted", removeDeletedUser);

    return () => socket.disconnect();
  }, [
    token,
    employeeDashboard,
    refreshEmployeeDashboard,
    refreshTasks,
    refreshSprints,
    refreshBugs,
    refreshProgress,
    bootstrapCacheKey,
  ]);

  const handleLogout = useCallback(() => {
    const activeToken = token;
    if (activeToken) {
      fetch(`${API_BASE}/v1/auth/logout`, {
        method: "POST",
        headers: { Authorization: `Bearer ${activeToken}` },
      }).catch(() => {});
    }
    authChannel?.postMessage({ type: "LOGOUT" });
    localStorage.setItem("jira_logout", String(Date.now()));
    clearPrivateSessionStorage();
    clearPrivateData();
    setToken("");
    setCurrentUser(null);
    navigate("/login", { replace: true });
  }, [clearPrivateData, navigate, token]);

  const getHeaderTitle = () => {
    const p = location.pathname;
    if (p.includes("/admin/dashboard")) return "Overview";
    if (p.includes("/admin/employees")) return "Employee Management";
    if (p.includes("/admin/projects")) return "Projects Workspace";
    if (p.includes("/admin/tasks")) return "Task Management Backlog";
    if (p.includes("/admin/workload")) return "Employees Workload Capacity";
    if (p.includes("/admin/standups")) return "Daily Standup Logs";
    if (p.includes("/admin/bugs")) return "Bug Triage & Defect Management";
    if (p.includes("/admin/calendar")) return "Calendar Deadlines";
    if (p.includes("/admin/timeline")) return "Sprint Timeline & Roadmap";
    if (p.includes("/admin/approvals")) return "Review & Task Approvals";
    if (p.includes("/admin/reports")) return "Organization Reports & Velocity";
    if (p.includes("/admin/settings")) return "Administration & Settings Hub";
    if (p.includes("/admin/audit-logs")) return "Security Audit Logs";
    if (p.includes("/employee/")) return "Employee Workspace Portal";
    return "KaizenSprint Agile Engine";
  };

  useEffect(() => {
    const title = getHeaderTitle();
    document.title = `${title} - KaizenSprint`;
  }, [location.pathname]);

  const isEmployee =
    currentUser?.role === "employee" || currentUser?.role === "EMPLOYEE";
  const isProjectOverviewRoute = /^\/admin\/projects\/[^/]+\/?$/.test(
    location.pathname,
  );
  const isSettingsRoute = /^\/admin\/settings\/?$/i.test(location.pathname);
  const isEmployeesRoute = /^\/admin\/employees\/?$/i.test(location.pathname);
  const isEmployeeDetailRoute = /^\/admin\/employees\/[^/]+\/?$/.test(
    location.pathname,
  );

  return (
    <Routes>
      <Route
        path="/login"
        element={
          <Login
            onAuthenticated={establishSession}
            onAuthenticationFailure={handleLogout}
          />
        }
      />
      <Route path="/activate-account" element={<ActivateAccountView />} />
      <Route path="/forgot-password" element={<ForgotPasswordView />} />
      <Route path="/reset-password" element={<ResetPasswordView />} />

      <Route
        element={<ProtectedRoute token={token} currentUser={currentUser} />}
      >
        <Route
          path="/*"
          element={
            <div className="min-h-screen cinematic-bg flex h-screen overflow-hidden font-sans">
              <Sidebar currentUser={currentUser} handleLogout={handleLogout} />

              <main className="flex-1 flex flex-col min-w-0 h-full overflow-hidden bg-slate-50/50">
                <a
                  href="#workspace-content"
                  className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-white focus:px-4 focus:py-2 focus:text-blue-800 focus:shadow-lg"
                >
                  Skip to main content
                </a>
                {/* Global Bright Enterprise Top Header */}
                <header className="bg-white border-b border-slate-200 sticky top-0 z-30 px-8 py-3.5 flex items-center justify-between shadow-xs shrink-0">
                  <div className="flex items-center space-x-6 flex-1 max-w-2xl">
                    <h1 className="text-base font-extrabold text-slate-800 tracking-tight whitespace-nowrap">
                      {getHeaderTitle()}
                    </h1>

                    {/* Global Search Input */}
                    <div className="relative w-full max-w-md hidden sm:block">
                      <input
                        type="text"
                        onKeyDown={(event) => {
                          if (event.key === "Escape") setGlobalSearchTerm("");
                        }}
                        value={globalSearchTerm}
                        onChange={(e) => setGlobalSearchTerm(e.target.value)}
                        placeholder="Global search projects, tasks, bugs, employees..."
                        className="w-full bg-slate-100 text-xs text-slate-900 border border-slate-200 rounded-xl py-2 pl-9 pr-4 focus:outline-none focus:bg-white focus:border-indigo-600 transition-all"
                      />
                      {globalSearchTerm.trim().length >= 2 && (
                        <div
                          aria-live="polite"
                          className="absolute top-full mt-2 w-full max-h-80 overflow-y-auto rounded-xl border border-slate-200 bg-white p-3 text-sm shadow-lg"
                        >
                          {globalSearchState === "loading" && (
                            <p>Searching workspace…</p>
                          )}
                          {globalSearchState === "error" && (
                            <p>Search is temporarily unavailable.</p>
                          )}
                          {globalSearchState === "success" &&
                            !globalSearchResults.length && (
                              <p>No matching records found.</p>
                            )}
                          {globalSearchState === "success" &&
                            globalSearchResults.map((item) => (
                              <button
                                key={item.type + item.id}
                                className="block w-full rounded p-2 text-left hover:bg-slate-100"
                                onClick={() => {
                                  setGlobalSearchTerm("");
                                  navigate(item.href);
                                }}
                              >
                                {item.primary}{" "}
                                <span className="text-xs text-slate-500">
                                  {item.secondary}
                                </span>
                              </button>
                            ))}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center space-x-3">
                    <NotificationDropdown
                      currentUser={currentUser}
                      token={token}
                    />
                  </div>
                </header>

                <div
                  id="workspace-content"
                  tabIndex={-1}
                  className="flex-1 overflow-y-auto p-8 max-w-7xl w-full mx-auto space-y-8 font-sans"
                >
                  <Suspense
                    fallback={
                      <LoadingState label="Loading workspace..." fullPage />
                    }
                  >
                    {initialDataLoading &&
                    !employeeDashboard &&
                    !isProjectOverviewRoute &&
                    !isSettingsRoute &&
                    !isEmployeesRoute &&
                    !isEmployeeDetailRoute ? (
                      <LoadingState label="Loading workspace..." fullPage />
                    ) : (
                      <Routes>
                        <Route
                          path="/"
                          element={
                            isEmployee ? (
                              <Navigate to="/employee/dashboard" replace />
                            ) : (
                              <Navigate to="/admin/dashboard" replace />
                            )
                          }
                        />

                        {/* ADMIN ROUTES (Role-Enforced) */}
                        <Route
                          path="/admin/*"
                          element={
                            isEmployee ? (
                              <Navigate to="/employee/dashboard" replace />
                            ) : (
                              <Routes>
                                <Route
                                  path="/dashboard"
                                  element={
                                    <DashboardView
                                      data={dashboardData}
                                      projects={projects}
                                      sprints={sprints}
                                      onPlanSprint={() =>
                                        setShowSprintModal(true)
                                      }
                                      onCreateTask={() =>
                                        setShowTaskModal(true)
                                      }
                                      onCreateProject={() =>
                                        setShowCreateProjectModal(true)
                                      }
                                      onAddEmployee={() =>
                                        setShowUserModal(true)
                                      }
                                    />
                                  }
                                />
                                <Route
                                  path="/employees"
                                  element={
                                    <EmployeeDirectoryView
                                      token={token}
                                      currentUser={currentUser}
                                      onAddEmployee={() =>
                                        setShowUserModal(true)
                                      }
                                      refreshKey={employeeDirectoryVersion}
                                    />
                                  }
                                />
                                <Route
                                  path="/employees/:id"
                                  element={
                                    <EmployeeDetailView
                                      currentUser={currentUser}
                                      users={users}
                                      tasks={tasks}
                                      token={token}
                                      fetchAllData={fetchAllData}
                                    />
                                  }
                                />
                                <Route
                                  path="/sprints"
                                  element={
                                    <SprintManagementView
                                      token={token}
                                      currentUser={currentUser}
                                      fetchAllData={fetchAllData}
                                      users={users}
                                      projects={projects}
                                      tasks={tasks}
                                      sprints={sprints}
                                    />
                                  }
                                />
                                <Route
                                  path="/sprints/:sprintId"
                                  element={
                                    <SprintDetailView
                                      token={token}
                                      currentUser={currentUser}
                                      fetchAllData={fetchAllData}
                                      onSprintUpdated={applySprintUpdate}
                                      users={users}
                                      tasks={tasks}
                                      bugs={bugs}
                                      taskDataLoaded={!initialDataLoading}
                                    />
                                  }
                                />
                                <Route
                                  path="/sprint-planner"
                                  element={
                                    <SprintPlannerView
                                      token={token}
                                      currentUser={currentUser}
                                      fetchAllData={fetchAllData}
                                      projects={projects}
                                      sprints={sprints}
                                      tasks={tasks}
                                      users={users}
                                    />
                                  }
                                />
                                <Route
                                  path="/sprint-planner/:sprintId"
                                  element={
                                    <SprintPlannerView
                                      token={token}
                                      currentUser={currentUser}
                                      fetchAllData={fetchAllData}
                                      projects={projects}
                                      sprints={sprints}
                                      tasks={tasks}
                                      users={users}
                                    />
                                  }
                                />
                                <Route
                                  path="/projects"
                                  element={
                                    <ProjectsView
                                      projects={projects}
                                      users={users}
                                      tasks={tasks}
                                      sprints={sprints}
                                      currentUser={currentUser}
                                      token={token}
                                      fetchAllData={fetchAllData}
                                    />
                                  }
                                />
                                <Route
                                  path="/projects/:id"
                                  element={
                                    <ProjectDetailView
                                      projects={projects}
                                      tasks={tasks}
                                      sprints={sprints}
                                      users={users}
                                      bugs={bugs}
                                      currentUser={currentUser}
                                      fetchAllData={fetchAllData}
                                      token={token}
                                      subTab="overview"
                                      loading={initialDataLoading}
                                    />
                                  }
                                />
                                <Route
                                  path="/projects/:id/backlog"
                                  element={
                                    <ProjectDetailView
                                      projects={projects}
                                      tasks={tasks}
                                      sprints={sprints}
                                      users={users}
                                      bugs={bugs}
                                      currentUser={currentUser}
                                      fetchAllData={fetchAllData}
                                      token={token}
                                      subTab="backlog"
                                    />
                                  }
                                />
                                <Route
                                  path="/projects/:id/sprints"
                                  element={
                                    <ProjectDetailView
                                      projects={projects}
                                      tasks={tasks}
                                      sprints={sprints}
                                      users={users}
                                      bugs={bugs}
                                      currentUser={currentUser}
                                      fetchAllData={fetchAllData}
                                      token={token}
                                      subTab="sprints"
                                    />
                                  }
                                />
                                <Route
                                  path="/projects/:projectId/sprints/:sprintId"
                                  element={
                                    <SprintDetailView
                                      token={token}
                                      currentUser={currentUser}
                                      fetchAllData={fetchAllData}
                                      onSprintUpdated={applySprintUpdate}
                                      users={users}
                                      tasks={tasks}
                                      taskDataLoaded={!initialDataLoading}
                                    />
                                  }
                                />
                                <Route
                                  path="/projects/:id/board"
                                  element={
                                    <ProjectDetailView
                                      projects={projects}
                                      tasks={tasks}
                                      sprints={sprints}
                                      users={users}
                                      bugs={bugs}
                                      currentUser={currentUser}
                                      fetchAllData={fetchAllData}
                                      token={token}
                                      subTab="board"
                                    />
                                  }
                                />
                                <Route
                                  path="/projects/:id/:section"
                                  element={
                                    <ProjectDetailView
                                      projects={projects}
                                      tasks={tasks}
                                      sprints={sprints}
                                      users={users}
                                      bugs={bugs}
                                      currentUser={currentUser}
                                      fetchAllData={fetchAllData}
                                      token={token}
                                    />
                                  }
                                />
                                <Route
                                  path="/tasks"
                                  element={
                                    <TaskBacklogView
                                      tasks={tasks}
                                      users={users}
                                      projects={projects}
                                      sprints={sprints}
                                      token={token}
                                      currentUser={currentUser}
                                      loading={initialDataLoading}
                                      onCreateTask={() =>
                                        setShowTaskModal(true)
                                      }
                                      fetchAllData={fetchAllData}
                                    />
                                  }
                                />
                                <Route
                                  path="/tasks/:id"
                                  element={
                                    <TaskDetailView
                                      tasks={tasks}
                                      users={users}
                                      sprints={sprints}
                                      token={token}
                                      fetchAllData={fetchAllData}
                                    />
                                  }
                                />
                                <Route
                                  path="/workload"
                                  element={
                                    <AdminCapacityView
                                      token={token}
                                      users={users}
                                      fetchAllData={fetchAllData}
                                    />
                                  }
                                />
                                <Route
                                  path="/workload/:employeeId"
                                  element={
                                    <EmployeeWorkloadDetailView token={token} />
                                  }
                                />
                                <Route
                                  path="/standups"
                                  element={
                                    <DailyProgressView
                                      progressLogs={progressLogs}
                                      tasks={tasks}
                                      users={users}
                                      projects={projects}
                                      sprints={sprints}
                                      currentUser={currentUser}
                                      token={token}
                                      fetchAllData={fetchAllData}
                                    />
                                  }
                                />
                                <Route
                                  path="/bugs"
                                  element={
                                    <BugTrackerView
                                      bugs={bugs}
                                      users={users}
                                      currentUser={currentUser}
                                      token={token}
                                      fetchAllData={fetchAllData}
                                      onReportBug={() => setShowBugModal(true)}
                                    />
                                  }
                                />
                                <Route
                                  path="/calendar"
                                  element={
                                    <AdminCalendarView
                                      tasks={tasks}
                                      sprints={sprints}
                                      projects={projects}
                                      bugs={bugs}
                                      users={users}
                                      token={token}
                                      fetchAllData={fetchAllData}
                                    />
                                  }
                                />
                                <Route
                                  path="/timeline"
                                  element={
                                    <SprintTimelineView
                                      tasks={tasks}
                                      sprints={sprints}
                                      projects={projects}
                                      token={token}
                                      fetchAllData={fetchAllData}
                                    />
                                  }
                                />
                                <Route
                                  path="/approvals"
                                  element={
                                    <ReviewApprovalView
                                      tasks={tasks}
                                      users={users}
                                      sprints={sprints}
                                      currentUser={currentUser}
                                      token={token}
                                      fetchAllData={fetchAllData}
                                    />
                                  }
                                />
                                <Route
                                  path="/reports"
                                  element={
                                    <ReportsAnalyticsView
                                      token={token}
                                      tasks={tasks}
                                      bugs={bugs}
                                      sprints={sprints}
                                      projects={projects}
                                      users={users}
                                    />
                                  }
                                />
                                <Route
                                  path="/time-logs"
                                  element={
                                    <TimeLogsView
                                      token={token}
                                      users={users}
                                      projects={projects}
                                      sprints={sprints}
                                    />
                                  }
                                />
                                <Route
                                  path="/notifications"
                                  element={
                                    <NotificationDropdown
                                      currentUser={currentUser}
                                      token={token}
                                    />
                                  }
                                />
                                <Route
                                  path="/settings"
                                  element={
                                    <AdministrationSettingsView
                                      currentUser={currentUser}
                                      token={token}
                                      users={users}
                                    />
                                  }
                                />
                                <Route
                                  path="/audit-logs"
                                  element={
                                    <AuditLogsView
                                      currentUser={currentUser}
                                      token={token}
                                    />
                                  }
                                />
                                <Route
                                  path="*"
                                  element={
                                    <Navigate to="/admin/dashboard" replace />
                                  }
                                />
                              </Routes>
                            )
                          }
                        />

                        {/* EMPLOYEE ROUTES (Dedicated Separate URLs) */}
                        <Route
                          path="/employee/dashboard"
                          element={
                            <EmployeeDashboardView
                              key={currentUser?.id || currentUser?._id}
                              currentUser={currentUser}
                              token={token}
                              revision={dashboardRevision}
                              onRefresh={refreshEmployeeDashboard}
                              onUnauthorized={handleLogout}
                              onTokenRefreshed={setToken}
                            />
                          }
                        />
                        <Route
                          path="/employee/projects"
                          element={
                            <EmployeeProjectsView
                              currentUser={currentUser}
                              token={token}
                            />
                          }
                        />
                        <Route
                          path="/employee/projects/:id"
                          element={
                            <EmployeeProjectDetailView
                              token={token}
                              currentUser={currentUser}
                            />
                          }
                        />
                        <Route
                          path="/employee/tasks"
                          element={
                            <EmployeeTasksView
                              currentUser={currentUser}
                              tasks={tasks}
                              projects={projects}
                              sprints={sprints}
                              token={token}
                              fetchAllData={fetchAllData}
                            />
                          }
                        />
                        <Route
                          path="/employee/tasks/:id"
                          element={<EmployeeTaskAssignmentView token={token} />}
                        />
                        <Route
                          path="/employee/sprints/:id"
                          element={
                            <EmployeeSprintAssignmentView token={token} />
                          }
                        />
                        <Route
                          path="/employee/board"
                          element={
                            <EmployeeBoardView
                              currentUser={currentUser}
                              tasks={tasks}
                              token={token}
                              fetchAllData={fetchAllData}
                            />
                          }
                        />
                        <Route
                          path="/employee/standups"
                          element={
                            <EmployeeStandupView
                              currentUser={currentUser}
                              progressLogs={progressLogs}
                              tasks={tasks}
                              token={token}
                              fetchAllData={fetchAllData}
                            />
                          }
                        />
                        <Route
                          path="/employee/time-logs"
                          element={
                            <EmployeeTimeLogsView
                              currentUser={currentUser}
                              tasks={tasks}
                              token={token}
                              fetchAllData={fetchAllData}
                            />
                          }
                        />
                        <Route
                          path="/employee/bugs"
                          element={
                            <EmployeeBugsView
                              currentUser={currentUser}
                              bugs={bugs}
                              projects={projects}
                              token={token}
                              fetchAllData={fetchAllData}
                            />
                          }
                        />
                        <Route
                          path="/employee/calendar"
                          element={
                            <EmployeeCalendarView
                              currentUser={currentUser}
                              tasks={tasks}
                              token={token}
                              fetchAllData={fetchAllData}
                            />
                          }
                        />
                        <Route
                          path="/employee/reports"
                          element={
                            <EmployeeReportsView
                              currentUser={currentUser}
                              tasks={tasks}
                              projects={projects}
                              sprints={sprints}
                            />
                          }
                        />
                        <Route
                          path="/employee/profile"
                          element={
                            <EmployeeProfileView
                              currentUser={currentUser}
                              token={token}
                              fetchAllData={fetchAllData}
                            />
                          }
                        />

                        <Route
                          path="*"
                          element={
                            isEmployee ? (
                              <Navigate to="/employee/dashboard" replace />
                            ) : (
                              <Navigate to="/admin/dashboard" replace />
                            )
                          }
                        />
                      </Routes>
                    )}
                  </Suspense>
                </div>
              </main>

              <Suspense fallback={null}>
                {showTaskModal && (
                  <CreateTaskModal
                    projects={projects}
                    sprints={sprints}
                    users={users}
                    token={token}
                    onClose={() => setShowTaskModal(false)}
                    onCreated={fetchAllData}
                  />
                )}
                {showCreateProjectModal && (
                  <CreateProjectModal
                    users={users}
                    token={token}
                    onClose={() => setShowCreateProjectModal(false)}
                    onCreated={fetchAllData}
                  />
                )}
                {showUserModal && (
                  <CreateUserModal
                    token={token}
                    onClose={() => setShowUserModal(false)}
                    onCreated={() => {
                      fetchAllData();
                      setEmployeeDirectoryVersion((version) => version + 1);
                    }}
                  />
                )}
                {showBugModal && (
                  <CreateBugModal
                    projects={projects}
                    tasks={tasks}
                    sprints={sprints}
                    users={users}
                    currentUser={currentUser}
                    token={token}
                    onClose={() => setShowBugModal(false)}
                    onCreated={fetchAllData}
                  />
                )}
                {showSprintModal && (
                  <CreateSprintModal
                    projects={projects}
                    users={users}
                    tasks={tasks}
                    sprints={sprints}
                    token={token}
                    onClose={() => setShowSprintModal(false)}
                    onCreated={fetchAllData}
                  />
                )}
              </Suspense>
            </div>
          }
        />
      </Route>
    </Routes>
  );
}
