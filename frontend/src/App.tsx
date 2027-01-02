import type { ReactNode } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { Wordmark } from "./components/Brand";
import { NavBar } from "./components/NavBar";
import { ToastProvider } from "./components/Toast";
import { AuthProvider, useAuth } from "./lib/auth";
import { AtlasPage } from "./pages/AtlasPage";
import { AuthPage } from "./pages/AuthPage";
import { ClaimInvitePage } from "./pages/ClaimInvitePage";
import { FamilyProfilePage } from "./pages/FamilyProfilePage";
import { ForgotPasswordPage } from "./pages/ForgotPasswordPage";
import { HomePage } from "./pages/HomePage";
import { LandingPage } from "./pages/LandingPage";
import { LobbyPage } from "./pages/LobbyPage";
import { MemberProfilePage } from "./pages/MemberProfilePage";
import { NotFoundPage } from "./pages/NotFoundPage";
import { ProfilePage } from "./pages/ProfilePage";
import { ResetPasswordPage } from "./pages/ResetPasswordPage";
import { SettingsPage } from "./pages/SettingsPage";
import { TreePage } from "./pages/TreePage";
import { WelcomePage } from "./pages/WelcomePage";

function Boot() {
  return (
    <div className="boot" role="status" aria-live="polite">
      <Wordmark className="boot__brand" />
      <p>Loading…</p>
    </div>
  );
}

function Shell({ children }: { children: ReactNode }) {
  return (
    <>
      <NavBar />
      <main id="main" className="site-main">
        {children}
      </main>
    </>
  );
}

/** Any signed-in account (including those waiting in the lobby). */
function RequireAuth({ children }: { children: ReactNode }) {
  const { user, ready } = useAuth();
  const location = useLocation();
  if (!ready) return <Boot />;
  if (!user) {
    const next = encodeURIComponent(`${location.pathname}${location.search}`);
    return <Navigate to={`/auth?next=${next}`} replace />;
  }
  return <>{children}</>;
}

/** Active accounts only — pending (or declined) accounts go to the waiting room. */
function RequireActive({ children }: { children: ReactNode }) {
  const { user, ready } = useAuth();
  const location = useLocation();
  if (!ready) return <Boot />;
  if (!user) {
    const next = encodeURIComponent(`${location.pathname}${location.search}`);
    return <Navigate to={`/auth?next=${next}`} replace />;
  }
  if (user.status !== "active") return <Navigate to="/lobby" replace />;
  return <>{children}</>;
}

/** Active members of a family house only. */
function RequireMember({ children }: { children: ReactNode }) {
  const { user, ready } = useAuth();
  const location = useLocation();
  if (!ready) return <Boot />;
  if (!user) {
    const next = encodeURIComponent(`${location.pathname}${location.search}`);
    return <Navigate to={`/auth?next=${next}`} replace />;
  }
  if (user.status !== "active") return <Navigate to="/lobby" replace />;
  if ((user.memberships ?? []).length === 0) return <Navigate to="/welcome" replace />;
  return <>{children}</>;
}

/** Guests see the landing page; signed-in active members see their home feed. */
function HomeRoute() {
  const { user, ready } = useAuth();
  if (!ready) return <Boot />;
  if (!user) return <LandingPage />;
  if (user.status !== "active") return <Navigate to="/lobby" replace />;
  return (
    <Shell>
      <HomePage />
    </Shell>
  );
}

export default function App() {
  return (
    <ToastProvider>
      <AuthProvider>
        <Routes>
          {/* Public */}
          <Route path="/" element={<HomeRoute />} />
          <Route path="/auth" element={<AuthPage />} />
          <Route path="/forgot-password" element={<ForgotPasswordPage />} />
          <Route path="/reset-password" element={<ResetPasswordPage />} />
          <Route path="/invite/:token" element={<ClaimInvitePage />} />
          <Route path="/atlas" element={<Shell><AtlasPage /></Shell>} />
          <Route path="/families/:slug" element={<Shell><FamilyProfilePage /></Shell>} />

          {/* Signed in, any status */}
          <Route path="/lobby" element={<RequireAuth><Shell><LobbyPage /></Shell></RequireAuth>} />
          <Route path="/profile" element={<RequireAuth><Shell><ProfilePage /></Shell></RequireAuth>} />
          <Route path="/settings" element={<RequireAuth><Shell><SettingsPage /></Shell></RequireAuth>} />

          {/* Active accounts */}
          <Route path="/welcome" element={<RequireActive><Shell><WelcomePage /></Shell></RequireActive>} />

          {/* Active members of a family house */}
          <Route path="/tree" element={<RequireMember><Shell><TreePage /></Shell></RequireMember>} />
          <Route path="/members/:nodeId" element={<RequireMember><Shell><MemberProfilePage /></Shell></RequireMember>} />

          <Route path="*" element={<Shell><NotFoundPage /></Shell>} />
        </Routes>
      </AuthProvider>
    </ToastProvider>
  );
}
