"""Same-origin access to the media APIs used by the four bundled pages."""

import os
import re

import httpx
from fastapi import HTTPException, Request, Response

DEFAULT_GATEWAY = "https://teaistudioapi.sztv.com.cn"
_CLUSTER_GATEWAY = "http://smart-production-platform-boot.szmg-project"


def gateway_url() -> str:
    # Octop loads its env file after importing the extension.
    value = os.getenv("OCTOP_MEDIA_BUDDY_GATEWAY", "").strip() or DEFAULT_GATEWAY
    if value.rstrip("/") == _CLUSTER_GATEWAY:
        return _CLUSTER_GATEWAY
    try:
        url = httpx.URL(value)
    except httpx.InvalidURL as exc:
        raise HTTPException(status_code=503) from exc
    if url.scheme != "https" or not url.host or url.userinfo or "?" in value or "#" in value:
        raise HTTPException(status_code=503)
    return str(url).rstrip("/")


_READ = re.compile(
    r"(?:"
    r"app/hotspot-assistant/(?:categories|ticker|search|forecast|events/[\w-]+(?:/trends)?)"
    r"|admin/ns/news/[\w-]+"
    r"|admin/ns/mateHuman-gen/(?:timbre/list|restart|syncToLibrary)"
    r"|admin/ns/fileRecord/dubbingList"
    r"|admin/video/review/(?:getAllReviewTasks|getVideoReviewInfo|comment/list|startWorkFlow)"
    r"|file/manage/(?:personalLibrary|publicLibrary|directoryTree|browse|search)"
    r")"
)
_WRITE = re.compile(
    r"(?:"
    r"auth/login"
    r"|admin/ns/news/(?:ignore|convert)/[\w-]+"
    r"|admin/ns/mateHuman-gen/(?:create-audio|get-progress)"
    r"|admin/video/review/(?:passReviewNode|backReviewNode|comment)"
    r"|file/manage/matchByTags"
    r")"
)


async def media_gateway(request: Request, path: str) -> Response:
    allowed = _READ if request.method == "GET" else _WRITE
    if not allowed.fullmatch(path):
        raise HTTPException(status_code=404)

    headers = {
        name: request.headers[name]
        for name in ("accept", "authorization", "clientid", "content-type", "encrypt-key")
        if name in request.headers
    }
    try:
        async with httpx.AsyncClient(timeout=20) as client:
            upstream = await client.request(
                request.method,
                f"{gateway_url()}/{path}",
                params=request.url.query,
                headers=headers,
                content=await request.body() if request.method == "POST" else None,
            )
    except httpx.RequestError as exc:
        raise HTTPException(status_code=502) from exc
    return Response(
        upstream.content,
        status_code=upstream.status_code,
        media_type="application/json",
        headers={"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"},
    )
