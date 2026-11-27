"""Navigation metadata only: routes and authorization remain code-owned."""

from __future__ import annotations

from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator

MENU_KEYS = (
    "chat",
    "experts",
    "tasks",
    "knowledge-bases",
    "personalization",
    "channels",
    "token-usage",
    "bridge",
    "workbench",
    "remote-desktop",
    "skills",
    "connectors",
)
Icon = Literal[
    "",
    "message",
    "bot",
    "book",
    "sparkles",
    "puzzle",
    "clock",
    "chart",
    "folder",
    "globe",
    "monitor",
    "users",
]
Name = Annotated[str, StringConstraints(strip_whitespace=True, max_length=80)]
GroupId = Annotated[str, StringConstraints(pattern=r"^(settings|control|c_[a-z0-9]{8,32})$")]


class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class MenuGroup(StrictModel):
    id: GroupId
    name: Name
    name_en: Name
    enabled: bool = True

    @model_validator(mode="after")
    def names_required(self) -> MenuGroup:
        if not self.name or not self.name_en:
            raise ValueError("Group names are required in both languages")
        return self


class MenuItem(StrictModel):
    key: str
    name: Name = ""
    name_en: Name = ""
    icon: Icon = ""
    enabled: bool = True
    group: GroupId | None = None

    @model_validator(mode="after")
    def names_paired(self) -> MenuItem:
        if bool(self.name) != bool(self.name_en):
            raise ValueError("Provide both translated names, or leave both empty for defaults")
        return self


class MenuSurface(StrictModel):
    menu_visible: bool = True
    root_order: list[str] = Field(default_factory=list, max_length=36)
    groups: list[MenuGroup] = Field(default_factory=list, max_length=24)
    items: list[MenuItem] = Field(max_length=len(MENU_KEYS))

    @model_validator(mode="after")
    def validate_structure(self) -> MenuSurface:
        keys = [i.key for i in self.items]
        if len(keys) != len(set(keys)) or set(keys) != set(MENU_KEYS):
            raise ValueError("All built-in menu keys must occur exactly once")
        group_ids = {g.id for g in self.groups}
        if len(group_ids) != len(self.groups):
            raise ValueError("Duplicate group ID")
        root_ids = group_ids | {i.key for i in self.items if i.group is None}
        if (
            len(self.root_order) != len(set(self.root_order))
            or not set(self.root_order) <= root_ids
        ):
            raise ValueError("Root order must contain unique top-level menu or group IDs")
        for item in self.items:
            if item.group is not None and item.group not in group_ids:
                raise ValueError("Menu group does not exist")
            if item.key == "chat" and (not item.enabled or item.group is not None):
                raise ValueError("The main conversation entry must stay enabled and ungrouped")
        return self


class MenuConfig(StrictModel):
    pc: MenuSurface
    h5: MenuSurface

    @model_validator(mode="after")
    def pc_visible(self) -> MenuConfig:
        if not self.pc.menu_visible:
            raise ValueError("PC navigation must remain visible")
        return self


class MenuState(StrictModel):
    revision: int = 0
    published_at: str | None = None
    draft: MenuConfig
    published: MenuConfig


class SaveMenus(StrictModel):
    revision: int = Field(ge=0, description="Last loaded revision; stale writes return 409.")
    config: MenuConfig
