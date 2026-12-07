import React, { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import api from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { OptionCard } from "@/components/ui/option-card";
import { resetAllStores } from "@/lib/resetStores";
import ThemeToggle from "@/components/ThemeToggle";
import Wordmark from "@/components/Wordmark";

export default () => {
  const navigate = useNavigate();
  const [isLogin, setIsLogin] = useState(true);
  const [formData, setFormData] = useState({
    username: "",
    email: "",
    password: "",
    role: "student",
  });
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);

    try {
      if (isLogin) {
        const response = await api.post("/auth/login", {
          username: formData.username,
          password: formData.password,
        });
        localStorage.setItem("clarix_token", response.data.access_token);
        resetAllStores();
        const redirectCode = localStorage.getItem('join_redirect')
        if (redirectCode) {
          localStorage.removeItem('join_redirect')
          navigate(`/join/${redirectCode}`)
        } else {
          navigate("/dashboard")
        }
      } else {
        await api.post("/auth/signup", {
          username: formData.username,
          email: formData.email,
          password: formData.password,
          role: formData.role,
        });
        setIsLogin(true);
        setFormData({ username: "", email: "", password: "", role: "student" });
        alert("Registration successful! Please login.");
      }
    } catch (error) {
      const detail = error.response?.data?.detail;
      const msg = Array.isArray(detail)
        ? detail.map((d) => d.msg || d).join(", ")
        : detail || error.response?.data?.message || "An error occurred";
      alert(msg);
    } finally {
      setLoading(false);
    }
  };

  const toggleMode = () => {
    setIsLogin(!isLogin);
    setFormData({ username: "", email: "", password: "", role: "student" });
  };

  return (
    <div className="flex h-screen bg-card overflow-hidden">
      <ThemeToggle floating />
      {/* Left — Brand Section */}
      <div className="hidden lg:flex flex-1 flex-col relative bg-gradient-to-br from-muted via-muted to-muted pt-12 pl-12 overflow-hidden">
        <div className="absolute top-[-80px] right-[-80px] w-[300px] h-[300px] rounded-full bg-primary/5" />
        <div className="absolute bottom-[120px] left-[-60px] w-[200px] h-[200px] rounded-full bg-primary/8" />
        <div className="absolute top-[40%] right-[20%] w-[120px] h-[120px] rounded-full bg-primary/4" />

        <Link to="/" aria-label="Clarix home" className="relative z-10 w-fit text-foreground">
          <Wordmark className="h-14" />
        </Link>
        <div className="flex-1 flex flex-col justify-center pb-20 pl-10 relative z-10">
          <div className="flex flex-col gap-5">
            <h1 className="text-foreground text-5xl font-semibold leading-[1.1] tracking-tight max-w-[520px]">
              The Classroom of your Dreams !!
            </h1>
            <p className="text-soft text-lg leading-relaxed max-w-[460px]">
              Empower your educational journey with AI-powered classroom
              management and study tools designed for modern learners.
            </p>
          </div>
        </div>
      </div>

      {/* Right — Auth Section */}
      <div className="flex-1 flex items-center justify-center bg-gradient-to-br from-background to-muted px-5">
        <div className="w-full max-w-[400px]">
          {/* Mobile Logo */}
          <div className="lg:hidden flex flex-col items-center mb-8">
            <Link to="/" aria-label="Clarix home" className="mb-3 text-foreground">
              <Wordmark className="h-12" />
            </Link>
            <span className="text-foreground text-xl font-bold text-center">
              The Classroom of your Dreams !!
            </span>
          </div>

          {/* Form Card */}
          <div className="bg-card rounded-2xl shadow-float border border-border px-8 py-9">
            <div className="mb-7">
              <h2 className="text-foreground text-3xl font-semibold tracking-tight">
                {isLogin ? "Welcome back" : "Create account"}
              </h2>
              <p className="text-muted-foreground text-sm mt-1.5">
                {isLogin
                  ? "Sign in to your account to continue"
                  : "Join Clarix to start learning"}
              </p>
            </div>

            <form onSubmit={handleSubmit} className="flex flex-col gap-4">
              <div>
                <Label htmlFor="auth-username">{isLogin ? "Username or email" : "Username"}</Label>
                <Input
                  id="auth-username"
                  placeholder={isLogin ? "Enter your username or email" : "Enter your username"}
                  value={formData.username}
                  onChange={(e) => setFormData({ ...formData, username: e.target.value })}
                  className="h-11"
                />
              </div>

              {!isLogin && (
                <>
                  <div>
                    <Label htmlFor="auth-email">Email</Label>
                    <Input
                      id="auth-email"
                      placeholder="you@example.com"
                      value={formData.email}
                      onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                      className="h-11"
                    />
                  </div>

                  <div>
                    <p className="mb-1.5 text-sm font-medium text-soft">I am a</p>
                    <div className="flex gap-2">
                      {["student", "teacher"].map((role) => (
                        <OptionCard
                          key={role}
                          title={role.charAt(0).toUpperCase() + role.slice(1)}
                          selected={formData.role === role}
                          onClick={() => setFormData({ ...formData, role })}
                          className="justify-center py-2.5"
                        />
                      ))}
                    </div>
                  </div>
                </>
              )}

              <div>
                <div className="flex items-center justify-between">
                  <Label htmlFor="auth-password">Password</Label>
                  {isLogin && (
                    <Link to="/forgot-password" className="mb-1.5 text-xs font-medium text-brand hover:underline">
                      Forgot?
                    </Link>
                  )}
                </div>
                <Input
                  id="auth-password"
                  type="password"
                  placeholder="Enter your password"
                  value={formData.password}
                  onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                  className="h-11"
                />
              </div>

              <Button type="submit" size="lg" disabled={loading} className="mt-1 w-full">
                {loading ? "Processing…" : isLogin ? "Sign In" : "Create Account"}
              </Button>
            </form>

            <div className="flex items-center justify-center gap-1.5 mt-6">
              <span className="text-muted-foreground text-sm">
                {isLogin
                  ? "Don't have an account?"
                  : "Already have an account?"}
              </span>
              <button
                type="button"
                onClick={toggleMode}
                className="cursor-pointer text-sm font-semibold text-brand hover:underline"
              >
                {isLogin ? "Register" : "Sign In"}
              </button>
            </div>
          </div>

          <p className="text-center text-sm text-muted-foreground mt-5">
            Just looking around?{" "}
            <Link to="/demo" className="font-semibold text-brand hover:underline">Try the demo</Link>
          </p>

          <p className="text-subtle text-xs text-center mt-3">
            By continuing, you agree to our Terms of Service and Privacy Policy.
          </p>
        </div>
      </div>
    </div>
  );
};
