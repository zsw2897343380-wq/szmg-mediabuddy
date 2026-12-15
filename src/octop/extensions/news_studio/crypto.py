"""Request encryption for the news-studio upstream login endpoint.

The upstream expects ``encrypt-key`` = RSA(aes_key_base64) and the request body
= Base64(AES-ECB/PKCS7(JSON payload)). Kept dependency-light so the server
extension can authenticate without a browser.
"""

from __future__ import annotations

import base64
import json
import secrets
import string
from typing import Any

from cryptography.hazmat.primitives import padding, serialization
from cryptography.hazmat.primitives.asymmetric import padding as asym_padding
from cryptography.hazmat.primitives.asymmetric import rsa
from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes

DEFAULT_PUBLIC_KEY = (
    "MIGfMA0GCSqGSIb3DQEBAQUAA4GNADCBiQKBgQCnDuOHI8hPhJQPc0d3eI+9j4GALP4+GOCkewkRquwaPOkHk"
    "Cmr7Zcx8NTHIoaE8LChqhE3lkUKk9xyTTiGfskgpn4uPZXiPMKD/GphtMl5mIr1yxw6r+d2rHs2mYRT4rK"
    "WXecsJFTA1uXxCvs69lM44TMBWvJR5qfhXPnMj3yXSQIDAQAB"
)
_ALPHABET = string.ascii_letters + string.digits


def random_aes_key(length: int = 32) -> str:
    """Return a random alphanumeric AES key (16/24/32 characters)."""
    if length not in (16, 24, 32):
        raise ValueError("AES key length must be 16, 24, or 32")
    return "".join(secrets.choice(_ALPHABET) for _ in range(length))


def encrypt_login_payload(
    payload: dict[str, Any],
    *,
    public_key_b64: str = DEFAULT_PUBLIC_KEY,
    aes_key: str | None = None,
) -> tuple[str, str]:
    """Return ``(body_cipher, encrypt_key_header)`` for ``POST /auth/login``."""
    key = aes_key or random_aes_key(32)
    plain = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")

    padder = padding.PKCS7(128).padder()
    padded = padder.update(plain) + padder.finalize()
    encryptor = Cipher(algorithms.AES(key.encode("utf-8")), modes.ECB()).encryptor()
    body_cipher = base64.b64encode(encryptor.update(padded) + encryptor.finalize()).decode("ascii")

    public_key = serialization.load_der_public_key(base64.b64decode(public_key_b64))
    if not isinstance(public_key, rsa.RSAPublicKey):
        raise ValueError("login public key must be an RSA public key")
    aes_key_b64 = base64.b64encode(key.encode("utf-8"))
    encrypt_key_header = base64.b64encode(
        public_key.encrypt(aes_key_b64, asym_padding.PKCS1v15())
    ).decode("ascii")
    return body_cipher, encrypt_key_header
