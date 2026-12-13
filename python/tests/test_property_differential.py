"""Seeded property-based tests for Python share-v1 tokens and cruncher.

Complements the TypeScript property suites in `tools/test/property/` by
exercising the Python implementation against the same independent oracles,
registry-evolution invariants (historical tokens, additions, aliases, stale
slots), range boundaries, kill caps, and deliberate mutations.
"""

from __future__ import annotations

import json
import math
import os
import random
from pathlib import Path
from typing import Any

import pytest

from wh40kdc.cruncher import crunch
from wh40kdc.cruncher.allocation import allocate
from wh40kdc.share import (
    _RegistryIndex,
    decode_share_list,
    decode_share_token,
    encode_share_list,
    encode_share_token,
)

REGISTRY_PATH = Path(__file__).resolve().parents[1] / "src" / "wh40kdc" / "_share_registry.json"
REGISTRY = json.loads(REGISTRY_PATH.read_text(encoding="utf-8"))

UNICODE_NAMES = [
    "",
    "A",
    "Strike Force Alpha",
    "T’au Brôkhyr — 2000pts",
    "日本語リスト ⚔️",
    "Κόσμος / Ελληνικά",
]
UNICODE_GRANTS = ["CHARACTER", "BATTLELINE", "T’AU EMPIRE", "BRÔKHYR", "カスタム"]
VARINT_BOUNDARIES = [1, 2, 5, 10, 127, 128, 129, 255, 16383, 16384]


def _seed(default: int) -> int:
    raw = os.environ.get("PBT_SEED")
    return int(raw) if raw and raw.isdigit() else default


def _gen_share_list(rng: random.Random, registry: dict[str, Any]) -> dict[str, Any]:
    kinds = registry["kinds"]
    aliases: dict[str, str] = registry.get("aliases", {})

    def canonical(id_: str) -> str:
        return aliases.get(id_, id_)

    unit_count = rng.randint(0, 7)
    units: list[dict[str, Any]] = []
    for i in range(unit_count):
        is_ally = bool(kinds["ally_rule"]) and bool(kinds["faction"]) and rng.random() < 0.2
        has_enh = bool(kinds["enhancement"]) and rng.random() < 0.35
        has_attach = i > 0 and rng.random() < 0.3
        grant_count = rng.randint(1, 3) if rng.random() < 0.35 else 0
        loadout_count = rng.randint(1, 4) if (kinds["wargear"] and rng.random() < 0.75) else 0

        loadout = [
            [
                canonical(rng.choice(kinds["wargear"])),
                rng.choice(VARINT_BOUNDARIES) if rng.random() < 0.25 else rng.randint(1, 20),
            ]
            for _ in range(loadout_count)
        ]

        units.append(
            {
                "datasheetId": canonical(rng.choice(kinds["unit"])),
                "modelCount": (
                    rng.choice(VARINT_BOUNDARIES) if rng.random() < 0.25 else rng.randint(1, 20)
                ),
                "isWarlord": rng.random() < 0.15,
                "enhancementId": canonical(rng.choice(kinds["enhancement"])) if has_enh else None,
                "allyFactionId": canonical(rng.choice(kinds["faction"])) if is_ally else None,
                "allyRuleId": canonical(rng.choice(kinds["ally_rule"])) if is_ally else None,
                "attachedToOrdinal": rng.randint(0, i - 1) if has_attach else None,
                "grants": [rng.choice(UNICODE_GRANTS) for _ in range(grant_count)],
                "loadout": loadout,
            }
        )

    det_count = rng.randint(0, min(3, len(kinds["detachment"]))) if kinds["detachment"] else 0
    return {
        "name": rng.choice(UNICODE_NAMES),
        "factionId": (
            canonical(rng.choice(kinds["faction"]))
            if (kinds["faction"] and rng.random() < 0.85)
            else None
        ),
        "detachmentIds": [canonical(rng.choice(kinds["detachment"])) for _ in range(det_count)],
        "battleSize": "strike-force" if rng.random() < 0.5 else "incursion",
        "disposition": (
            canonical(rng.choice(kinds["disposition"]))
            if (kinds["disposition"] and rng.random() < 0.75)
            else None
        ),
        "units": units,
    }


