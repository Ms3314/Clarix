import React, { useState } from "react";
import { Link } from "react-router-dom";
import api from "@/lib/api";
import AuthCard from "@/components/AuthCard";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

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
    <AuthCard title="Forgot password?">
      {sent ? (
        <p className="mt-3 text-sm leading-relaxed text-soft">
          If an account exists for <span className="font-medium text-foreground">{email}</span>, we have sent a
          link to reset your password. It works for 30 minutes.
        </p>
      ) : (
        <form onSubmit={handleSubmit} className="mt-3 flex flex-col gap-4">
          <p className="text-sm text-soft">Enter your email and we will send you a link to choose a new password.</p>
          <Input type="email" required placeholder="you@example.com" aria-label="Email" value={email} onChange={(e) => setEmail(e.target.value)} />
          {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
          <Button type="submit" size="lg" disabled={loading || !email}>{loading ? "Sending…" : "Send reset link"}</Button>
        </form>
      )}
      <Link to="/login" className="mt-6 block text-center text-sm font-medium text-brand hover:underline">Back to sign in</Link>
    </AuthCard>
  );
}
