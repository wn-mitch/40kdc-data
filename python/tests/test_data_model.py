"""Faction-scoped ability resolution over the linked API.

Mirror of the TS ``data-model.test.ts`` collection-integrity tests and the
Rust ``data_api.rs`` equivalents: a shared ability_id keeps one copy per
faction, and a unit resolves its own faction's copy.
"""

from __future__ import annotations

from collections import Counter
from typing import Any

import pytest

from wh40kdc.data.collection import Collection


def test_keeps_every_ability_record_under_a_unique_id(dataset: Any) -> None:
    # Ids are unique across factions and every faction record names its faction, so no
    # record is dropped as a duplicate and each id carries its faction suffix.
    ids = [a.id for a in dataset.abilities.all]
    assert len(set(ids)) == len(ids)
    from wh40kdc.data.bundle import raw_data

    assert len(ids) == len(raw_data()["abilities"])
    for a in dataset.abilities.all:
        faction = a.raw.get("faction_id")
        if faction:
            assert a.id == faction or a.id.endswith(f"-{faction}"), a.id


def test_by_external_ref_returns_every_exact_match() -> None:
    items = [
        {
            "id": "first",
            "external_refs": [
                {"namespace": "source", "id": "shared"},
                {"namespace": "source", "id": "alternate"},
            ],
        },
        {
            "id": "second",
            "external_refs": [{"namespace": "source", "id": "shared"}],
        },
    ]
    collection = Collection(
        items,
        id_of=lambda item: item["id"],
        external_refs_of=lambda item: item["external_refs"],
        wrap=lambda item: item,
    )

    assert [item["id"] for item in collection.by_external_ref("source", "shared")] == [
        "first",
        "second",
    ]
    assert [item["id"] for item in collection.by_external_ref("source", "alternate")] == ["first"]
    assert collection.by_external_ref("Source", "shared") == []
    assert collection.by_external_ref("source", "Shared") == []


def test_shared_datasheet_copies_get_only_what_their_own_datasheet_prints(dataset: Any) -> None:
    # The World Eaters Lord of Skulls prints the Idol of Blessed Blood; the CSM one does not.
    we = dataset.units.get_in_faction("khorne-lord-of-skulls", "world-eaters")
    csm = dataset.units.get_in_faction("khorne-lord-of-skulls", "chaos-space-marines")
    assert we is not None and csm is not None
    assert "idol-of-blessed-blood-khorne-lord-of-skulls-world-eaters" in [
        a.id for a in we.abilities
    ]
    assert not any(a.id.startswith("idol-of-blessed-blood") for a in csm.abilities)
    # Both print Deadly Demise at the same rating, read from the unit's ability_ids entry.
    assert we.rating_of("deadly-demise") == "D6+2"
    assert csm.rating_of("deadly-demise") == "D6+2"
    assert we.rating_of("not-an-ability") is None


def test_core_pool_abilities_resolve_via_fallback(dataset: Any) -> None:
    # The shared `_core` pool stays faction-less; a bare get() still finds it.
    assert dataset.abilities.get("benefit-of-cover") is not None


def test_get_raises_for_shared_unit_id_without_faction(dataset: Any) -> None:
    # The tripwire that turns a silent wrong-faction lookup into a loud error:
    # chaos-land-raider exists under several Chaos factions. Runs under
    # __debug__ (any pytest run); -O degrades to first-wins.
    with pytest.raises(LookupError, match="Ambiguous unit lookup"):
        dataset.units.get("chaos-land-raider")


def test_get_any_is_the_explicit_first_wins_opt_out(dataset: Any) -> None:
    unit = dataset.units.get_any("chaos-land-raider")
    assert unit is not None
    assert unit.id == "chaos-land-raider"


def test_get_still_works_for_unambiguous_ids_on_guarded_collection(dataset: Any) -> None:
    assert dataset.units.get("kharn-the-betrayer") is not None


def test_get_raises_for_shared_detachment_id_without_faction(dataset: Any) -> None:
    counts = Counter(d["id"] for d in dataset.detachments.all)
    shared = next(id_ for id_, n in counts.items() if n > 1)
    with pytest.raises(LookupError, match="Ambiguous detachment lookup"):
        dataset.detachments.get(shared)


def test_get_raises_for_shared_weapon_id_without_faction(dataset: Any) -> None:
    # lascannon exists under many factions with divergent stats; a
    # faction-less get() would silently crunch the wrong faction's profile.
    with pytest.raises(LookupError, match="Ambiguous weapon lookup"):
        dataset.weapons.get("lascannon")
    assert dataset.weapons.get_any("lascannon") is not None


