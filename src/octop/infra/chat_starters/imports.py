"""Two-step Excel imports. Only a confirmed preview can modify membership."""

from __future__ import annotations

import asyncio
import json
import logging

from pydantic import BaseModel

from octop.infra.chat_starters.lists import Lists, checked
from octop.infra.chat_starters.spreadsheet import Operation, export, parse, preview
from octop.infra.errors import ErrorCode, OctopError
from octop.infra.users.identity import User
from octop.infra.utils.locale import Locale

log = logging.getLogger(__name__)


class Job(BaseModel):
    import_id: str
    operation: Operation
    status: str
    revision: int
    progress: int
    created_at: int
    summary: dict[str, int]


class Imports(Lists):
    def history(self, wid: str, user: User, jid: str = "") -> list[Job]:
        result = []
        for row in self.repo.jobs(wid, user.id, jid):
            row["summary"] = json.loads(row["summary"])
            result.append(Job.model_validate(row))
        if jid and not result:
            raise OctopError.localized(ErrorCode.NOT_FOUND)
        return result

    def begin(self, wid: str, user: User, operation: Operation) -> str:
        with checked():
            jid = self.repo.start(wid, user.id, f"user:{user.id}", operation)
        return jid

    def read(self, wid: str, jid: str, operation: Operation, data: bytes) -> None:
        try:
            entries, errors = parse(data, operation, lambda n: self.repo.progress(jid, n))
        except Exception:
            self.repo.fail(jid, "invalid")
            return
        info = preview(entries, errors, self.repo.numbers(wid), operation)
        # Never replace a complete list with an empty or partially invalid sheet.
        valid = entries and (operation != "replace" or not info["invalid"])
        self.repo.preview(
            jid,
            json.dumps(info),
            json.dumps(errors),
            json.dumps(entries, ensure_ascii=False) if valid else None,
        )

    def decide(self, wid: str, user: User, jid: str, confirm: bool) -> Job:
        job = self.history(wid, user, jid)[0]
        with checked():
            self.repo.decide(wid, user.id, jid, f"user:{user.id}", confirm)
        return job

    def apply(self, wid: str, user: User, job: Job) -> None:
        row = self.repo.job_data(wid, user.id, job.import_id)
        if not row or not row["staged"]:
            return
        try:
            self.repo.apply_import(
                wid,
                job.import_id,
                f"user:{user.id}",
                job.revision,
                job.operation,
                json.loads(row["staged"]),
            )
        except ValueError:
            self.repo.fail(job.import_id, "stale")

    async def run(
        self,
        wid: str,
        user: User,
        jid: str,
        operation: Operation,
        *,
        data: bytes | None = None,
        job: Job | None = None,
    ) -> None:
        try:
            if job:
                await asyncio.to_thread(self.apply, wid, user, job)
            elif data is not None:
                await asyncio.to_thread(self.read, wid, jid, operation, data)
        except Exception:
            log.error("Audience import %s failed", jid)
            await asyncio.to_thread(self.repo.fail, jid, "failed")

    def report(self, wid: str, user: User, jid: str, locale: Locale) -> bytes:
        row = self.repo.job_data(wid, user.id, jid)
        if not row:
            raise OctopError.localized(ErrorCode.NOT_FOUND)
        return export(locale, json.loads(row["errors"]))
