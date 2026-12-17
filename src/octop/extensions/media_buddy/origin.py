"""Check the browser origin against Octop's direct or public address."""

from fastapi import Request

from octop.api.common.public_base import resolve_public_base


def same_origin(request: Request) -> bool:
    origin = request.headers.get("origin")
    site = request.headers.get("sec-fetch-site")
    if not origin or site not in (None, "same-origin"):
        return False
    direct = str(request.base_url).rstrip("/")
    public = resolve_public_base(request)
    server = getattr(request.app.state, "octop_server", None)
    configured = getattr(getattr(server, "config", None), "public_base_url", "")
    if origin in (direct, public) or (
        isinstance(configured, str) and origin == configured.rstrip("/")
    ):
        return True
    # TLS may terminate before a proxy that preserves Host but omits the scheme.
    # Only allow the HTTPS upgrade with browser same-origin evidence.
    return site == "same-origin" and any(
        base.startswith("http://") and origin == "https://" + base.removeprefix("http://")
        for base in (direct, public)
    )
