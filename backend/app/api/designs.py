"""API for the persistent P0 Golden Path.

Flow: create request → confirm exact text → generate candidates →
select (Design + version 1) → designer edit (new versions) → customer
approval (immutable lock) → authorized production export. Backed by
PostgreSQL via app.services.design_service.
"""
from __future__ import annotations

import hashlib
import uuid

from fastapi.responses import JSONResponse
from fastapi import APIRouter, Depends, Header, HTTPException, Request, Response
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..db import models as m
from ..db.base import get_session
from ..engines.generator import diversity_score
from ..engines.vector_edit import VectorEditRejected
from ..exporters.dxf_exporter import ProductionExportBlocked
from ..exporters.svg_exporter import export_proof_svg, export_svg
from ..fonts.registry import get_registry
from ..schemas.jewellery_design import (
    DesignCandidate,
    ImmutableSourceText,
    RecipeParams,
    TextIdentityProof,
    ValidationReport,
)
from ..security.ratelimit import get_limiter
from ..security.sessions import GENERATE_LIMITER, issue_token
from ..services import design_service as svc
from .auth import require_owned_request, require_owned_version

router = APIRouter(prefix="/api/designs", tags=["designs"])
versions_router = APIRouter(prefix="/api/versions", tags=["versions"])
approval_router = APIRouter(prefix="/api/approval-links", tags=["approval-links"])
APPROVAL_LINK_LIMITER = get_limiter("approval_link", 20, 60.0)
fonts_router = APIRouter(prefix="/api/fonts", tags=["fonts"])


def _uuid(value: str) -> uuid.UUID:
    try:
        return uuid.UUID(value)
    except ValueError:
        raise HTTPException(404, "Not found.")


class CreateDesignRequest(BaseModel):
    text: str = Field(min_length=1, max_length=120)
    product_type: str = "pendant"


class ConfirmTextRequest(BaseModel):
    confirmed_text: str


class SelectRequest(BaseModel):
    candidate_id: str


class EditRequest(BaseModel):
    recipe_overrides: dict = Field(default_factory=dict)
    note: str | None = None
    created_by: str = "designer"


class ChangeTextRequest(BaseModel):
    new_text: str = Field(min_length=1, max_length=120)
    confirmed: bool = False
    created_by: str = "designer"


class ApproveRequest(BaseModel):
    confirmed_text: str
    source_text_sha256: str
    geometry_hash: str
    approved_by: str = "customer"
    approval_method: str = "api"


@router.post("", status_code=201)
def create_design(req: CreateDesignRequest, session: Session = Depends(get_session)):
    from ..engines.text_integrity import TextIntegrityError, inspect

    token, token_hash = issue_token()
    try:
        row = svc.create_request(session, req.text, req.product_type, session_token_hash=token_hash)
    except TextIntegrityError as exc:
        raise HTTPException(422, {"code": "TEXT_INTEGRITY_FAILED", "integrity": exc.report.as_dict()})
    return {
        "design_id": str(row.id),
        "session_token": token,
        "state": row.status,
        "normalized_text": row.source_text_normalized,
        "source_text_sha256": row.source_text_sha256,
        "requires_confirmation": True,
        # Verify-Spelling step: per-character listing + plain-language notes.
        "integrity": inspect(req.text).as_dict(),
    }


@router.post("/integrity/inspect")
def inspect_text(req: CreateDesignRequest):
    """Stateless pre-check for the Verify Spelling step: lists every
    character and any hidden/control characters, never modifies the text."""
    from ..engines.text_integrity import inspect

    return inspect(req.text).as_dict()


@router.post("/{design_id}/confirm")
def confirm_text(design_id: str, req: ConfirmTextRequest, request: Request, session: Session = Depends(get_session)):
    owned = require_owned_request(session, design_id, request)
    try:
        row = svc.confirm_request_text(session, owned.id, req.confirmed_text)
    except svc.ConflictError as exc:
        raise HTTPException(409, str(exc))
    except svc.ApprovalRejected as exc:
        raise HTTPException(422, str(exc))
    return {"design_id": design_id, "state": row.status, "confirmed": True}


