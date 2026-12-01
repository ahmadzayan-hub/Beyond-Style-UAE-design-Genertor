"""Real PostgreSQL + real vectors; all calibration evidence here is SYNTHETIC.

Fixtures never write production profiles or claim a physical sample exists.
"""
import json
import hashlib
import base64
from datetime import date

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from app.config import DEFAULT_RULES, WorkshopRules
from app.db import models as m
from app.engines.calibration import build_coupon, calibrate
from app.services import design_service as svc, workshop_service as ws
from app.services import manufacturing_release as release


CHECKS = dict.fromkeys(("material", "dimensions", "arabic_connectivity", "calibration"), True)


def test_profile(monkeypatch, tmp_path, *, product="pendant", material="silver-925"):
    raw = DEFAULT_RULES.model_dump(exclude={"profiles_version", "calibration"})
    raw.update(product=product, material=material, profile_name=f"TEST_ONLY/{product}/{material}")
    if product == "ring":
        raw["material_thickness_mm"] = 1.5
    kit = build_coupon(raw)
    measured = calibrate(raw, kit["manifest"], {"clean": list(kit["manifest"]["features"])},
                         operator="SYNTHETIC_TEST_ONLY", when=date(2026, 12, 2))["profile"]
    path = tmp_path / "synthetic_profiles.json"
    path.write_text(json.dumps({"profiles_version": "99.0.0", "profiles": [measured]}))
    monkeypatch.setenv("WORKSHOP_PROFILES_PATH", str(path))
    return WorkshopRules(**measured, profiles_version="99.0.0"), path


# This is a fixture builder, not a pytest test.
test_profile.__test__ = False


def approved_version(session, *, rules=DEFAULT_RULES, material=None, product="pendant", text="ميثة"):
    from app.services.intake_service import upsert_brief

    req = svc.create_request(session, text, product)
    svc.confirm_request_text(session, req.id, text)
    if material or product == "ring":
        upsert_brief(session, req.id, product_type=product, material_preference=material,
                     ring_size_eu=52 if product == "ring" else None)
    result = svc.generate_and_persist_candidates(session, req.id, rules=rules)
    _, version = svc.select_candidate(session, req.id, result["top"][0].candidate_id)
    svc.approve_version(session, version.id, confirmed_text=text,
                        source_text_sha256=version.source_text_sha256,
                        geometry_hash=version.geometry_hash, approved_by="test-customer")
    session.flush()
    return version


def reviewed_order(session, version):
    material = release.frozen_context(version)["material_spec"]["id"]
    order = ws.create_order(session, version.id, material=material, actor="test-operations")
    for state in ("DESIGN_REVIEW", "TECHNICAL_CHECK"):
        ws.transition(session, order, state, actor="test-operations")
    status = release.release_status(session, version, order)
    ws.technical_review(session, order, credential_id="technical:test-only",
                        context_sha256=status["context_sha256"], evidence_reference="SYNTHETIC specimen T-001",
                        checks=CHECKS)
    ws.transition(session, order, "APPROVED", actor="test-operations")
    return order


def codes(status):
    return {r["code"] for r in status["reasons"]}


def test_default_profiles_allow_proof_but_block_commercial_release(clean_tables, db_session):
    version = approved_version(db_session)
    assert "<svg" in svc.agreement_proof_for_version(db_session, version)
    order = ws.create_order(db_session, version.id, material="silver-925", actor="ops")
    status = release.release_status(db_session, version, order)
    assert "CALIBRATION_UNVERIFIED" in codes(status)
    assert not status["eligible"]
    for fmt in ("svg", "dxf", "pdf"):
        with pytest.raises(svc.ProductionExportBlocked, match="CALIBRATION_UNVERIFIED"):
            svc.export_version(db_session, version.id, fmt)
    with pytest.raises(svc.ProductionExportBlocked):
        ws.production_pack(db_session, order)
    for state in ("DESIGN_REVIEW", "TECHNICAL_CHECK"):
        ws.transition(db_session, order, state, actor="ops")
    with pytest.raises(ws.WorkshopError, match="RELEASE_BLOCKED"):
        ws.transition(db_session, order, "APPROVED", actor="ops")
    assert order.state == "TECHNICAL_CHECK"


