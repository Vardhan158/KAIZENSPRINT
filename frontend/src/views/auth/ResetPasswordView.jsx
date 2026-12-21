import React, { useState, useEffect } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  Lock,
  Check,
  AlertCircle,
  Eye,
  EyeOff,
  ArrowRight,
} from "lucide-react";
import toast from "../../utils/toast";

const API_BASE =
  import.meta.env.VITE_API_BASE || "https://kaizensprint.onrender.com/api";

export default function ResetPasswordView() {
  const [searchParams] = useSearchParams();
  const tokenFromUrl = searchParams.get("token") || "";

  const [resetToken, setResetToken] = useState(tokenFromUrl);
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [success, setSuccess] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");

  useEffect(() => {
    if (tokenFromUrl) {
      setResetToken(tokenFromUrl);
    }
  }, [tokenFromUrl]);

  const validateComplexity = (pass) => {
    if (!pass || pass.length < 8)
      return "Password must be at least 8 characters long.";
    if (!/[A-Z]/.test(pass))
      return "Password must contain at least one uppercase letter.";
    if (!/[a-z]/.test(pass))
      return "Password must contain at least one lowercase letter.";
    if (!/[0-9]/.test(pass))
      return "Password must contain at least one number.";
    if (!/[^A-Za-z0-9]/.test(pass))
      return "Password must contain at least one special character.";
    return null;
  };

  const handleReset = async (e) => {
    e.preventDefault();
    setErrorMessage("");

    if (!resetToken) {
      setErrorMessage("Missing password reset token from email link.");
      return;
    }

    const complexityErr = validateComplexity(newPassword);
    if (complexityErr) {
      setErrorMessage(complexityErr);
      return;
    }

    if (newPassword !== confirmPassword) {
      setErrorMessage("Passwords do not match.");
      return;
    }

    setSubmitting(true);

    try {
      const res = await fetch(`${API_BASE}/v1/auth/reset-password`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: resetToken, newPassword }),
      });
      const data = await res.json();

      if (res.ok) {
        setSuccess(true);
        toast.success("Password reset successful. Redirecting to login...");
        setTimeout(() => {
          window.location.href = "https://kaizensprint-1.onrender.com/login";
        }, 2000);
      } else {
        const errText =
          data.error || "Password reset failed or link has expired.";
        setErrorMessage(errText);
        toast.error(errText);
      }
    } catch {
      const netErr = "Network error during password reset.";
      setErrorMessage(netErr);
      toast.error(netErr);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen w-full flex items-center justify-center p-6 bg-slate-50 font-sans">
      <div className="w-full max-w-md bg-white p-10 rounded-2xl border border-slate-200 shadow-xl space-y-6">
        <div className="text-center space-y-2">
          <div className="inline-flex items-center justify-center w-12 h-12 rounded-xl bg-blue-600 text-white shadow-md shadow-blue-600/25">
            <Lock className="w-6 h-6" />
          </div>
          <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight">
            Reset Password
          </h1>
          <p className="text-xs text-slate-600 font-medium">
            Create a secure new password for your KaizenSprint account.
          </p>
        </div>

        {errorMessage && (
          <div className="p-3.5 bg-rose-50 border border-rose-200 text-rose-800 rounded-xl text-xs font-semibold flex items-center space-x-2.5">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{errorMessage}</span>
          </div>
        )}

        {success ? (
          <div className="p-5 bg-emerald-50 text-emerald-900 border border-emerald-300 rounded-xl text-xs text-center space-y-3 font-medium">
            <Check className="w-8 h-8 mx-auto text-emerald-600" />
            <p className="font-bold text-sm text-emerald-950">
              Password Reset Successful
            </p>
            <p className="text-emerald-800">
              Your password has been updated. Redirecting to
              https://kaizensprint-1.onrender.com/login...
            </p>
          </div>
        ) : (
          <form onSubmit={handleReset} className="space-y-4">
            {!tokenFromUrl && (
              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-slate-800 uppercase tracking-wider">
                  Reset Token
                </label>
                <input
                  type="text"
                  required
                  placeholder="Paste token if not loaded from link"
                  value={resetToken}
                  onChange={(e) => setResetToken(e.target.value)}
                  className="w-full bg-white text-slate-900 border border-slate-300 hover:border-slate-400 rounded-xl h-11 px-4 text-sm font-medium focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-slate-900/10 transition-all placeholder:text-slate-400"
                />
              </div>
            )}

            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-slate-800 uppercase tracking-wider">
                New Password
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type={showPassword ? "text" : "password"}
                  required
                  placeholder="••••••••"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full bg-white text-slate-900 border border-slate-300 hover:border-slate-400 rounded-xl h-11 pl-11 pr-12 text-sm font-medium focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-slate-900/10 transition-all placeholder:text-slate-400"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-1"
                >
                  {showPassword ? (
                    <EyeOff className="w-4 h-4" />
                  ) : (
                    <Eye className="w-4 h-4" />
                  )}
                </button>
              </div>
              <p className="text-[11px] text-slate-500 font-medium">
                Must be 8+ chars with uppercase, lowercase, number & special
                char.
              </p>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-slate-800 uppercase tracking-wider">
                Confirm Password
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type={showConfirmPassword ? "text" : "password"}
                  required
                  placeholder="••••••••"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="w-full bg-white text-slate-900 border border-slate-300 hover:border-slate-400 rounded-xl h-11 pl-11 pr-12 text-sm font-medium focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-slate-900/10 transition-all placeholder:text-slate-400"
                />
                <button
                  type="button"
                  onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-1"
                >
                  {showConfirmPassword ? (
                    <EyeOff className="w-4 h-4" />
                  ) : (
                    <Eye className="w-4 h-4" />
                  )}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full bg-blue-600 hover:bg-blue-700 text-white font-semibold text-sm h-11 rounded-xl shadow-md shadow-blue-600/25 flex items-center justify-center space-x-2 transition-all cursor-pointer disabled:opacity-70"
            >
              <span>
                {submitting ? "Resetting Password..." : "Confirm New Password"}
              </span>
              {!submitting && <ArrowRight className="w-4 h-4" />}
            </button>
          </form>
        )}

        <div className="pt-4 border-t border-slate-200 text-center text-xs text-slate-600 font-medium">
          <Link to="/login" className="text-blue-600 font-bold hover:underline">
            Back to Login
          </Link>
        </div>
      </div>
    </div>
  );
}