@router.post("/{design_id}/candidates")
def generate(design_id: str, request: Request, session: Session = Depends(get_session)):
    owned = require_owned_request(session, design_id, request)
    if not GENERATE_LIMITER.allow(owned.session_token_hash or design_id):
        raise HTTPException(429, "Too many generation requests. Please wait a moment.")
    try:
        result = svc.generate_and_persist_candidates(session, owned.id)
    except svc.ConflictError as exc:
        raise HTTPException(409, str(exc))
    all_c, top = result["all"], result["top"]
    return {
        "design_id": design_id,
        "internal_candidate_count": len(all_c),
        "valid_candidate_count": sum(1 for c in all_c if c.validation and c.validation.passed),
        "diversity_min_pairwise": diversity_score(top),
        "ranking_config_version": top[0].ranking_config_version if top else None,
        "top": [
            {
                "candidate_id": c.candidate_id,
                "rank": c.diversity_rank,
                "recipe_id": c.recipe.recipe_id,
                "name": c.recipe.name,
                "font_id": c.recipe.font_id,
                "composition": c.recipe.composition,
                "score": c.score,
                "score_breakdown": c.score_breakdown,
                "width_mm": c.features.width_mm if c.features else None,
                "height_mm": c.features.height_mm if c.features else None,
                "source_text_sha256": c.source_text_sha256,
            }
            for c in top
        ],
    }


@router.get("/{design_id}")
def get_design(design_id: str, request: Request, session: Session = Depends(get_session)):
    row = require_owned_request(session, design_id, request)
    return {
        "design_id": design_id,
        "schema_version": row.schema_version,
        "state": row.status,
        "product_type": row.product_type,
        "source_text": {
            "normalized_text": row.source_text_normalized,
            "sha256": row.source_text_sha256,
            "confirmed": row.confirmed,
        },
        "ranking_config_version": row.ranking_config_version,
    }


@router.get("/{design_id}/candidates")
def list_candidates(
    design_id: str,
    request: Request,
    include_invalid: bool = False,
    session: Session = Depends(get_session),
):
    require_owned_request(session, design_id, request)
    rows = session.execute(
        select(m.DesignCandidateRow).where(m.DesignCandidateRow.request_id == _uuid(design_id))
    ).scalars().all()
    return [
        {
            "candidate_id": r.candidate_key,
            "validation_passed": r.validation_passed,
            "diversity_rank": r.diversity_rank,
            "score": r.score,
            # enough to rebuild the proof grid when a customer resumes a design
            "name": (r.recipe or {}).get("name"),
            "composition": (r.recipe or {}).get("composition"),
            "font_id": (r.recipe or {}).get("font_id"),
            "width_mm": (r.features or {}).get("width_mm"),
            "height_mm": (r.features or {}).get("height_mm"),
        }
        for r in rows
        if include_invalid or r.validation_passed
    ]


@router.get("/{design_id}/candidates/{candidate_id}/validation")
def get_validation(design_id: str, candidate_id: str, request: Request, session: Session = Depends(get_session)):
    require_owned_request(session, design_id, request)
    row = _candidate_row(session, design_id, candidate_id)
    return row.validation


@router.get("/{design_id}/candidates/{candidate_id}/svg")
def get_candidate_svg(design_id: str, candidate_id: str, request: Request,
                      material: str | None = None, scene: str | None = None,
                      session: Session = Depends(get_session)):
    """Preview SVG for a generated candidate (pre-selection, not production).
    `?material=` returns the deterministic metal render of the same geometry."""
    req = require_owned_request(session, design_id, request)
    row = _candidate_row(session, design_id, candidate_id)
    candidate, source = _row_to_candidate(row, req)
    return Response(content=_render_proof(candidate, source, material, scene), media_type="image/svg+xml")


def _render_proof(candidate, source, material: str | None, scene: str | None = None) -> str:
    if not material:
        return export_proof_svg(candidate, source)
    from ..exporters.svg_exporter import DEFAULT_SCENE, MATERIAL_RENDER, SCENE_GROUNDS, export_material_proof_svg

    if material not in MATERIAL_RENDER:
        raise HTTPException(422, f"Unknown material. Choose one of: {', '.join(MATERIAL_RENDER)}")
    scene = scene or DEFAULT_SCENE
    if scene not in SCENE_GROUNDS:
        raise HTTPException(422, f"Unknown scene. Choose one of: {', '.join(SCENE_GROUNDS)}")
    return export_material_proof_svg(candidate, source, material, scene)


