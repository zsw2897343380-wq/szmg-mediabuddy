import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { env } from "@/config/env";
import { clearSession, getSessionInfo } from "@/services/auth/session";
import { AUTH_REQUIRED_EVENT } from "@/services/http";
import { initialSession, loginWithPassword } from "../api/auth.api";
import { AuthContext, type AuthContextValue } from "./AuthContext";

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState(() =>
    getSessionInfo(env.apiBaseUrl, env.clientId),
  );

  const [isAutoLoggingIn, setIsAutoLoggingIn] = useState(env.useLocalDemo);

  useEffect(() => {
    if (!isAutoLoggingIn) return;
    const controller = new AbortController();
    const run = async () => {
      try {
        const nextSession = await initialSession(controller.signal);
        if (nextSession && !controller.signal.aborted) setSession(nextSession);
      } catch {
        if (!controller.signal.aborted)
          setSession(getSessionInfo(env.apiBaseUrl, env.clientId));
      } finally {
        if (!controller.signal.aborted) setIsAutoLoggingIn(false);
      }
    };
    void run();
    return () => controller.abort();
  }, [isAutoLoggingIn]);

  const refreshSession = useCallback(() => {
    setSession(getSessionInfo(env.apiBaseUrl, env.clientId));
  }, []);

  useEffect(() => {
    if (isAutoLoggingIn) return;
    window.addEventListener(AUTH_REQUIRED_EVENT, refreshSession);
    window.addEventListener("storage", refreshSession);
    return () => {
      window.removeEventListener(AUTH_REQUIRED_EVENT, refreshSession);
      window.removeEventListener("storage", refreshSession);
    };
  }, [refreshSession, isAutoLoggingIn]);

  const login = useCallback(async (username: string, password: string) => {
    const nextSession = await loginWithPassword(username, password);
    setSession(nextSession);
    return nextSession;
  }, []);

  const logout = useCallback(() => {
    clearSession();
    refreshSession();
  }, [refreshSession]);

  const value = useMemo<AuthContextValue>(
    () => ({
      session,
      isAuthenticated: session.authenticated,
      isAutoLoggingIn,
      login,
      logout,
      refreshSession,
    }),
    [session, isAutoLoggingIn, login, logout, refreshSession],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
