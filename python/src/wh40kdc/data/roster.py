"""Whole-army roster legality: the per-unit loadout check plus the nine
army-construction dimensions layered over it (enhancements, leader attachment,
points, detachment points, force disposition, detachment tags/restrictions,
warlord, unit minimums).

A roster is legal iff its ``army`` list has no ``error``-severity entries and
every ``units[].violations`` is empty (force-disposition advisories are
``warn`` — provisional 11e data).

Python mirror of the roster-legality half of ``tools/src/data/roster-resolve.ts``
(``validateRosterCore`` / ``checkRoster``).
"""

from __future__ import annotations

from typing import Any

from wh40kdc.data.attachment_gates import attachment_gates_hold
from wh40kdc.data.battle_sizes import (
    detachment_cap_for_battle_size,
    enhancement_limit_for_battle_size,
    points_limit_for_battle_size,
    unit_limit_for_battle_size,
)
from wh40kdc.data.dataset import Dataset
from wh40kdc.data.enhancement_eligibility import (
    equipable_by_non_character,
    meets_enhancement_groups,
    missing_required_abilities,
    missing_required_wargear,
)
from wh40kdc.data.list_keywords import list_building_keyword_changes, with_keyword_changes
from wh40kdc.data.pricing import host_unit_points, wargear_points
from wh40kdc.data.roster_allies import (
    AllyMember,
    ally_keyword_limit_violations,
    ally_pool_violations,
    attribute_allies,
)
from wh40kdc.data.roster_chapter import chapter_mismatches
from wh40kdc.data.roster_warlord import warlord_violations

#: Army-construction violation codes (distinct from per-unit loadout codes).
ROSTER_VIOLATION_CODES = (
    "enhancement-wrong-detachment",
    "enhancement-on-non-character",
    "enhancement-on-epic-hero",
    "enhancement-on-excluded-model",
    "enhancement-keyword-mismatch",
    "enhancement-missing-ability",
    "enhancement-missing-wargear",
    "enhancement-bearer-cannot-be-warlord",
    "enhancement-excluded-keyword",
    "enhancement-over-max-targets",
    "leader-attachment-illegal",
    "leader-must-attach",
    "points-over-limit",
    "detachment-points-over",
    "disposition-not-picked",
    "disposition-invalid",
    "detachment-tag-conflict",
    "detachment-restriction-required",
    "detachment-restriction-excluded",
    "unit-excluded-from-faction",
    "unit-chapter-mismatch",
    "unit-not-allowed",
    "no-warlord",
    "multiple-warlords",
    "warlord-not-mandated",
    "cannot-be-warlord",
    "warlord-not-character",
    "warlord-not-supreme-commander",
    "detachment-excluded-datasheet",
    "keyword-limit-exceeded",
    "unit-limit-exceeded",
    "enhancement-limit-exceeded",
    "ally-pool-not-offered",
    "ally-points-over-limit",
    "ally-cannot-be-warlord",
    "ally-cannot-take-enhancements",
    "ally-keyword-limit-exceeded",
    "ally-keyword-limits-exclusive",
    "ally-battleline-ratio-exceeded",
    "unit-minimum-unmet",
)


def _unit_keyword_set(
    unit: dict[str, Any],
    army_keywords: list[str],
    army_keyword_set: set[str],
    detachment_ids: list[str],
    keyword_overrides: list[str] | None = None,
    replaced: bool = False,
) -> set[str]:
    """Return the roster-contextual keyword set used by construction checks.

    A unit included through an allied rule that replaces Faction keywords
    (``replaced``) carries the army's Faction keywords instead of its own.
    """
    faction_keywords = unit.get("faction_keywords") or []
    owned = set(unit.get("keywords") or []) | (set() if replaced else set(faction_keywords))
    owned.add(unit.get("name"))
    if army_keyword_set and (
        replaced or all(keyword in army_keyword_set for keyword in faction_keywords)
    ):
        owned.update(army_keywords)
    for grant in unit.get("conditional_keywords") or []:
        # A keyword-choice option is the unit's only when the roster takes it (keyword overrides).
        if grant.get("choice_group") is not None:
            continue
        required_detachment_id = grant.get("required_detachment_id")
        if required_detachment_id and required_detachment_id not in detachment_ids:
            continue
        required_faction_keyword = grant.get("required_faction_keyword")
        if required_faction_keyword and required_faction_keyword not in army_keyword_set:
            continue
        owned.add(grant["keyword"])
    owned.update(keyword_overrides or [])
    return owned


