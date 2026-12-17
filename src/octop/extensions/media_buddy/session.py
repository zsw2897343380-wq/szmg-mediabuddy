"""Exchange the local demo account credentials for a MediaBuddy session."""

import base64
import json
import os
import secrets
import string
from typing import Any

import httpx
from cryptography.hazmat.primitives import padding, serialization
from cryptography.hazmat.primitives.asymmetric import padding as rsa_padding
from cryptography.hazmat.primitives.asymmetric.rsa import RSAPublicKey
from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes
from fastapi import HTTPException, Request
from fastapi.responses import JSONResponse

from octop.extensions.media_buddy.gateway import GATEWAY

_CLIENT_ID = "e5cd7e4891bf95d1d19206ce24a7b32e"
_PUBLIC_KEY = (
    "MIGfMA0GCSqGSIb3DQEBAQUAA4GNADCBiQKBgQCnDuOHI8hPhJQPc0d3eI+9j4GALP4+GOCkewkRquwaPOkHkCmr"
    "7Zcx8NTHIoaE8LChqhE3lkUKk9xyTTiGfskgpn4uPZXiPMKD/GphtMl5mIr1yxw6r+d2rHs2mYRT4rKWXecsJFTA"
    "1uXxCvs69lM44TMBWvJR5qfhXPnMj3yXSQIDAQAB"
)
_LOOPBACK = {"localhost", "127.0.0.1", "::1"}


async def login_demo_account(username: str, password: str) -> dict[str, Any]:
    body = json.dumps(
        {
            "clientId": _CLIENT_ID,
            "grantType": "password",
            "username": username,
            "password": password,
        }
    ).encode()
    key = "".join(secrets.choice(string.ascii_letters + string.digits) for _ in range(32)).encode()
    padder = padding.PKCS7(128).padder()
    encryptor = Cipher(algorithms.AES(key), modes.ECB()).encryptor()
    ciphertext = encryptor.update(padder.update(body) + padder.finalize()) + encryptor.finalize()
    public_key = serialization.load_der_public_key(base64.b64decode(_PUBLIC_KEY))
    if not isinstance(public_key, RSAPublicKey):
        raise ValueError("MediaBuddy login requires an RSA public key")
    encrypted_key = public_key.encrypt(base64.b64encode(key), rsa_padding.PKCS1v15())

    async with httpx.AsyncClient(timeout=8) as client:
        response = await client.post(
            f"{GATEWAY}/auth/login",
            headers={
                "clientid": _CLIENT_ID,
                "Content-Type": "application/json",
                "encrypt-key": base64.b64encode(encrypted_key).decode(),
            },
            content=base64.b64encode(ciphertext),
        )
        response.raise_for_status()

    payload = response.json()
    data = payload.get("data") if isinstance(payload, dict) and payload.get("code") == 200 else None
    if (
        not isinstance(data, dict)
        or not isinstance(data.get("access_token"), str)
        or not data["access_token"]
    ):
        raise ValueError("MediaBuddy gateway did not issue a session")
    return {
        "access_token": data["access_token"],
        "expire_in": data.get("expire_in") or 3600,
        "username": username,
    }


def require_login() -> bool:
    return os.getenv("OCTOP_MEDIA_BUDDY_REQUIRE_LOGIN", "false").strip().lower() not in {
        "0",
        "false",
        "no",
        "off",
        "",
    }


async def login_policy() -> JSONResponse:
    return JSONResponse({"require_login": require_login()}, headers={"Cache-Control": "no-store"})


async def local_demo_session(request: Request) -> JSONResponse:
    username = os.environ.get("OCTOP_MEDIA_BUDDY_AUTO_LOGIN_USERNAME", "").strip()
    password = os.environ.get("OCTOP_MEDIA_BUDDY_AUTO_LOGIN_PASSWORD", "")
    if (
        require_login()
        or not username
        or not password
        or request.url.hostname not in _LOOPBACK
        or not request.client
        or request.client.host not in _LOOPBACK
        or request.headers.get("origin") != str(request.base_url).rstrip("/")
    ):
        raise HTTPException(status_code=404)

    try:
        data = await login_demo_account(username, password)
    except (httpx.HTTPError, ValueError) as exc:
        raise HTTPException(status_code=502) from exc
    return JSONResponse(data, headers={"Cache-Control": "no-store"})