@router.post("/{design_id}/select", status_code=201)
def select_candidate(design_id: str, req: SelectRequest, request: Request, session: Session = Depends(get_session)):
    owned = require_owned_request(session, design_id, request)
    try:
        design, version = svc.select_candidate(session, owned.id, req.candidate_id)
    except KeyError as exc:
        raise HTTPException(404, str(exc))
    except svc.ConflictError as exc:
        raise HTTPException(409, str(exc))
    return {
        "design_uuid": str(design.id),
        "version_id": str(version.id),
        "version_number": version.version_number,
        "status": version.status,
        "source_text_sha256": version.source_text_sha256,
        "geometry_hash": version.geometry_hash,
    }


@router.get("/{design_id}/events")
def list_events(design_id: str, request: Request, session: Session = Depends(get_session)):
    rid = require_owned_request(session, design_id, request).id
    design_ids = list(
        session.execute(select(m.Design.id).where(m.Design.request_id == rid)).scalars()
    )
    rows = session.execute(
        select(m.DesignEvent)
        .where(
            (m.DesignEvent.request_id == rid)
            | (m.DesignEvent.design_id == rid)
            | (m.DesignEvent.design_id.in_(design_ids))
        )
        .order_by(m.DesignEvent.created_at)
    ).scalars().all()
    return [
        {
            "event_id": str(r.id),
            "event_type": r.event_type,
            "version_id": str(r.version_id) if r.version_id else None,
            "actor": r.actor,
            "actor_type": r.actor_type,
            "created_at": r.created_at.isoformat(),
            "metadata": r.event_metadata,
        }
        for r in rows
    ]


# ------------------------------------------------------------- versions


@versions_router.get("/{version_id}")
def get_version(version_id: str, request: Request, session: Session = Depends(get_session)):
    v = require_owned_version(session, version_id, request)
    return {
        "version_id": str(v.id),
        "design_uuid": str(v.design_id),
        "version_number": v.version_number,
        "parent_version_id": str(v.parent_version_id) if v.parent_version_id else None,
        "status": v.status,
        "immutable_source_text": v.immutable_source_text,
        "source_text_sha256": v.source_text_sha256,
        "geometry_hash": v.geometry_hash,
        "schema_version": v.schema_version,
        "arabic_engine_version": v.arabic_engine_version,
        "font_id": v.font_id,
        "font_version": v.font_version,
        "recipe_id": v.recipe_id,
        "recipe_version": v.recipe_version,
        "recipe": v.recipe,
        "manufacturing_rules_version": v.manufacturing_rules_version,
        "validation_passed": v.validation_passed,
        "identity_verified": v.identity_verified,
        "created_by": v.created_by,
        "created_at": v.created_at.isoformat(),
        "edit_metadata": v.edit_metadata,
    }


@versions_router.post("/{version_id}/edit", status_code=201)
def edit_version(version_id: str, req: EditRequest, request: Request, session: Session = Depends(get_session)):
    owned = require_owned_version(session, version_id, request)
    try:
        version = svc.edit_version(
            session, owned.id, req.recipe_overrides, req.note, req.created_by
        )
    except KeyError:
        raise HTTPException(404, "Version not found.")
    except svc.ApprovalRejected as exc:
        raise HTTPException(422, str(exc))
    return {
        "version_id": str(version.id),
        "version_number": version.version_number,
        "status": version.status,
        "validation_passed": version.validation_passed,
        "geometry_hash": version.geometry_hash,
        "source_text_sha256": version.source_text_sha256,
    }


@versions_router.post("/{version_id}/change-text", status_code=201)
def change_text(version_id: str, req: ChangeTextRequest, request: Request, session: Session = Depends(get_session)):
    owned = require_owned_version(session, version_id, request)
    try:
        version = svc.change_source_text(
            session, owned.id, req.new_text, req.confirmed, req.created_by
        )
    except KeyError:
        raise HTTPException(404, "Version not found.")
    except svc.ApprovalRejected as exc:
        raise HTTPException(422, str(exc))
    return {
        "version_id": str(version.id),
        "version_number": version.version_number,
        "status": version.status,
        "source_text_sha256": version.source_text_sha256,
        "approvals_invalidated": True,
    }


