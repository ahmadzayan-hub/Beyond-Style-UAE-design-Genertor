"""Refuse formats that omit a separate lettering layer from the design.

The existing silhouette fidelity check compares CUT geometry only. It cannot
certify relief or engraving. This gate prevents known incomplete downloads
until each exporter and its fidelity checks support the required layers.
It does not reinterpret raised lettering as engraving or change locked data.
"""
from __future__ import annotations

from ..schemas.jewellery_design import DesignCandidate
from .dxf_exporter import ProductionExportBlocked

_RELIEF_PLATES = {"plate_rect", "plate_oval"}


def require_complete_export_layers(candidate: DesignCandidate, fmt: str) -> None:
    """Check known exporter capabilities, including for idempotent replays.

    Bare/bridged lettering is already part of CUT and remains exportable.
    Plate relief has no defined production layer in any current exporter.
    Ring DXF writes ENGRAVE and, when present, ENGRAVE_INNER; the other
    current formats write only the band silhouette.
    """
    recipe = candidate.recipe
    if recipe.composition in _RELIEF_PLATES:
        raise ProductionExportBlocked(
            f"BLOCK_PRODUCTION_EXPORT: {fmt.upper()} omits the required RELIEF_TEXT "
            f"layer for {recipe.composition}. No current SVG, DXF, PDF or PNG export "
            "preserves the complete design. The relief manufacturing operation "
            "must be defined and its layer verified before export. The dimensioned "
            "agreement proof remains available for viewing only."
        )

    is_ring = recipe.ring is not None
    if not is_ring and recipe.composition != "engraved_band":
        return

    # The DXF writer emits inner engraving only inside its outer-layer branch.
    # A missing outer layer must never make an inner-only ring look complete.
    if not candidate.text_geometry_wkt.strip():
        raise ProductionExportBlocked(
            f"BLOCK_PRODUCTION_EXPORT: {fmt.upper()} cannot preserve ENGRAVE "
            "because the ring's outer lettering geometry is missing. "
            "No complete export is available until that geometry is restored "
            "in a new reviewed version."
        )

    layers = ["ENGRAVE"]
    if candidate.inner_text_geometry_wkt.strip():
        layers.append("ENGRAVE_INNER")
    if fmt == "dxf" and is_ring:
        return

    available = (
        "Use DXF to retain these layers; SVG, PDF and PNG are currently incomplete."
        if is_ring else
        "No complete export is available: the ring manufacturing specification is missing."
    )
    raise ProductionExportBlocked(
        f"BLOCK_PRODUCTION_EXPORT: {fmt.upper()} omits required layers "
        f"{', '.join(layers)}. {available} "
        "The dimensioned agreement proof remains available for viewing only."
    )
