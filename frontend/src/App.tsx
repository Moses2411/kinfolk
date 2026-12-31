import type { ReactNode } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import { NavBar } from "./components/NavBar";
import { ToastProvider } from "./components/Toast";
import { AuthProvider, useAuth } from "./lib/auth";
import { AtlasPage } from "./pages/AtlasPage";
import { AuthPage } from "./pages/AuthPage";
import { FamilyProfilePage } from "./pages/FamilyProfilePage";
import { HomePage } from "./pages/HomePage";
import { ProfilePage } from "./pages/ProfilePage";
import { SettingsPage } from "./pages/SettingsPage";
import { TreePage } from "./pages/TreePage";
import { WelcomePage } from "./pages/WelcomePage";

function Boot() {
  return (
    <div className="boot" style={{ display: "grid", placeItems: "center", minHeight: "100vh", color: "var(--muted)" }}>
      <p>Gathering the branches…</p>
    </div>
  );
}

function RequireAuth({ children }: { children: ReactNode }) {
  const { user, ready } = useAuth();
  if (!ready) return <Boot />;
  if (!user) return <Navigate to="/auth" replace />;
  return <>{children}</>;
}

function Shell({ children }: { children: ReactNode }) {
  return (
    <>
      <NavBar />
      {children}
    </>
  );
}

export default function App() {
  return (
    <ToastProvider>
      <AuthProvider>
        <Routes>
          <Route path="/auth" element={<AuthPage />} />
          <Route path="/welcome" element={<RequireAuth><Shell><WelcomePage /></Shell></RequireAuth>} />
          <Route path="/atlas" element={<Shell><AtlasPage /></Shell>} />
          <Route path="/families/:slug" element={<Shell><FamilyProfilePage /></Shell>} />
          <Route path="/" element={<RequireAuth><Shell><HomePage /></Shell></RequireAuth>} />
          <Route path="/tree" element={<RequireAuth><Shell><TreePage /></Shell></RequireAuth>} />
          <Route path="/profile" element={<RequireAuth><Shell><ProfilePage /></Shell></RequireAuth>} />
          <Route path="/settings" element={<RequireAuth><Shell><SettingsPage /></Shell></RequireAuth>} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </AuthProvider>
    </ToastProvider>
  );
}
