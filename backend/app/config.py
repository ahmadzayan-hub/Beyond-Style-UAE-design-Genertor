"""Workshop manufacturing rules.

These are configurable per workshop. The values below are TEST/DEFAULT
development values ONLY — they are NOT real Beyond Style workshop
specifications and must be replaced by a verified workshop profile
before any commercial production use.
"""
from __future__ import annotations

import os

from pydantic import BaseModel, Field

SCHEMA_VERSION = "0.1.0"
GENERATOR_VERSION = "0.1.0"
ARABIC_ENGINE_VERSION = "0.1.0"
RANKING_CONFIG_VERSION = "0.1.0"

# PostgreSQL source of truth. No secrets committed — see backend/.env.example.
DATABASE_URL = os.environ.get(
    "DATABASE_URL",
    "postgresql+psycopg2://postgres:postgres@localhost:5432/beyondstyle",
)


class WorkshopRules(BaseModel):
    """All values in millimetres. Profiles load from
    data/workshop_profiles.json (versioned, configurable per
    product × material). calibration_status is honest: INDUSTRY_TYPICAL
    values must be calibrated with the real Beyond Style workshop before
    is_production_profile may become true."""

    profile_name: str = "TEST_DEFAULTS"
    product: str = "pendant"
    material: str = "silver-925"
    thickness_class: str = "sheet-1.1"
    max_slenderness: float = Field(8.0, gt=0)
    min_counter_mm: float = Field(0.5, gt=0)
    calibration_status: str = "TEST_DEFAULTS"
    profiles_version: str = "none"
    is_production_profile: bool = False
    # Physical evidence participates in the version hash; changing a coupon
    # or its measurements invalidates previous release reviews.
    calibration: dict | None = None
    min_stroke_mm: float = Field(0.6, gt=0)
    min_gap_mm: float = Field(0.5, gt=0)
    min_bridge_mm: float = Field(0.8, gt=0)
    loop_inner_diameter_mm: float = Field(2.5, gt=0)
    loop_wall_mm: float = Field(0.9, gt=0)
    kerf_mm: float = Field(0.1, ge=0)
    material_thickness_mm: float = Field(1.2, gt=0)
    max_width_mm: float = Field(60.0, gt=0)
    max_height_mm: float = Field(60.0, gt=0)

    @property
    def effective_min_stroke_mm(self) -> float:
        # Kerf removes material from each side of a cut path.
        return self.min_stroke_mm + self.kerf_mm

    @property
    def effective_min_gap_mm(self) -> float:
        return max(self.min_gap_mm - self.kerf_mm, 0.1)

    @property
    def rules_version(self) -> str:
        """Profile name + content hash — provenance stamp for versions."""
        import hashlib
        import json

        # PostgreSQL JSONB may reorder nested evidence keys. Provenance is
        # content-addressed, not dependent on insertion/serialization order.
        canonical = json.dumps(self.model_dump(mode="json"), sort_keys=True, ensure_ascii=False,
                               separators=(",", ":"), allow_nan=False)
        digest = hashlib.sha256(canonical.encode()).hexdigest()[:12]
        return f"{self.profile_name}@{digest}"


def workshop_profiles_path():
    """The versioned profile file; WORKSHOP_PROFILES_PATH overrides it
    (staging copies, tests) so a calibration write never touches the repo
    file by accident."""
    import os
    from pathlib import Path

    override = os.environ.get("WORKSHOP_PROFILES_PATH")
    return Path(override) if override else Path(__file__).resolve().parent / "data" / "workshop_profiles.json"


def load_workshop_profiles() -> dict:
    import json

    return json.loads(workshop_profiles_path().read_text(encoding="utf-8"))


def get_profile(product: str = "pendant", material: str = "silver-925") -> WorkshopRules:
    """Load a versioned workshop rule profile. Unknown combinations raise
    (no silent fallback to wrong manufacturing limits)."""
    data = load_workshop_profiles()
    for entry in data["profiles"]:
        if entry["product"] == product and entry["material"] == material:
            return WorkshopRules(**entry, profiles_version=data["profiles_version"])
    raise KeyError(f"No workshop profile for {product}/{material}")


#: Default rules: pendant in 925 silver (versioned profile, uncalibrated).
DEFAULT_RULES = get_profile("pendant", "silver-925")