def test_ability_get_is_exact_and_old_bare_ids_miss(dataset: Any) -> None:
    idol = dataset.abilities.get("idol-of-blessed-blood-khorne-lord-of-skulls-world-eaters")
    assert idol is not None and idol.raw.get("faction_id") == "world-eaters"
    # The pre-mirror bare ids carry no alias: a stale reference misses rather than guessing.
    assert dataset.abilities.get("idol-of-blessed-blood") is None
    assert dataset.abilities.get("berzerker-frenzy") is None  # mfm:mirror keep — the stale bare id
    assert dataset.abilities.get("deadly-demise-d3") is None
    assert dataset.abilities.get("berzerker-frenzy-world-eaters") is not None


# ---------------------------------------------------------------------------
# Core rule 19.04 — a rule affecting a single specified model only ever applies
# to that model, even while part of an attached unit. Mirror of the TS
# `defensive-buffs.test.ts` "attached members" block; pinned cross-impl by
# `conformance/abilities-resolver/{from-dsl,defensive-from-dsl}.json`.
# ---------------------------------------------------------------------------

_MODEL_SCOPED_REASON = (
    "model-scoped effect from an attached model: applies to that model only (core rule 19.04)"
)


def _invulns(buffs: list[dict[str, Any]], ability_id: str) -> list[dict[str, Any]]:
    return [
        b
        for b in buffs
        if b["contribution"]["type"] == "invulnerable-save"
        and b["source"].get("abilityId") == ability_id
    ]


def test_leader_personal_invuln_does_not_buff_the_bodyguard_unit(dataset: Any) -> None:
    """Shadowfield reads "the bearer has a 4+ invulnerable save" — one model out
    of eleven, so it is not the Kabalite squad's invulnerable save."""
    attached = dataset.defensive_buffs_for(
        {
            "unitId": "kabalite-warriors",
            "factionId": "drukhari",
            "attachedUnitIds": ["archon"],
        },
        {"phase": "shooting"},
    )
    assert _invulns(attached, "shadowfield-drukhari") == []

    # The Archon crunched as itself still keeps it (source kind "unit").
    own = dataset.defensive_buffs_for(
        {"unitId": "archon", "factionId": "drukhari"}, {"phase": "shooting"}
    )
    assert [b["contribution"] for b in _invulns(own, "shadowfield-drukhari")] == [
        {"type": "invulnerable-save", "threshold": 4}
    ]


def test_unit_scoped_leader_rule_still_buffs_the_attached_unit(dataset: Any) -> None:
    """Epidemius's rule gives the whole unit he leads an invulnerable save — a
    unit-wide rule, so the model-scope gate must not touch it."""
    attached = dataset.defensive_buffs_for(
        {
            "unitId": "plaguebearers",
            "factionId": "chaos-daemons",
            "attachedUnitIds": ["epidemius"],
            "attachmentRoles": {
                "epidemius": "leader",
                "plaguebearers": "bodyguard",
            },
        },
        {"phase": "fight"},
    )
    buffs = _invulns(attached, "blessed-by-the-plague-god-chaos-daemons")
    assert len(buffs) == 1
    assert buffs[0]["source"]["abilityKind"] == "attached"
    assert buffs[0]["source"]["sourceUnitId"] == "epidemius"


def test_dropped_model_scoped_effect_is_reported_as_unsupported(dataset: Any) -> None:
    from wh40kdc.cruncher import effect_to_buffs

    ability = dataset.abilities.get_any("shadowfield-drukhari")
    translated = effect_to_buffs(
        ability.raw.get("effect"),
        {
            "kind": "ability",
            "abilityId": "shadowfield-drukhari",
            "abilityKind": "attached",
            "sourceUnitId": "archon",
        },
        {"phase": "shooting"},
        "target",
    )
    assert translated["applied"] == []
    assert [u["reason"] for u in translated["unsupported"]] == [_MODEL_SCOPED_REASON]


