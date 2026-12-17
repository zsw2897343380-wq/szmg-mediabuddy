"""Same-origin access to the media APIs used by the four bundled pages."""

import re

import httpx
from fastapi import HTTPException, Request, Response

GATEWAY = "https://int-rag.sztv.com.cn/ns-api"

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
                f"{GATEWAY}/{path}",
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
