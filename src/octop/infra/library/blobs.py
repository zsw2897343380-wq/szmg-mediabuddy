"""Original library bytes in local storage or the configured PostgreSQL database."""

from __future__ import annotations

from pathlib import Path
from tempfile import NamedTemporaryFile

from octop_harness.backends.postgres import PostgresBackend

from octop.config import DatabaseConfig
from octop.infra.db.file_store import open_postgres_files
from octop.infra.utils.paths import PathLayout


class LibraryBlobs:
    def __init__(self, paths: PathLayout, database: DatabaseConfig) -> None:
        self._root = paths.library_dir
        self._database = database
        self._backend: PostgresBackend | None = None

    def _remote(self) -> PostgresBackend | None:
        if self._database.is_postgresql and self._backend is None:
            self._backend = open_postgres_files(
                self._database, schema="public", table="library_files"
            )
        return self._backend

    def write(self, owner_id: int, item_id: str, content: bytes) -> None:
        backend = self._remote()
        if backend is not None:
            results = backend.upload_files([(f"/{owner_id}/{item_id}", content)])
            if not results or any(item.error for item in results):
                raise OSError("could not store library original")
            return
        path = self._root / str(owner_id) / item_id
        path.parent.mkdir(parents=True, exist_ok=True)
        temporary: Path | None = None
        try:
            with NamedTemporaryFile(dir=path.parent, delete=False) as handle:
                temporary = Path(handle.name)
                handle.write(content)
            temporary.replace(path)
        finally:
            if temporary is not None:
                temporary.unlink(missing_ok=True)

    def read(self, owner_id: int, item_id: str) -> bytes:
        backend = self._remote()
        if backend is not None:
            results = backend.download_files([f"/{owner_id}/{item_id}"])
            if not results or results[0].error or not isinstance(results[0].content, bytes):
                raise FileNotFoundError("library original missing")
            return results[0].content
        return (self._root / str(owner_id) / item_id).read_bytes()

    def delete(self, owner_id: int, item_id: str) -> None:
        backend = self._remote()
        if backend is not None:
            backend.delete_object(f"/{owner_id}/{item_id}")
        else:
            (self._root / str(owner_id) / item_id).unlink(missing_ok=True)
