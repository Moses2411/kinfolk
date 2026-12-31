import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { api, clearToken, getToken, setToken } from "./api";
import type { TokenResponse, UserProfile } from "./types";

interface AuthContextValue {
  user: UserProfile | null;
  ready: boolean;
  login: (email: string, password: string) => Promise<UserProfile>;
  signup: (payload: { full_name: string; email: string; password: string; hometown?: string; bio?: string }) => Promise<UserProfile>;
  logout: () => void;
  setUser: (user: UserProfile) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUserState] = useState<UserProfile | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!getToken()) {
      setReady(true);
      return;
    }
    api<UserProfile>("/auth/me")
      .then(setUserState)
      .catch(() => clearToken())
      .finally(() => setReady(true));
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    const res = await api<TokenResponse>("/auth/login", {
      method: "POST",
      body: { email, password },
    });
    setToken(res.access_token);
    setUserState(res.user);
    return res.user;
  }, []);

  const signup = useCallback(
    async (payload: { full_name: string; email: string; password: string; hometown?: string; bio?: string }) => {
      const res = await api<TokenResponse>("/auth/signup", { method: "POST", body: payload });
      setToken(res.access_token);
      setUserState(res.user);
      return res.user;
    },
    []
  );

  const logout = useCallback(() => {
    clearToken();
    setUserState(null);
  }, []);

  const setUser = useCallback((next: UserProfile) => setUserState(next), []);

  const value = useMemo(
    () => ({ user, ready, login, signup, logout, setUser }),
    [user, ready, login, signup, logout, setUser]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within an AuthProvider");
  return ctx;
}
