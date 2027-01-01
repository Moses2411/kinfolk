import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import {
  api,
  clearToken,
  getActiveHouse,
  getToken,
  setActiveHouse as persistActiveHouse,
  setToken,
} from "./api";
import type { TokenResponse, UserProfile } from "./types";

interface SignupPayload {
  full_name: string;
  email: string;
  password: string;
  hometown?: string;
  bio?: string;
}

interface AuthContextValue {
  user: UserProfile | null;
  ready: boolean;
  /** Slug of the house currently driving house-scoped API calls (X-House). */
  activeHouse: string | null;
  login: (email: string, password: string) => Promise<UserProfile>;
  signup: (payload: SignupPayload) => Promise<UserProfile>;
  logout: () => void;
  /** Store a token + user returned by any credential endpoint (claim, reset, lobby). */
  applyToken: (res: TokenResponse) => UserProfile;
  /** Re-fetch the current profile (e.g. after a vouch promoted the account). */
  refreshUser: () => Promise<UserProfile | null>;
  setUser: (user: UserProfile) => void;
  /** Switch the active house used by all house-scoped endpoints. */
  switchHouse: (slug: string) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

/** Mirror the backend fallback: primary-house membership, else earliest joined. */
export function defaultHouseFor(user: UserProfile): string | null {
  const memberships = user.memberships ?? [];
  if (memberships.length === 0) return null;
  const primary = memberships.find(
    (item) => item.node?.id === user.family_node_id
  );
  return (primary ?? memberships[0]).tree_slug;
}

function syncStoredHouse(user: UserProfile | null): string | null {
  const slugs = new Set((user?.memberships ?? []).map((item) => item.tree_slug));
  const stored = getActiveHouse();
  const next = user && stored && slugs.has(stored) ? stored : user ? defaultHouseFor(user) : null;
  persistActiveHouse(next);
  return next;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUserState] = useState<UserProfile | null>(null);
  const [activeHouse, setActiveHouseState] = useState<string | null>(getActiveHouse());
  const [ready, setReady] = useState(false);

  const adoptUser = useCallback((next: UserProfile | null) => {
    setUserState(next);
    setActiveHouseState(syncStoredHouse(next));
  }, []);

  useEffect(() => {
    const onUnauthorized = () => adoptUser(null);
    window.addEventListener("kinfolk:unauthorized", onUnauthorized);
    return () => window.removeEventListener("kinfolk:unauthorized", onUnauthorized);
  }, [adoptUser]);

  useEffect(() => {
    if (!getToken()) {
      persistActiveHouse(null);
      setActiveHouseState(null);
      setReady(true);
      return;
    }
    api<UserProfile>("/auth/me")
      .then((me) => adoptUser(me))
      .catch(() => {
        clearToken();
        adoptUser(null);
      })
      .finally(() => setReady(true));
  }, [adoptUser]);

  const applyToken = useCallback(
    (res: TokenResponse) => {
      setToken(res.access_token);
      adoptUser(res.user);
      return res.user;
    },
    [adoptUser]
  );

  const login = useCallback(
    async (email: string, password: string) => {
      const res = await api<TokenResponse>("/auth/login", {
        method: "POST",
        body: { email, password },
      });
      return applyToken(res);
    },
    [applyToken]
  );

  const signup = useCallback(
    async (payload: SignupPayload) => {
      const res = await api<TokenResponse>("/auth/signup", { method: "POST", body: payload });
      return applyToken(res);
    },
    [applyToken]
  );

  const logout = useCallback(() => {
    // Best-effort audit record; local sign-out always succeeds even offline.
    api("/auth/logout", { method: "POST" }).catch(() => {});
    clearToken();
    adoptUser(null);
  }, [adoptUser]);

  const refreshUser = useCallback(async () => {
    if (!getToken()) return null;
    try {
      const me = await api<UserProfile>("/auth/me");
      adoptUser(me);
      return me;
    } catch {
      return null;
    }
  }, [adoptUser]);

  const setUser = useCallback(
    (next: UserProfile) => {
      adoptUser(next);
    },
    [adoptUser]
  );

  const switchHouse = useCallback((slug: string) => {
    persistActiveHouse(slug);
    setActiveHouseState(slug);
  }, []);

  const value = useMemo(
    () => ({
      user,
      ready,
      activeHouse,
      login,
      signup,
      logout,
      applyToken,
      refreshUser,
      setUser,
      switchHouse,
    }),
    [
      user,
      ready,
      activeHouse,
      login,
      signup,
      logout,
      applyToken,
      refreshUser,
      setUser,
      switchHouse,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within an AuthProvider");
  return ctx;
}

/** Only allow same-origin, relative post-login destinations. */
export function safeNextPath(value: string | null | undefined, fallback = "/"): string {
  if (!value) return fallback;
  if (!value.startsWith("/") || value.startsWith("//")) return fallback;
  return value;
}

/** Where a freshly authenticated user should land. */
export function landingFor(user: UserProfile, next?: string | null): string {
  if (user.status === "pending_vouch") return "/lobby";
  return safeNextPath(next, "/");
}
