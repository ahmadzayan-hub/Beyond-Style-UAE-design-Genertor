"""Persisted rule provenance and export authorization across cached calls.

All alternate limits/material labels here are synthetic test inputs. They
do not calibrate a real workshop or certify manufacturing specifications.
"""
from __future__ import annotations

import copy
import hashlib
from types import SimpleNamespace
from xml.etree import ElementTree

import pytest
from sqlalchemy import select

from app.config import DEFAULT_RULES
from app.db import models as m
from app.db.base import session_factory
from app.exporters.dxf_exporter import ProductionExportBlocked
from app.services import design_service as svc
from app.services import manufacturing_release as release


TEXT = "ميثة"


def _alternate_rules():
    return DEFAULT_RULES.model_copy(update={
        "profile_name": "test/alternate-rules",
        "profiles_version": "TEST_ONLY_1",
        "kerf_mm": DEFAULT_RULES.kerf_mm + 0.01,
        "material_thickness_mm": DEFAULT_RULES.material_thickness_mm + 0.15,
        "calibration": {
            "z_fixture": {"z_note": "synthetic only", "a_note": "not production evidence"},
            "a_operator": "test-operator",
        },
    })


def _generate(session, rules=None, material=None):
    req = svc.create_request(session, TEXT, "pendant")
    svc.confirm_request_text(session, req.id, TEXT)
    if material:
        from app.services.intake_service import upsert_brief

        upsert_brief(session, req.id, product_type="pendant", material_preference=material)
    result = svc.generate_and_persist_candidates(session, req.id, rules=rules)
    assert result["top"], "Test setup needs a candidate with passing geometry validation."
    session.flush()
    return req, result["top"][0].candidate_id


def _version(session, rules=None, material=None):
    req, key = _generate(session, rules, material=material)
    _, version = svc.select_candidate(session, req.id, key)
    session.flush()
    return version


def _approve(session, version):
    approval = svc.approve_version(
        session, version.id, version.immutable_source_text,
        version.source_text_sha256, version.geometry_hash, "test-customer",
    )
    session.flush()
    return approval


def _seed_cached_export(session, version, fmt, fidelity_status="PASS"):
    """Represent a previously emitted artifact without exercising exporters.

    These tests concern whether a persisted cache record can bypass current
    authorization. Export byte fidelity is covered by the existing suite.
    """
    key = f"cached-{version.id}-{fmt}"
    record = m.ExportRecord(
        version_id=version.id,
        kind="preview" if fmt == "png" else "production",
        format=fmt,
        content_sha256="a" * 64,
        width_mm=30.0,
        height_mm=20.0,
        units="mm",
        validation_rules_version=version.manufacturing_rules_version,
        idempotency_key=key,
        fidelity={"status": fidelity_status} if fidelity_status is not None else None,
        manifest={"fixture": "previous-export-record"},
    )
    session.add(record)
    session.flush()
    return key, record


def test_candidate_and_selected_version_keep_the_actual_rules(clean_tables, db_session):
    rules = _alternate_rules()
    req, key = _generate(db_session, rules)
    candidate = db_session.execute(select(m.DesignCandidateRow).where(
        m.DesignCandidateRow.request_id == req.id,
        m.DesignCandidateRow.candidate_key == key,
    )).scalar_one()
    candidate_run = db_session.execute(select(m.ManufacturingValidationRun).where(
        m.ManufacturingValidationRun.candidate_id == candidate.id,
    )).scalar_one()
    assert candidate_run.version_id is None
    assert candidate_run.rules_snapshot == rules.model_dump(mode="json")
    assert candidate_run.rules_version == rules.rules_version

    # Force PostgreSQL JSONB to deserialize the nested calibration mapping;
    # its key order must not change the stored rules identity.
    db_session.expire_all()
    _, version = svc.select_candidate(db_session, req.id, key)
    db_session.flush()
    version_run = db_session.execute(select(m.ManufacturingValidationRun).where(
        m.ManufacturingValidationRun.version_id == version.id,
    )).scalar_one()
    assert version_run.rules_snapshot == candidate_run.rules_snapshot
    assert version_run.rules_profile == rules.profile_name
    assert version.manufacturing_rules_version == rules.rules_version
    assert version.manufacturing_rules_version != DEFAULT_RULES.rules_version
    assert version.edit_metadata["manufacturing_context"]["rules_version"] == rules.rules_version