def test_share_token_property_roundtrip() -> None:
    rng = random.Random(_seed(0x248501))
    for trial in range(100):
        lst = _gen_share_list(rng, REGISTRY)
        token = encode_share_token(lst)
        decoded = decode_share_token(token)
        assert decoded["ok"] is True, f"trial={trial} failed decode: {decoded}"
        assert decoded["list"] == lst, f"trial={trial} roundtrip mismatch"


def test_share_token_registry_evolution_and_stale_slots() -> None:
    v1 = {
        "version": 1,
        "kinds": {
            "faction": ["space-marines", "aeldari"],
            "detachment": ["gladius-task-force", "old-detachment-id"],
            "unit": ["intercessor-squad", "old-unit-id"],
            "wargear": ["bolt-rifle", "old-weapon-id"],
            "enhancement": ["artificer-armour"],
            "ally_rule": ["freeblades"],
            "disposition": ["take-and-hold"],
        },
        "aliases": {},
        "tombstones": [],
    }
    v2 = {
        "version": 2,
        "kinds": {
            "faction": [*v1["kinds"]["faction"], "tyranids"],
            "detachment": [*v1["kinds"]["detachment"], "vanguard-onslaught"],
            "unit": [*v1["kinds"]["unit"], "termagants"],
            "wargear": [*v1["kinds"]["wargear"], "fleshborer"],
            "enhancement": [*v1["kinds"]["enhancement"], "stalking-forward"],
            "ally_rule": list(v1["kinds"]["ally_rule"]),
            "disposition": [*v1["kinds"]["disposition"], "purge-the-foe"],
        },
        "aliases": {
            "old-detachment-id": "new-detachment-id",
            "old-unit-id": "new-unit-id",
            "old-weapon-id": "new-weapon-id",
        },
        "tombstones": ["old-unit-id"],
    }
    idx1 = _RegistryIndex(v1)
    idx2 = _RegistryIndex(v2)

    rng = random.Random(_seed(0x248502))
    aliases = v2["aliases"]
    for _ in range(60):
        lst = _gen_share_list(rng, v1)
        tok = encode_share_list(lst, idx1)
        res = decode_share_list(tok, idx2)
        assert res["ok"] is True
        expected = {
            **lst,
            "factionId": aliases.get(lst["factionId"], lst["factionId"])
            if lst["factionId"]
            else None,
            "detachmentIds": [aliases.get(d, d) for d in lst["detachmentIds"]],
            "disposition": aliases.get(lst["disposition"], lst["disposition"])
            if lst["disposition"]
            else None,
            "units": [
                {
                    **u,
                    "datasheetId": aliases.get(u["datasheetId"], u["datasheetId"]),
                    "enhancementId": aliases.get(u["enhancementId"], u["enhancementId"])
                    if u["enhancementId"]
                    else None,
                    "allyFactionId": aliases.get(u["allyFactionId"], u["allyFactionId"])
                    if u["allyFactionId"]
                    else None,
                    "allyRuleId": aliases.get(u["allyRuleId"], u["allyRuleId"])
                    if u["allyRuleId"]
                    else None,
                    "loadout": [[aliases.get(w, w), c] for w, c in u["loadout"]],
                }
                for u in lst["units"]
            ],
        }
        assert res["list"] == expected

    v2_only = {
        "name": "Tyranids",
        "factionId": "tyranids",
        "detachmentIds": ["vanguard-onslaught"],
        "battleSize": "strike-force",
        "disposition": "purge-the-foe",
        "units": [
            {
                "datasheetId": "termagants",
                "modelCount": 10,
                "isWarlord": True,
                "enhancementId": "stalking-forward",
                "allyFactionId": None,
                "allyRuleId": None,
                "attachedToOrdinal": None,
                "grants": [],
                "loadout": [["fleshborer", 10]],
            }
        ],
    }
    tok_v2 = encode_share_list(v2_only, idx2)
    assert decode_share_list(tok_v2, idx1) == {"ok": False, "reason": "stale-registry"}
    assert decode_share_list(tok_v2, idx2) == {"ok": True, "list": v2_only}