@pytest.mark.parametrize("material", ["silver-925-gold-18k-3um", "stainless-316l-pvd"])
def test_target_specifications_remain_separate_and_uncalibrated(clean_tables, db_session, material):
    version = approved_version(db_session, material=material)
    context = release.frozen_context(version)
    assert context["material_spec"]["id"] == material
    assert context["material_spec"]["plating_target_um"] == (3.0 if material.startswith("silver") else None)
    order = ws.create_order(db_session, version.id, material=material, actor="ops")
    assert {"CALIBRATION_MISSING", "MATERIAL_PROFILE_MISMATCH"} <= codes(
        release.release_status(db_session, version, order))
    with pytest.raises(ws.WorkshopError, match="MATERIAL_MISMATCH"):
        ws.create_order(db_session, version.id, material="silver-925", actor="ops")
    assert "الخامة" in svc.agreement_proof_for_version(db_session, version)


def test_synthetic_calibrated_path_produces_complete_repeatable_packs(clean_tables, db_session, monkeypatch, tmp_path):
    rules, _ = test_profile(monkeypatch, tmp_path)
    version = approved_version(db_session, rules=rules)
    order = reviewed_order(db_session, version)
    status = release.release_status(db_session, version, order)
    assert status["eligible"]
    first = ws.production_pack(db_session, order)
    second = ws.production_pack(db_session, order)
    assert first["manufacturing_context_sha256"] == status["context_sha256"]
    assert first["technical_review"]["checks"] == CHECKS
    assert first["dimensions_mm"]["thickness"] == rules.material_thickness_mm
    pdf = first["artifacts"]["pdf"]
    pdf_bytes = base64.b64decode(pdf["content"], validate=True)
    assert pdf_bytes.startswith(b"%PDF")
    assert hashlib.sha256(pdf_bytes).hexdigest() == pdf["sha256"]
    for fmt in ("svg", "dxf"):
        # DXF carries file-creation metadata, so fresh downloads need not be
        # byte-identical. Each must be complete, hash-correct and faithful to
        # the same approved geometry, including the SECOND download.
        for pack in (first, second):
            artifact = pack["artifacts"][fmt]
            assert artifact["content"]
            assert hashlib.sha256(artifact["content"].encode()).hexdigest() == artifact["sha256"]
            import uuid
            record = db_session.get(m.ExportRecord, uuid.UUID(artifact["export_id"]))
            assert record.fidelity["status"] == "PASS"
    from app.services.readiness_ladder import ladder
    assert ladder(db_session, version)["current_state"] == "MANUFACTURING_RELEASED"


def test_changed_profile_blocks_cached_export_and_stale_review(clean_tables, db_session, monkeypatch, tmp_path):
    rules, path = test_profile(monkeypatch, tmp_path)
    version = approved_version(db_session, rules=rules)
    order = reviewed_order(db_session, version)
    svc.export_version(db_session, version.id, "svg", idempotency_key="cached-before-change")
    data = json.loads(path.read_text())
    data["profiles"][0]["calibration"]["results_sha256"] = "f" * 64
    path.write_text(json.dumps(data))
    status = release.release_status(db_session, version, order)
    assert {"PROFILE_CHANGED", "TECHNICAL_REVIEW_REQUIRED"} <= codes(status)
    with pytest.raises(svc.ProductionExportBlocked, match="PROFILE_CHANGED"):
        svc.export_version(db_session, version.id, "svg", idempotency_key="cached-before-change")
    with pytest.raises(ws.WorkshopError):
        ws.transition(db_session, order, "MANUFACTURING", actor="ops")