def test_legacy_candidate_without_rules_cannot_be_selected(clean_tables, db_session):
    req, key = _generate(db_session)
    original = db_session.execute(select(m.DesignCandidateRow).where(
        m.DesignCandidateRow.request_id == req.id,
        m.DesignCandidateRow.candidate_key == key,
    )).scalar_one()
    values = {
        column.name: copy.deepcopy(getattr(original, column.name))
        for column in m.DesignCandidateRow.__table__.columns
        if column.name not in {"id", "created_at", "updated_at"}
    }
    values["candidate_key"] = "legacy-without-rule-provenance"
    legacy = m.DesignCandidateRow(**values)
    db_session.add(legacy)
    db_session.flush()
    with pytest.raises(svc.ConflictError, match="missing or ambiguous workshop rules provenance"):
        svc.select_candidate(db_session, req.id, legacy.candidate_key)
    assert db_session.execute(select(m.Design)).scalars().all() == []


def test_regeneration_cannot_relabel_existing_candidates_with_new_rules(clean_tables, db_session):
    rules = _alternate_rules()
    req, key = _generate(db_session, rules)
    changed = rules.model_copy(update={"profiles_version": "TEST_ONLY_2"})
    with pytest.raises(svc.ConflictError, match="different workshop rules"):
        svc.generate_and_persist_candidates(db_session, req.id, rules=changed)
    _, version = svc.select_candidate(db_session, req.id, key)
    assert version.manufacturing_rules_version == rules.rules_version


@pytest.mark.parametrize("operation", ["recipe", "vector", "text"])
def test_each_edit_persists_the_rules_it_really_used(clean_tables, db_session, operation):
    parent = _version(db_session)
    rules = _alternate_rules()
    if operation == "recipe":
        edited = svc.edit_version(db_session, parent.id, {"stroke_delta_mm": 0.4},
                                  "synthetic rules test", "test-designer", rules=rules)
    elif operation == "vector":
        edited = svc.vector_edit_version(
            db_session, parent.id,
            [{"op": "translate", "params": {"dx_mm": 1.0, "dy_mm": 0.5}}],
            "synthetic rules test", "test-designer", rules=rules,
        )
    else:
        edited = svc.change_source_text(db_session, parent.id, "مريم", confirmed=True,
                                        created_by="test-designer", rules=rules)
    db_session.flush()
    run = db_session.execute(select(m.ManufacturingValidationRun).where(
        m.ManufacturingValidationRun.version_id == edited.id,
    )).scalar_one()
    assert run.rules_snapshot == rules.model_dump(mode="json")
    assert run.rules_version == edited.manufacturing_rules_version == rules.rules_version
    assert edited.edit_metadata["manufacturing_context"]["rules_version"] == rules.rules_version
    assert parent.manufacturing_rules_version == DEFAULT_RULES.rules_version


def test_customer_approval_binds_the_frozen_material_context(clean_tables, db_session):
    version = _version(db_session, _alternate_rules(), material="silver-925-gold-18k-3um")
    context = copy.deepcopy(version.edit_metadata["manufacturing_context"])
    proof = svc.agreement_proof_for_version(db_session, version)
    visible_text = " ".join(
        "".join(node.itertext()).replace("تابع الخامة: ", "").replace("الخامة: ", "")
        for node in ElementTree.fromstring(proof).iter("{http://www.w3.org/2000/svg}text")
    )
    assert context["material_spec"]["label_ar"] in visible_text
    assert f"سمك الأساس: {context['thickness_mm']} mm" in visible_text

    approval = _approve(db_session, version)
    context_sha = release.context_hash(context)
    event = db_session.execute(select(m.DesignEvent).where(
        m.DesignEvent.version_id == version.id,
        m.DesignEvent.event_type == "CUSTOMER_APPROVED",
    )).scalar_one()
    assert event.event_metadata["manufacturing_context_sha256"] == context_sha
    assert event.event_metadata["agreement_proof_sha256"] == hashlib.sha256(proof.encode("utf-8")).hexdigest()
    expected_payload = (
        f"{version.id}|{version.source_text_sha256}|{version.geometry_hash}|"
        f"{context_sha}|{approval.approved_at.isoformat()}"
    )
    assert approval.approval_hash == hashlib.sha256(expected_payload.encode()).hexdigest()


