"""HTTP surface for the news-studio extension: upstream proxy + static SPA."""

from __future__ import annotations

from pathlib import Path
from typing import Annotated, Any

from fastapi import APIRouter, Body, Depends, HTTPException, Request
from fastapi.responses import FileResponse, RedirectResponse
from pydantic import BaseModel

from octop.api.deps import current_user
from octop.extensions.news_studio.client import (
    NewsStudioClient,
    UpstreamAuthRequired,
    UpstreamError,
)
from octop.infra.users.identity import User

STATIC_PREFIX = "/news-studio"
API_PREFIX = "/api/news-studio"
CurrentUser = Annotated[User, Depends(current_user)]
JsonBody = Annotated[dict[str, Any] | None, Body()]


class LoginRequest(BaseModel):
    username: str | None = None
    password: str | None = None


def create_api_router(client: NewsStudioClient) -> APIRouter:
    router = APIRouter(prefix=API_PREFIX, tags=["news-studio"])

    async def forward(
        user_id: int,
        method: str,
        path: str,
        *,
        params: dict[str, Any] | None = None,
        json_body: Any = None,
    ) -> Any:
        try:
            return await client.request(user_id, method, path, params=params, json_body=json_body)
        except UpstreamAuthRequired as exc:
            raise HTTPException(
                status_code=401,
                detail={
                    "code": "NEWS_STUDIO_AUTH_REQUIRED",
                    "message": "外部系统登录已失效，请重新登录",
                },
            ) from exc
        except UpstreamError as exc:
            raise HTTPException(
                status_code=502,
                detail={"code": "NEWS_STUDIO_UPSTREAM_ERROR", "message": str(exc)},
            ) from exc

    @router.get("/session", summary="外部系统登录会话状态")
    async def get_session(user: CurrentUser) -> dict[str, Any]:
        """返回当前 Octop 用户对应的外部系统登录状态。"""
        try:
            return await client.session_info(user.id)
        except UpstreamAuthRequired:
            return client.session_payload(None)
        except UpstreamError as exc:
            raise HTTPException(
                status_code=502,
                detail={"code": "NEWS_STUDIO_UPSTREAM_ERROR", "message": str(exc)},
            ) from exc

    @router.post("/login", summary="登录外部系统并缓存令牌")
    async def login(
        user: CurrentUser,
        body: Annotated[LoginRequest | None, Body()] = None,
    ) -> dict[str, Any]:
        """使用账号密码登录外部系统；未填写账号时使用服务端环境变量配置。"""
        username = body.username if body else None
        password = body.password if body else None
        try:
            return await client.login(user.id, username=username, password=password)
        except UpstreamAuthRequired as exc:
            raise HTTPException(
                status_code=401,
                detail={"code": "NEWS_STUDIO_INVALID_CREDENTIALS", "message": "账号或密码错误"},
            ) from exc
        except UpstreamError as exc:
            raise HTTPException(
                status_code=502,
                detail={"code": "NEWS_STUDIO_UPSTREAM_ERROR", "message": str(exc)},
            ) from exc

    @router.post("/logout", summary="退出外部系统会话")
    async def logout(user: CurrentUser) -> dict[str, bool]:
        client.logout(user.id)
        return {"ok": True}

    # ── 资讯汇集 ────────────────────────────────────────────────────────────
    @router.get("/news/list", summary="资讯分页列表")
    async def news_list(request: Request, user: CurrentUser) -> Any:
        return await forward(
            user.id, "GET", "/admin/ns/news/list", params=dict(request.query_params)
        )

    @router.get("/news/sources", summary="资讯信源概览")
    async def news_sources(request: Request, user: CurrentUser) -> Any:
        return await forward(
            user.id, "GET", "/admin/ns/news/sources", params=dict(request.query_params)
        )

    @router.get("/news/{news_id}", summary="资讯详情")
    async def news_detail(news_id: str, user: CurrentUser) -> Any:
        return await forward(user.id, "GET", f"/admin/ns/news/{news_id}")

    @router.post("/news/{news_id}/convert", summary="资讯转选题")
    async def news_convert(
        news_id: str,
        user: CurrentUser,
        body: JsonBody = None,
    ) -> Any:
        return await forward(user.id, "POST", f"/admin/ns/news/convert/{news_id}", json_body=body)

    @router.post("/news/{news_id}/ignore", summary="忽略资讯")
    async def news_ignore(news_id: str, user: CurrentUser) -> Any:
        return await forward(user.id, "POST", f"/admin/ns/news/ignore/{news_id}")

    # ── 热点助手 ────────────────────────────────────────────────────────────
    @router.get("/hotspot/categories", summary="热点行业与垂域选项")
    async def hotspot_categories(user: CurrentUser) -> Any:
        return await forward(user.id, "GET", "/app/hotspot-assistant/categories")

    @router.get("/hotspot/search", summary="热点搜索")
    async def hotspot_search(request: Request, user: CurrentUser) -> Any:
        return await forward(
            user.id,
            "GET",
            "/app/hotspot-assistant/search",
            params=dict(request.query_params),
        )

    @router.get("/hotspot/forecast", summary="热点预测")
    async def hotspot_forecast(request: Request, user: CurrentUser) -> Any:
        return await forward(
            user.id,
            "GET",
            "/app/hotspot-assistant/forecast",
            params=dict(request.query_params),
        )

    @router.get("/hotspot/ticker", summary="今日脉搏滚动条")
    async def hotspot_ticker(request: Request, user: CurrentUser) -> Any:
        return await forward(
            user.id,
            "GET",
            "/app/hotspot-assistant/ticker",
            params=dict(request.query_params),
        )

    @router.get("/hotspot/events/{event_id}", summary="热点事件详情")
    async def hotspot_event(event_id: str, user: CurrentUser) -> Any:
        return await forward(user.id, "GET", f"/app/hotspot-assistant/events/{event_id}")

    @router.get("/hotspot/events/{event_id}/trends", summary="热点事件热度趋势")
    async def hotspot_trends(event_id: str, request: Request, user: CurrentUser) -> Any:
        return await forward(
            user.id,
            "GET",
            f"/app/hotspot-assistant/events/{event_id}/trends",
            params=dict(request.query_params),
        )

    # ── 粗剪 ────────────────────────────────────────────────────────────────
    @router.post("/rough-cut/roughCut", summary="创建粗剪任务")
    async def rough_cut_create(
        user: CurrentUser,
        body: JsonBody = None,
    ) -> Any:
        return await forward(user.id, "POST", "/file/algo/roughCut", json_body=body or {})

    @router.get("/rough-cut/task/list", summary="粗剪与打标任务列表")
    async def rough_cut_list(request: Request, user: CurrentUser) -> Any:
        return await forward(
            user.id, "GET", "/file/algo/task/list", params=dict(request.query_params)
        )

    @router.get("/rough-cut/task/tag/recent", summary="近 24 小时打标进度")
    async def rough_cut_tag_recent(user: CurrentUser) -> Any:
        return await forward(user.id, "GET", "/file/algo/task/tag/recent")

    @router.post("/rough-cut/task/tag/{task_id}/retry", summary="重试打标任务")
    async def rough_cut_tag_retry(task_id: str, user: CurrentUser) -> Any:
        return await forward(user.id, "POST", f"/file/algo/task/tag/{task_id}/retry")

    @router.get("/rough-cut/task/byAlgo/{algo_task_id}", summary="按算法任务 ID 查询")
    async def rough_cut_by_algo(algo_task_id: str, user: CurrentUser) -> Any:
        return await forward(user.id, "GET", f"/file/algo/task/byAlgo/{algo_task_id}")

    @router.get("/rough-cut/task/{task_id}", summary="粗剪任务详情")
    async def rough_cut_detail(task_id: str, user: CurrentUser) -> Any:
        return await forward(user.id, "GET", f"/file/algo/task/{task_id}")

    # ── 视频审核 ────────────────────────────────────────────────────────────
    async def _review_list(user: User, request: Request, upstream: str) -> Any:
        return await forward(user.id, "GET", upstream, params=dict(request.query_params))

    @router.get("/review/taskList", summary="我的待审任务")
    async def review_task_list(request: Request, user: CurrentUser) -> Any:
        return await _review_list(user, request, "/admin/video/review/taskList")

    @router.get("/review/taskList/all", summary="全部待审任务")
    async def review_task_list_all(request: Request, user: CurrentUser) -> Any:
        return await _review_list(user, request, "/admin/video/review/taskList/all")

    @router.get("/review/getReviewFinish", summary="我的已办审核")
    async def review_finished(request: Request, user: CurrentUser) -> Any:
        return await _review_list(user, request, "/admin/video/review/getReviewFinish")

    @router.get("/review/getReviewCurrent", summary="我发起的审核")
    async def review_current(request: Request, user: CurrentUser) -> Any:
        return await _review_list(user, request, "/admin/video/review/getReviewCurrent")

    @router.get("/review/getAllReviewTasks", summary="全部审核任务")
    async def review_all(request: Request, user: CurrentUser) -> Any:
        return await _review_list(user, request, "/admin/video/review/getAllReviewTasks")

    @router.get("/review/getVideoReviewInfo", summary="审核视频详情")
    async def review_info(request: Request, user: CurrentUser) -> Any:
        return await forward(
            user.id,
            "GET",
            "/admin/video/review/getVideoReviewInfo",
            params=dict(request.query_params),
        )

    @router.get("/review/startWorkFlow", summary="按视频发起审核流程")
    async def review_start_workflow(request: Request, user: CurrentUser) -> Any:
        return await forward(
            user.id,
            "GET",
            "/admin/video/review/startWorkFlow",
            params=dict(request.query_params),
        )

    @router.post("/review/passReviewNode", summary="审核通过到下一节点")
    async def review_pass(
        user: CurrentUser,
        body: JsonBody = None,
    ) -> Any:
        return await forward(
            user.id, "POST", "/admin/video/review/passReviewNode", json_body=body or {}
        )

    @router.post("/review/backReviewNode", summary="审核驳回")
    async def review_back(
        user: CurrentUser,
        body: JsonBody = None,
    ) -> Any:
        return await forward(
            user.id, "POST", "/admin/video/review/backReviewNode", json_body=body or {}
        )

    @router.post("/review/comment", summary="新增时间点评论")
    async def review_comment_add(
        user: CurrentUser,
        body: JsonBody = None,
    ) -> Any:
        return await forward(user.id, "POST", "/admin/video/review/comment", json_body=body or {})

    @router.get("/review/comment/list", summary="时间点评论列表")
    async def review_comment_list(request: Request, user: CurrentUser) -> Any:
        return await forward(
            user.id,
            "GET",
            "/admin/video/review/comment/list",
            params=dict(request.query_params),
        )

    return router