@versions_router.post("/{version_id}/approve", status_code=201)
def approve(version_id: str, req: ApproveRequest, request: Request, session: Session = Depends(get_session)):
    owned = require_owned_version(session, version_id, request)
    try:
        approval = svc.approve_version(
            session,
            owned.id,
            confirmed_text=req.confirmed_text,
            source_text_sha256=req.source_text_sha256,
            geometry_hash=req.geometry_hash,
            approved_by=req.approved_by,
            approval_method=req.approval_method,
        )
    except KeyError:
        raise HTTPException(404, "Version not found.")
    except svc.ConflictError as exc:
        raise HTTPException(409, str(exc))
    except svc.ApprovalRejected as exc:
        raise HTTPException(422, str(exc))
    return {
        "approval_id": str(approval.id),
        "approval_hash": approval.approval_hash,
        "approved_at": approval.approved_at.isoformat(),
        "status": approval.status,
        "version_status": "APPROVED_LOCKED",
        "confirmation_statement": approval.confirmation_statement,
    }


@versions_router.get("/{version_id}/export/{fmt}")
def export(
    version_id: str,
    fmt: str,
    request: Request,
    session: Session = Depends(get_session),
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
):
    owned = require_owned_version(session, version_id, request)
    try:
        content, record = svc.export_version(
            session, owned.id, fmt, idempotency_key=idempotency_key
        )
    except KeyError:
        raise HTTPException(404, "Version not found.")
    except ValueError as exc:
        raise HTTPException(422, str(exc))
    except svc.ConflictError as exc:
        raise HTTPException(409, str(exc))
    except ProductionExportBlocked as exc:
        raise HTTPException(423, str(exc))
    if not content:
        return {
            "idempotent_replay": True,
            "export_id": str(record.id),
            "content_sha256": record.content_sha256,
        }
    media = {"svg": "image/svg+xml", "dxf": "application/dxf", "pdf": "application/pdf", "png": "image/png"}[fmt]
    return Response(
        content=content,
        media_type=media,
        headers={
            "X-Export-Id": str(record.id),
            "X-Content-Sha256": record.content_sha256,
            "X-Export-Fidelity": (record.fidelity or {}).get("status", "UNKNOWN"),
        },
    )


@versions_router.get("/{version_id}/exports")
def list_exports(version_id: str, request: Request, session: Session = Depends(get_session)):
    """Export records with their fidelity verdicts and manifests."""
    owned = require_owned_version(session, version_id, request)
    rows = session.execute(select(m.ExportRecord).where(m.ExportRecord.version_id == owned.id)).scalars().all()
    return {"exports": [{
        "export_id": str(e.id), "format": e.format, "content_sha256": e.content_sha256,
        "width_mm": e.width_mm, "height_mm": e.height_mm, "units": e.units,
        "fidelity": e.fidelity, "manifest": e.manifest, "created_at": e.created_at.isoformat(),
    } for e in rows]}


@versions_router.get("/{version_id}/jewelry-qa")
def jewelry_qa(version_id: str, request: Request, material: str | None = None,
               thickness_mm: float | None = None, target_weight_g: float | None = None,
               session: Session = Depends(get_session)):
    """JEWELRY QA: PASS / FAIL with plain-language explanations, attachment
    facts and the geometry-based weight report."""
    from ..services.jewelry_qa import jewelry_qa_report

    owned = require_owned_version(session, version_id, request)
    try:
        return jewelry_qa_report(owned, material_id=material, thickness_mm=thickness_mm, target_weight_g=target_weight_g)
    except KeyError as exc:
        raise HTTPException(422, str(exc))


@versions_router.get("/{version_id}/readiness")
def readiness(version_id: str, request: Request, session: Session = Depends(get_session)):
    """Readiness ladder derived from recorded facts (text, QA, approval,
    export fidelity, workshop order)."""
    from ..services.readiness_ladder import ladder

    owned = require_owned_version(session, version_id, request)
    return ladder(session, owned)


@versions_router.get("/{version_id}/svg")
def version_preview_svg(version_id: str, request: Request, material: str | None = None,
                        scene: str | None = None, session: Session = Depends(get_session)):
    """Owner-scoped PREVIEW render of a version (any status) — used for
    proof display and repair before/after. Not a production export: no
    export record, and the production DXF path stays lock-gated.
    `?material=` returns the deterministic metal render of the same geometry."""
    v = require_owned_version(session, version_id, request)
    candidate, source = svc._version_to_candidate(v)
    return Response(content=_render_proof(candidate, source, material, scene), media_type="image/svg+xml")


