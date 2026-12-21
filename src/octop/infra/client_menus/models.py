"""Built-in navigation metadata and administrator-published web destinations."""

from __future__ import annotations

import re
from typing import Annotated, Literal

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    HttpUrl,
    StringConstraints,
    TypeAdapter,
    model_validator,
)

MENU_KEYS = (
    "chat",
    "experts",
    "projects",
    "tasks",
    "knowledge-bases",
    "library",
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
GroupId = Annotated[str, StringConstraints(pattern=r"^(apps|settings|control|c_[a-z0-9]{8,32})$")]
PLUGIN_APP_KEY = re.compile(r"^app:[a-z0-9][a-z0-9_-]{0,63}:[a-z0-9][a-z0-9_-]{0,47}$")
WEB_MENU_KEY = re.compile(r"web_[a-z0-9]{8,32}")
_HTTP_URL = TypeAdapter(HttpUrl)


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
    type: Literal["builtin", "plugin", "web"] = Field(
        default="builtin",
        description="Built-in destination, plugin app or administrator-published webpage",
    )
    name: Name = ""
    name_en: Name = ""
    icon: Icon = ""
    enabled: bool = True
    group: GroupId | None = None
    url: str = Field(
        default="",
        max_length=2048,
        description="Public absolute HTTP/HTTPS URL for web menus; never include credentials",
    )
    open_mode: Literal["embed", "new_tab"] = Field(
        default="embed",
        description="Embed in the content area or open a new window; web menus only",
    )

    @model_validator(mode="after")
    def names_paired(self) -> MenuItem:
        if bool(self.name) != bool(self.name_en):
            raise ValueError("Provide both translated names, or leave both empty for defaults")
        if self.type == "web":
            if WEB_MENU_KEY.fullmatch(self.key) is None or not self.name:
                raise ValueError("Web menus require a web ID and translated names")
            value = self.url.strip()
            if (
                not value.lower().startswith(("https://", "http://"))
                or "\\" in value
                or any(ch.isspace() or ord(ch) < 32 or ord(ch) == 127 for ch in value)
            ):
                raise ValueError("Web menus require an absolute HTTP or HTTPS URL")
            parsed = _HTTP_URL.validate_python(value)
            if parsed.username is not None or parsed.password is not None:
                raise ValueError("Web menu URLs must not contain credentials")
            self.url = str(parsed)
        elif self.type == "plugin":
            if not PLUGIN_APP_KEY.fullmatch(self.key) or self.url or self.open_mode != "embed":
                raise ValueError(
                    "Plugin menus require an app key and cannot override the destination"
                )
        elif self.key not in MENU_KEYS or self.url or self.open_mode != "embed":
            raise ValueError("Built-in menu destinations cannot be overridden")
        return self


class MenuSurface(StrictModel):
    menu_visible: bool = True
    root_order: list[str] = Field(default_factory=list, max_length=60)
    groups: list[MenuGroup] = Field(default_factory=list, max_length=24)
    items: list[MenuItem] = Field(max_length=len(MENU_KEYS) + 24 + 60)

    @model_validator(mode="after")
    def validate_structure(self) -> MenuSurface:
        keys = [i.key for i in self.items]
        builtin_keys = {i.key for i in self.items if i.type == "builtin"}
        if len(keys) != len(set(keys)) or builtin_keys != set(MENU_KEYS):
            raise ValueError("All built-in menu keys must occur exactly once")
        if sum(item.type == "web" for item in self.items) > 24:
            raise ValueError("At most 24 web menus are allowed")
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
