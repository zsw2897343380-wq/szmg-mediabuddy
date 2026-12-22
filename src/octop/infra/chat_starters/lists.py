"""Business rules for reusable capsule audiences."""

from __future__ import annotations

import re
from collections.abc import Iterator
from contextlib import contextmanager

from pydantic import BaseModel, ConfigDict, Field

from octop.infra.chat_starters.service import read_state
from octop.infra.db.services import SharedServices
from octop.infra.errors import ErrorCode, OctopError


def mobile(value: str) -> str:
    text = re.sub(r"[\s-]", "", value).removeprefix("+86")
    return text if re.fullmatch(r"1[2-9][0-9]{9}", text) else ""


def masked(number: str) -> str:
    return number[:3] + "****" + number[-4:]


class Name(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")
    name: str = Field(min_length=1, max_length=80)


class ListEdit(Name):
    revision: int = Field(ge=1)
    enabled: bool


class Audience(ListEdit):
    whitelist_id: str
    total: int
    published: list[str]
    draft: list[str]


class Member(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")
    mobile: str = Field(default="", max_length=32)
    name: str = Field(default="", max_length=80)
    department: str = Field(default="", max_length=120)
    remark: str = Field(default="", max_length=300)


class MemberView(Member):
    member_id: str


class Page(BaseModel):
    items: list[MemberView]
    total: int


@contextmanager
def checked() -> Iterator[None]:
    try:
        yield
    except ValueError as exc:
        raise OctopError.localized(ErrorCode.CAPSULE_LIST_CONFLICT) from exc


class Lists:
    def __init__(self, services: SharedServices):
        self.services = services
        self.repo = services.repos.capsule_list_repo

    def all(self) -> list[Audience]:
        state = read_state(self.services.settings_repo)
        refs: dict[str, dict[str, list[str]]] = {}
        for stage, config in (("published", state.published), ("draft", state.draft)):
            for mode in config.modes:
                for cap in mode.capsules:
                    for wid in cap.h5_list_ids:
                        refs.setdefault(wid, {"draft": [], "published": []})[stage].append(
                            mode.name + " / " + cap.name
                        )
        return [
            Audience.model_validate(
                {**r, **refs.get(r["whitelist_id"], {"draft": [], "published": []})}
            )
            for r in self.repo.lists()
        ]

    def create(self, name: str, actor: str) -> str:
        with checked():
            wid = self.repo.create(name, actor)
        return wid

    def edit(self, wid: str, actor: str, revision: int, body: ListEdit | None = None) -> None:
        with checked():
            self.repo.change(
                wid, revision, actor, body.name if body else None, body.enabled if body else False
            )

    def page(self, wid: str, q: str, offset: int, limit: int) -> Page:
        rows, total = self.repo.page(wid, q.strip(), offset, limit)
        for row in rows:
            row["mobile"] = masked(row["mobile"])
        return Page(items=[MemberView.model_validate(row) for row in rows], total=total)

    def member(
        self, wid: str, actor: str, revision: int, mid: str | None, body: Member | None
    ) -> None:
        fields = None
        if body:
            number = mobile(body.mobile)
            if not number and (not mid or body.mobile):
                raise OctopError.localized(ErrorCode.CAPSULE_MOBILE_INVALID)
            fields = (number, body.name, body.department, body.remark)
        with checked():
            self.repo.member(wid, revision, actor, mid, fields)