def _is_character(unit: dict[str, Any]) -> bool:
    role = unit.get("role")
    return role in ("character", "epic-hero") or "Character" in (unit.get("keywords") or [])


def validate_roster_core(spec: dict[str, Any], dataset: Dataset) -> dict[str, Any]:
    """The shared roster-legality core. Runs the per-unit loadout check on every
    resolved unit, then the nine army-construction dimensions.

    ``spec`` keys: ``faction_id`` (str | None), ``battle_size`` (str | None),
    ``force_disposition`` (str | None), ``detachment_ids`` (list[str]), and
    ``units`` — a list of dicts with ``unit_id``, ``model_count``,
    ``is_warlord`` (bool), ``enhancement_id`` (str | None),
    ``leader_bodyguard_id`` (str | None), and ``counts`` (id → int). A
    unit-scoped violation's ``unitIndex`` indexes ``spec["units"]``.

    Returns ``{"units": [UnitLegality], "army": [RosterViolation]}``.
    """
    faction_id = spec.get("faction_id")
    spec_units: list[dict[str, Any]] = spec.get("units") or []
    detachment_ids: list[str] = spec.get("detachment_ids") or []

    army: list[dict[str, Any]] = []

    def push(
        severity: str,
        code: str,
        id_: str,
        message: str,
        unit_index: int | None = None,
    ) -> None:
        army.append(
            {
                "code": code,
                "id": id_,
                "message": message,
                "unitIndex": unit_index,
                "severity": severity,
            }
        )

    def err(code: str, id_: str, message: str, unit_index: int | None = None) -> None:
        push("error", code, id_, message, unit_index)

    def resolve_unit(unit_id: str) -> Any:
        if not unit_id:
            return None
        if faction_id:
            scoped = dataset.units.get_in_faction(unit_id, faction_id)
            if scoped is not None:
                return scoped
        return dataset.units.get_any(unit_id)

    # The army faction's keywords ([Imperium, Adeptus Astartes, Blood Angels]
    # for a chapter): every unit in the faction's pool owns them — the
    # <CHAPTER>-style keyword that chapter-shared datasheet records can't
    # carry. Granted with the same subset rule that scopes a chapter's unit
    # pool, so allied units never gain them.
    army_keywords: list[str] = []
    if faction_id:
        army_faction = dataset.factions.get(faction_id)
        if army_faction is not None:
            army_keywords = list(army_faction.raw.get("keywords") or [])
    army_keyword_set = set(army_keywords)

    views = [resolve_unit(u.get("unit_id") or "") for u in spec_units]
    allies = attribute_allies(dataset, faction_id, detachment_ids, army_keyword_set, views)
    # Raw records of units whose allied rule replaces their Faction keywords.
    # Attribution depends only on the resolved unit, so every roster entry of
    # one record shares it.
    replaced_raw = {
        id(views[idx].raw) for idx, rule in allies.items() if rule.get("replaces_faction_keywords")
    }

    def _keyword_set(
        unit: dict[str, Any],
        army_keywords: list[str],
        army_keyword_set: set[str],
        detachment_ids: list[str],
        keyword_overrides: list[str] | None = None,
    ) -> set[str]:
        return _unit_keyword_set(
            unit,
            army_keywords,
            army_keyword_set,
            detachment_ids,
            keyword_overrides,
            replaced=id(unit) in replaced_raw,
        )

    def attached_to_keywords(su: dict[str, Any]) -> set[str] | None:
        """The roster keywords of the unit ``su`` attaches to as a leader or support character."""
        bodyguard_id = su.get("leader_bodyguard_id")
        if not bodyguard_id:
            return None
        idx = next((i for i, u in enumerate(spec_units) if u.get("unit_id") == bodyguard_id), -1)
        bodyguard = views[idx] if idx >= 0 else resolve_unit(bodyguard_id)
        if bodyguard is None:
            return None
        overrides = (spec_units[idx].get("keyword_overrides") or []) if idx >= 0 else []
        return _keyword_set(
            bodyguard.raw, army_keywords, army_keyword_set, detachment_ids, overrides
        )

    # --- Per-unit loadout (reuse the tier/bounds checker). --------------------
    units: list[dict[str, Any]] = []
    for idx, su in enumerate(spec_units):
        view = views[idx]
        if view is None:
            continue
        model_count = su.get("model_count") or 0
        units.append(
            {
                "unitId": view.id,
                "unitIndex": idx,
                "modelCount": model_count,
                "violations": dataset.loadout_of(view.raw).check(
                    model_count, su.get("counts") or {}
                ),
            }
        )

    # Shared detachment ids (Codex chapters) resolve within the roster's
    # faction; fall back first-wins when the spec names no faction.
    detachments = [
        d
        for d in (
            (dataset.detachments.get_in_faction(id_, faction_id) if faction_id else None)
            or dataset.detachments.get_any(id_)
            for id_ in detachment_ids
        )
        if d is not None
    ]
    # --- Enhancements: per-unit eligibility + army-wide uniqueness. -----------
    enh_uses: dict[str, int] = {}
    for idx, su in enumerate(spec_units):
        enhancement_id = su.get("enhancement_id")
        if not enhancement_id:
            continue
        enh_uses[enhancement_id] = enh_uses.get(enhancement_id, 0) + 1
        enh = dataset.enhancements.get(enhancement_id)
        view = views[idx]
        if enh is None or view is None:
            continue
        if enh.get("detachment_id") not in detachment_ids:
            err(
                "enhancement-wrong-detachment",
                enh["id"],
                f"{enh['id']} is not from a detachment in this roster",
                idx,
            )
        overrides = su.get("keyword_overrides") or []
        if (
            not _is_character(view.raw)
            and "Character" not in overrides
            and not equipable_by_non_character(enh)
        ):
            err(
                "enhancement-on-non-character",
                enh["id"],
                f"{enh['id']} can only be taken by a Character",
                idx,
            )
        kws = _keyword_set(
            view.raw,
            army_keywords,
            army_keyword_set,
            detachment_ids,
            overrides,
        )
        # 11e Select Enhancements: EPIC HERO models cannot be given Enhancements
        # (Upgrades included) unless the enhancement says an Epic Hero may take it.
        # Mirror of TS ``enhancement-on-epic-hero``.
        if (view.raw.get("role") == "epic-hero" or "Epic Hero" in kws) and enh.get(
            "equipable_by_epic_hero"
        ) is not True:
            err(
                "enhancement-on-epic-hero",
                enh["id"],
                f"{enh['id']} cannot be given to Epic Hero {view.id}",
                idx,
            )
        if enh.get("bearer_cannot_be_warlord") is True and su.get("is_warlord") is True:
            err(
                "enhancement-bearer-cannot-be-warlord",
                enh["id"],
                f"{view.id} carries {enh['id']} and cannot be the Warlord",
                idx,
            )
        missing_wargear = missing_required_wargear(enh, su.get("counts") or {})
        if missing_wargear:
            err(
                "enhancement-missing-wargear",
                enh["id"],
                f"{view.id} lacks the {', '.join(missing_wargear)} {enh['id']} requires",
                idx,
            )
        # A unit whose every model is ``excluded_from_enhancements`` has no model
        # that can carry the Enhancement. Mirror of TS ``enhancement-on-excluded-model``.
        rows = (dataset.unit_composition_of(view.raw) or {}).get("models") or []
        if rows and all(m.get("excluded_from_enhancements") is True for m in rows):
            err(
                "enhancement-on-excluded-model",
                enh["id"],
                f"{enh['id']} cannot be given to {view.id}: no model in it can take Enhancements",
                idx,
            )
        # Attachment is decided at list building, so keywords the bearer's own abilities change
        # while attached (a Painboss with Squighog Boyz loses INFANTRY) decide eligibility.
        has = with_keyword_changes(
            kws,
            list_building_keyword_changes(
                (ability.raw for ability in view.abilities), attached_to_keywords(su)
            ),
        )
        eligible = meets_enhancement_groups(enh, view.id, has)
        if not eligible:
            err(
                "enhancement-keyword-mismatch",
                enh["id"],
                f"{view.id} lacks an eligible keyword group for {enh['id']}",
                idx,
            )
        missing = missing_required_abilities(enh, view.raw.get("ability_ids"))
        if missing:
            err(
                "enhancement-missing-ability",
                enh["id"],
                f"{view.id} lacks the {', '.join(missing)} ability {enh['id']} requires",
                idx,
            )
        if any(has(k) for k in (enh.get("exclusion_keywords") or [])):
            err(
                "enhancement-excluded-keyword",
                enh["id"],
                f"{view.id} carries a keyword excluded by {enh['id']}",
                idx,
            )
    for enh_id, uses in enh_uses.items():
        max_targets = (dataset.enhancements.get(enh_id) or {}).get("max_targets")
        if max_targets is None:
            max_targets = 1
        if uses > max_targets:
            err(
                "enhancement-over-max-targets",
                enh_id,
                f"{enh_id} taken {uses} times, max {max_targets}",
            )

    present_unit_ids = {
        unit_id
        for su in spec_units
        if isinstance(unit_id := su.get("unit_id"), str)
    }

    # --- Leader attachment. ----------------------------------------------------
    for idx, su in enumerate(spec_units):
        view = views[idx]
        if view is None:
            continue
        leader_bodyguard_id = su.get("leader_bodyguard_id")
        if leader_bodyguard_id:
            # Eligibility is a reference check on a saved roster, not a listing: a
            # combat-patrol bodyguard stays eligible whatever mode the dataset lists.
            eligible_bodyguards = {
                v.id
                for v in dataset.for_game_mode("all").bodyguards_attachable_from(
                    view.id, present_unit_ids
                )
            }
            enhancement = (
                dataset.enhancements.get(su["enhancement_id"]) if su.get("enhancement_id") else None
            )
            granted = enhancement is not None and leader_bodyguard_id in (
                enhancement.get("attachment_bodyguard_ids") or []
            )
            if granted:
                eligible_bodyguards.add(leader_bodyguard_id)
            # Detachment and shared-keyword gates (Pactbound Zealots' Marks of Chaos) narrow
            # the eligible set; an enhancement's grant is not gated.
            leader_keywords = _keyword_set(
                view.raw,
                army_keywords,
                army_keyword_set,
                detachment_ids,
                su.get("keyword_overrides") or [],
            )
            bodyguard_keywords = attached_to_keywords(su) or set()
            gated = not granted and not attachment_gates_hold(
                dataset,
                view.id,
                leader_bodyguard_id,
                present_unit_ids,
                detachment_ids,
                leader_keywords.__contains__,
                bodyguard_keywords.__contains__,
            )
            if leader_bodyguard_id not in eligible_bodyguards or gated:
                err(
                    "leader-attachment-illegal",
                    view.id,
                    f"{view.id} cannot attach to {leader_bodyguard_id}",
                    idx,
                )
        elif dataset.effective_attachment_role(
            view.id, present_unit_ids, view.raw.get("faction_id")
        ) == "support" and (
            _is_character(view.raw) or "Character" in (su.get("keyword_overrides") or [])
        ):
            err(
                "leader-must-attach",
                view.id,
                f"{view.id} is a Support character and must attach to a unit",
                idx,
            )

    # --- Points total (ordinal-aware) + enhancement costs. --------------------
    # Host-aware: a foreign unit with an ``allied_points`` entry for this army
    # (Agents' Imperium price, a chapter's reprice of a shared datasheet)
    # prices from that entry, not its native table.
    roster_faction_view = dataset.factions.get(faction_id) if faction_id else None
    roster_faction = roster_faction_view.raw if roster_faction_view else None
    ordinals: dict[str, int] = {}
    unit_costs = [0] * len(spec_units)
    total = 0
    for idx, su in enumerate(spec_units):
        view = views[idx]
        if view is None:
            continue
        unit_id = su.get("unit_id") or ""
        ordinal = ordinals.get(unit_id, 0) + 1
        ordinals[unit_id] = ordinal
        cost = host_unit_points(
            view.raw, su.get("model_count") or 0, ordinal, roster_faction, detachment_ids
        )
        cost += wargear_points(view.raw, su.get("counts") or {})
        enhancement_id = su.get("enhancement_id")
        if enhancement_id:
            cost += (dataset.enhancements.get(enhancement_id) or {}).get("cost") or 0
        unit_costs[idx] = cost
        total += cost
    limit = points_limit_for_battle_size(spec.get("battle_size"))
    if limit is not None and total > limit:
        err("points-over-limit", "roster", f"army totals {total}, over the {limit} limit")

    # --- Detachment-point budget. ---------------------------------------------
    cap = detachment_cap_for_battle_size(spec.get("battle_size"))
    dp_used = sum((d.get("detachment_points") or 0) for d in detachments)
    if cap is not None and dp_used > cap:
        err(
            "detachment-points-over",
            "roster",
            f"detachments cost {dp_used} DP, over the {cap} budget",
        )

    # --- Force disposition (advisory / warn). ---------------------------------
    # Any selected detachment may grant the pick; detachments whose data does
    # not record force_dispositions are skipped, and when none record them the
    # check is inconclusive and stays silent.
    force_disposition = spec.get("force_disposition")
    if force_disposition is None:
        push("warn", "disposition-not-picked", "roster", "no Force Disposition selected")
    else:
        recorded = [d for d in detachments if d.get("force_dispositions") is not None]
        if recorded and not any(force_disposition in d["force_dispositions"] for d in recorded):
            push(
                "warn",
                "disposition-invalid",
                force_disposition,
                f"{force_disposition} is not offered by any selected detachment",
            )

    # --- Detachment tag uniqueness (one per shared tag). ----------------------
    tag_counts: dict[str, int] = {}
    for d in detachments:
        for t in d.get("tags") or []:
            tag_counts[t] = tag_counts.get(t, 0) + 1
    for tag, n in tag_counts.items():
        if n > 1:
            err("detachment-tag-conflict", tag, f"{n} detachments share the '{tag}' tag")

    # --- Detachment restrictions (required/excluded army keywords, per unit). -
    for d in detachments:
        restrictions = d.get("restrictions")
        if not restrictions:
            continue
        for idx, su in enumerate(spec_units):
            view = views[idx]
            if view is None:
                continue
            kws = _keyword_set(
                view.raw,
                army_keywords,
                army_keyword_set,
                detachment_ids,
                su.get("keyword_overrides") or [],
            )
            if any(k not in kws for k in (restrictions.get("required_keywords") or [])):
                err(
                    "detachment-restriction-required",
                    view.id,
                    f"{view.id} lacks a keyword required by {d['id']}",
                    idx,
                )
            if any(k in kws for k in (restrictions.get("excluded_keywords") or [])):
                err(
                    "detachment-restriction-excluded",
                    view.id,
                    f"{view.id} carries a keyword excluded by {d['id']}",
                    idx,
                )

    # --- Faction exclusions (a generic unit barred from this army's chapter). --
    # The shared Space Marine pool can't drop a generic datasheet for one chapter,
    # so a removed-without-replacement unit (e.g. Librarians for Black Templars)
    # carries ``excluded_faction_keywords``; it is illegal when the army's faction
    # keywords intersect that list. Mirror of TS ``unit-excluded-from-faction``.
    faction_view = dataset.factions.get(faction_id) if faction_id else None
    faction_keywords = set((faction_view.raw.get("keywords") if faction_view else None) or [])
    if faction_keywords:
        for idx, _su in enumerate(spec_units):
            view = views[idx]
            if view is None:
                continue
            barred = [
                k
                for k in (view.raw.get("excluded_faction_keywords") or [])
                if k in faction_keywords
            ]
            if barred:
                err(
                    "unit-excluded-from-faction",
                    view.id,
                    f"{view.id} cannot be taken by {faction_id} (barred by {', '.join(barred)})",
                    idx,
                )

    # --- Chapter cohesion (chapter-locked units the army may not take). --------
    # Mirror of TS ``unit-chapter-mismatch`` (``roster_chapter.py``).
    army_raw = faction_view.raw if faction_view else None
    parent_id = army_raw.get("parent_faction_id") if army_raw else None
    parent_view = dataset.factions.get(parent_id) if parent_id else None
    # Units included through an allied rule are judged by that rule, not by chapter.
    unit_keywords = [
        view.raw.get("faction_keywords") if view is not None and idx not in allies else None
        for idx, view in enumerate(views)
    ]
    children = [
        f.raw
        for f in dataset.factions.all
        if faction_id and f.raw.get("parent_faction_id") == faction_id
    ]
    for index, chapter_keywords in chapter_mismatches(
        army_raw, parent_view.raw if parent_view else None, children, unit_keywords
    ):
        view = views[index]
        err(
            "unit-chapter-mismatch",
            view.id,
            f"{view.id} belongs to {', '.join(chapter_keywords)}, not {faction_id}",
            index,
        )

    # --- Foreign units no offered allied rule admits. --------------------------
    # Mirror of TS ``unit-not-allowed``.
    if faction_id:

        def family(fid: str) -> str:
            f = dataset.factions.get(fid)
            return (f.raw.get("parent_faction_id") if f else None) or fid

        army_family = family(faction_id)
        for idx, view in enumerate(views):
            if view is None or idx in allies:
                continue
            owner = view.raw.get("faction_id") or ""
            if family(owner) == army_family:
                continue
            if all(k in army_keyword_set for k in view.raw.get("faction_keywords") or []):
                continue
            err(
                "unit-not-allowed",
                view.id,
                f"{view.id} is from {owner}, and no allied rule this army offers admits it",
                idx,
            )

    # --- Warlord present (exactly one). ---------------------------------------
    warlords = sum(1 for su in spec_units if su.get("is_warlord") is True)
    if warlords == 0:
        err("no-warlord", "roster", "army has no warlord")
    elif warlords > 1:
        err("multiple-warlords", "roster", f"army has {warlords} warlords")

    # --- Detachment Warlord requirement (e.g. Devoted of Ynnead). -------------
    # Checked only when a Warlord is chosen; a missing one is ``no-warlord`` above.
    for d in detachments:
        mandated = d.get("mandatory_warlord_datasheet_ids") or []
        if not mandated or warlords == 0:
            continue
        if not any(
            su.get("is_warlord") is True and (su.get("unit_id") or "") in mandated
            for su in spec_units
        ):
            err(
                "warlord-not-mandated",
                d["id"],
                f"{d['id']} requires the Warlord to be one of: {', '.join(mandated)}",
            )

    # --- Warlord eligibility (per-model Warlord flags, CHARACTER, Supreme Commander).
    detachment_warlords = {
        uid
        for d in detachments
        for uid in (d.get("mandatory_warlord_datasheet_ids") or [])
        + (d.get("granted_warlord_datasheet_ids") or [])
    }
    warlord_units: list[dict[str, Any] | None] = []
    for idx, su in enumerate(spec_units):
        view = views[idx]
        if view is None:
            warlord_units.append(None)
            continue
        overrides = su.get("keyword_overrides") or []
        kws = _keyword_set(view.raw, army_keywords, army_keyword_set, detachment_ids, overrides)
        warlord_units.append(
            {
                "unit_id": view.id,
                "is_warlord": su.get("is_warlord") is True,
                "is_character": _is_character(view.raw) or "Character" in kws,
                "rows": (dataset.unit_composition_of(view.raw) or {}).get("models") or [],
            }
        )
    for code, id_, message, unit_index in warlord_violations(warlord_units, detachment_warlords):
        err(code, id_, message, unit_index)

    # --- Detachment datasheet exclusions (e.g. Shadow Legion). ----------------
    for d in detachments:
        excluded = d.get("excluded_datasheet_ids") or []
        for idx, su in enumerate(spec_units):
            unit_id = su.get("unit_id") or ""
            if unit_id in excluded:
                err(
                    "detachment-excluded-datasheet",
                    unit_id,
                    f"{unit_id} cannot be included with {d['id']}",
                    idx,
                )

    # --- Unit limit per datasheet (11e Select Battle Size). -------------------
    # Mirror of TS ``unit-limit-exceeded``: incursion 2 / strike-force 3, doubled
    # for BATTLELINE (incl. detachment-granted) and DEDICATED TRANSPORT units;
    # every EPIC HERO is limited to 1.
    unit_limit = unit_limit_for_battle_size(spec.get("battle_size"))
    copies: dict[str, list[int]] = {}
    for idx, view in enumerate(views):
        if view is None:
            continue
        kws = _keyword_set(
            view.raw,
            army_keywords,
            army_keyword_set,
            detachment_ids,
            spec_units[idx].get("keyword_overrides") or [],
        )
        role = view.raw.get("role")
        copy_limit: int | None
        if role == "epic-hero" or "Epic Hero" in kws:
            copy_limit = 1
        elif unit_limit is not None and (
            role in ("battleline", "dedicated-transport")
            or "Battleline" in kws
            or "Dedicated Transport" in kws
        ):
            copy_limit = unit_limit * 2
        else:
            copy_limit = unit_limit
        if copy_limit is None:
            continue
        entry = copies.setdefault(view.id, [0, copy_limit])
        entry[0] += 1
        entry[1] = max(entry[1], copy_limit)
    for uid, (count, cap_n) in copies.items():
        if count > cap_n:
            err(
                "unit-limit-exceeded",
                uid,
                f"army includes {count} {uid} units, over the limit of {cap_n}",
            )

    # --- Enhancement limit (incursion 2, strike-force 4), distinct choices. ---
    enhancement_limit = enhancement_limit_for_battle_size(spec.get("battle_size"))
    # An enhancement whose record sets ``counts_toward_enhancement_limit: false`` is not counted.
    chosen = {
        enhancement_id
        for su in spec_units
        if (enhancement_id := su.get("enhancement_id"))
        and (dataset.enhancements.get(enhancement_id) or {}).get("counts_toward_enhancement_limit")
        is not False
    }
    if enhancement_limit is not None and len(chosen) > enhancement_limit:
        err(
            "enhancement-limit-exceeded",
            "roster",
            f"army takes {len(chosen)} Enhancements, over the limit of {enhancement_limit}",
        )

    # --- Army-wide keyword caps (faction ``keyword_limits``). -----------------
    # Mirror of TS ``keyword-limit-exceeded``: a unit counts when it carries every
    # keyword and none of the exempt faction keywords; a selected detachment's
    # override for the same keyword set replaces ``max`` (largest wins).
    for kl in (roster_faction or {}).get("keyword_limits") or []:
        keys = sorted(kl["keywords"])
        cap = kl["max"]
        overridden = False
        for d in detachments:
            for o in d.get("keyword_limit_overrides") or []:
                if sorted(o["keywords"]) == keys:
                    cap = max(cap, o["max"]) if overridden else o["max"]
                    overridden = True
        exempt = set(kl.get("exempt_faction_keywords") or [])
        counted = [
            _keyword_set(
                view.raw,
                army_keywords,
                army_keyword_set,
                detachment_ids,
                spec_units[idx].get("keyword_overrides") or [],
            )
            for idx, view in enumerate(views)
            if view is not None and not (exempt & set(view.raw.get("faction_keywords") or []))
        ]
        # ``units``: units carrying every keyword. ``alternatives``: distinct
        # keywords present on any unit (Farsight / Ethereal).
        if kl.get("mode") == "alternatives":
            count = sum(1 for k in keys if any(k in kws for kws in counted))
        else:
            count = sum(1 for kws in counted if all(k in kws for k in keys))
        if count > cap:
            id_ = "+".join(keys)
            err(
                "keyword-limit-exceeded",
                id_,
                f"army includes {count} of {id_}, over the limit of {cap}",
            )

    # --- Allied pools: the offer gate of exclusive pools, then every pool's caps and locks.
    # Mirror of TS: an exclusive pool's units must come through an offered rule
    # (``allies_for``); foreign units count against the rule ``attribute_allies``
    # assigns them. Each pool's points cap, Warlord/Enhancement locks and
    # Battleline ratio apply to its members (a selected detachment's mandatory or
    # granted Warlord datasheets lift the Warlord lock); keyword caps apply to the
    # attributed pools.
    offered = (
        {r["id"] for r in dataset.allies_for(faction_id, detachment_ids)} if faction_id else set()
    )
    pools: list[tuple[dict[str, Any], list[int]]] = []
    for rule in dataset.allied_rules.all if faction_id else []:
        if not rule.get("exclusive") or rule.get("source_faction_id") != faction_id:
            continue
        pool = set(rule.get("source_datasheet_ids") or [])
        members = [
            idx
            for idx, su in enumerate(spec_units)
            if views[idx] is not None
            and views[idx].raw.get("faction_id") == faction_id
            and (su.get("unit_id") or "") in pool
        ]
        if not members:
            continue
        if rule["id"] not in offered:
            for idx in members:
                uid = spec_units[idx].get("unit_id") or ""
                err(
                    "ally-pool-not-offered",
                    uid,
                    f"{uid} is only available through {rule['id']}, which this army does not offer",
                    idx,
                )
        pools.append((rule, members))
    by_rule: dict[str, tuple[dict[str, Any], list[int]]] = {}
    for idx, rule in sorted(allies.items()):
        by_rule.setdefault(rule["id"], (rule, []))[1].append(idx)
    pools.extend(by_rule.values())

    def _ally_member(idx: int) -> AllyMember:
        su = spec_units[idx]
        raw = views[idx].raw
        kws = _keyword_set(
            raw,
            army_keywords,
            army_keyword_set,
            detachment_ids,
            su.get("keyword_overrides") or [],
        )
        return AllyMember(
            unit_id=su.get("unit_id") or "",
            unit_index=idx,
            cost=unit_costs[idx],
            is_warlord=su.get("is_warlord") is True,
            has_enhancement=bool(su.get("enhancement_id")),
            battleline=raw.get("role") == "battleline"
            or any(k.lower() == "battleline" for k in kws),
            keywords=kws,
        )

    for rule, idxs in pools:
        ally_members = [_ally_member(idx) for idx in idxs]
        for code, id_, message, unit_index in ally_pool_violations(
            rule, ally_members, spec.get("battle_size"), detachment_warlords
        ):
            err(code, id_, message, unit_index)
        if rule.get("exclusive"):
            continue
        for code, id_, message in ally_keyword_limit_violations(
            rule, [m.keywords for m in ally_members], spec.get("battle_size")
        ):
            err(code, id_, message)

    # --- Unit minimums (e.g. Houndpack: 3+ WAR DOG units). --------------------
    for d in detachments:
        for um in d.get("unit_minimums") or []:
            count = sum(
                1
                for idx, view in enumerate(views)
                if view is not None
                and um["keyword"]
                in _keyword_set(
                    view.raw,
                    army_keywords,
                    army_keyword_set,
                    detachment_ids,
                    spec_units[idx].get("keyword_overrides") or [],
                )
            )
            if count < um["min"]:
                err(
                    "unit-minimum-unmet",
                    um["keyword"],
                    f"{d['id']} requires {um['min']}+ {um['keyword']} units, found {count}",
                )

    army.sort(key=lambda v: (v["code"], v["id"]))
    return {"units": units, "army": army}


