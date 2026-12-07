"""Local and S3 object I/O. Synchronous; callers use an executor."""

from __future__ import annotations

from contextlib import closing
from pathlib import Path
from tempfile import NamedTemporaryFile
from typing import Any

from botocore.config import Config

from octop.infra.file_storage.models import StorageProfile


def s3_client(profile: StorageProfile) -> Any:
    import boto3

    return boto3.client(
        "s3",
        endpoint_url=profile.endpoint or None,
        region_name=profile.region or "us-east-1",
        aws_access_key_id=profile.access_key,
        aws_secret_access_key=profile.secret_key,
        aws_session_token=profile.session_token or None,
        config=Config(
            # OSS documents Signature V2 for its boto3 S3 compatibility endpoint.
            signature_version="s3" if profile.mode == "oss" else "s3v4",
            connect_timeout=10,
            read_timeout=60,
            retries={"max_attempts": 2, "mode": "standard"},
            s3={"addressing_style": "path" if profile.path_style else "virtual"},
            request_checksum_calculation="when_required",
            response_checksum_validation="when_required",
        ),
    )


class ObjectStore:
    def __init__(self, root: Path, profile: StorageProfile) -> None:
        self.root = root
        self.profile = profile

    def _path(self, key: str) -> Path:
        path = (self.root / key).resolve()
        if not path.is_relative_to(self.root.resolve()):
            raise ValueError("invalid stored object path")
        return path

    def put(self, key: str, data: bytes, mime_type: str) -> None:
        if self.profile.mode != "local":
            with closing(s3_client(self.profile)) as client:
                client.put_object(
                    Bucket=self.profile.bucket,
                    Key=key,
                    Body=data,
                    ContentLength=len(data),
                    ContentType=mime_type,
                )
            return
        path = self._path(key)
        path.parent.mkdir(parents=True, exist_ok=True)
        temporary: Path | None = None
        try:
            with NamedTemporaryFile(dir=path.parent, delete=False) as stream:
                temporary = Path(stream.name)
                stream.write(data)
            temporary.replace(path)
        finally:
            if temporary:
                temporary.unlink(missing_ok=True)

    def get(self, key: str) -> bytes:
        if self.profile.mode == "local":
            return self._path(key).read_bytes()
        with closing(s3_client(self.profile)) as client:
            response = client.get_object(Bucket=self.profile.bucket, Key=key)
            body = response["Body"]
            try:
                return bytes(body.read())
            finally:
                body.close()

    def delete(self, key: str) -> None:
        if self.profile.mode == "local":
            self._path(key).unlink(missing_ok=True)
        else:
            with closing(s3_client(self.profile)) as client:
                client.delete_object(Bucket=self.profile.bucket, Key=key)
