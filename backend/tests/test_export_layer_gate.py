"""Known incomplete lettering exports must fail before release or replay.

Real shaped synthetic Arabic/Latin geometry is used. Integration tests seed
that geometry into PostgreSQL, then use the real selection/approval/export
services. The legacy replay tests deliberately emulate the pre-gate service.
"""
import io

import ezdxf
import pytest
from sqlalchemy import select

from app.config import DEFAULT_RULES, SCHEMA_VERSION
from app.db import models as m
from app.engines.generator import build_candidate
from app.engines.ring_band import ring_rules
from app.exporters.dxf_exporter import ProductionExportBlocked, export_dxf
from app.exporters.layer_gate import require_complete_export_layers
from app.schemas.jewellery_design import ImmutableSourceText, RecipeParams
from app.services import design_service as svc
from app.services.readiness_ladder import ladder

FORMATS = ("svg", "dxf", "pdf", "png")


def _build(composition, *, dual=False):
    ring = composition == "engraved_band"
    source = ImmutableSourceText.create("بشير\nNura" if dual else "بشير", confirmed=True)
    recipe = RecipeParams(
        recipe_id="review-layer-gate",
        name="Synthetic layer regression",
        font_id="amiri-regular",
        composition=composition,
        loops="none",
        dot_strategy="keep" if ring or composition.startswith("plate_") else "bridge",
        stroke_delta_mm=0.2 if composition == "baseline_bar" else 0.0,
        frame_margin_mm=3,
        ring={"size_eu": 52, "band_height_mm": 7.5, "border": "none"} if ring else None,
    )
    candidate = build_candidate(
        "synthetic-layer-test", source, recipe,
        ring_rules(DEFAULT_RULES) if ring else DEFAULT_RULES,
    )
    return candidate, source


@pytest.fixture(scope="module")
def plate():
    return _build("plate_rect")


@pytest.fixture(scope="module")
def dual_ring():
    return _build("engraved_band", dual=True)


@pytest.mark.parametrize("composition", ("plate_rect", "plate_oval"))
@pytest.mark.parametrize("fmt", FORMATS)
def test_relief_plate_downloads_are_blocked(plate, composition, fmt):
    candidate, _ = plate
    candidate = candidate.model_copy(update={
        "recipe": candidate.recipe.model_copy(update={"composition": composition})
    })
    with pytest.raises(ProductionExportBlocked, match="RELIEF_TEXT") as exc:
        require_complete_export_layers(candidate, fmt)
    assert fmt.upper() in str(exc.value)
    assert "manufacturing operation must be defined" in str(exc.value)


@pytest.mark.parametrize("fmt", ("svg", "pdf", "png"))
def test_ring_incomplete_formats_name_both_missing_layers(dual_ring, fmt):
    candidate, _ = dual_ring
    with pytest.raises(ProductionExportBlocked, match="ENGRAVE_INNER") as exc:
        require_complete_export_layers(candidate, fmt)
    assert "Use DXF" in str(exc.value)


def test_allowed_ring_dxf_really_preserves_both_lettering_layers(dual_ring):
    candidate, source = dual_ring
    assert candidate.validation.production_export_allowed
    require_complete_export_layers(candidate, "dxf")
    doc = ezdxf.read(io.StringIO(export_dxf(candidate, source)))
    entities = list(doc.modelspace())
    for layer in ("CUT", "ENGRAVE", "ENGRAVE_INNER"):
        assert any(e.dxf.layer == layer for e in entities), layer


@pytest.mark.parametrize("composition", ("bare", "baseline_bar", "underline_bar", "frame_circle", "frame_rect"))
@pytest.mark.parametrize("fmt", FORMATS)
def test_union_silhouettes_remain_supported(plate, composition, fmt):
    # Nonempty text_geometry_wkt by itself does not imply a separate
    # production layer: these compositions already union letters into CUT.
    candidate, _ = plate
    candidate = candidate.model_copy(update={
        "recipe": candidate.recipe.model_copy(update={"composition": composition})
    })
    require_complete_export_layers(candidate, fmt)


