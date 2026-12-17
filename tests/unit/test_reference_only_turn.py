"""Check that reference analysis cannot add tools or change subsequent turns."""

from octop.api.routers.chat.models import ChatTurnBody
from octop.api.routers.chat.turn import (
    PreparedDashboardTurn,
    build_dashboard_inbound,
    content_parts_from_dashboard_turn,
)


def test_reference_turn_disables_tools_without_affecting_next_turn() -> None:
    for flag in (True, False):
        turn = ChatTurnBody.from_ws_payload(
            {
                "text": "Analyze this snapshot",
                "reference_only": flag,
                "target_agent_ids": ["helper"],
                "knowledge_base_ids": ["kb"],
            }
        )
        prepared = PreparedDashboardTurn(
            thread_id="t",
            session_key="s",
            mcp_servers=["search"],
            skills=["web"],
            model_ref=None,
            inbound_content=content_parts_from_dashboard_turn(turn),
            composer_context=None,
            inbound_attachments=[],
            capsule_id="research",
            target_agent_ids=["helper"],
        )
        msg = build_dashboard_inbound(
            agent_id="a", user_id=1, prepared=prepared, turn=turn, ws_connection_id="c"
        )
        assert msg.allowed_tools == ([] if flag else None)
        assert msg.metadata["mcp_servers"] == ([] if flag else ["search"])
        assert msg.metadata["skills"] == ([] if flag else ["web"])
        assert msg.metadata["knowledge_base_ids"] == ([] if flag else ["kb"])
        assert ("target_agent_ids" in msg.metadata) is not flag
        assert ("capsule_id" in msg.metadata) is not flag
    assert not ChatTurnBody.from_ws_payload({"text": "normal"}).reference_only