def test_gate_is_attacker_side_too_and_spares_unit_scoped_grants(dataset: Any) -> None:
    def keywords_from(buffs: list[dict[str, Any]], ability_id: str) -> list[str]:
        return [
            b["contribution"]["keywordRef"]["keyword_id"]
            for b in buffs
            if b["source"].get("abilityId") == ability_id
            and b["contribution"]["type"] == "extra-keyword"
        ]

    # Psychic Gifts reads "the bearer has the Psyker keyword" — model-scoped.
    led = dataset.buffs_for(
        {
            "unitId": "inquisitorial-agents",
            "factionId": "agents-of-the-imperium",
            "attachedUnitIds": ["inquisitor"],
        },
        {"phase": "command"},
    )
    assert keywords_from(led, "psychic-gifts-agents-of-the-imperium") == []
    alone = dataset.buffs_for(
        {"unitId": "inquisitor", "factionId": "agents-of-the-imperium"},
        {"phase": "command"},
    )
    assert keywords_from(alone, "psychic-gifts-agents-of-the-imperium") == []

    # A Palatine's rule grants [LETHAL HITS] to the whole unit she leads, so the
    # attached Palatine still grants it.
    sisters = dataset.buffs_for(
        {
            "unitId": "battle-sisters-squad",
            "factionId": "adepta-sororitas",
            "attachedUnitIds": ["palatine"],
            "attachmentRoles": {
                "palatine": "leader",
                "battle-sisters-squad": "bodyguard",
            },
        },
        {"phase": "shooting"},
    )
    assert keywords_from(sisters, "fury-of-the-righteous-adepta-sororitas") == ["lethal-hits"]


def test_entity_backed_rules_bundle_expands_before_buff_translation() -> None:
    from wh40kdc.data.bundle import empty_raw_data
    from wh40kdc.data.dataset import Dataset

    raw = empty_raw_data()
    raw["abilities"] = [
        {
            "ability_id": "shared-rules",
            "name": "Shared Rules",
            "faction_id": "orks",
            "effect": {
                "type": "rules-bundle",
                "steps": [
                    {
                        "type": "re-roll",
                        "target": "this-unit",
                        "modifier": {"roll": "hit", "subset": "ones"},
                    },
                    {
                        "type": "re-roll",
                        "target": "this-unit",
                        "modifier": {"roll": "wound", "subset": "ones"},
                    },
                ],
            },
        },
        {
            "ability_id": "bundle-grant",
            "name": "Bundle Grant",
            "faction_id": "orks",
            "effect": {
                "type": "ability-grant",
                "target": "this-unit",
                "modifier": {"ability": "shared-rules", "rules_bundle": True},
            },
        },
        {
            "ability_id": "cycle-a",
            "name": "Cycle A",
            "faction_id": "orks",
            "effect": {
                "type": "rules-bundle",
                "steps": [
                    {
                        "type": "ability-grant",
                        "target": "this-unit",
                        "modifier": {"ability": "cycle-b", "rules_bundle": True},
                    }
                ],
            },
        },
        {
            "ability_id": "cycle-b",
            "name": "Cycle B",
            "faction_id": "orks",
            "effect": {
                "type": "rules-bundle",
                "steps": [
                    {
                        "type": "ability-grant",
                        "target": "this-unit",
                        "modifier": {"ability": "cycle-a", "rules_bundle": True},
                    }
                ],
            },
        },
    ]
    ability = Dataset(raw).abilities.get_in_faction("bundle-grant", "orks")
    assert ability is not None

    result = ability.describe_buffs(
        {"kind": "ability", "abilityId": "bundle-grant", "abilityKind": "unit"},
        {"phase": "shooting"},
    )

    assert [buff["contribution"] for buff in result["applied"]] == [
        {"type": "reroll", "roll": "hit", "subset": "ones"},
        {"type": "reroll", "roll": "wound", "subset": "ones"},
    ]
    assert result["unsupported"] == []

    cycle = Dataset(raw).abilities.get_in_faction("cycle-a", "orks")
    assert cycle is not None
    cyclic_result = cycle.describe_buffs(
        {"kind": "ability", "abilityId": "cycle-a", "abilityKind": "unit"},
        {"phase": "shooting"},
    )
    assert cyclic_result["applied"] == []
    assert [item["reason"] for item in cyclic_result["unsupported"]] == [
        'effect type "ability-grant" is not modelled by the buff layer'
    ]


def test_weapon_keyword_target_gates_apply_in_linked_buff_apis(dataset: Any) -> None:
    input_ = {
        "weaponProfiles": [{"weaponId": "big-shoota", "profileIndex": 0}],
    }
    matching = dataset.buffs_for(input_, {"phase": "shooting", "targetKeywords": ["infantry"]})
    assert any(
        buff["contribution"].get("keywordRef", {}).get("keyword_id") == "lethal-hits"
        for buff in matching
    )

    excluded_context = {"phase": "shooting", "targetKeywords": ["monster"]}
    excluded = dataset.buffs_for(input_, excluded_context)
    assert not any(
        buff["contribution"].get("keywordRef", {}).get("keyword_id") == "lethal-hits"
        for buff in excluded
    )
    stackable = dataset.stackable_buffs_for(input_, excluded_context)["buffs"]
    assert not any(
        buff["contribution"].get("keywordRef", {}).get("keyword_id") == "lethal-hits"
        for group in stackable
        for buff in group["buffs"]
    )


