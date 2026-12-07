import { useEffect } from "react";
import { QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Route, Routes, Navigate, Outlet } from "react-router-dom";
import { Toaster as Sonner } from "sonner";
import { ThemeProvider, useTheme } from "@/components/theme-provider";
import { Toaster } from "@/components/ui/toaster";
import useAuthStore from "@/stores/authStore";
import { queryClient } from "@/lib/queryClient";
import Index from "./pages/Index";
import Landing from "./pages/Landing";
import DemoLanding from "./pages/DemoLanding";
import DemoEnter from "./pages/DemoEnter";
import ForgotPassword from "./pages/ForgotPassword";
import ResetPassword from "./pages/ResetPassword";
import Dashboard from "./pages/Dashboard";
import CreateClassroom from "./pages/CreateClassroom";
import ClassroomDetail from "./pages/ClassroomDetail";
import Learn from "./pages/Learn";
import JoinPage from "./pages/JoinPage";
import NotFound from "./pages/NotFound";
import Settings from "./pages/Settings";
import QuizPage from "./pages/QuizPage";
import QuizEditor from "./pages/QuizEditor";
import AppLayout from "./layouts/AppLayout";

const ThemedSonner = () => {
  const { theme } = useTheme();
  return <Sonner theme={theme} style={{ fontFamily: "var(--font-sans)" }} />;
};

const AuthHydrator = () => {
  const hydrate = useAuthStore((s) => s.hydrate);
  useEffect(() => { hydrate(); }, []);
  return null;
};

const ProtectedRoute = ({ children }) => {
  const token = localStorage.getItem('clarix_token');
  if (!token) return <Navigate to="/login" replace />;
  return children;
};

const GuestRoute = ({ children }) => {
  const token = localStorage.getItem('clarix_token');
  if (token) return <Navigate to="/dashboard" replace />;
  return children;
};

const ProtectedLayout = () => {
  const token = localStorage.getItem('clarix_token');
  if (!token) return <Navigate to="/login" replace />;

  return (
    <AppLayout>
      <Outlet />
    </AppLayout>
  );
};

const App = () => (
  <ThemeProvider>
  <QueryClientProvider client={queryClient}>
    <BrowserRouter>
      <AuthHydrator />
      <Routes>
        <Route path="/" element={<GuestRoute><Landing /></GuestRoute>} />
        <Route path="/login" element={<GuestRoute><Index /></GuestRoute>} />
        <Route path="/demo" element={<DemoLanding />} />
        <Route path="/demo/enter" element={<DemoEnter />} />
        <Route path="/forgot-password" element={<GuestRoute><ForgotPassword /></GuestRoute>} />
        <Route path="/reset-password" element={<ResetPassword />} />
        <Route path="/join/:code" element={<JoinPage />} />
        <Route element={<ProtectedLayout />}>
          <Route path="/dashboard" element={<Dashboard />} />
          <Route path="/learn" element={<Learn />} />
          <Route path="/classroom/new" element={<CreateClassroom />} />
          <Route path="/classroom/:id" element={<ClassroomDetail />} />
          <Route path="/classroom/:id/quizzes/new" element={<QuizEditor />} />
          <Route path="/classroom/:id/quizzes/:quizId" element={<QuizPage />} />
          <Route path="/classroom/:id/quizzes/:quizId/edit" element={<QuizEditor />} />
          <Route path="/settings" element={<Settings />} />
        </Route>
        <Route path="*" element={<NotFound />} />
      </Routes>
      <Toaster />
      <ThemedSonner />
    </BrowserRouter>
  </QueryClientProvider>
  </ThemeProvider>
);

export default App;