def test_revoked_approval_blocks_idempotent_replay_and_does_not_leak_delivery_fields(
        clean_tables, db_session, monkeypatch, tmp_path):
    rules, _ = test_profile(monkeypatch, tmp_path)
    version = approved_version(db_session, rules=rules)
    order = reviewed_order(db_session, version)
    svc.export_version(db_session, version.id, "dxf", idempotency_key="cached-before-revocation")
    for state in ("MANUFACTURING", "QC", "READY"):
        ws.transition(db_session, order, state, actor="ops")
    approval = db_session.get(m.CustomerApproval, order.approval_id)
    approval.status = "INVALIDATED"
    db_session.flush()
    with pytest.raises(svc.ProductionExportBlocked, match="no active approval"):
        svc.export_version(db_session, version.id, "dxf", idempotency_key="cached-before-revocation")
    with pytest.raises(ws.WorkshopError):
        ws.transition(db_session, order, "DELIVERED", actor="ops", receiver_name="Test receiver",
                      staff_number="T-001", actual_received_date=date(2026, 12, 2))
    assert order.state == "READY" and order.receiver_name is None and order.delivered_at is None


def test_no_release_from_state_or_catalogue_flag_alone(clean_tables, db_session):
    version = approved_version(db_session)
    order = ws.create_order(db_session, version.id, material="silver-925", actor="ops")
    order.state = "MANUFACTURING"  # simulate a legacy row, not an allowed API move
    db_session.flush()
    from app.services.readiness_ladder import ladder
    assert not next(r for r in ladder(db_session, version)["rungs"] if r["state"] == "MANUFACTURING_RELEASED")["reached"]
    assert not release.release_status(db_session, version, order)["eligible"]


def test_technical_review_requires_distinct_credential_and_current_scope(clean_tables, db_session, monkeypatch, tmp_path):
    from app.api import admin
    from app.db.base import get_session
    from app.main import app

    rules, _ = test_profile(monkeypatch, tmp_path)
    version = approved_version(db_session, rules=rules)
    order = ws.create_order(db_session, version.id, material="silver-925", actor="ops")
    for state in ("DESIGN_REVIEW", "TECHNICAL_CHECK"):
        ws.transition(db_session, order, state, actor="ops")
    monkeypatch.setattr(admin, "ADMIN_API_TOKEN", "test-ops-key")
    monkeypatch.setattr(admin, "REVIEWER_API_TOKEN", "test-design-key")
    monkeypatch.setenv("TECHNICAL_REVIEWER_API_TOKEN", "test-technical-key")
    app.dependency_overrides[get_session] = lambda: db_session
    payload = {"context_sha256": release.context_hash(release.frozen_context(version)),
               "evidence_reference": "SYNTHETIC test specimen", "checks": CHECKS, "actor": "different name"}
    try:
        with TestClient(app) as client:
            url = f"/api/workshop/orders/{order.id}/technical-review"
            for key in ("test-ops-key", "test-design-key"):
                assert client.post(url, json=payload, headers={"X-Admin-Token": key}).status_code == 403
            technical = {"X-Admin-Token": "test-technical-key"}
            assert client.get("/api/workshop/orders", headers=technical).status_code == 200
            proof = client.get(f"/api/workshop/orders/{order.id}/agreement-proof", headers=technical)
            assert proof.status_code == 200
            assert proof.json()["exact_text"] == version.immutable_source_text
            assert proof.json()["manufacturing_context_sha256"] == payload["context_sha256"]
            assert client.post(f"/api/workshop/orders/{order.id}/transition",
                               json={"to_state": "APPROVED"}, headers=technical).status_code == 403
            assert client.post(url, json={**payload, "context_sha256": "0" * 64}, headers=technical).status_code == 409
            response = client.post(url, json=payload, headers=technical)
            assert response.status_code == 200, response.text
            assert response.json()["release"]["eligible"] is True
            monkeypatch.setenv("TECHNICAL_REVIEWER_API_TOKEN", "test-ops-key")
            assert client.post(url, json=payload, headers={"X-Admin-Token": "test-ops-key"}).status_code == 403
    finally:
        app.dependency_overrides.pop(get_session, None)


def test_database_refuses_in_place_material_scope_changes(clean_tables, db_session):
    from sqlalchemy import text

    version = approved_version(db_session)
    db_session.commit()
    with pytest.raises(Exception, match="manufacturing scope is immutable"):
        db_session.execute(text("UPDATE design_versions SET edit_metadata = jsonb_set("
                                "edit_metadata, '{manufacturing_context,material_spec,id}', "
                                "'\"stainless-316l-pvd\"'::jsonb) WHERE id = :id"), {"id": version.id})
        db_session.flush()
    db_session.rollback()