def _gating_dataset() -> Any:
    """The five fabricated gating abilities also pinned in tools/test/buff-gating.test.ts and Go."""
    from wh40kdc.data.bundle import empty_raw_data
    from wh40kdc.data.dataset import Dataset

    reroll = {
        "type": "re-roll",
        "target": "this-unit",
        "modifier": {"roll": "hit", "subset": "ones"},
    }
    base = {"faction_id": "orks", "effect": reroll}
    raw = empty_raw_data()
    raw["abilities"] = [
        {
            **base,
            "ability_id": "fixture-usage",
            "name": "Fixture Usage",
            "behavior": "passive",
            "usage": {"frequency": "n-per-battle", "count": 1},
        },
        {
            **base,
            "ability_id": "fixture-stratagem",
            "name": "Fixture Stratagem",
            "ability_type": "stratagem",
            "behavior": "activated",
            "usage": {"frequency": "once-per-turn"},
        },
        {
            **base,
            "ability_id": "fixture-moment",
            "name": "Fixture Moment",
            "behavior": "reactive",
            "trigger": {"event": "selected", "filter": {"to": "shoot"}},
            "usage": {"frequency": "once-per-turn"},
        },
        {
            **base,
            "ability_id": "fixture-attack-step",
            "name": "Fixture Attack Step",
            "behavior": "reactive",
            "trigger": {
                "event": "before-roll",
                "subject": {"owner": "any"},
                "filter": {"roll": "hit"},
            },
        },
        {
            **base,
            "ability_id": "fixture-charge",
            "name": "Fixture Charge",
            "behavior": "reactive",
            "trigger": {"event": "move-ended", "filter": {"move_types": ["charge"]}},
        },
    ]
    return Dataset(raw)


def _gated(ability_id: str, context: dict[str, Any] | None = None) -> tuple[int, list[str]]:
    ability = _gating_dataset().abilities.get_in_faction(ability_id, "orks")
    assert ability is not None
    result = ability.describe_buffs(
        {"kind": "ability", "abilityId": ability_id, "abilityKind": "unit"},
        context or {"phase": "fight"},
    )
    return len(result["applied"]), [lever["id"] for lever in result["activatable"]]


def test_usage_and_trigger_gating_match_the_reference() -> None:
    assert _gated("fixture-usage") == (0, ["fixture-usage#activate"])
    assert _gated("fixture-stratagem") == (0, ["fixture-stratagem#activate"])
    assert _gated("fixture-moment", {"phase": "shooting"}) == (
        0,
        ["fixture-moment@selected:shoot"],
    )
    # A selected-to-shoot moment opens only in the shooting phase.
    assert _gated("fixture-moment") == (0, [])
    assert _gated("fixture-attack-step") == (1, [])
    assert _gated("fixture-charge", {"phase": "fight", "attackerCharged": True}) == (1, [])
    assert _gated("fixture-charge", {"phase": "fight", "attackerCharged": False}) == (0, [])