@versions_router.get("/{version_id}/integrity")
def version_integrity(version_id: str, request: Request, session: Session = Depends(get_session)):
    """TEXT INTEGRITY: PASS / FAIL for this version — the contract text,
    its hash, glyph coverage (identity proof) and outline survival."""
    from ..engines.text_integrity import certify

    v = require_owned_version(session, version_id, request)
    candidate, source = svc._version_to_candidate(v)
    proof = candidate.identity_proof
    return certify(source.normalized_text, source.sha256, proof,
                   candidate.outline_issues if hasattr(candidate, "outline_issues") else None,
                   carried_text=v.immutable_source_text)


@versions_router.get("/{version_id}/mesh3d")
def version_mesh3d(version_id: str, request: Request, session: Session = Depends(get_session)):
    """Owner-scoped 3D visualization payload: canonical 2D polygons + real
    thickness/dimensions/bend radius + deterministic weight estimates. The
    browser extrudes it with Three.js; the 2D design graph stays canonical
    and nothing from the 3D view flows back into geometry."""
    from ..services.mesh3d import mesh3d_payload

    v = require_owned_version(session, version_id, request)
    design = session.get(m.Design, v.design_id)
    req = session.get(m.DesignRequest, design.request_id) if design else None
    return mesh3d_payload(v, req.product_type if req else "pendant")


@versions_router.get("/{version_id}/agreement-proof")
def version_agreement_proof(version_id: str, request: Request, session: Session = Depends(get_session)):
    """Owner-scoped dimensioned approval artifact: the design with its real
    millimetre dimensions and spec block drawn on. What the customer sees at
    the approval step; its sha256 is recorded on approval. Display artifact —
    not a production export."""
    v = require_owned_version(session, version_id, request)
    content = svc.agreement_proof_for_version(session, v)
    return Response(
        content=content,
        media_type="image/svg+xml",
        headers={"X-Content-Sha256": hashlib.sha256(content.encode("utf-8")).hexdigest()},
    )


class RepairRequest(BaseModel):
    created_by: str = "customer"
    repair_id: str | None = None   # None → legacy default (thicken_strokes)


class ApprovalLinkRequest(BaseModel):
    ttl_hours: int = Field(default=72, ge=1, le=336)
    created_by: str = Field(default="designer", max_length=80)


class LinkApproveRequest(BaseModel):
    confirmed_text: str = Field(min_length=1, max_length=400)
    approver_name: str = Field(default="customer", max_length=120)
    accept_statement: bool = False


class VectorEditRequest(BaseModel):
    ops: list[dict] = Field(min_length=1, max_length=50)
    note: str | None = Field(default=None, max_length=300)
    created_by: str = Field(default="designer", max_length=80)


@versions_router.get("/{version_id}/repair-options")
def repair_options(version_id: str, request: Request, session: Session = Depends(get_session)):
    """Deterministic, validated repair proposals only. Every option was
    dry-run on this version: it is offered only when it reduces the number
    of manufacturing errors (or, for the thicken option, keeps it valid).
    Empty list = nothing to offer."""
    v = require_owned_version(session, version_id, request)
    return {"version_id": str(v.id), "options": svc.repair_options_for_version(v, svc.rules_for_new_version(session, v))}


@versions_router.post("/{version_id}/repair", status_code=201)
def apply_repair(
    version_id: str, req: RepairRequest, request: Request, session: Session = Depends(get_session)
):
    """Apply one validated repair as a NEW version (before/after = parent SVG
    vs new SVG). Historical/approved versions are never mutated."""
    v = require_owned_version(session, version_id, request)
    options = svc.repair_options_for_version(v, svc.rules_for_new_version(session, v))
    wanted = req.repair_id or "thicken_strokes"
    chosen = next((o for o in options if o["repair_id"] == wanted), None)
    if chosen is None:
        raise HTTPException(422, f"Repair '{wanted}' is not available for this version.")
    try:
        if chosen["kind"] == "vector":
            version = svc.vector_edit_version(
                session, v.id, chosen["ops"], note=f"auto-repair: {chosen['repair_id']}", created_by=req.created_by
            )
        else:
            version = svc.edit_version(
                session, v.id, chosen["overrides"], note=f"auto-repair: {chosen['repair_id']}", created_by=req.created_by
            )
    except (svc.ApprovalRejected, VectorEditRejected) as exc:
        raise HTTPException(422, str(exc))
    return {
        "version_id": str(version.id),
        "parent_version_id": str(v.id),
        "repair_id": chosen["repair_id"],
        "version_number": version.version_number,
        "status": version.status,
        "validation_passed": version.validation_passed,
        "geometry_hash": version.geometry_hash,
        "source_text_sha256": version.source_text_sha256,
        "before_svg_url": f"/api/versions/{v.id}/svg",
        "after_svg_url": f"/api/versions/{version.id}/svg",
    }