@pytest.mark.parametrize("material", ["silver-925-gold-18k-3um", "stainless-316l-pvd"])
def test_automatic_rules_follow_intake_and_refresh_only_new_versions(
    clean_tables, db_session, monkeypatch, tmp_path, material,
):
    from tests.test_manufacturing_release import test_profile as synthetic_profile

    # Before a matching profile exists, a reference-rule proof keeps the
    # requested material explicit and remains blocked for commercial use.
    original = _version(db_session, material=material)
    original_context = copy.deepcopy(original.edit_metadata["manufacturing_context"])
    original_rules_version = original.manufacturing_rules_version
    assert original_context["material_spec"]["id"] == material
    assert original_rules_version == DEFAULT_RULES.rules_version
    _approve(db_session, original)
    assert "CALIBRATION_MISSING" in {
        reason["code"] for reason in release.release_status(db_session, original)["reasons"]
    }

    # Test-only evidence makes an exact profile available during the running
    # process. The normal service/API call omits an explicit rules argument.
    rules, _ = synthetic_profile(monkeypatch, tmp_path, material=material)
    req, key = _generate(db_session, material=material)
    _, generated = svc.select_candidate(db_session, req.id, key)
    assert generated.manufacturing_rules_version == rules.rules_version
    assert generated.edit_metadata["manufacturing_context"]["material_spec"]["id"] == material

    edited_versions = [
        svc.edit_version(db_session, original.id, {"stroke_delta_mm": 0.4},
                         "apply exact test profile", "test-designer"),
        svc.vector_edit_version(
            db_session, original.id,
            [{"op": "translate", "params": {"dx_mm": 1.0, "dy_mm": 0.5}}],
            "apply exact test profile", "test-designer",
        ),
        svc.change_source_text(db_session, original.id, "مريم", confirmed=True,
                               created_by="test-designer"),
    ]
    db_session.flush()
    for version in [generated, *edited_versions]:
        run = db_session.execute(select(m.ManufacturingValidationRun).where(
            m.ManufacturingValidationRun.version_id == version.id,
        )).scalar_one()
        assert run.rules_snapshot == rules.model_dump(mode="json")
        assert version.manufacturing_rules_version == rules.rules_version
        assert version.edit_metadata["manufacturing_context"]["material_spec"]["id"] == material
        assert version.status == "UNAPPROVED"
    assert original.edit_metadata["manufacturing_context"] == original_context
    assert original.manufacturing_rules_version == original_rules_version
    assert original.status == "APPROVED_LOCKED"


def test_production_cache_never_bypasses_a_revoked_release(clean_tables, db_session, monkeypatch):
    version = _version(db_session)
    _approve(db_session, version)
    records = {fmt: _seed_cached_export(db_session, version, fmt) for fmt in ("svg", "dxf", "pdf")}
    monkeypatch.setattr(release, "require_release", lambda *_: {"context_sha256": "b" * 64})
    for fmt, (key, record) in records.items():
        content, existing = svc.export_version(db_session, version.id, fmt, idempotency_key=key)
        assert content == "" and existing.id == record.id

    def revoked(*_):
        raise ProductionExportBlocked("TEST release revoked")

    monkeypatch.setattr(release, "require_release", revoked)
    for fmt, (key, _) in records.items():
        with pytest.raises(ProductionExportBlocked, match="release revoked"):
            svc.export_version(db_session, version.id, fmt, idempotency_key=key)


