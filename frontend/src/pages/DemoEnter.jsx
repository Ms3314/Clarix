import { useState } from "react";
import { useNavigate, useSearchParams, Link } from "react-router-dom";
import { GraduationCap, Presentation } from "lucide-react";
import api from "@/lib/api";
import useAuthStore from "@/stores/authStore";
import { resetAllStores } from "@/lib/resetStores";
import AuthCard from "@/components/AuthCard";
import { Button } from "@/components/ui/button";

const ROLES = [
  { role: "teacher", icon: Presentation, title: "Look around as a teacher", text: "Upload notes (turned off in the demo), generate quizzes, post announcements and see your students." },
  { role: "student", icon: GraduationCap, title: "Look around as a student", text: "Ask the tutor questions, see the cited sources, and take a quiz." },
];

export default function DemoEnter() {
  const [params] = useSearchParams();
  const token = params.get("token") || "";
  const navigate = useNavigate();
  const setUser = useAuthStore((s) => s.setUser);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  const enter = async (role) => {
    setBusy(role);
    setError("");
    try {
      const { data } = await api.post("/demo/enter", { token, role });
      resetAllStores();
      localStorage.setItem("clarix_token", data.access_token);
      setUser(data.user);
      navigate("/dashboard", { replace: true });
    } catch (err) {
      setError(err.response?.data?.detail || "Something went wrong. Please try again.");
      setBusy("");
    }
  };

  return (
    <AuthCard title="Open the demo">
      {!token ? (
        <p className="mt-3 text-sm text-soft">This link is missing its token. Request a new one.</p>
      ) : (
        <div className="mt-4 flex flex-col gap-3">
          {ROLES.map((r) => (
            <button
              key={r.role}
              onClick={() => enter(r.role)}
              disabled={!!busy}
              className="flex gap-3 rounded-xl border border-border bg-card p-4 text-left cursor-pointer transition-colors hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
            >
              <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-brand"><r.icon className="size-5" /></span>
              <span>
                <span className="block text-sm font-medium text-foreground">{busy === r.role ? "Opening…" : r.title}</span>
                <span className="mt-0.5 block text-xs text-muted-foreground">{r.text}</span>
              </span>
            </button>
          ))}
          {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
        </div>
      )}
      <Button asChild variant="link" className="mt-4 w-full"><Link to="/demo">Request a new link</Link></Button>
    </AuthCard>
  );
}
