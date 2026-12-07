"""Storage profiles and environment defaults."""

from __future__ import annotations

import os
from typing import Literal, Self
from urllib.parse import urlsplit

from pydantic import BaseModel, ConfigDict, Field, model_validator


class StorageProfile(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str = Field(min_length=1, max_length=100)
    mode: Literal["local", "s3", "minio", "cos", "oss"] = "local"
    endpoint: str = ""
    bucket: str = ""
    region: str = ""
    prefix: str = "octop"
    access_key: str = ""
    secret_key: str = ""
    session_token: str = ""
    path_style: bool = False

    @model_validator(mode="after")
    def validate_storage(self) -> Self:
        self.name = self.name.strip()
        self.prefix = self.prefix.strip("/")
        if not self.name or any(p in {".", ".."} for p in self.prefix.split("/")):
            raise ValueError("invalid name or key prefix")
        if "\\" in self.prefix or any(ord(c) < 32 for c in self.prefix):
            raise ValueError("invalid key prefix")
        if self.mode == "local":
            self.endpoint = self.bucket = self.region = ""
            self.access_key = self.secret_key = self.session_token = ""
            return self
        if not self.bucket or "/" in self.bucket or "\\" in self.bucket:
            raise ValueError("bucket is required")
        if not self.access_key or not self.secret_key:
            raise ValueError("access key and secret key are required")
        if not self.endpoint and self.region:
            if self.mode == "cos":
                self.endpoint = f"https://cos.{self.region}.myqcloud.com"
            elif self.mode == "oss":
                self.endpoint = f"https://s3.oss-{self.region.removeprefix('oss-')}.aliyuncs.com"
        if self.mode != "s3" and not self.endpoint:
            raise ValueError("endpoint is required")
        if self.endpoint:
            parsed = urlsplit(self.endpoint)
            if (
                parsed.scheme not in {"https", "http"}
                or not parsed.hostname
                or parsed.username
                or parsed.password
                or parsed.query
                or parsed.fragment
                or parsed.path not in {"", "/"}
            ):
                raise ValueError("endpoint must be an HTTP(S) origin")
            self.endpoint = self.endpoint.rstrip("/")
        return self


def environment_profile() -> StorageProfile:
    mode = os.environ.get("OCTOP_FILES_MODE", "local").lower()
    return StorageProfile.model_validate(
        {
            "name": "Environment" if mode != "local" else "Local",
            "mode": mode,
            "endpoint": os.environ.get("OCTOP_FILES_ENDPOINT", ""),
            "bucket": os.environ.get("OCTOP_FILES_BUCKET", ""),
            "region": os.environ.get("OCTOP_FILES_REGION", ""),
            "prefix": os.environ.get("OCTOP_FILES_PREFIX", "octop"),
            "access_key": os.environ.get("OCTOP_FILES_ACCESS_KEY", ""),
            "secret_key": os.environ.get("OCTOP_FILES_SECRET_KEY", ""),
            "session_token": os.environ.get("OCTOP_FILES_SESSION_TOKEN", ""),
            "path_style": os.environ.get("OCTOP_FILES_PATH_STYLE", str(mode == "minio")).lower()
            in {"true", "1", "yes"},
        }
    )