def _resolve_static_file(root: Path, rel: str) -> Path | None:
    if not rel:
        return None
    candidate = (root / rel).resolve()
    try:
        candidate.relative_to(root)
    except ValueError:
        return None
    return candidate if candidate.is_file() else None


def create_static_router(static_dir: Path) -> APIRouter:
    router = APIRouter(include_in_schema=False)
    root = static_dir.resolve()

    @router.get(f"{STATIC_PREFIX}")
    async def news_studio_root() -> RedirectResponse:
        return RedirectResponse(url=f"{STATIC_PREFIX}/", status_code=307)

    @router.get(f"{STATIC_PREFIX}/{{path:path}}")
    async def news_studio_spa(path: str) -> FileResponse:
        rel = path.strip("/")
        target = _resolve_static_file(root, rel)
        if target is not None:
            cache = (
                "public, max-age=31536000, immutable" if rel.startswith("assets/") else "no-cache"
            )
            return FileResponse(target, headers={"Cache-Control": cache})
        if rel.startswith("assets/") or Path(rel).suffix:
            raise HTTPException(status_code=404, detail="Not Found")
        index = root / "index.html"
        if not index.is_file():
            raise HTTPException(status_code=503, detail="news-studio frontend is not built")
        return FileResponse(index, media_type="text/html", headers={"Cache-Control": "no-cache"})

    return router
