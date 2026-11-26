import { lazy, Suspense } from "react";
import { Route, Routes } from "react-router-dom";
import { AgentProvider } from "../../context/AgentContext";
import { VoiceOutputProvider } from "../../context/VoiceOutputContext";
import { ServiceRestartProvider } from "../../context/ServiceRestartContext";
import { BackupOperationProvider } from "../../context/BackupOperationContext";
import RequirePermission from "../../components/RequirePermission";
import PageLoading from "../../components/PageLoading";
import { routeConfigs, isWorkbenchPath } from "../../routes";
import { routeNeedsPermission } from "../../utils/permissions";

const Chat = lazy(() => import("../Chat"));
const Workbench = lazy(() => import("../Control/Workbench"));

/** Shared business pages under the embedded router basename, with its own shell. */
export default function EmbeddedRoutes() {
  return (
    <AgentProvider persistSelection={false}>
      <VoiceOutputProvider>
        <ServiceRestartProvider>
          <BackupOperationProvider>
            <Suspense fallback={<PageLoading />}>
              <Routes>
                {routeConfigs.map((route) => {
                  let element = route.useWrapper ? (
                    <Chat />
                  ) : isWorkbenchPath(route.path) ? (
                    <Workbench />
                  ) : (
                    route.element
                  );
                  if (routeNeedsPermission(route.path))
                    element = <RequirePermission>{element}</RequirePermission>;
                  return (
                    <Route
                      key={route.path}
                      path={route.path}
                      element={element}
                    />
                  );
                })}
              </Routes>
            </Suspense>
          </BackupOperationProvider>
        </ServiceRestartProvider>
      </VoiceOutputProvider>
    </AgentProvider>
  );
}
