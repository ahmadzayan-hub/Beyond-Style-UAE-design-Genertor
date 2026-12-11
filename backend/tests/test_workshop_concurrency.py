"""Concurrent workshop requests must not overwrite a committed QC failure.

Real PostgreSQL sessions deliberately overlap their reads. Calibration and
review fixtures are synthetic and never change the repository profiles.
"""
from copy import deepcopy

import pytest
from sqlalchemy import select

from app.db import models as m
from app.db.base import session_factory
from app.services import workshop_service as ws
from tests.test_manufacturing_release import (
    approved_version,
    reviewed_order,
    test_profile as synthetic_profile,
)


def test_stale_qc_ready_cannot_overwrite_committed_rework(
    clean_tables, db_session, monkeypatch, tmp_path,
):
    rules, _ = synthetic_profile(monkeypatch, tmp_path)
    version = approved_version(db_session, rules=rules)
    order = reviewed_order(db_session, version)
    for state in ("MANUFACTURING", "QC"):
        ws.transition(db_session, order, state, actor="test-operations")
    db_session.commit()
    order_id, version_id = order.id, version.id
    history_at_qc = deepcopy(order.history)

    with session_factory()() as stale_session:
        stale_order = stale_session.get(m.WorkshopOrder, order_id)
        assert stale_order.state == "QC"

        with session_factory()() as rework_session:
            current_order = rework_session.get(m.WorkshopOrder, order_id)
            ws.transition(rework_session, current_order, "REWORK", actor="qc-inspector",
                          note="Synthetic QC failure requiring another manufacturing cycle.")
            rework_session.commit()
            committed_history = deepcopy(current_order.history)

        # This request began before the QC inspector committed. The service
        # must lock and refresh the order rather than trust its identity map.
        assert stale_order.state == "QC"
        with pytest.raises(ws.WorkshopError, match="Illegal transition REWORK.*READY"):
            ws.transition(stale_session, stale_order, "READY", actor="stale-operator")
        stale_session.commit()

    with session_factory()() as verification_session:
        persisted = verification_session.get(m.WorkshopOrder, order_id)
        assert persisted.state == "REWORK"
        assert persisted.rework_count == 1
        assert persisted.history == committed_history
        assert persisted.history[:-1] == history_at_qc
        assert persisted.history[-1]["state"] == "REWORK"
        assert persisted.history[-1]["from"] == "QC"
        events = verification_session.execute(select(m.DesignEvent).where(
            m.DesignEvent.version_id == version_id,
            m.DesignEvent.event_type == "WORKSHOP_STATE_CHANGED",
        )).scalars().all()
        assert sum(e.event_metadata["to"] == "REWORK" for e in events) == 1
        assert not any(e.event_metadata["to"] == "READY" for e in events)
