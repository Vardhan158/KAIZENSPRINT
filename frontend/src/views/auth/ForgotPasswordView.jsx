import React, { useState } from "react";
import { Link } from "react-router-dom";
import { Mail, Check, ArrowRight, AlertCircle } from "lucide-react";
import toast from "../../utils/toast";

const API_BASE =
  import.meta.env.VITE_API_BASE || "https://kaizensprint.onrender.com/api";

export default function ForgotPasswordView() {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorMessage("");
    setSubmitting(true);

    try {
      const res = await fetch(`${API_BASE}/v1/auth/forgot-password`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim() }),
      });
      const data = await res.json();

      if (res.ok) {
        setSent(true);
        toast.success("Password reset link dispatched to your email.");
      } else {
        const errText = data.error || "Failed to send password reset email.";
        setErrorMessage(errText);
        toast.error(errText);
      }
    } catch {
      const netErr =
        "Network error while dispatching reset link. Please retry.";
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
          <div className="inline-flex items-center justify-center w-12 h-12 rounded-xl bg-blue-600 text-white shadow-md shadow-blue-500/25">
            <Mail className="w-6 h-6" />
          </div>
          <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight">
            Forgot Password
          </h1>
          <p className="text-xs text-slate-600 font-medium">
            Enter your registered email to receive a secure password reset link.
          </p>
        </div>

        {errorMessage && (
          <div className="p-3.5 bg-rose-50 border border-rose-200 text-rose-800 rounded-xl text-xs font-semibold flex items-center space-x-2.5">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{errorMessage}</span>
          </div>
        )}

        {sent ? (
          <div className="p-5 bg-emerald-50 text-emerald-900 border border-emerald-300 rounded-xl text-xs text-center space-y-3 font-medium">
            <Check className="w-8 h-8 mx-auto text-emerald-600" />
            <p className="font-bold text-sm text-emerald-950">
              Password Reset Email Dispatched
            </p>
            <p className="text-emerald-800 leading-relaxed">
              If your email is registered, a secure password reset link has been
              dispatched to your inbox. Please check your email to proceed.
            </p>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-slate-800 uppercase tracking-wider">
                Registered Email
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="email"
                  required
                  placeholder="name@company.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full bg-white text-slate-900 border border-slate-300 hover:border-slate-400 rounded-xl h-11 pl-11 pr-4 text-sm font-medium focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-slate-900/10 transition-all placeholder:text-slate-400"
                />
              </div>
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="w-full bg-blue-600 hover:bg-blue-700 text-white font-semibold text-sm h-11 rounded-xl shadow-md shadow-blue-600/25 flex items-center justify-center space-x-2 transition-all cursor-pointer disabled:opacity-70"
            >
              <span>{submitting ? "Sending Link..." : "Send Reset Link"}</span>
              {!submitting && <ArrowRight className="w-4 h-4" />}
            </button>
          </form>
        )}

        <div className="pt-4 border-t border-slate-200 text-center text-xs text-slate-600 font-medium">
          Remember your password?{" "}
          <Link to="/login" className="text-blue-600 font-bold hover:underline">
            Back to Login
          </Link>
        </div>
      </div>
    </div>
  );
}