def test_inner_only_ring_cannot_escape_through_dxf(dual_ring):
    candidate, _ = dual_ring
    candidate = candidate.model_copy(update={"text_geometry_wkt": ""})
    with pytest.raises(ProductionExportBlocked, match="outer lettering geometry is missing"):
        require_complete_export_layers(candidate, "dxf")


def test_engraved_band_without_ring_spec_has_no_complete_dxf(dual_ring):
    candidate, _ = dual_ring
    candidate = candidate.model_copy(update={
        "recipe": candidate.recipe.model_copy(update={"ring": None})
    })
    with pytest.raises(ProductionExportBlocked, match="manufacturing specification is missing"):
        require_complete_export_layers(candidate, "dxf")


def _approved_version(session, composition, *, dual=False):
    candidate, source = _build(composition, dual=dual)
    assert candidate.identity_proof.verified
    assert candidate.validation.production_export_allowed, candidate.validation.violations
    request = svc.create_request(
        session, source.normalized_text,
        "ring" if composition == "engraved_band" else "pendant",
    )
    svc.confirm_request_text(session, request.id, source.normalized_text)
    row = m.DesignCandidateRow(
        request_id=request.id,
        candidate_key=candidate.candidate_id,
        schema_version=SCHEMA_VERSION,
        recipe=candidate.recipe.model_dump(),
        features=candidate.features.model_dump() if candidate.features else None,
        validation=candidate.validation.model_dump(),
        identity_verified=True,
        validation_passed=True,
        score=candidate.score,
        ranking_config_version="0.1.0",
        geometry_wkt=candidate.geometry_wkt,
        text_geometry_wkt=candidate.text_geometry_wkt,
        inner_text_geometry_wkt=candidate.inner_text_geometry_wkt,
        source_text_sha256=source.sha256,
    )
    session.add(row)
    session.flush()
    _, version = svc.select_candidate(session, request.id, candidate.candidate_id)
    svc.approve_version(
        session, version.id, source.normalized_text,
        version.source_text_sha256, version.geometry_hash, "synthetic-reviewer",
    )
    session.flush()
    return version


@pytest.mark.parametrize("composition", ("plate_rect", "plate_oval", "engraved_band"))
def test_service_blocks_incomplete_formats_without_export_records(clean_tables, db_session, composition):
    version = _approved_version(db_session, composition)
    formats = ("svg", "pdf", "png") if composition == "engraved_band" else FORMATS
    for fmt in formats:
        with pytest.raises(ProductionExportBlocked, match="omits"):
            svc.export_version(db_session, version.id, fmt)
    assert not db_session.execute(select(m.ExportRecord)).scalars().all()
    assert not db_session.execute(
        select(m.DesignEvent).where(m.DesignEvent.event_type == "PRODUCTION_EXPORT_CREATED")
    ).scalars().all()


@pytest.mark.parametrize("composition,fmt", (
    ("plate_rect", "svg"), ("plate_oval", "dxf"),
    ("engraved_band", "svg"), ("engraved_band", "png"),
))
def test_service_blocks_legacy_incomplete_replay(clean_tables, db_session, monkeypatch, composition, fmt):
    version = _approved_version(db_session, composition)
    # Produce a real historical CUT-only record as the old service did.
    with monkeypatch.context() as legacy:
        legacy.setattr(svc, "require_complete_export_layers", lambda candidate, format: None)
        old_content, old_record = svc.export_version(
            db_session, version.id, fmt, idempotency_key="legacy-incomplete",
        )
    assert old_content and old_record.fidelity["status"] == "PASS"
    with pytest.raises(ProductionExportBlocked, match="omits"):
        svc.export_version(db_session, version.id, fmt, idempotency_key="legacy-incomplete")
    assert len(db_session.execute(select(m.ExportRecord)).scalars().all()) == 1