@versions_router.post("/{version_id}/approval-link", status_code=201)
def create_approval_link(version_id: str, req: ApprovalLinkRequest, request: Request, session: Session = Depends(get_session)):
    """Issue a single-use, expiring secure approval link for this exact
    version (owner session required). The token is returned ONCE; only its
    hash is stored. Approval through it is recorded as SECURE_LINK."""
    owned = require_owned_version(session, version_id, request)
    try:
        token, link = svc.create_approval_link(session, owned.id, req.created_by, req.ttl_hours)
    except svc.ConflictError as exc:
        raise HTTPException(409, str(exc))
    except svc.ApprovalRejected as exc:
        raise HTTPException(422, str(exc))
    return {
        "link_id": str(link.id),
        "token": token,
        "path": f"/approve/{token}",
        "expires_at": link.expires_at.isoformat(),
        "version_id": str(owned.id),
        "version_number": owned.version_number,
        "geometry_hash": link.geometry_hash,
        "single_use": True,
    }


@approval_router.get("/{token}")
def approval_link_view(token: str, request: Request, session: Session = Depends(get_session)):
    """Public (no session): what the customer approves — exact text, version
    facts and the dimensioned agreement proof SVG. Invalid links report why."""
    if not APPROVAL_LINK_LIMITER.allow(request.client.host if request.client else "anon"):
        raise HTTPException(429, "Too many requests. Please wait a moment.")
    try:
        link, version = svc.resolve_approval_link(session, token)
    except svc.LinkInvalid as exc:
        return JSONResponse(status_code=410 if exc.code in ("EXPIRED", "USED", "REVOKED", "STALE") else 404,
                            content={"detail": str(exc), "error_code": f"APPROVAL_LINK_{exc.code}"})
    design = session.get(m.Design, version.design_id)
    req_row = session.get(m.DesignRequest, design.request_id) if design else None
    return {
        "state": "OPEN",
        "version_number": version.version_number,
        "immutable_source_text": version.immutable_source_text,
        "source_text_sha256": version.source_text_sha256,
        "geometry_hash": version.geometry_hash,
        "product_type": req_row.product_type if req_row else None,
        "expires_at": link.expires_at.isoformat(),
        "statement_ar": svc.CONFIRMATION_STATEMENT_AR,
        "statement_en": svc.CONFIRMATION_STATEMENT_EN,
        "agreement_proof_svg": svc.agreement_proof_for_version(session, version),
    }


@approval_router.post("/{token}/approve", status_code=201)
def approval_link_approve(token: str, req: LinkApproveRequest, request: Request, session: Session = Depends(get_session)):
    """Customer approval through the link: exact text must be retyped/
    confirmed byte-equal, statement accepted; creates the immutable lock with
    approval_method SECURE_LINK and consumes the link."""
    if not APPROVAL_LINK_LIMITER.allow(request.client.host if request.client else "anon"):
        raise HTTPException(429, "Too many requests. Please wait a moment.")
    if not req.accept_statement:
        raise HTTPException(422, "The approval statement must be accepted.")
    try:
        approval = svc.approve_via_link(session, token, req.confirmed_text, req.approver_name)
    except svc.LinkInvalid as exc:
        raise HTTPException(410 if exc.code in ("EXPIRED", "USED", "REVOKED", "STALE") else 404, str(exc))
    except svc.ConflictError as exc:
        raise HTTPException(409, str(exc))
    except svc.ApprovalRejected as exc:
        raise HTTPException(422, str(exc))
    return {
        "approval_id": str(approval.id),
        "approval_hash": approval.approval_hash,
        "approved_at": approval.approved_at.isoformat(),
        "approval_method": approval.approval_method,
        "version_status": "APPROVED_LOCKED",
        "confirmation_statement": approval.confirmation_statement,
    }


