import React, { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import api from "@/lib/api";
import ThemeToggle from "@/components/ThemeToggle";

const inputClass =
  "w-full text-foreground bg-card text-sm py-2.5 px-3.5 rounded-xl border border-input outline-none placeholder:text-subtle transition-all duration-200 focus:border-primary focus:ring-2 focus:ring-primary/15 hover:border-line-strong";

export default function ResetPassword() {
  const [params] = useSearchParams();
  const token = params.get("token") || "";
  const navigate = useNavigate();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    if (password.length < 8) return setError("Password must be at least 8 characters.");
    if (password !== confirm) return setError("Passwords do not match.");
    setLoading(true);
    try {
      await api.post("/auth/reset-password", { token, new_password: password });
      setDone(true);
      setTimeout(() => navigate("/"), 2000);
    } catch (err) {
      setError(err.response?.data?.detail || "Something went wrong. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-background flex items-center justify-center px-4 relative">
      <div className="absolute top-4 right-4"><ThemeToggle /></div>
      <div className="w-full max-w-[400px] bg-card rounded-2xl shadow-xl shadow-black/5 border border-border px-8 py-9">
        <h2 className="text-foreground text-[28px] font-bold tracking-tight">Choose a new password</h2>
        {!token ? (
          <p className="text-soft text-sm mt-3">This reset link is missing its token. Request a new one.</p>
        ) : done ? (
          <p className="text-soft text-sm mt-3">Password updated. Taking you to sign in...</p>
        ) : (
          <form onSubmit={handleSubmit} className="flex flex-col gap-4 mt-3">
            <input type="password" required placeholder="New password" value={password}
              onChange={(e) => setPassword(e.target.value)} className={inputClass} />
            <input type="password" required placeholder="Confirm new password" value={confirm}
              onChange={(e) => setConfirm(e.target.value)} className={inputClass} />
            {error && <p className="text-red-500 text-xs">{error}</p>}
            <button
              type="submit"
              disabled={loading}
              className="w-full bg-primary text-white text-sm font-semibold py-2.5 rounded-xl border-0 cursor-pointer disabled:opacity-50"
            >
              {loading ? "Saving..." : "Update password"}
            </button>
          </form>
        )}
        <Link to="/forgot-password" className="block text-center text-brand text-sm font-medium mt-6">
          Request a new link
        </Link>
      </div>
    </div>
  );
}
