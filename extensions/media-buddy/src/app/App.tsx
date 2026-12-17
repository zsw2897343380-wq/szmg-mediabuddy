import { Suspense } from "react";
import { AppErrorBoundary } from "@/components/feedback/AppErrorBoundary";
import { RouteFallback } from "@/components/feedback/RouteFallback";
import LoginPage from "@/features/auth/pages/LoginPage";
import { useAuth } from "@/features/auth/hooks/useAuth";
import AppRouter from "./router";

export default function App() {
  const { isAuthenticated, isAutoLoggingIn } = useAuth();

  return (
    <AppErrorBoundary>
      {isAutoLoggingIn ? (
        <RouteFallback />
      ) : isAuthenticated ? (
        <Suspense fallback={<RouteFallback />}>
          <AppRouter />
        </Suspense>
      ) : (
        <LoginPage />
      )}
    </AppErrorBoundary>
  );
}
