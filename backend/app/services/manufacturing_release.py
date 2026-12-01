"""One fail-closed release gate for the independent design/workshop workflow.

Customer approval permits design review. Commercial cutting additionally
requires the exact material/process profile, recorded calibration and a
separate technical credential's review. No catalogue flag is evidence.
"""
from __future__ import annotations

import hashlib
import json
import math
import re

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import WorkshopRules, load_workshop_profiles
from ..db import models as m


MATERIAL_SPECIFICATIONS = {
    "silver-925": {"label_ar": "فضة 925 غير مطلية", "label_en": "Unplated silver 925",
                   "substrate": "silver-925", "finish": "unplated", "plating_target_um": None},
    "gold-18k": {"label_ar": "ذهب 18K", "label_en": "18K gold",
                 "substrate": "gold-18k", "finish": "unplated", "plating_target_um": None},
    "silver-925-gold-18k-3um": {
        "label_ar": "فضة 925، طلاء ذهب 18K، مستهدف 3 ميكرون",
        "label_en": "Silver 925, 18K gold plating, target 3 µm",
        "substrate": "silver-925", "finish": "gold-18k-plating", "plating_target_um": 3.0},
    "stainless-316l-pvd": {
        "label_ar": "ستانلس 316L مع PVD، سماكة الطلاء غير محددة",
        "label_en": "316L stainless steel with PVD, coating thickness unspecified",
        "substrate": "stainless-316l", "finish": "pvd", "plating_target_um": None},
}


def context_hash(value: dict) -> str:
    return hashlib.sha256(json.dumps(value, sort_keys=True, ensure_ascii=False,
                                     separators=(",", ":"), allow_nan=False).encode()).hexdigest()


def specification(material: str) -> dict:
    # Unknown/legacy choices remain explicit. Never translate a generic steel
    # or gold-looking render into a certified alloy or plating specification.
    return {"id": material, **MATERIAL_SPECIFICATIONS.get(material, {
        "label_ar": material, "label_en": material, "substrate": material,
        "finish": "unspecified", "plating_target_um": None})}


def material_specifications() -> list[dict]:
    profiles = load_workshop_profiles()["profiles"]
    return [{**specification(key), "calibration_status":
             "PROFILE_REQUIRES_REVIEW" if any(p["material"] == key for p in profiles)
             else "CALIBRATION_MISSING"} for key in MATERIAL_SPECIFICATIONS]


def build_context(session: Session, design: m.Design, recipe, rules: WorkshopRules,
                  parent_version_id=None) -> dict:
    """Freeze intent when a version is created; never re-read a mutable brief
    to change an already issued proof or approval."""
    parent = session.get(m.DesignVersion, parent_version_id) if parent_version_id else None
    prior = (parent.edit_metadata or {}).get("manufacturing_context") if parent else None
    brief = session.execute(select(m.CustomerBrief).where(
        m.CustomerBrief.design_request_id == design.request_id)).scalar_one_or_none()
    req = session.get(m.DesignRequest, design.request_id)
    material = ((prior or {}).get("material_spec") or {}).get("id")
    material = material or (brief.material_preference if brief else None) or rules.material
    params = recipe.model_dump() if hasattr(recipe, "model_dump") else recipe
    return {"schema_version": 1, "material_spec": specification(material),
            "product": req.product_type if req else rules.product,
            "thickness_mm": (params.get("ring") or {}).get("thickness_mm", rules.material_thickness_mm),
            "rules_version": rules.rules_version,
            "rules_snapshot_sha256": context_hash(rules.model_dump())}


def frozen_context(version: m.DesignVersion) -> dict | None:
    return (version.edit_metadata or {}).get("manufacturing_context")


def approval_scope_matches(session: Session, version: m.DesignVersion, approval) -> bool:
    context = frozen_context(version)
    if not context or approval is None:
        return False
    event = session.execute(select(m.DesignEvent).where(
        m.DesignEvent.version_id == version.id,
        m.DesignEvent.event_type == "CUSTOMER_APPROVED").order_by(
        m.DesignEvent.created_at.desc())).scalars().first()
    metadata = event.event_metadata if event else {}
    return bool(metadata and metadata.get("approval_hash") == approval.approval_hash
                and metadata.get("manufacturing_context_sha256") == context_hash(context))