@versions_router.get("/{version_id}/vector-ops")
def vector_ops_catalogue(version_id: str, request: Request, session: Session = Depends(get_session)):
    """Pro-mode tool catalogue for one version: what the vector editor can
    do (with mm parameter contracts), what it refuses and why (no fake
    tools), the design bounds/rings to anchor ops, the lineage's cumulative
    ops, and validator-proposed fixes expressed as ready-to-apply ops."""
    v = require_owned_version(session, version_id, request)
    return svc.vector_tool_catalogue(v, svc.rules_for_new_version(session, v))


@versions_router.post("/{version_id}/vector-edit", status_code=201)
def vector_edit(version_id: str, req: VectorEditRequest, request: Request, session: Session = Depends(get_session)):
    """Manual vector edit → NEW version (transforms, bridges, rings, union/
    cut shapes). Source text is untouched by construction; letters are
    protected; a rejected op returns 422 with the reason and no version."""
    v = require_owned_version(session, version_id, request)
    try:
        version = svc.vector_edit_version(session, v.id, req.ops, req.note, req.created_by)
    except KeyError:
        raise HTTPException(404, "Version not found.")
    except VectorEditRejected as exc:
        raise HTTPException(422, str(exc))
    except svc.ApprovalRejected as exc:
        raise HTTPException(422, str(exc))
    meta = version.edit_metadata or {}
    return {
        "version_id": str(version.id),
        "parent_version_id": str(v.id),
        "version_number": version.version_number,
        "status": version.status,
        "validation_passed": version.validation_passed,
        "geometry_hash": version.geometry_hash,
        "source_text_sha256": version.source_text_sha256,
        "applied_ops": meta.get("applied_ops", []),
        "total_ops": len(meta.get("vector_ops", [])),
        "op_log": meta.get("vector_op_log", []),
        "violations": [x for x in (version.validation or {}).get("violations", []) if x.get("severity") == "ERROR"],
    }


@versions_router.post("/{version_id}/vector-edit/preview")
def vector_edit_preview(version_id: str, req: VectorEditRequest, request: Request, session: Session = Depends(get_session)):
    """Dry run: same fail-safes and validation, nothing persisted. Returns
    the would-be preview SVG and the error list so the designer can see
    before/after without creating a version."""
    v = require_owned_version(session, version_id, request)
    try:
        built, report, op_log = svc.preview_vector_ops(v, req.ops, svc.rules_for_new_version(session, v))
    except VectorEditRejected as exc:
        raise HTTPException(422, str(exc))
    candidate, source = svc._version_to_candidate(v)
    candidate = candidate.model_copy(update={
        "geometry_wkt": built.geometry.wkt,
        "text_geometry_wkt": built.text_geometry.wkt if built.text_geometry is not None and not built.text_geometry.is_empty else "",
        "validation": report,
    })
    return {
        "validation_passed": report.passed,
        "violations": [x.model_dump(mode="json") for x in report.violations if x.severity == "ERROR"],
        "op_log": op_log,
        "bounds_mm": [round(b, 3) for b in built.geometry.bounds],
        "svg": _render_proof(candidate, source, None, None),
    }


@fonts_router.get("")
def list_fonts():
    from ..fonts.glyph_variants import font_variant_capabilities

    return [
        {
            "font_id": f.font_id,
            "family": f.family,
            "style_family": f.style_family,
            "script_family": f.script_family,
            "style_influence": f.style_influence,
            "production_capability": f.production_capability,
            "style_tags": f.style_tags,
            "version": f.version,
            "license": f.license,
            "rights_status": f.rights_status,
            "commercial_production_allowed": f.commercial_production_allowed,
            "supports_harakat": f.supports_harakat,
            "variant_sets": len(font_variant_capabilities(f.font_id)),
        }
        for f in get_registry().list()
    ]


@fonts_router.get("/capabilities")
def font_capabilities():
    """What the style picker may promise. Scripts we cannot truly render
    are reported LICENSE_REQUIRED with their closest licensed alternative —
    a true Diwani/Thuluth request is never silently served by Amiri."""
    from ..fonts.capabilities import production_capability_map, script_capability_map

    return {
        "production_capabilities": production_capability_map(),
        "script_families": script_capability_map(),
    }


@fonts_router.get("/{font_id}/variants")
def font_variants(font_id: str):
    from ..fonts.glyph_variants import font_variant_capabilities

    try:
        get_registry().get(font_id)
    except KeyError:
        raise HTTPException(404, "Unknown font.")
    return {"font_id": font_id, "variants": font_variant_capabilities(font_id)}


