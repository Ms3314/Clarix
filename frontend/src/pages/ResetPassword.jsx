import React, { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import api from "@/lib/api";
import AuthCard from "@/components/AuthCard";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";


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
      setTimeout(() => navigate("/login"), 2000);
    } catch (err) {
      setError(err.response?.data?.detail || "Something went wrong. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthCard title="Choose a new password">
      {!token ? (
        <p className="mt-3 text-sm text-soft">This reset link is missing its token. Request a new one.</p>
      ) : done ? (
        <p className="mt-3 text-sm text-soft">Password updated. Taking you to sign in…</p>
      ) : (
        <form onSubmit={handleSubmit} className="mt-3 flex flex-col gap-4">
          <Input type="password" required placeholder="New password" aria-label="New password" value={password} onChange={(e) => setPassword(e.target.value)} />
          <Input type="password" required placeholder="Confirm new password" aria-label="Confirm new password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
          {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
          <Button type="submit" size="lg" disabled={loading}>{loading ? "Saving…" : "Update password"}</Button>
        </form>
      )}
      <Link to="/forgot-password" className="mt-6 block text-center text-sm font-medium text-brand hover:underline">Request a new link</Link>
    </AuthCard>
  );
}