def release_status(session: Session, version: m.DesignVersion,
                   order: m.WorkshopOrder | None = None) -> dict:
    from . import design_service as svc

    reasons: list[dict] = []

    def block(code, en, ar):
        reasons.append({"code": code, "reason_en": en, "reason_ar": ar})

    context = frozen_context(version)
    scope_hash = context_hash(context) if context else None
    approval = session.execute(select(m.CustomerApproval).where(
        m.CustomerApproval.design_version_id == version.id)).scalar_one_or_none()
    if version.status != "APPROVED_LOCKED" or approval is None or approval.status != "ACTIVE":
        block("CUSTOMER_APPROVAL_REQUIRED", "An active locked customer approval is required.",
              "يلزم اعتماد عميل نشط ونسخة مقفلة.")
    elif (svc._version_geometry_hash(version) != version.geometry_hash
          or approval.geometry_hash != version.geometry_hash
          or approval.source_text_sha256 != version.source_text_sha256
          or hashlib.sha256(version.immutable_source_text.encode()).hexdigest() != version.source_text_sha256):
        block("APPROVAL_INTEGRITY_FAILED", "Approved text or geometry changed.",
              "تغير النص أو الرسم المرتبط باعتماد العميل.")
    if not (version.identity_verified and version.validation_passed):
        block("DESIGN_QA_REQUIRED", "Text identity and geometry checks must pass.",
              "يلزم نجاح فحص هوية النص والهندسة.")
    from ..fonts.registry import get_registry
    if not get_registry().get(version.font_id).commercial_production_allowed:
        block("FONT_RIGHTS_REQUIRED", "Font rights do not permit commercial production.",
              "ترخيص الخط لا يسمح بالإنتاج التجاري.")
    if not context:
        block("MATERIAL_SCOPE_MISSING", "Create a new version with a frozen material specification.",
              "أنشئ نسخة جديدة تثبّت مواصفة الخامة قبل اعتمادها.")
    elif not approval_scope_matches(session, version, approval):
        block("MATERIAL_APPROVAL_REQUIRED", "Customer approval is not bound to this material and rules snapshot.",
              "اعتماد العميل غير مرتبط بمواصفة الخامة وقواعد الفحص الحالية.")

    run = session.execute(select(m.ManufacturingValidationRun).where(
        m.ManufacturingValidationRun.version_id == version.id).order_by(
        m.ManufacturingValidationRun.created_at.desc())).scalars().first()
    rules = None
    if run is None or not run.passed or not run.rules_snapshot:
        block("VALIDATION_PROVENANCE_MISSING", "Recorded validation rules are missing or failed.",
              "قواعد الفحص الفعلية غير مسجلة أو لم تجتز الفحص.")
    else:
        try:
            rules = WorkshopRules(**run.rules_snapshot)
        except (ValueError, TypeError):
            block("INVALID_RULES_SNAPSHOT", "The saved rules snapshot is invalid.", "سجل قواعد الفحص غير صالح.")
    profile = None
    calibration_hash = None
    if rules is not None and context:
        if (run.rules_version != rules.rules_version or version.manufacturing_rules_version != rules.rules_version
                or context.get("rules_version") != rules.rules_version
                or context.get("rules_snapshot_sha256") != context_hash(run.rules_snapshot)):
            block("RULES_CONTEXT_MISMATCH", "The version, validation and approval rules differ.",
                  "تختلف قواعد النسخة عن سجل الفحص أو نطاق الاعتماد.")
        material_id = context.get("material_spec", {}).get("id")
        if rules.material != material_id or rules.product != context.get("product"):
            block("MATERIAL_PROFILE_MISMATCH", "The design was checked for a different material or product.",
                  "فُحص التصميم لقواعد خامة أو منتج مختلف.")
        thickness = context.get("thickness_mm")
        if (not isinstance(thickness, (int, float)) or not math.isfinite(thickness)
                or not math.isclose(thickness, rules.material_thickness_mm, abs_tol=1e-6)
                or thickness != ((version.recipe or {}).get("ring") or {}).get(
                    "thickness_mm", rules.material_thickness_mm)):
            block("THICKNESS_PROFILE_MISMATCH", "The approved thickness differs from the calibrated sheet thickness.",
                  "سماكة التصميم لا تطابق سماكة الصفيحة المحددة في قواعد المعايرة.")
        data = load_workshop_profiles()
        profile = next((p for p in data["profiles"] if p["product"] == context.get("product")
                        and p["material"] == material_id), None)
        if profile is None:
            block("CALIBRATION_MISSING", "No exact workshop profile exists for this material and product.",
                  "لا يوجد ملف معايرة مطابق لهذه الخامة والمنتج.")
        else:
            current = WorkshopRules(**profile, profiles_version=data["profiles_version"])
            if current.rules_version != rules.rules_version:
                block("PROFILE_CHANGED", "Workshop rules changed. Revalidate a new version and obtain approval.",
                      "تغيرت قواعد الورشة. أعد الفحص واعتماد نسخة جديدة.")
            calibration = profile.get("calibration") or {}
            calibration_hash = context_hash(calibration)
            if not (profile.get("is_production_profile") is True
                    and str(profile.get("calibration_status", "")).startswith("WORKSHOP_CALIBRATED_")
                    and calibration.get("operator") and calibration.get("date")
                    and calibration.get("unresolved") == []
                    and all(re.fullmatch(r"[a-f0-9]{64}", str(calibration.get(k, "")))
                            for k in ("coupon_sha256", "results_sha256", "source_profile_sha256"))):
                block("CALIBRATION_UNVERIFIED", "Physical calibration evidence is missing or incomplete.",
                      "أدلة المعايرة الفعلية مفقودة أو غير مكتملة.")

    if order is None:
        order = session.execute(select(m.WorkshopOrder).where(
            m.WorkshopOrder.design_version_id == version.id)).scalar_one_or_none()
    technical = None
    if order:
        if (approval is None or order.approval_id != approval.id or order.approval_hash != approval.approval_hash
                or (context and order.material != context.get("material_spec", {}).get("id"))):
            block("ORDER_SCOPE_MISMATCH", "The workshop order differs from the approved scope.",
                  "طلب الورشة لا يطابق الخامة أو الاعتماد المثبّت.")
        technical = next((e for e in reversed(order.history or []) if e.get("event") == "TECHNICAL_REVIEW"), None)
    prerequisites_met = not reasons
    if not order:
        block("WORKSHOP_ORDER_REQUIRED", "Open a workshop order for technical review.", "يلزم فتح طلب ورشة للمراجعة الفنية.")
    review_valid = bool(technical and scope_hash and technical.get("context_sha256") == scope_hash
                        and technical.get("calibration_sha256") == calibration_hash
                        and approval and technical.get("approval_hash") == approval.approval_hash
                        and technical.get("credential_role") == "technical_reviewer"
                        and technical.get("credential_id")
                        and technical.get("evidence_reference")
                        and technical.get("checks") == dict.fromkeys(
                            ("material", "dimensions", "arabic_connectivity", "calibration"), True))
    if not review_valid:
        block("TECHNICAL_REVIEW_REQUIRED", "A separate technical credential must review this exact scope and calibration.",
              "يلزم اعتماد فني منفصل لنفس الخامة والأبعاد وأدلة المعايرة.")
    return {"eligible": not reasons, "prerequisites_met": prerequisites_met,
            "reasons": reasons, "context": context, "context_sha256": scope_hash,
            "calibration_sha256": calibration_hash, "technical_review": technical if review_valid else None}


