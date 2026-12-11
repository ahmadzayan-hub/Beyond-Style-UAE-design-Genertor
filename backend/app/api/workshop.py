"""Workshop OS API — staff only (admin role). State machine + production pack."""
from __future__ import annotations

import uuid
import hashlib
import os
import secrets
from datetime import date

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from ..db import models as m
from ..db.base import get_session
from ..services import workshop_service as ws
from ..services import manufacturing_release as release
from . import admin

router = APIRouter(prefix="/api/workshop", tags=["workshop"])


def _technical_token(token: str | None) -> bool:
    configured = os.environ.get("TECHNICAL_REVIEWER_API_TOKEN", "")
    # One shared credential cannot attest to its own independent review.
    if not token or not configured or configured in {admin.ADMIN_API_TOKEN, admin.REVIEWER_API_TOKEN}:
        return False
    return secrets.compare_digest(token, configured)


def require_reader(request: Request) -> None:
    token = request.headers.get("X-Admin-Token")
    if admin._role_for(token) != "admin" and not _technical_token(token):
        raise HTTPException(403, "Workshop access requires an operations or separate technical credential.")


def require_operator(request: Request) -> str:
    token = request.headers.get("X-Admin-Token")
    if admin._role_for(token) != "admin":
        raise HTTPException(403, "Workshop operations require the admin credential.")
    return "operations:" + hashlib.sha256(token.encode()).hexdigest()[:16]


def require_technical_reviewer(request: Request) -> str:
    token = request.headers.get("X-Admin-Token")
    if not _technical_token(token):
        raise HTTPException(403, "A distinct TECHNICAL_REVIEWER_API_TOKEN is required; an actor name is not authorization.")
    return "technical:" + hashlib.sha256(token.encode()).hexdigest()[:16]


class CreateOrder(BaseModel):
    version_id: str
    material: str = Field(pattern=r"^[a-z0-9\-]+$")
    notes: str | None = None
    actor: str = "workshop_admin"


class Transition(BaseModel):
    to_state: str
    actor: str = "workshop_staff"
    note: str | None = None
    receiver_name: str | None = None
    staff_number: str | None = None
    actual_received_date: date | None = None


class TechnicalReview(BaseModel):
    context_sha256: str = Field(pattern=r"^[a-f0-9]{64}$")
    evidence_reference: str = Field(min_length=3, max_length=500)
    checks: dict[str, bool]


def _order(session: Session, order_id: str) -> m.WorkshopOrder:
    try:
        oid = uuid.UUID(order_id)
    except ValueError:
        raise HTTPException(404, "Order not found.")
    order = session.get(m.WorkshopOrder, oid)
    if order is None:
        raise HTTPException(404, "Order not found.")
    return order


def _view(session: Session, o: m.WorkshopOrder) -> dict:
    return {
        "order_id": str(o.id), "state": o.state, "material": o.material,
        "design_version_id": str(o.design_version_id), "approval_hash": o.approval_hash,
        "rework_count": o.rework_count, "receiver_name": o.receiver_name,
        "staff_number": o.staff_number,
        "actual_received_date": o.actual_received_date.isoformat() if o.actual_received_date else None,
        "history": o.history or [], "allowed_next": sorted(ws.TRANSITIONS[o.state]),
        "created_at": o.created_at.isoformat(),
        "release": release.release_status(session, session.get(m.DesignVersion, o.design_version_id), o),
    }


@router.get("/states", dependencies=[Depends(require_reader)])
def states():
    return {"states": ws.STATES, "transitions": {k: sorted(v) for k, v in ws.TRANSITIONS.items()},
            "delivery_fields": list(ws.DELIVERY_FIELDS)}


@router.get("/material-specifications", dependencies=[Depends(require_reader)])
def material_specifications():
    return {"specifications": release.material_specifications()}


@router.post("/orders", status_code=201)
def create_order(body: CreateOrder, session: Session = Depends(get_session), actor: str = Depends(require_operator)):
    try:
        order = ws.create_order(session, uuid.UUID(body.version_id), material=body.material,
                                actor=actor, notes=body.notes)
    except (KeyError, ValueError):
        raise HTTPException(404, "Version not found.")
    except ws.WorkshopError as exc:
        raise HTTPException(409, str(exc))
    return _view(session, order)


@router.get("/orders", dependencies=[Depends(require_reader)])
def list_orders(session: Session = Depends(get_session)):
    return {"orders": [_view(session, o) for o in ws.list_orders(session)]}


@router.get("/orders/{order_id}", dependencies=[Depends(require_reader)])
def get_order(order_id: str, session: Session = Depends(get_session)):
    return _view(session, _order(session, order_id))


@router.get("/orders/{order_id}/agreement-proof", dependencies=[Depends(require_reader)])
def agreement_proof(order_id: str, session: Session = Depends(get_session)):
    from ..services import design_service as svc

    order = _order(session, order_id)
    version = session.get(m.DesignVersion, order.design_version_id)
    context = release.frozen_context(version)
    return {"svg": svc.agreement_proof_for_version(session, version),
            "exact_text": version.immutable_source_text, "version_number": version.version_number,
            "source_text_sha256": version.source_text_sha256, "geometry_hash": version.geometry_hash,
            "manufacturing_context_sha256": release.context_hash(context) if context else None}


@router.post("/orders/{order_id}/transition")
def transition(order_id: str, body: Transition, session: Session = Depends(get_session),
               actor: str = Depends(require_operator)):
    order = _order(session, order_id)
    try:
        ws.transition(session, order, body.to_state, actor=actor, note=body.note,
                      receiver_name=body.receiver_name, staff_number=body.staff_number,
                      actual_received_date=body.actual_received_date)
    except ws.WorkshopError as exc:
        raise HTTPException(409, str(exc))
    return _view(session, order)


@router.post("/orders/{order_id}/technical-review")
def technical_review(order_id: str, body: TechnicalReview, session: Session = Depends(get_session),
                     credential_id: str = Depends(require_technical_reviewer)):
    order = _order(session, order_id)
    try:
        ws.technical_review(session, order, credential_id=credential_id,
                            context_sha256=body.context_sha256, evidence_reference=body.evidence_reference,
                            checks=body.checks)
    except ws.WorkshopError as exc:
        raise HTTPException(409, str(exc))
    return _view(session, order)


@router.get("/orders/{order_id}/production-pack", dependencies=[Depends(require_operator)])
def get_production_pack(order_id: str, session: Session = Depends(get_session)):
    order = _order(session, order_id)
    try:
        return ws.production_pack(session, order)
    except Exception as exc:  # export path raises on lock/hash failure — surface, never fake
        raise HTTPException(409, f"Production pack unavailable: {type(exc).__name__}: {exc}")
