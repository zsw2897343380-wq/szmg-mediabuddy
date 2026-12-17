import { createContext } from "react";
import type { SessionInfo } from "@/services/auth/types";

export interface AuthContextValue {
  session: SessionInfo;
  isAuthenticated: boolean;
  isAutoLoggingIn: boolean;
  login: (username: string, password: string) => Promise<SessionInfo>;
  logout: () => void;
  refreshSession: () => void;
}

export const AuthContext = createContext<AuthContextValue | null>(null);