@pytest.mark.parametrize("fmt", ["svg", "dxf", "pdf"])
def test_failed_production_fidelity_cannot_return_or_persist_an_artifact(
    clean_tables, db_session, monkeypatch, fmt,
):
    from app.exporters import fidelity

    version = _version(db_session)
    _approve(db_session, version)
    monkeypatch.setattr(release, "require_release", lambda *_: {"context_sha256": "b" * 64})
    monkeypatch.setattr(fidelity, "compare", lambda *_: {"status": "FAIL", "issues": ["synthetic drift"]})
    with pytest.raises(ProductionExportBlocked, match="export fidelity"):
        svc.export_version(db_session, version.id, fmt, idempotency_key=f"failed-fidelity-{fmt}")
    assert db_session.execute(select(m.ExportRecord)).scalars().all() == []
    assert db_session.execute(select(m.DesignEvent).where(
        m.DesignEvent.event_type == "PRODUCTION_EXPORT_CREATED",
    )).scalars().all() == []


@pytest.mark.parametrize("fidelity_status", [None, "FAIL"])
def test_cached_production_export_requires_recorded_fidelity_pass(
    clean_tables, db_session, monkeypatch, fidelity_status,
):
    version = _version(db_session)
    _approve(db_session, version)
    monkeypatch.setattr(release, "require_release", lambda *_: {"context_sha256": "b" * 64})
    for fmt in ("svg", "dxf", "pdf"):
        key, _ = _seed_cached_export(db_session, version, fmt, fidelity_status=fidelity_status)
        with pytest.raises(ProductionExportBlocked, match="cached export fidelity"):
            svc.export_version(db_session, version.id, fmt, idempotency_key=key)


def test_cached_export_refreshes_approval_invalidated_in_another_transaction(
    clean_tables, db_session,
):
    version = _version(db_session)
    approval = _approve(db_session, version)
    key, _ = _seed_cached_export(db_session, version, "png")
    db_session.commit()
    # Keep the old ACTIVE object in this session's identity map while a
    # separate transaction commits an authorized approval invalidation.
    assert approval.status == "ACTIVE"
    other = session_factory()()
    try:
        current = other.get(m.CustomerApproval, approval.id)
        current.status = "INVALIDATED"
        other.commit()
    finally:
        other.close()
    assert approval.status == "ACTIVE", "The test must exercise a genuinely stale identity-map entry."
    with pytest.raises(ProductionExportBlocked, match="no active approval"):
        svc.export_version(db_session, version.id, "png", idempotency_key=key)
    assert approval.status == "INVALIDATED"


@pytest.mark.parametrize("guard", ["approval", "lock", "geometry", "font_rights"])
def test_png_cache_still_requires_current_approval_integrity_and_rights(
    clean_tables, db_session, monkeypatch, guard,
):
    version = _version(db_session)
    approval = _approve(db_session, version)
    key, record = _seed_cached_export(db_session, version, "png")

    def production_gate_must_not_run(*_):
        raise AssertionError("PNG preview should not require commercial manufacturing release.")

    monkeypatch.setattr(release, "require_release", production_gate_must_not_run)
    _, existing = svc.export_version(db_session, version.id, "png", idempotency_key=key)
    assert existing.id == record.id
    original_geometry = version.geometry_wkt
    original_status = version.status
    try:
        if guard == "approval":
            approval.status = "INVALIDATED"
            db_session.flush()
        elif guard == "lock":
            version.status = "UNAPPROVED"
        elif guard == "geometry":
            version.geometry_wkt = "MULTIPOLYGON (((0 0, 1 0, 1 1, 0 0)))"
        else:
            monkeypatch.setattr(svc, "get_registry", lambda: SimpleNamespace(
                get=lambda _: SimpleNamespace(commercial_production_allowed=False),
            ))
        # Simulate corrupted in-memory state without asking the database to
        # accept an illegal mutation of an approved version.
        with db_session.no_autoflush:
            with pytest.raises(ProductionExportBlocked):
                svc.export_version(db_session, version.id, "png", idempotency_key=key)
    finally:
        version.geometry_wkt = original_geometry
        version.status = original_status
