import { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import {
  Sparkles,
  AlertCircle,
  ArrowRight,
  Lock,
  Mail,
  Eye,
  EyeOff,
  CheckCircle2,
  Kanban,
  Circle,
  ShieldCheck,
  Loader2,
} from "lucide-react";
import toast from "./utils/toast";
import { API_BASE } from "./config/api";
const GOOGLE_CLIENT_ID =
  import.meta.env.VITE_GOOGLE_CLIENT_ID ||
  "744543574666-oqivljk6b1ds7g587a60r6d3bsonqlur.apps.googleusercontent.com";

export default function Login({ onAuthenticated, onAuthenticationFailure }) {
  const [loginEmail, setLoginEmail] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const navigate = useNavigate();
  const location = useLocation();

  const postLoginPath = (role) => {
    const from = location.state?.from;
    const intendedPath = from
      ? `${from.pathname || ""}${from.search || ""}${from.hash || ""}`
      : "";
    if (!intendedPath.startsWith("/") || intendedPath.startsWith("//"))
      return "";
    const isEmpRole = String(role || "").toLowerCase() === "employee";
    const isEmpRoute = intendedPath.startsWith("/employee");
    if (isEmpRole && !isEmpRoute) return "/employee/dashboard";
    if (!isEmpRole && isEmpRoute) return "/admin/dashboard";
    return intendedPath;
  };

  const handleLogin = async (e) => {
    e.preventDefault();
    setErrorMessage("");
    setSubmitting(true);

    try {
      const res = await fetch(`${API_BASE}/v1/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: loginEmail.trim(),
          password: loginPassword,
        }),
      });
      const data = await res.json();

      if (res.ok) {
        onAuthenticated(data);
        toast.success(`Welcome back, ${data.user.name || "User"}!`);

        const userRole = String(data.user.role || "employee").toLowerCase();
        const targetPath =
          postLoginPath(userRole) ||
          (userRole === "employee"
            ? "/employee/dashboard"
            : "/admin/dashboard");
        navigate(targetPath, { replace: true });
      } else {
        const errText =
          data.error || "Invalid credentials. Please check email and password.";
        setErrorMessage(errText);
        toast.error(errText);
      }
    } catch {
      const netErr =
        "Network error during sign in. Please verify connection and retry.";
      setErrorMessage(netErr);
      toast.error(netErr);
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleSignIn = () => {
    setErrorMessage("");
    if (typeof window.google === "undefined" || !window.google.accounts) {
      toast.error(
        "Google Sign-In is initializing. Please try again in a moment.",
      );
      return;
    }

    try {
      const client = window.google.accounts.oauth2.initTokenClient({
        client_id: GOOGLE_CLIENT_ID,
        scope: "email profile openid",
        callback: async (tokenResponse) => {
          if (tokenResponse && tokenResponse.access_token) {
            setSubmitting(true);
            try {
              const res = await fetch(`${API_BASE}/v1/auth/google`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  accessToken: tokenResponse.access_token,
                }),
              });
              const data = await res.json();

              if (res.ok) {
                onAuthenticated(data);
                toast.success(
                  `Welcome via Google, ${data.user.name || "User"}!`,
                );

                const userRole = String(
                  data.user.role || "employee",
                ).toLowerCase();
                const targetPath =
                  postLoginPath(userRole) ||
                  (userRole === "employee"
                    ? "/employee/dashboard"
                    : "/admin/dashboard");
                navigate(targetPath, { replace: true });
              } else {
                onAuthenticationFailure();
                const errText =
                  "Please sign in using the email address registered by your administrator.";
                setErrorMessage(errText);
                toast.error(errText);
              }
            } catch (err) {
              onAuthenticationFailure();
              const netErr =
                "Please sign in using the email address registered by your administrator.";
              setErrorMessage(netErr);
              toast.error(netErr);
            } finally {
              setSubmitting(false);
            }
          }
        },
      });
      client.requestAccessToken();
    } catch (err) {
      setErrorMessage(
        "Please sign in using the email address registered by your administrator.",
      );
      toast.error(
        "Please sign in using the email address registered by your administrator.",
      );
    }
  };

  return (
    <div className="min-h-screen w-full flex font-sans bg-white overflow-hidden">
      {/* LEFT SECTION: BRAND HERO & SPRINT BOARD ILLUSTRATION */}
      <div className="hidden lg:flex lg:w-1/2 xl:w-7/12 bg-[#172554] text-white p-12 flex-col justify-between relative overflow-hidden bg-gradient-to-br from-[#172554] via-[#1e3a8a] to-[#2563eb]">
        {/* Ambient Decorative Blur Orbs */}
        <div className="absolute -top-24 -left-24 w-96 h-96 bg-[#4F46E5]/30 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute -bottom-24 -right-24 w-96 h-96 bg-[#2563EB]/30 rounded-full blur-3xl pointer-events-none" />

        {/* Top Branding */}
        <div className="relative z-10 flex items-center justify-between">
          <div className="flex items-center space-x-3">
            <div className="w-10 h-10 rounded-xl bg-[#2563EB] flex items-center justify-center shadow-lg shadow-[#2563EB]/40 text-white">
              <Sparkles className="w-5 h-5" />
            </div>
            <span className="text-xl font-extrabold tracking-tight text-white">
              KAIZENSPRINT
            </span>
          </div>
        </div>

        {/* Center Content & Sprint Board Illustration */}
        <div className="relative z-10 my-auto py-8 space-y-6 max-w-xl">
          <div className="space-y-3">
            <h2 className="text-3xl xl:text-4xl font-extrabold text-white leading-tight tracking-tight">
              Deliver High-Impact Sprints at Scale.
            </h2>
            <p className="text-sm text-blue-100/80 leading-relaxed font-normal">
              The enterprise-grade agile operating system with real-time sprint
              boards, workload capacity heatmaps, and streamlined review &
              approval workflows.
            </p>
          </div>

          {/* Modern Sprint Board Illustration Widget */}
          <div className="bg-white/10 backdrop-blur-xl border border-white/20 rounded-2xl p-6 shadow-2xl space-y-5 text-slate-100">
            {/* Widget Header */}
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <div className="flex items-center space-x-2">
                <Kanban className="w-4 h-4 text-blue-300" />
                <span className="font-bold text-xs text-white">
                  Sprint 1: Core Engine Board
                </span>
              </div>
              <span className="text-[10px] bg-indigo-400/15 text-indigo-100 font-bold border border-indigo-300/25 px-2.5 py-1 rounded-full">
                Workflow preview
              </span>
            </div>

            {/* Columns Illustration */}
            <div className="grid grid-cols-3 gap-3 text-xs">
              {[
                {
                  title: "Planned",
                  tone: "text-blue-200",
                  icon: Circle,
                  tasks: ["Shape the scope", "Confirm owners"],
                },
                {
                  title: "In progress",
                  tone: "text-indigo-200",
                  icon: Kanban,
                  tasks: ["Build the workflow", "Review changes"],
                },
                {
                  title: "Ready",
                  tone: "text-emerald-200",
                  icon: CheckCircle2,
                  tasks: ["Release with clarity", "Share the outcome"],
                },
              ].map(({ title, tone, icon: StatusIcon, tasks }) => (
                <div
                  key={title}
                  className="bg-[#172554]/35 border border-white/10 p-3 rounded-xl space-y-2.5 min-w-0 transition-all duration-300 hover:bg-[#172554]/50 hover:border-white/20"
                >
                  <div
                    className={`flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider ${tone}`}
                  >
                    <StatusIcon className="w-3 h-3 shrink-0" />
                    <span className="truncate">{title}</span>
                  </div>
                  {tasks.map((task, index) => (
                    <div
                      key={task}
                      className="bg-white/10 p-2.5 rounded-lg border border-white/10 space-y-1.5 transition-all duration-300 hover:bg-white/20 hover:-translate-y-1 hover:border-white/25 hover:shadow-lg cursor-pointer group"
                    >
                      <div
                        className={`h-1.5 rounded-full ${index === 0 ? "w-2/3 bg-blue-300/60" : "w-1/2 bg-indigo-300/45"}`}
                      />
                      <p className="text-[10px] leading-4 font-medium text-white/90 group-hover:text-white">
                        {task}
                      </p>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Footer info */}
        <div className="relative z-10 text-xs text-blue-100 font-semibold flex justify-between items-center">
          <span>KaizenSprint workspace</span>
          <span className="flex items-center space-x-1">
            <ShieldCheck className="w-4 h-4 text-blue-300" />
            <span>Secure sign-in</span>
          </span>
        </div>
      </div>

      {/* RIGHT SECTION: CLEAN ENTERPRISE LOGIN FORM */}
      <div className="w-full lg:w-1/2 xl:w-5/12 flex items-center justify-center p-6 sm:p-12 bg-slate-50/60 min-h-screen">
        <div className="w-full max-w-md bg-white p-10 rounded-2xl border border-slate-200/80 shadow-[0_8px_30px_rgb(0,0,0,0.04)] space-y-6 relative">
          {/* Form Header */}
          <div className="space-y-1.5 text-center lg:text-left">
            <h1 className="text-2xl font-extrabold text-[#172554] tracking-tight">
              Sign In to Workspace
            </h1>
            <p className="text-xs text-slate-500 font-medium">
              Enter your email and password to access KaizenSprint.
            </p>
          </div>

          {/* Error Alert Box */}
          {errorMessage && (
            <div className="p-3.5 bg-rose-50 border border-rose-200 text-rose-700 rounded-xl text-xs font-semibold flex items-center space-x-2.5">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
              <span>{errorMessage}</span>
            </div>
          )}

          {/* Login Form (20px Spacing Between Fields) */}
          <form onSubmit={handleLogin} className="flex flex-col gap-5">
            {/* Email Field */}
            <div className="space-y-1.5">
              <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider">
                Email Address
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none z-10" />
                <input
                  type="email"
                  required
                  placeholder="name@company.com"
                  value={loginEmail}
                  onChange={(e) => setLoginEmail(e.target.value)}
                  className="w-full bg-white text-slate-900 border border-slate-300 hover:border-slate-400 rounded-xl h-11 pl-11 pr-4 text-sm font-medium focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-slate-900/10 transition-all placeholder:text-slate-400"
                />
              </div>
            </div>

            {/* Password Field */}
            <div className="space-y-1.5">
              <div className="flex justify-between items-center">
                <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider">
                  Password
                </label>
                <Link
                  to="/forgot-password"
                  className="text-xs text-[#2563EB] hover:text-[#1d4ed8] font-semibold transition-colors"
                >
                  Forgot password?
                </Link>
              </div>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none z-10" />
                <input
                  type={showPassword ? "text" : "password"}
                  required
                  placeholder="••••••••"
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  className="w-full bg-white text-slate-900 border border-slate-300 rounded-xl h-11 pl-11 pr-12 text-sm font-medium focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/20 transition-all placeholder:text-slate-400"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 focus:outline-none p-1 transition-colors cursor-pointer z-10"
                  title={showPassword ? "Hide password" : "Show password"}
                >
                  {showPassword ? (
                    <EyeOff className="w-4 h-4" />
                  ) : (
                    <Eye className="w-4 h-4" />
                  )}
                </button>
              </div>
            </div>

            {/* Submit Button */}
            <button
              type="submit"
              disabled={submitting}
              className="w-full bg-[#2563EB] hover:bg-[#1d4ed8] text-white font-semibold text-sm h-11 rounded-xl shadow-md shadow-[#2563EB]/25 hover:shadow-lg hover:shadow-[#2563EB]/40 active:scale-[0.99] flex items-center justify-center space-x-2 transition-all cursor-pointer disabled:opacity-75 disabled:cursor-not-allowed disabled:hover:bg-[#2563EB] disabled:hover:shadow-md disabled:active:scale-100"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                  <span>Signing in...</span>
                </>
              ) : (
                <>
                  <span>Sign In to Workspace</span>
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>
          </form>

          {/* Divider */}
          <div className="relative flex py-1 items-center">
            <div className="flex-grow border-t border-slate-200"></div>
            <span className="flex-shrink mx-4 text-slate-400 text-[11px] uppercase tracking-wider font-bold">
              Or
            </span>
            <div className="flex-grow border-t border-slate-200"></div>
          </div>

          {/* Google Sign In Button */}
          <button
            type="button"
            onClick={handleGoogleSignIn}
            disabled={submitting}
            className="w-full bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 font-semibold text-sm h-11 rounded-xl shadow-sm hover:shadow-md active:scale-[0.99] flex items-center justify-center space-x-3 transition-all cursor-pointer disabled:opacity-75 disabled:cursor-not-allowed disabled:hover:bg-white disabled:active:scale-100"
          >
            {submitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin text-slate-500 shrink-0" />
                <span>Connecting...</span>
              </>
            ) : (
              <>
                <svg className="w-4 h-4" viewBox="0 0 24 24">
                  <path
                    fill="#4285F4"
                    d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
                  />
                </svg>
                <span>Continue with Google</span>
              </>
            )}
          </button>

          {/* Account Activation Footer Link */}
          <div className="pt-5 mt-4 border-t border-slate-100 text-center space-y-1">
            <p className="text-xs text-slate-700 font-semibold">
              Have an admin invitation code?
            </p>
            <Link
              to="/activate-account"
              className="inline-block text-xs font-bold text-[#2563EB] hover:text-[#1d4ed8] hover:underline transition-colors"
            >
              Activate Employee Account →
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