@fonts_router.get("/styles")
def style_browser():
    """Style Browser cards: availability derived from the rights-cleared
    registry (AVAILABLE / INFLUENCED_ONLY / UPLOAD_REQUIRED /
    PARAMETRIC_NOT_BUILT / ENGINE), jewellery suitability and the sweep's
    manufacturing score. Nothing here is declared by hand."""
    import json

    from ..fonts.capabilities import _script_recipe_library
    from ..fonts.styles import MOOD_FILTERS, PRODUCT_FILTERS, style_catalogue

    from ..fonts.curation import customer_style_options

    scores = _script_recipe_library().get("manufacturing_scores", {})
    return {
        "styles": style_catalogue(scores),
        "product_filters": PRODUCT_FILTERS,
        "mood_filters": MOOD_FILTERS,
        # Curated Arabic mood labels (intake style_intent vocabulary) — kept
        # under the one styles endpoint instead of a second route.
        "customer_labels": customer_style_options(),
    }


@fonts_router.get("/registry")
def font_registry_view():
    """Font & Glyph Registry (name, script, source, version, license, use
    statuses, hash, imported date, glyph count, shaping status)."""
    from ..fonts.styles import registry_view

    rows = registry_view()
    return {"fonts": rows, "count": len(rows)}


@fonts_router.get("/preview/{font_id}")
def font_preview(font_id: str, text: str = "ميثه", material: str | None = None):
    """Vector preview of a registry font with the given text — shaped by
    HarfBuzz and outlined by the real engine (never browser text)."""
    from ..config import DEFAULT_RULES
    from ..engines.generator import build_candidate
    from ..engines.text_integrity import inspect
    from ..fonts.registry import get_registry
    from ..schemas.jewellery_design import ImmutableSourceText, RecipeParams

    try:
        record = get_registry().get(font_id)
    except KeyError:
        raise HTTPException(404, "Unknown font.")
    if not record.commercial_production_allowed:
        raise HTTPException(403, "Font is not cleared for production previews.")
    report = inspect(text[:40])
    if report.status == "FAIL":
        raise HTTPException(422, {"code": "TEXT_INTEGRITY_FAILED", "integrity": report.as_dict()})
    source = ImmutableSourceText.create(report.raw_text, confirmed=True)
    recipe = RecipeParams(recipe_id=f"preview-{font_id}", name="preview", font_id=font_id, composition="bare",
                          stroke_delta_mm=0.25, dot_strategy="bridge", loops="none", target_height_mm=12.0)
    candidate = build_candidate("preview", source, recipe, DEFAULT_RULES)
    return Response(content=_render_proof(candidate, source, material), media_type="image/svg+xml")


@fonts_router.get("/resolve/{script_family}")
def resolve_script(script_family: str):
    """Customer-facing resolution of a requested script family."""
    from ..fonts.capabilities import resolve_script_request

    return resolve_script_request(script_family)


# ------------------------------------------------------------- helpers


def _candidate_row(session: Session, design_id: str, candidate_id: str) -> m.DesignCandidateRow:
    row = session.execute(
        select(m.DesignCandidateRow).where(
            m.DesignCandidateRow.request_id == _uuid(design_id),
            m.DesignCandidateRow.candidate_key == candidate_id,
        )
    ).scalar_one_or_none()
    if row is None:
        raise HTTPException(404, "Candidate not found.")
    return row


def _row_to_candidate(row: m.DesignCandidateRow, req: m.DesignRequest):
    source = ImmutableSourceText.create(req.source_text_raw, confirmed=req.confirmed)
    candidate = DesignCandidate(
        candidate_id=row.candidate_key,
        design_id=str(row.request_id),
        source_text_sha256=row.source_text_sha256,
        recipe=RecipeParams(**row.recipe),
        shaped_runs=[],
        identity_proof=TextIdentityProof(
            verified=row.identity_verified,
            covered_codepoint_indices=[],
            uncovered_codepoint_indices=[],
            notdef_glyph_count=0,
        ),
        validation=ValidationReport(**row.validation) if row.validation else None,
        geometry_wkt=row.geometry_wkt,
        text_geometry_wkt=row.text_geometry_wkt or "",
    )
    return candidate, source
