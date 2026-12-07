"""Profile selection and durable upload originals with stable storage identity."""

from __future__ import annotations

import hashlib
import json
import logging
from pathlib import PurePosixPath

from pydantic import ValidationError

from octop.infra.crypto.fernet import PURPOSE_STORAGE, open_text, seal_text
from octop.infra.db.repos._base import now_ts
from octop.infra.db.repos.file_storage import FileRecord
from octop.infra.db.services import SharedServices
from octop.infra.errors import ErrorCode, OctopError
from octop.infra.file_storage.models import StorageProfile, environment_profile
from octop.infra.file_storage.objects import ObjectStore
from octop.infra.utils.ulid import new_ulid

ACTIVE_KEY = "file_storage.active"
logger = logging.getLogger(__name__)


class FileStorageService:
    def __init__(self, services: SharedServices) -> None:
        self.services = services
        self.repo = services.file_storage_repo

    def _encoded(self, profile: StorageProfile) -> str:
        data = profile.model_dump()
        for field in ("access_key", "secret_key", "session_token"):
            if data[field]:
                data[field] = seal_text(self.services.secret_repo, PURPOSE_STORAGE, data[field])
        return json.dumps(data)

    def _save(self, config_id: str, profile: StorageProfile) -> str:
        if self.repo.config(config_id) is None:
            self.repo.add_config(config_id, self._encoded(profile))
        return config_id

    def create_config(self, profile: StorageProfile) -> str:
        return self._save(new_ulid(), profile)

    def update_credentials(
        self, config_id: str, access_key: str, secret_key: str, session_token: str
    ) -> None:
        profile = self.profile(config_id)
        if profile.mode == "local":
            raise OctopError.localized(ErrorCode.FILE_STORAGE_INVALID)
        profile.access_key, profile.secret_key, profile.session_token = (
            access_key,
            secret_key,
            session_token,
        )
        self.repo.update_config(config_id, self._encoded(profile))

    def profile(self, config_id: str) -> StorageProfile:
        raw = self.repo.config(config_id)
        if raw is None:
            raise OctopError.localized(ErrorCode.FILE_STORAGE_NOT_FOUND)
        data = json.loads(raw)
        for field in ("access_key", "secret_key", "session_token"):
            data[field] = open_text(self.services.secret_repo, PURPOSE_STORAGE, data.get(field, ""))
        return StorageProfile.model_validate(data)

    def active_id(self) -> str:
        selected = self.services.settings_repo.get(ACTIVE_KEY)
        if selected:
            self.profile(selected)
            return selected
        try:
            profile = environment_profile()
        except ValidationError as exc:
            raise OctopError.localized(ErrorCode.FILE_STORAGE_INVALID) from exc
        digest = hashlib.sha256(profile.model_dump_json().encode()).hexdigest()[:24]
        if profile.mode == "local" and profile.prefix == "octop":
            return self._save("local", profile)
        return self._save("env-" + digest, profile)

    def configs(self) -> tuple[str, list[tuple[str, StorageProfile]]]:
        self._save("local", StorageProfile(name="Local"))
        try:
            active = self.active_id()
        except OctopError:
            # The administrator must still be able to repair invalid env defaults.
            active = ""
        return active, [(key, self.profile(key)) for key, _ in self.repo.configs()]

    def activate(self, config_id: str) -> None:
        self.profile(config_id)
        if not self.repo.activate_config(config_id, ACTIVE_KEY):
            raise OctopError.localized(ErrorCode.FILE_STORAGE_NOT_FOUND)

    def use_environment(self) -> None:
        # Validate first: an invalid environment must not replace a working selection.
        try:
            environment_profile()
        except ValidationError as exc:
            raise OctopError.localized(ErrorCode.FILE_STORAGE_INVALID) from exc
        self.services.settings_repo.delete(ACTIVE_KEY)

    def remove_config(self, config_id: str) -> None:
        if config_id == self.active_id() or not self.repo.remove_config(config_id, ACTIVE_KEY):
            raise OctopError.localized(ErrorCode.FILE_STORAGE_IN_USE)

    def _store(self, config_id: str) -> ObjectStore:
        return ObjectStore(self.services.paths.root / "files", self.profile(config_id))

    def put(
        self,
        owner_id: int,
        name: str,
        data: bytes,
        mime_type: str,
        source: str,
        *,
        file_id: str | None = None,
        config_id: str | None = None,
        max_bytes: int | None = None,
    ) -> FileRecord:
        limit = max_bytes if max_bytes is not None else self.services.config.max_upload_bytes
        if len(data) > limit:
            raise OctopError.localized(
                ErrorCode.ATTACHMENT_TOO_LARGE,
                max_mb=max(1, limit // 1024 // 1024),
            )
        config_id = config_id or self.active_id()
        store = self._store(config_id)
        file_id = file_id or new_ulid()
        name = PurePosixPath(name.replace("\\", "/")).name or "upload.bin"
        object_key = "/".join(p for p in [store.profile.prefix, str(owner_id), file_id] if p)
        row = FileRecord(
            file_id,
            owner_id,
            config_id,
            object_key,
            name,
            mime_type,
            len(data),
            hashlib.sha256(data).hexdigest(),
            source,
            now_ts(),
        )
        try:
            store.put(object_key, data, mime_type)
            self.repo.add(row)
        except Exception as exc:
            try:
                store.delete(object_key)
            except Exception:
                logger.warning("Could not clean failed stored file %s", file_id)
            raise OctopError.localized(ErrorCode.FILE_STORAGE_UNAVAILABLE) from exc
        return row

    def read(self, file_id: str) -> tuple[FileRecord, bytes]:
        row = self.repo.get(file_id)
        if row is None:
            raise OctopError.localized(ErrorCode.FILE_STORAGE_NOT_FOUND)
        try:
            data = self._store(row.config_id).get(row.object_key)
        except Exception as exc:
            raise OctopError.localized(ErrorCode.FILE_STORAGE_UNAVAILABLE) from exc
        return row, data

    def list_files(
        self, query: str, config_id: str | None, limit: int, offset: int
    ) -> tuple[list[FileRecord], int]:
        return self.repo.list_files(query, config_id, limit, offset)

    def delete(self, file_id: str) -> None:
        if self.services.shared_skill_repo.archive_in_use(file_id):
            raise OctopError.localized(ErrorCode.FILE_STORAGE_IN_USE)
        row = self.repo.get(file_id)
        if row is None:
            return
        try:
            self._store(row.config_id).delete(row.object_key)
        except Exception as exc:
            raise OctopError.localized(ErrorCode.FILE_STORAGE_UNAVAILABLE) from exc
        self.repo.delete(file_id)

    def probe(self, config_id: str) -> None:
        store = self._store(config_id)
        key = "/".join(p for p in [store.profile.prefix, ".probe", new_ulid()] if p)
        payload = b"Octop storage probe"
        try:
            store.put(key, payload, "text/plain")
            if store.get(key) != payload:
                raise OSError("object contents differ")
        except Exception as exc:
            raise OctopError.localized(ErrorCode.FILE_STORAGE_UNAVAILABLE) from exc
        finally:
            try:
                store.delete(key)
            except Exception as exc:
                raise OctopError.localized(ErrorCode.FILE_STORAGE_UNAVAILABLE) from exc