def test_service_ring_dxf_preserves_both_faces_and_replays(clean_tables, db_session):
    version = _approved_version(db_session, "engraved_band", dual=True)
    content, record = svc.export_version(db_session, version.id, "dxf", idempotency_key="dual-ring")
    doc = ezdxf.read(io.StringIO(content))
    layers = {e.dxf.layer for e in doc.modelspace()}
    assert {"CUT", "ENGRAVE", "ENGRAVE_INNER"} <= layers
    replay, replay_record = svc.export_version(db_session, version.id, "dxf", idempotency_key="dual-ring")
    assert replay == "" and replay_record.id == record.id


@pytest.mark.parametrize("fmt", FORMATS)
def test_service_silhouette_exports_and_idempotency_still_work(clean_tables, db_session, fmt):
    version = _approved_version(db_session, "baseline_bar")
    content, record = svc.export_version(db_session, version.id, fmt, idempotency_key="complete-silhouette")
    assert content
    replay, replay_record = svc.export_version(db_session, version.id, fmt, idempotency_key="complete-silhouette")
    assert replay == "" and replay_record.id == record.id


def test_service_replay_cannot_bypass_invalidated_approval(clean_tables, db_session):
    version = _approved_version(db_session, "baseline_bar")
    svc.export_version(db_session, version.id, "dxf", idempotency_key="was-approved")
    approval = db_session.execute(
        select(m.CustomerApproval).where(m.CustomerApproval.design_version_id == version.id)
    ).scalar_one()
    approval.status = "INVALIDATED"
    db_session.flush()
    with pytest.raises(ProductionExportBlocked, match="no active approval"):
        svc.export_version(db_session, version.id, "dxf", idempotency_key="was-approved")


@pytest.mark.parametrize("composition", ("plate_rect", "plate_oval", "engraved_band"))
def test_service_legacy_cut_only_pass_cannot_establish_workshop_readiness(
    clean_tables, db_session, monkeypatch, composition,
):
    version = _approved_version(db_session, composition)
    records = []
    with monkeypatch.context() as legacy:
        legacy.setattr(svc, "require_complete_export_layers", lambda candidate, format: None)
        for fmt in ("svg", "dxf"):
            _, record = svc.export_version(db_session, version.id, fmt)
            assert record.fidelity["status"] == "PASS"
            records.append((record.id, dict(record.fidelity)))

    result = ladder(db_session, version)
    workshop = next(r for r in result["rungs"] if r["state"] == "WORKSHOP_READY")
    assert not workshop["reached"]
    assert workshop["exports"]["svg"] == "BLOCKED_INCOMPLETE_DESIGN"
    assert "lettering layers" in workshop["reason_en"]
    assert "طبقات الكتابة" in workshop["reason_ar"]
    assert workshop["exports"]["dxf"] == (
        "PASS" if composition == "engraved_band" else "BLOCKED_INCOMPLETE_DESIGN"
    )
    # Re-evaluating readiness never rewrites the old evidence.
    for record_id, historical_fidelity in records:
        assert db_session.get(m.ExportRecord, record_id).fidelity == historical_fidelity


def test_service_ring_dxf_alone_does_not_relax_workshop_requirements(clean_tables, db_session):
    version = _approved_version(db_session, "engraved_band", dual=True)
    svc.export_version(db_session, version.id, "dxf")
    result = ladder(db_session, version)
    workshop = next(r for r in result["rungs"] if r["state"] == "WORKSHOP_READY")
    assert not workshop["reached"]
    assert workshop["exports"] == {"dxf": "PASS"}
    assert "SVG and DXF" in workshop["reason_en"]


def test_service_complete_silhouette_still_reaches_workshop_ready(clean_tables, db_session):
    version = _approved_version(db_session, "baseline_bar")
    for fmt in ("svg", "dxf"):
        svc.export_version(db_session, version.id, fmt)
    result = ladder(db_session, version)
    workshop = next(r for r in result["rungs"] if r["state"] == "WORKSHOP_READY")
    assert workshop["reached"]
    assert workshop["exports"] == {"svg": "PASS", "dxf": "PASS"}
    assert workshop["export_layer_blocks"] == {}
