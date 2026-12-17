import { lazy } from "react";
import { Navigate, useRoutes, type RouteObject } from "react-router-dom";
import { AppLayout } from "@/components/layout/AppLayout";

// 业务模块按路由懒加载，降低 H5 首屏 JS 体积。
const NewsPage = lazy(() => import("@/features/news/pages/NewsPage"));
const HotspotPage = lazy(() => import("@/features/hotspot/pages/HotspotPage"));
const StudioPage = lazy(() => import("@/features/studio/pages/StudioPage"));
const ReviewPage = lazy(() => import("@/features/review/pages/ReviewPage"));

const routes: RouteObject[] = [
  {
    element: <AppLayout />,
    children: [
      { index: true, element: <Navigate to="/news" replace /> },
      { path: "news", element: <NewsPage /> },
      { path: "news/:newsId", element: <NewsPage /> },
      { path: "hotspot", element: <HotspotPage /> },
      { path: "hotspot/events/:eventId", element: <HotspotPage /> },
      { path: "studio", element: <StudioPage /> },
      { path: "review", element: <ReviewPage /> },
      { path: "review/:fileId", element: <ReviewPage /> },
      { path: "*", element: <Navigate to="/news" replace /> },
    ],
  },
];

export default function AppRouter() {
  return useRoutes(routes);
}