def require_release(session: Session, version: m.DesignVersion, order=None) -> dict:
    from .design_service import ProductionExportBlocked

    # Serialize commercial authorization with workshop moves and approval
    # invalidation. Use the same lock order as workshop_service/export_version.
    order = session.execute(select(m.WorkshopOrder).where(m.WorkshopOrder.design_version_id == version.id)
                            .with_for_update().execution_options(populate_existing=True)).scalar_one_or_none()
    session.execute(select(m.CustomerApproval).where(m.CustomerApproval.design_version_id == version.id)
                    .with_for_update().execution_options(populate_existing=True)).scalar_one_or_none()
    status = release_status(session, version, order)
    if not status["eligible"]:
        raise ProductionExportBlocked("BLOCK_PRODUCTION_EXPORT: " + "; ".join(
            reason["code"] for reason in status["reasons"]))
    if order is None:
        order = session.execute(select(m.WorkshopOrder).where(
            m.WorkshopOrder.design_version_id == version.id)).scalar_one_or_none()
    if order.state not in {"APPROVED", "MANUFACTURING", "QC", "REWORK", "READY", "DELIVERED"}:
        raise ProductionExportBlocked("BLOCK_PRODUCTION_EXPORT: WORKSHOP_RELEASE_REQUIRED")
    return status