def check_roster(roster: dict[str, Any], dataset: Dataset) -> dict[str, Any]:
    """Whole-army legality for a resolved ``Roster`` dict. Lowers it to the
    normalised spec :func:`validate_roster_core` consumes (mirror of TS
    ``checkRoster``)."""
    units = []
    for u in roster.get("units") or []:
        counts: dict[str, int] = {}
        for w in u.get("wargear") or []:
            wid = w.get("ref", {}).get("id")
            if wid is None:
                continue
            counts[wid] = counts.get(wid, 0) + w.get("count", 0)
        leader_attachment = u.get("leader_attachment")
        leader_bodyguard_id = (
            leader_attachment.get("bodyguard_ref", {}).get("id") if leader_attachment else None
        )
        enhancement = u.get("enhancement")
        units.append(
            {
                "unit_id": (u.get("ref") or {}).get("id") or "",
                "model_count": u.get("model_count") or 0,
                "is_warlord": u.get("is_warlord") is True,
                "enhancement_id": enhancement.get("id") if enhancement else None,
                "leader_bodyguard_id": leader_bodyguard_id,
                "keyword_overrides": u.get("keyword_overrides") or [],
                "counts": counts,
            }
        )
    spec = {
        "faction_id": roster.get("faction_id"),
        "battle_size": roster.get("battle_size"),
        "force_disposition": roster.get("force_disposition"),
        "detachment_ids": [
            d["ref"]["id"]
            for d in (roster.get("detachments") or [])
            if (d.get("ref") or {}).get("id") is not None
        ],
        "units": units,
    }
    return validate_roster_core(spec, dataset)
