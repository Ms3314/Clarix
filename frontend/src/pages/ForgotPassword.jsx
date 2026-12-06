import React, { useState } from "react";
import { Link } from "react-router-dom";
import api from "@/lib/api";
import ThemeToggle from "@/components/ThemeToggle";

const inputClass =
  "w-full text-foreground bg-card text-sm py-2.5 px-3.5 rounded-xl border border-input outline-none placeholder:text-subtle transition-all duration-200 focus:border-primary focus:ring-2 focus:ring-primary/15 hover:border-line-strong";

export default function ForgotPassword() {
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError("");
    try {
      await api.post("/auth/forgot-password", { email });
      setSent(true);
    } catch {
      setError("Something went wrong. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-background flex items-center justify-center px-4 relative">
      <div className="absolute top-4 right-4"><ThemeToggle /></div>
      <div className="w-full max-w-[400px] bg-card rounded-2xl shadow-xl shadow-black/5 border border-border px-8 py-9">
        <h2 className="text-foreground text-[28px] font-bold tracking-tight">Forgot password?</h2>
        {sent ? (
          <p className="text-soft text-sm mt-3 leading-relaxed">
            If an account exists for <span className="font-medium text-foreground">{email}</span>, we have sent a
            link to reset your password. It works for 30 minutes.
          </p>
        ) : (
          <form onSubmit={handleSubmit} className="flex flex-col gap-4 mt-3">
            <p className="text-soft text-sm">Enter your email and we will send you a link to choose a new password.</p>
            <input
              type="email"
              required
              placeholder="you@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className={inputClass}
            />
            {error && <p className="text-red-500 text-xs">{error}</p>}
            <button
              type="submit"
              disabled={loading || !email}
              className="w-full bg-primary text-white text-sm font-semibold py-2.5 rounded-xl border-0 cursor-pointer disabled:opacity-50"
            >
              {loading ? "Sending..." : "Send reset link"}
            </button>
          </form>
        )}
        <Link to="/" className="block text-center text-brand text-sm font-medium mt-6">Back to sign in</Link>
      </div>
    </div>
  );
}
