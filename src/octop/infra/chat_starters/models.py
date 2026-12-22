"""Validated configuration and its safe anonymous projection."""

from __future__ import annotations

from typing import Annotated

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    HttpUrl,
    StringConstraints,
    TypeAdapter,
    field_validator,
    model_validator,
)

from octop.infra.chat_starters.icons import validate_svg

Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]
Id = Annotated[str, StringConstraints(pattern=r"^[a-zA-Z0-9_-]{1,80}$")]


class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Template(StrictModel):
    id: Id
    title: Name
    title_en: str = Field(default="", max_length=160)
    prompt: str = Field(min_length=1, max_length=20000)
    prompt_en: str = Field(default="", max_length=20000)


class PublicCapsule(StrictModel):
    id: Id
    name: Name
    name_en: str = Field(default="", max_length=160)
    icon: str = Field(default="✨", max_length=16)
    icon_svg: str = Field(default="", max_length=65536)
    enabled: bool = True
    h5_url: str = Field(
        default="",
        max_length=2048,
        description="Optional HTTP(S) page URL. When set, the capsule opens this page instead of chat.",
    )
    templates: list[Template] = Field(default_factory=list, max_length=50)

    _validate_icon = field_validator("icon_svg")(validate_svg)

    @field_validator("h5_url")
    @classmethod
    def validate_h5_url(cls, value: str) -> str:
        value = value.strip()
        if value:
            if not value.lower().startswith(("http://", "https://")) or any(
                char.isspace() or ord(char) < 32 or char == "\\" for char in value
            ):
                raise ValueError("H5 URL must be an absolute HTTP(S) URL")
            url = TypeAdapter(HttpUrl).validate_python(value)
            if url.username is not None or url.password is not None:
                raise ValueError("H5 URL must not contain credentials")
        return value

    @model_validator(mode="after")
    def validate_chat_templates(self) -> PublicCapsule:
        if not self.h5_url and not self.templates:
            raise ValueError("A chat capsule needs at least one template")
        return self


class Capsule(PublicCapsule):
    system_prompt: str = Field(default="", max_length=20000)
    expert_id: str = Field(default="", max_length=80)
    skill_slugs: list[Id] = Field(default_factory=list, max_length=20)
    h5_group_visible: bool = False
    h5_list_ids: list[Id] = Field(default_factory=list, max_length=100)
    h5_allowlist: list[Annotated[str, StringConstraints(strip_whitespace=True, min_length=1)]] = (
        Field(
            default_factory=list,
            description="First Scene usernames or verified mobile numbers. Public when employee visibility is off and there are no grants or lists.",
        )
    )

    @field_validator("h5_allowlist", "h5_list_ids")
    @classmethod
    def unique_usernames(cls, names: list[str]) -> list[str]:
        return list(dict.fromkeys(names))


class PublicMode(StrictModel):
    id: Id
    name: Name
    name_en: str = Field(default="", max_length=160)
    icon: str = Field(default="✨", max_length=16)
    enabled: bool = True
    default_capsule_id: str = ""
    capsules: list[PublicCapsule] = Field(default_factory=list, max_length=100)


class Mode(PublicMode):
    capsules: list[Capsule] = Field(default_factory=list, max_length=100)  # type: ignore[assignment]


class PublicConfig(StrictModel):
    title: Name = "MediaBuddy"
    title_en: str = Field(default="MediaBuddy", max_length=160)
    subtitle: str = Field(default="你的媒体工作伙伴", max_length=300)
    subtitle_en: str = Field(default="Your media work companion", max_length=300)
    modes: list[PublicMode] = Field(default_factory=list, max_length=20)


class StarterConfig(PublicConfig):
    modes: list[Mode] = Field(min_length=1, max_length=20)  # type: ignore[assignment]

    @model_validator(mode="after")
    def validate_structure(self) -> StarterConfig:
        ids: set[str] = set()
        for mode in self.modes:
            for item_id in [mode.id, *(c.id for c in mode.capsules)]:
                if item_id in ids:
                    raise ValueError("Duplicate mode or capsule ID")
                ids.add(item_id)
            active = [c for c in mode.capsules if c.enabled]
            if mode.enabled and not active:
                raise ValueError("An enabled mode needs an enabled capsule")
            if mode.default_capsule_id and mode.default_capsule_id not in {
                c.id for c in active if not c.h5_url
            }:
                raise ValueError("Default capsule must be an enabled chat capsule in its mode")
            for capsule in mode.capsules:
                if len({t.id for t in capsule.templates}) != len(capsule.templates):
                    raise ValueError("Duplicate template ID")
                if any(not t.prompt.strip() for t in capsule.templates):
                    raise ValueError("Template prompt cannot be blank")
        if not any(m.enabled for m in self.modes):
            raise ValueError("At least one mode must be enabled")
        return self

    def public(
        self,
        *,
        h5_username: str | None = None,
        h5_mobile: str = "",
        group_employee: bool = False,
        matches: set[str] | frozenset[str] = frozenset(),
    ) -> PublicConfig:
        data = self.model_dump()
        data["modes"] = [m for m in data["modes"] if m["enabled"]]
        for mode in data["modes"]:
            mode["capsules"] = [
                c
                for c in mode["capsules"]
                if c["enabled"]
                and (
                    h5_username is None
                    or (
                        not c["h5_group_visible"] and not c["h5_allowlist"] and not c["h5_list_ids"]
                    )
                    or bool(h5_username)
                    and (
                        (c["h5_group_visible"] and group_employee)
                        or h5_username in c["h5_allowlist"]
                        or h5_mobile in c["h5_allowlist"]
                        or not matches.isdisjoint(c["h5_list_ids"])
                    )
                )
            ]
            if not any(c["id"] == mode["default_capsule_id"] for c in mode["capsules"]):
                mode["default_capsule_id"] = ""
            for capsule in mode["capsules"]:
                capsule.pop("h5_group_visible")
                capsule.pop("h5_list_ids")
                capsule.pop("h5_allowlist")
                capsule.pop("system_prompt")
                capsule.pop("expert_id")
                capsule.pop("skill_slugs")
        data["modes"] = [m for m in data["modes"] if m["capsules"]]
        return PublicConfig.model_validate(data)


class StarterState(StrictModel):
    revision: int = 0
    published_at: str | None = None
    draft: StarterConfig
    published: StarterConfig


class SaveStarter(StrictModel):
    revision: int = Field(ge=0, description="Last loaded revision; stale edits are rejected.")
    config: StarterConfig
