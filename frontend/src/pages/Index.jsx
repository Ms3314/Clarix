import React, { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import api from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { resetAllStores } from "@/lib/resetStores";
import ThemeToggle from "@/components/ThemeToggle";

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

        <Link to="/" aria-label="Clarix home" className="relative z-10 w-fit">
          <img src="/icon.png" alt="" className="w-[56px] h-[54px] object-fill" />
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
            <Link to="/" aria-label="Clarix home">
              <img src="/icon.png" alt="" className="w-[52px] h-[50px] mb-3 object-fill" />
            </Link>
            <span className="text-foreground text-xl font-bold text-center">
              The Classroom of your Dreams !!
            </span>
          </div>

          {/* Form Card */}
          <div className="bg-card rounded-2xl shadow-xl shadow-black/5 border border-border px-8 py-9">
            <div className="mb-7">
              <h2 className="text-foreground text-3xl font-bold tracking-tight">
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
                <label className="text-soft text-sm font-medium block mb-1.5">
                  {isLogin ? "Username or email" : "Username"}
                </label>
                <Input
                  placeholder={isLogin ? "Enter your username or email" : "Enter your username"}
                  value={formData.username}
                  onChange={(e) =>
                    setFormData({ ...formData, username: e.target.value })
                  }
                  className="h-11"
                />
              </div>

              {!isLogin && (
                <>
                  <div>
                    <label className="text-soft text-sm font-medium block mb-1.5">
                      Email
                    </label>
                    <Input
                      placeholder="you@example.com"
                      value={formData.email}
                      onChange={(e) =>
                        setFormData({ ...formData, email: e.target.value })
                      }
                      className="h-11"
                    />
                  </div>

                  <div>
                    <label className="text-soft text-sm font-medium block mb-1.5">
                      I am a
                    </label>
                    <div className="flex gap-2.5">
                      {["student", "teacher"].map((role) => (
                        <label
                          key={role}
                          className={`flex-1 flex items-center justify-center cursor-pointer py-2.5 px-4 rounded-xl border text-sm font-medium transition-all duration-200 ${
                            formData.role === role
                              ? "border-primary bg-primary/8 text-brand shadow-sm"
                              : "border-input text-muted-foreground bg-card hover:border-line-strong"
                          }`}
                        >
                          <input
                            type="radio"
                            value={role}
                            checked={formData.role === role}
                            onChange={(e) =>
                              setFormData({ ...formData, role: e.target.value })
                            }
                            className="sr-only"
                          />
                          <svg
                            className={`w-3.5 h-3.5 mr-2 ${
                              formData.role === role
                                ? "text-brand"
                                : "text-subtle"
                            }`}
                            fill="currentColor"
                            viewBox="0 0 20 20"
                          >
                            {formData.role === role ? (
                              <path
                                fillRule="evenodd"
                                d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z"
                                clipRule="evenodd"
                              />
                            ) : (
                              <path
                                fillRule="evenodd"
                                d="M10 18a8 8 0 100-16 8 8 0 000 16zm1-11a1 1 0 10-2 0v3.586L7.707 9.293a1 1 0 00-1.414 1.414l3 3a1 1 0 001.414 0l3-3a1 1 0 00-1.414-1.414L11 10.586V7z"
                                clipRule="evenodd"
                              />
                            )}
                          </svg>
                          {role.charAt(0).toUpperCase() + role.slice(1)}
                        </label>
                      ))}
                    </div>
                  </div>
                </>
              )}

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-soft text-sm font-medium">
                    Password
                  </label>
                  {isLogin && (
                    <Link to="/forgot-password" className="text-brand text-xs font-medium hover:text-brand transition-colors">
                      Forgot?
                    </Link>
                  )}
                </div>
                <Input
                  type="password"
                  placeholder="Enter your password"
                  value={formData.password}
                  onChange={(e) =>
                    setFormData({ ...formData, password: e.target.value })
                  }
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