def _wound_threshold(s: int, t: int) -> int:
    if s >= 2 * t:
        return 2
    if s > t:
        return 3
    if s == t:
        return 4
    if s * 2 <= t:
        return 6
    return 5


def _d6_pass_prob(threshold: int, reroll: str) -> float:
    if threshold > 6:
        return 0.0
    clamped = max(2, threshold)
    p = (7 - clamped) / 6.0
    if reroll == "ones":
        return p + (1.0 / 6.0) * p
    if reroll == "ones-and-twos":
        rerolled = (1.0 / 6.0) if clamped <= 2 else (2.0 / 6.0)
        return p + rerolled * p
    if reroll == "all-failures":
        return p + (1.0 - p) * p
    return p


def _expected_capped_binomial(n: int, p: float, cap: int) -> float:
    return sum(
        math.comb(n, k) * (p**k) * ((1.0 - p) ** (n - k)) * min(k, cap) for k in range(n + 1)
    )


def _make_weapon(
    range_: int,
    a: int,
    bs: int,
    s: int,
    ap: int,
    d: int,
    keywords: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    return {
        "id": "prop-weapon",
        "name": "Property Weapon",
        "faction_id": "space-marines",
        "game_version": {"edition": "11th", "dataslate": "2026-10-14"},
        "profiles": [
            {
                "name": "Standard",
                "range": range_,
                "stats": {"A": a, "BS": bs, "S": s, "AP": ap, "D": d},
                "keywords": keywords or [],
            }
        ],
    }


def _make_target(t: int, sv: int, w: int, models: int, invuln: int | None = None) -> dict[str, Any]:
    return {
        "id": "prop-target",
        "name": "Property Target",
        "faction_id": "space-marines",
        "game_version": {"edition": "11th", "dataslate": "2026-10-14"},
        "role": "battleline",
        "keywords": ["INFANTRY"],
        "faction_keywords": ["ADEPTUS ASTARTES"],
        "profiles": [
            {
                "name": "Target",
                "M": 6,
                "T": t,
                "Sv": sv,
                "W": w,
                "Ld": 6,
                "OC": 1,
                "invuln_sv": invuln,
            }
        ],
        "weapon_ids": [],
        "ability_ids": [],
        "points": [{"models": models, "cost": 100}],
        "model_count": {"min": models, "max": models},
    }


def test_cruncher_matches_hand_derived_oracle() -> None:
    rng = random.Random(_seed(0x248503))
    rerolls = ["none", "ones", "ones-and-twos", "all-failures"]
    for trial in range(100):
        models_firing = rng.randint(1, 10)
        a = rng.randint(1, 6)
        bs = rng.randint(2, 6)
        s = rng.randint(3, 14)
        ap = -rng.randint(0, 4)
        d = rng.randint(1, 4)
        t = rng.randint(3, 14)
        sv = rng.randint(2, 6)
        w = rng.randint(1, 6)
        target_models = rng.randint(1, 15)
        invuln = rng.randint(4, 6) if rng.random() < 0.35 else None
        fnp = rng.randint(4, 6) if rng.random() < 0.35 else None
        hit_rr = rng.choice(rerolls)
        wound_rr = rng.choice(rerolls)

        buffs: list[dict[str, Any]] = []
        if hit_rr != "none":
            buffs.append(
                {
                    "source": {"kind": "manual", "label": "hit"},
                    "contribution": {"type": "reroll", "roll": "hit", "subset": hit_rr},
                }
            )
        if wound_rr != "none":
            buffs.append(
                {
                    "source": {"kind": "manual", "label": "wound"},
                    "contribution": {"type": "reroll", "roll": "wound", "subset": wound_rr},
                }
            )
        if fnp is not None:
            buffs.append(
                {
                    "source": {"kind": "manual", "label": "fnp"},
                    "contribution": {"type": "feel-no-pain", "threshold": fnp},
                }
            )

        out = crunch(
            {
                "attacker": {"weapon": _make_weapon(24, a, bs, s, ap, d), "profileIndex": 0},
                "target": {
                    "unit": _make_target(t, sv, w, target_models, invuln),
                    "profileIndex": 0,
                    "modelCount": target_models,
                },
                "modelsFiring": models_firing,
                "buffs": buffs,
                "context": {"phase": "shooting", "distanceInches": 12},
            }
        )
        stages = {st["name"]: st["expected"] for st in out["stages"]}

        exp_attacks = models_firing * a
        exp_hits = exp_attacks * _d6_pass_prob(bs, hit_rr)
        exp_wounds = exp_hits * _d6_pass_prob(_wound_threshold(s, t), wound_rr)
        armour_save = sv - ap
        eff_save = min(armour_save, invuln) if invuln is not None else armour_save
        p_save = (7 - max(2, eff_save)) / 6.0 if eff_save <= 6 else 0.0
        exp_unsaved = exp_wounds * (1.0 - p_save)
        exp_damage = exp_unsaved * d
        p_fail_fnp = (fnp - 1) / 6.0 if fnp is not None else 1.0
        exp_after_fnp = exp_damage * p_fail_fnp
        exp_kills = min(
            target_models, (exp_unsaved * _expected_capped_binomial(d, p_fail_fnp, w)) / w
        )

        assert stages["attacks"] == pytest.approx(exp_attacks, abs=1e-9), f"trial={trial}"
        assert stages["hits"] == pytest.approx(exp_hits, abs=1e-9), f"trial={trial}"
        assert stages["wounds"] == pytest.approx(exp_wounds, abs=1e-9), f"trial={trial}"
        assert stages["unsaved"] == pytest.approx(exp_unsaved, abs=1e-9), f"trial={trial}"
        assert stages["damage"] == pytest.approx(exp_damage, abs=1e-9), f"trial={trial}"
        assert stages["after-fnp"] == pytest.approx(exp_after_fnp, abs=1e-9), f"trial={trial}"
        assert stages["models-killed"] == pytest.approx(exp_kills, abs=1e-9), f"trial={trial}"


def test_cruncher_allocate_kill_cap_and_distribution() -> None:
    rng = random.Random(_seed(0x248504))
    for trial in range(40):
        target_models = rng.randint(1, 10)
        target = _make_target(
            rng.randint(3, 8), rng.randint(3, 6), rng.randint(1, 3), target_models
        )
        w1 = _make_weapon(
            24,
            rng.randint(1, 4),
            rng.randint(2, 5),
            rng.randint(3, 10),
            -rng.randint(0, 3),
            rng.randint(1, 3),
        )
        in1 = {
            "attacker": {"weapon": w1, "profileIndex": 0},
            "target": {"unit": target, "profileIndex": 0, "modelCount": target_models},
            "modelsFiring": rng.randint(1, 5),
            "buffs": [],
            "context": {"phase": "shooting", "distanceInches": 12},
        }
        alloc = allocate(in1)
        assert 0.0 <= alloc["modelsDestroyed"] <= target_models + 1e-9, f"trial={trial}"
        assert len(alloc["modelsDestroyedDistribution"]) == target_models + 1
        assert sum(alloc["modelsDestroyedDistribution"]) == pytest.approx(1.0, abs=1e-9)
