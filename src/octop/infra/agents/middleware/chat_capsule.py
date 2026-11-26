"""Wire Octop's published capsule instructions into the existing model-call hook.

Only a capsule ID is stored with the conversation. Resolve the current published
instructions per call; no prompt is copied into agent configuration or user text.
"""

from __future__ import annotations

import asyncio
from collections.abc import Awaitable, Callable
from typing import TYPE_CHECKING, Any

from langchain.agents.middleware import AgentMiddleware, ModelRequest, ModelResponse
from langchain_core.messages import HumanMessage, SystemMessage

from octop.infra.chat_starters.service import resolve_capsule
from octop.infra.errors import ErrorCode, OctopError

if TYPE_CHECKING:
    from octop.infra.db.repos.settings import SettingsRepo


def capsule_id(request: ModelRequest[Any]) -> str:
    for message in reversed(request.messages):
        if isinstance(message, HumanMessage) and "octop_capsule_id" in message.additional_kwargs:
            value = message.additional_kwargs["octop_capsule_id"]
            return value if isinstance(value, str) else ""
    return ""


class ChatCapsuleMiddleware(AgentMiddleware[Any, Any]):
    def __init__(self, repo: SettingsRepo) -> None:
        self.repo = repo

    def configured(self, request: ModelRequest[Any]) -> ModelRequest[Any]:
        selected = capsule_id(request)
        if not selected:
            return request
        try:
            prompt = resolve_capsule(self.repo, selected).system_prompt.strip()
        except OctopError as exc:
            if exc.code != ErrorCode.CAPSULE_UNAVAILABLE:
                raise
            # An administrator may unpublish a capsule after the first turn.
            # Continue the conversation without its retired instructions.
            return request
        if not prompt:
            return request
        blocks: list[Any] = (
            list(request.system_message.content_blocks) if request.system_message else []
        )
        blocks.append({"type": "text", "text": "\n\n" + prompt})
        return request.override(system_message=SystemMessage(content_blocks=blocks))

    def wrap_model_call(
        self, request: ModelRequest[Any], handler: Callable[[ModelRequest[Any]], ModelResponse[Any]]
    ) -> ModelResponse[Any]:
        return handler(self.configured(request))

    async def awrap_model_call(
        self,
        request: ModelRequest[Any],
        handler: Callable[[ModelRequest[Any]], Awaitable[ModelResponse[Any]]],
    ) -> ModelResponse[Any]:
        configured = await asyncio.get_running_loop().run_in_executor(
            None, self.configured, request
        )
        return await handler(configured)