def test_public_historical_enhancement_snapshot_persists_recipient_buffs() -> None:
    from wh40kdc.data import Dataset, empty_raw_data

    version = {"edition": "11th", "dataslate": "test"}

    def unit(
        unit_id: str, keywords: list[str], ability_ids: list[str] | None = None
    ) -> dict[str, Any]:
        return {
            "id": unit_id,
            "name": unit_id,
            "faction_id": "orks",
            "profiles": [
                {
                    "name": unit_id,
                    "M": 6,
                    "S": 4,
                    "T": 5,
                    "W": 2,
                    "Sv": 4,
                    "Ld": 7,
                    "OC": 2,
                }
            ],
            "keywords": keywords,
            "faction_keywords": ["Orks"],
            "model_count": {"min": 1, "max": 5},
            "ability_ids": ability_ids or [],
            "game_version": version,
        }

    raw = empty_raw_data()
    raw["units"] = [
        unit("source-leader", ["Character", "Infantry"]),
        unit("source-bodyguard", ["Infantry"]),
    ]
    raw["abilities"] = [
        {
            "ability_id": "enhancement-buff",
            "name": "Enhancement Buff",
            "faction_id": "orks",
            "ability_type": "unit",
            "behavior": "reactive",
            "trigger": {"event": "battle-start"},
            "scope": {"duration": "battle"},
            "effect": {
                "type": "for-each-unit",
                "selector": {"filter": {"level": "model", "attachment_role": "bodyguard"}},
                "effect": {
                    "type": "sequence",
                    "steps": [
                        {
                            "type": "stat-modifier",
                            "target": "recipient",
                            "modifier": {"stat": "S", "operation": "improve", "value": 1},
                        },
                        {
                            "type": "stat-modifier",
                            "target": "recipient",
                            "modifier": {"stat": "T", "operation": "improve", "value": 1},
                        },
                    ],
                },
            },
            "game_version": version,
        }
    ]
    raw["enhancements"] = [
        {
            "id": "enhancement-buff-entry",
            "name": "Enhancement Buff",
            "detachment_id": "test-detachment",
            "cost": 20,
            "keyword_restrictions": ["Orks"],
            "ability_id": "enhancement-buff",
            "game_version": version,
        }
    ]
    ds = Dataset(raw)
    input_ = {
        "unitId": "source-bodyguard",
        "factionId": "orks",
        "detachmentId": "test-detachment",
    }
    source = {
        "kind": "ability",
        "abilityId": "enhancement-buff",
        "abilityKind": "attached",
        "sourceUnitId": "source-leader",
    }
    selector = {"filter": {"level": "model", "attachment_role": "bodyguard"}}
    trigger = {"event": "battle-start"}
    snapshot = {
        "source": source,
        "sourceUnitId": "source-leader",
        "trigger": trigger,
        "selectionPath": "",
        "selector": selector,
        "perspective": "attacker",
        "recipientUnitId": "source-bodyguard",
        "selected": True,
    }
    def stack_contributions(context: dict[str, Any]) -> list[dict[str, Any]]:
        result = ds.stackable_buffs_for(input_, context)
        return [
            buff["contribution"]
            for lever in result["buffs"]
            for buff in lever.get("buffs", [])
        ]

    before = stack_contributions({"phase": "command", "attackerUnitId": "source-bodyguard"})
    after = stack_contributions(
        {
            "phase": "command",
            "attackerUnitId": "source-bodyguard",
            "recipientSnapshots": [snapshot],
        }
    )
    assert before == []
    assert {buff["type"] for buff in after} == {"strength-mod"}
    target_snapshot = {**snapshot, "perspective": "target"}
    ability = ds.abilities.get_in_faction("enhancement-buff", "orks")
    assert ability is not None
    target_result = ability.describe_buffs(
        source,
        {
            "phase": "command",
            "targetUnitId": "source-bodyguard",
            "recipientSnapshots": [target_snapshot],
        },
        "target",
    )
    target_buffs = list(target_result["applied"])
    target_buffs.extend(
        buff
        for lever in target_result["activatable"]
        for buff in lever.get("buffs", [])
    )
    assert {buff["contribution"]["type"] for buff in target_buffs} == {"toughness-mod"}

    not_selected = {**snapshot, "selected": False}
    assert stack_contributions(
        {
            "phase": "command",
            "attackerUnitId": "source-bodyguard",
            "recipientSnapshots": [not_selected],
        }
    ) == []
    wrong_source = {**snapshot, "sourceUnitId": "other-leader"}
    assert stack_contributions(
        {
            "phase": "command",
            "attackerUnitId": "source-bodyguard",
            "recipientSnapshots": [wrong_source],
        }
    ) == []
    wrong_detachment = {**input_, "detachmentId": "other-detachment"}
    assert ds.stackable_buffs_for(
        wrong_detachment,
        {
            "phase": "command",
            "attackerUnitId": "source-bodyguard",
            "recipientSnapshots": [snapshot],
        },
    )["buffs"] == []

    ability = ds.abilities.get_in_faction("enhancement-buff", "orks")
    assert ability is not None
    conflict = ability.describe_buffs(
        source,
        {
            "phase": "command",
            "attackerUnitId": "source-bodyguard",
            "recipientSnapshots": [snapshot, {**snapshot, "selected": False}],
        },
        "attacker",
    )
    assert conflict["applied"] == []
    assert conflict["unsupported"][0]["reason"] == "conflicting trigger-time recipient snapshots"


def test_ability_verification_helpers() -> None:
    from wh40kdc import Dataset

    ds = Dataset.embedded()
    assert len(ds.abilities.all) > 0
    verified = 0
    provisional = 0
    stubs = 0
    for a in ds.abilities.all:
        gv = a.raw.get("game_version") or {}
        slate = gv.get("dataslate")
        assert a.is_stub is (a.raw.get("stub") is True)
        assert a.is_provisional is (not slate or slate == "pre-launch-provisional")
        assert a.is_verified is (not a.is_stub and not a.is_provisional)
        if a.is_verified:
            verified += 1
        if a.is_provisional:
            provisional += 1
        if a.is_stub:
            stubs += 1
    assert verified > 0
    assert provisional > 0
    assert stubs > 0

