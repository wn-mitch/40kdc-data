"""``Dataset`` ties the embedded records together.

It owns every :class:`~wh40kdc.data.collection.Collection`, builds the
cross-entity indexes once, and is the hub the linked views resolve against.

A ``Dataset`` is a view with a game mode (:data:`GameModeView`). Listings of
the game-mode scoped record types (units, weapons, detachments, enhancements,
stratagems, wargear options, unit compositions) and the reverse listings over
them show only records in that mode; id lookups resolve every record in every
view. :meth:`Dataset.for_game_mode` returns a view over the same records and
indexes; entity views reached from it link back into it.

Python mirror of ``tools/src/data/dataset.ts``.
"""

from __future__ import annotations

import json
from typing import Any, TypedDict

from wh40kdc.data.ability_refs import unit_ability_ids
from wh40kdc.data.bundle import RawData, empty_raw_data, raw_data
from wh40kdc.data.collection import (
    DEFAULT_GAME_MODE,
    Collection,
    GameModeView,
    check_game_mode,
    id_collection,
    in_game_mode,
)
from wh40kdc.data.entities import (
    AbilityView,
    FactionView,
    UnitView,
    WeaponKeywordView,
    WeaponView,
)
from wh40kdc.data.unit_loadout import UnitLoadout, unit_loadout
from wh40kdc.share import embedded_registry_aliases

_MORTAL_PHASES = ("command", "movement", "shooting", "charge", "fight")


def _push_levers(
    levers: dict[str, Any],
    activatable: list[dict[str, Any]],
    ability: Any,
    source: dict[str, Any],
    secondary_cost: dict[str, Any] | None = None,
) -> None:
    """Append each of an ability's activatables to ``levers`` as an opt-in lever (first id
    wins) with the pools it names, leaving out cap raises and stance-gated ones. Mirrors the
    ``levers`` sink of TS ``collectBuffs``."""
    from wh40kdc.data.lever_providers import lever_from_activatable

    for act in activatable:
        if act.get("capRaise") or act.get("requiresOption") or act.get("excludesOption"):
            continue
        if any(lever["id"] == act["id"] for lever in levers["buffs"]):
            continue
        label = f"{ability.name} — {act['label']}"
        lever = lever_from_activatable(act, label, source)
        # The caller pays an opted-in Stratagem's cost; its secondary effect's extra CP rides on
        # that option.
        if act.get("secondary") and secondary_cost:
            lever["cost"] = secondary_cost
        levers["buffs"].append(lever)
        pools = ([act["group"]] if act.get("group") else []) + list(act.get("groups") or [])
        for group in pools:
            if not any(existing["id"] == group["id"] for existing in levers["groups"]):
                levers["groups"].append(
                    {
                        "id": group["id"],
                        "abilityId": ability.id,
                        "label": ability.name,
                        "maxActivations": group["maxActivations"],
                    }
                )


def _buff_source_from_eligible(entry: dict[str, Any]) -> dict[str, Any]:
    """Map an eligible-ability entry back to the BuffSource the translator
    expects."""
    ability_id = entry["ability"].id
    kind = entry["source"]["kind"]
    if kind == "attached":
        return {
            "kind": "ability",
            "abilityId": ability_id,
            "abilityKind": "attached",
            "sourceUnitId": entry["source"]["unitId"],
        }
    if kind == "support":
        return {
            "kind": "ability",
            "abilityId": ability_id,
            "abilityKind": "support",
            "sourceUnitId": entry["source"]["sourceUnitId"],
        }
    if kind == "detachment-stratagem":
        source: dict[str, Any] = {
            "kind": "ability",
            "abilityId": ability_id,
            "abilityKind": "detachment-stratagem",
        }
        if entry["source"].get("selectsModel"):
            source["selectsModel"] = True
        return source
    return {"kind": "ability", "abilityId": ability_id, "abilityKind": kind}


class ReactiveTrigger(TypedDict):
    """One reactive ability resolved for event dispatch.

    Names the ability's id, the game event its ``trigger`` fires on, the unit
    ids that list the ability (sorted; empty for faction/detachment-rule
    abilities no unit references directly), and the full ``trigger`` block.

    Python mirror of TS ``ReactiveTrigger``.
    """

    ability_id: str
    event: str
    unit_ids: list[str]
    trigger: dict[str, Any]


def _game_modes_of(record: dict[str, Any]) -> list[str] | None:
    """A game-mode scoped record's authored ``game_modes`` (``None`` when omitted)."""
    return record.get("game_modes")


def _conditional_group_applies(group: dict[str, Any], roster_unit_ids: set[str]) -> bool:
    """Whether a conditional attachment group applies to this roster."""
    return set(group.get("required_roster_unit_ids") or []).issubset(roster_unit_ids) and not (
        set(group.get("excluded_roster_unit_ids") or []) & roster_unit_ids
    )


def _eligible_bodyguard_ids(
    attachment: dict[str, Any], roster_unit_ids: set[str] | None
) -> list[str]:
    """The attachment's flat ids plus roster-applicable conditional ids.

    With no roster context, every conditional group is possible and contributes
    to the browseable union.
    """
    ids = list(attachment.get("eligible_bodyguard_ids") or [])
    for group in attachment.get("conditional_groups") or []:
        if roster_unit_ids is None or _conditional_group_applies(group, roster_unit_ids):
            ids.extend(group.get("eligible_bodyguard_ids") or [])
    return ids


def _matches_bodyguard_keywords(la: dict[str, Any], unit: dict[str, Any]) -> bool:
    """Whether ``unit`` satisfies an attachment entry's optional keyword eligibility.

    True when the unit's keyword set (``keywords`` ∪ ``faction_keywords``,
    case-insensitive) contains ALL of ``eligible_bodyguard_keywords``. Absent or
    empty keywords never match (the entry then relies solely on
    ``eligible_bodyguard_ids``). Mirror of TS ``matchesBodyguardKeywords``.
    """
    req = la.get("eligible_bodyguard_keywords") or []
    if not req:
        return False
    have = {k.lower() for k in (unit.get("keywords") or []) + (unit.get("faction_keywords") or [])}
    return all(k.lower() in have for k in req)


class Dataset:
    """The whole dataset, with linked accessors over every entity collection."""

    def __init__(self, raw: RawData | None = None, game_mode: str = DEFAULT_GAME_MODE) -> None:
        """Index ``raw`` (empty when ``None``) as the ``game_mode`` view.

        Raises ``ValueError`` for an unknown ``game_mode``.
        """
        mode = check_game_mode(game_mode)
        if raw is None:
            raw = empty_raw_data()
        self._game_mode: GameModeView = mode
        # Every view of this data, by mode; one dict shared by all of them so
        # for_game_mode on any view reuses its siblings.
        self._views: dict[GameModeView, Dataset] = {mode: self}

        # Richly-linked collections.
        self.units: Collection[dict[str, Any], UnitView] = Collection(
            raw["units"],
            id_of=lambda u: u["id"],
            external_refs_of=lambda u: u.get("external_refs"),
            # The same unit id is shared across factions (e.g.
            # ministorum-priest); keep each faction's copy, collapse only true
            # within-faction duplicates.
            dedupe_key_of=lambda u: f"{u['faction_id']}::{u['id']}",
            name_of=lambda u: u.get("name"),
            aliases_of=lambda u: u.get("aliases"),
            faction_of=lambda u: u.get("faction_id"),
            # Per-faction copies genuinely diverge (points, keywords,
            # profiles), so a faction-less get() of a shared id is a bug —
            # mirror of the TS guard.
            guard_unscoped=True,
            entity_label="unit",
            game_modes_of=_game_modes_of,
            game_mode=mode,
            wrap=lambda u: UnitView(u, self),
        )
        self.weapons: Collection[dict[str, Any], WeaponView] = Collection(
            raw["weapons"],
            id_of=lambda w: w["id"],
            external_refs_of=lambda w: w.get("external_refs"),
            name_of=lambda w: w.get("name"),
            # A bare weapon id is shared across factions with divergent stats; key
            # on (faction_id, id) so every faction's copy is kept and a unit
            # resolves its own faction's weapon (issue #59), not whichever bundled
            # first.
            dedupe_key_of=lambda w: f"{w.get('faction_id', '')}::{w['id']}",
            faction_of=lambda w: w.get("faction_id"),
            # Per-faction copies diverge (stats), so a faction-less get() of a
            # shared id is a bug — catalog/import callsites that genuinely lack
            # faction context opt out via get_any.
            guard_unscoped=True,
            entity_label="weapon",
            game_modes_of=_game_modes_of,
            game_mode=mode,
            wrap=lambda w: WeaponView(w, self),
        )
        self.weapon_keywords: Collection[dict[str, Any], WeaponKeywordView] = Collection(
            raw["weapon_keywords"],
            id_of=lambda k: k["id"],
            name_of=lambda k: k.get("name"),
            wrap=lambda k: WeaponKeywordView(k, self),
        )
        self.factions: Collection[dict[str, Any], FactionView] = Collection(
            raw["factions"],
            id_of=lambda f: f["id"],
            external_refs_of=lambda f: f.get("external_refs"),
            name_of=lambda f: f.get("name"),
            # Factions answer to alternate names ("Space Marines" for Adeptus
            # Astartes) as exact matches, ahead of the substring fallback.
            aliases_of=lambda f: f.get("aliases"),
            id_aliases=embedded_registry_aliases(),
            wrap=lambda f: FactionView(f, self),
        )
        # Ability ids are unique across the dataset (`<name>-<faction>`; core rules bare),
        # so a plain get() is exact. An old bare faction id resolves to nothing.
        self.abilities: Collection[dict[str, Any], AbilityView] = Collection(
            raw["abilities"],
            id_of=lambda a: a["ability_id"],
            name_of=lambda a: a.get("name"),
            faction_of=lambda a: a.get("faction_id"),
            entity_label="ability",
            wrap=lambda a: AbilityView(a, self),
        )

        # Id-bearing collections without bespoke views (records returned as-is).
        self.target_profiles = id_collection(raw["target_profiles"], lambda p: p.get("faction_id"))
        # The generic Codex Space Marine detachments are replicated into every
        # Codex-compatible chapter/supplement view (shared id, distinct faction);
        # keep each faction's copy, collapse only within-faction dupes — mirroring
        # the unit collection. Use by_faction / get_in_faction with a known faction.
        self.detachments = Collection(
            raw["detachments"],
            id_of=lambda d: d["id"],
            external_refs_of=lambda d: d.get("external_refs"),
            name_of=lambda d: d.get("name"),
            dedupe_key_of=lambda d: f"{d['faction_id']}::{d['id']}",
            faction_of=lambda d: d.get("faction_id"),
            id_aliases=embedded_registry_aliases(),
            # Shared detachments diverge per chapter (detachment_rule_id,
            # stratagem_ids, enhancement_ids, detachment_points) — same guard
            # as units.
            guard_unscoped=True,
            entity_label="detachment",
            game_modes_of=_game_modes_of,
            game_mode=mode,
            wrap=lambda d: d,
        )
        # Allied rules aren't owned by one faction; allies_for matches on army_keywords_any.
        self.allied_rules = id_collection(raw["allied_rules"])
        self.enhancements = id_collection(
            raw["enhancements"], game_modes_of=_game_modes_of
        ).with_game_mode(mode)
        self.stratagems = id_collection(
            raw["stratagems"], game_modes_of=_game_modes_of
        ).with_game_mode(mode)
        self.wargear_options = id_collection(
            raw["wargear_options"], game_modes_of=_game_modes_of
        ).with_game_mode(mode)
        self.wargear = id_collection(raw["wargear"])
        self.missions = id_collection(raw["missions"])
        self.mission_matchups = id_collection(raw["mission_matchups"])
        self.mission_cards = id_collection(raw["mission_cards"])
        self.deployment_patterns = id_collection(raw["deployment_patterns"])
        self.force_dispositions = id_collection(raw["force_dispositions"])
        self.keyword_choice_groups = id_collection(raw["keyword_choice_groups"])
        self.terrain_templates = id_collection(raw["terrain_templates"])
        self.terrain_layouts = id_collection(raw["terrain_layouts"])
        self.hull_shapes = id_collection(raw["hull_shapes"])
        self.resource_pools = id_collection(raw["resource_pools"])

        # Id-less collections, exposed as plain lists.
        self.leader_attachments: list[dict[str, Any]] = raw["leader_attachments"]
        # Every unit composition whatever its mode; unit_compositions lists this
        # view's mode.
        self._all_unit_compositions: list[dict[str, Any]] = raw["unit_compositions"]
        self.unit_compositions: list[dict[str, Any]] = self._compositions_in(mode)
        self.game_versions: list[dict[str, Any]] = raw["game_versions"]
        self.interaction_flags: list[dict[str, Any]] = raw["interaction_flags"]
        self.phase_mappings: list[dict[str, Any]] = raw["phase_mappings"]

        # (unit id, faction id) → its composition row; first-wins on duplicates, as
        # the linear search it replaces returned the first hit.
        self._composition_by_unit: dict[tuple[Any, Any], dict[str, Any]] = {}
        # `faction_id::unit_id` → its loadout view, shared across game-mode views.
        self._loadout_by_unit: dict[str, UnitLoadout] = {}
        for c in self._all_unit_compositions:
            self._composition_by_unit.setdefault((c.get("unit_id"), c.get("faction_id")), c)

        # `source_type:source_id` → unioned phases.
        self._phase_index: dict[str, list[str]] = {}
        # ability id → units that list it.
        self._units_by_ability: dict[str, list[dict[str, Any]]] = {}
        # weapon id → units that list it.
        self._units_by_weapon: dict[str, list[dict[str, Any]]] = {}
        # weapon-keyword id → weapons whose profiles reference it.
        self._weapons_by_keyword: dict[str, list[dict[str, Any]]] = {}
        # lowercased keyword → units carrying it (keywords ∪ faction_keywords).
        self._units_by_keyword: dict[str, list[dict[str, Any]]] = {}
        # unit id → wargear options authored for it (declared order preserved).
        self._wargear_options_by_unit: dict[str, list[dict[str, Any]]] = {}

        self._build_indexes(raw)

    @staticmethod
    def embedded() -> Dataset:
        """The matched-play view of the dataset built from the package's embedded data."""
        return Dataset(raw_data())

    @property
    def game_mode(self) -> GameModeView:
        """The game mode this view lists (``"all"`` lists every record)."""
        return self._game_mode

    def for_game_mode(self, mode: str) -> Dataset:
        """This data viewed in ``mode`` (a game-mode id, or ``"all"``).

        The view shares this dataset's records and indexes (nothing is reparsed or
        copied) and is cached per mode. Raises ``ValueError`` for an unknown mode.
        """
        checked = check_game_mode(mode)
        cached = self._views.get(checked)
        if cached is not None:
            return cached
        view = Dataset.__new__(Dataset)
        view.__dict__.update(self.__dict__)
        view._game_mode = checked
        # Linked entity views rebind to the new view so navigation stays in it.
        view.units = self.units.with_game_mode(checked, lambda u: UnitView(u, view))
        view.weapons = self.weapons.with_game_mode(checked, lambda w: WeaponView(w, view))
        view.weapon_keywords = self.weapon_keywords.with_game_mode(
            checked, lambda k: WeaponKeywordView(k, view)
        )
        view.factions = self.factions.with_game_mode(checked, lambda f: FactionView(f, view))
        view.abilities = self.abilities.with_game_mode(checked, lambda a: AbilityView(a, view))
        view.detachments = self.detachments.with_game_mode(checked)
        view.enhancements = self.enhancements.with_game_mode(checked)
        view.stratagems = self.stratagems.with_game_mode(checked)
        view.wargear_options = self.wargear_options.with_game_mode(checked)
        view.unit_compositions = view._compositions_in(checked)
        self._views[checked] = view
        return view

    def _compositions_in(self, mode: GameModeView) -> list[dict[str, Any]]:
        """The unit compositions listed in ``mode``."""
        if mode == "all":
            return self._all_unit_compositions
        return [c for c in self._all_unit_compositions if in_game_mode(c.get("game_modes"), mode)]

    def _listed(self, record: dict[str, Any]) -> bool:
        """Whether a game-mode scoped record is listed in this view's mode."""
        return in_game_mode(record.get("game_modes"), self._game_mode)

    def phases_for(self, source_type: str, source_id: str) -> list[str]:
        """Phases a source acts in, unioned across its phase-mappings."""
        return self._phase_index.get(f"{source_type}:{source_id}", [])

    def resolve_terrain(self, layout: dict[str, Any]) -> list[dict[str, Any]]:
        """Resolve a terrain layout to absolute board-space vertices.

        Uses this dataset's embedded terrain-template catalog — the layout-id →
        renderable-geometry hop. The geometry is pinned by the
        ``terrain-resolver`` conformance corpus.
        """
        from wh40kdc.terrain.resolve import resolve_layout

        return resolve_layout(layout, self.terrain_templates.all)

    def recommended_terrain_layouts(self, pattern: dict[str, Any]) -> list[dict[str, Any]]:
        """The terrain layouts a deployment pattern recommends, in declared order.

        Skips any ids absent from the dataset.
        """
        out = []
        for id_ in pattern.get("recommended_terrain_layout_ids") or []:
            layout = self.terrain_layouts.get(id_)
            if layout is not None:
                out.append(layout)
        return out

    def units_with_ability(self, ability_id: str) -> list[UnitView]:
        """Units that list the given ability id."""
        return [
            UnitView(u, self) for u in self._units_by_ability.get(ability_id, []) if self._listed(u)
        ]

    def reactive_triggers(self) -> list[ReactiveTrigger]:
        """Every ability carrying a reactive ``trigger``, sorted by ability id.

        Each entry names the units that list the ability (sorted; empty for
        faction/detachment-rule abilities no unit references directly). Mirror
        of TS ``reactiveTriggers``.
        """
        out: list[ReactiveTrigger] = []
        # The abilities collection retains one copy per faction of a shared
        # ability_id; this aggregation is faction-less (ReactiveTrigger carries
        # no faction), so emit each ability id once — first registered copy
        # wins, matching the collection's own by-id index and the TS mirror.
        seen_ids: set[str] = set()
        for a in self.abilities.all:
            if a.id in seen_ids:
                continue
            seen_ids.add(a.id)
            raw = a.raw.get("trigger")
            if not raw:
                continue
            # `trigger` may be a single object or an array (the ability fires on
            # any); emit one ReactiveTrigger per event so the dispatch index keys
            # them all. Mirror of TS reactiveTriggers.
            triggers = raw if isinstance(raw, list) else [raw]
            unit_ids = sorted(u["id"] for u in self._units_by_ability.get(a.id, []))
            for trigger in triggers:
                if not isinstance(trigger, dict) or trigger.get("event") is None:
                    continue
                out.append(
                    ReactiveTrigger(
                        ability_id=a.id,
                        event=trigger["event"],
                        unit_ids=unit_ids,
                        trigger=trigger,
                    )
                )
        out.sort(key=lambda rt: rt["ability_id"])
        return out

    def trigger_index(self) -> dict[str, list[ReactiveTrigger]]:
        """Dispatch index for event-driven consumers: event -> reactive triggers.

        Keys are inserted in ascending event order and each bucket is sorted by
        ability id (inherited from :meth:`reactive_triggers`), so the structure
        is deterministic across runs. Mirror of TS ``triggerIndex``.
        """
        grouped: dict[str, list[ReactiveTrigger]] = {}
        for rt in self.reactive_triggers():
            grouped.setdefault(rt["event"], []).append(rt)
        return {event: grouped[event] for event in sorted(grouped)}

    def units_with_weapon(self, weapon_id: str) -> list[UnitView]:
        """Units that list the given weapon id."""
        return [
            UnitView(u, self) for u in self._units_by_weapon.get(weapon_id, []) if self._listed(u)
        ]

    def weapons_with_keyword(self, keyword_id: str) -> list[WeaponView]:
        """Weapons whose profiles reference the given weapon-keyword id."""
        return [
            WeaponView(w, self)
            for w in self._weapons_by_keyword.get(keyword_id, [])
            if self._listed(w)
        ]

    def units_with_keyword(self, keyword: str) -> list[UnitView]:
        """Units carrying the given keyword (case-insensitive).

        Matched against the union of each unit's ``keywords`` and
        ``faction_keywords``. Powers a list builder's keyword search bar across
        the whole dataset (so it also surfaces cross-faction ally pools). Mirror
        of TS ``unitsWithKeyword``; pinned by the ``units_with_keyword``
        conformance query.
        """
        return [
            UnitView(u, self)
            for u in self._units_by_keyword.get(keyword.lower(), [])
            if self._listed(u)
        ]

    def allies_for(
        self, faction_id: str, detachment_ids: list[str] | None = None
    ) -> list[dict[str, Any]]:
        """Allied-rules offered for an army of ``faction_id`` running the given detachments.

        A rule applies when all gates pass: the host gate (``host_faction_ids``
        empty, or listing ``faction_id``), the army gate
        (``army_keywords_any`` empty, or intersecting the faction's keywords) and
        the detachment gate (``detachment_ids`` empty, or at least one listed id
        among ``detachment_ids``).
        Order follows the allied-rules data. Mirror of TS ``alliesFor``; pinned by
        the ``allies_for`` conformance query.
        """
        faction = self.factions.get(faction_id)
        if faction is None:
            return []
        faction_keywords = {k.lower() for k in (faction.raw.get("keywords") or [])}
        detachment_set = set(detachment_ids or [])
        out: list[dict[str, Any]] = []
        for rule in self.allied_rules.all:
            hosts = rule.get("host_faction_ids") or []
            host_gate = not hosts or faction_id in hosts
            army_any = rule.get("army_keywords_any") or []
            army_gate = not army_any or any(k.lower() in faction_keywords for k in army_any)
            det_ids = rule.get("detachment_ids") or []
            detachment_gate = not det_ids or any(d in detachment_set for d in det_ids)
            if host_gate and army_gate and detachment_gate:
                out.append(rule)
        return out

    def ally_units_for(self, rule_id: str) -> list[UnitView]:
        """The unit pool an allied-rule grants, sorted by name.

        Starts from the rule's ``source_faction_id`` (if set) or the whole
        dataset, then ANDs every filter the rule sets: ``source_datasheet_ids``
        (explicit id allowlist — primary selector for generated pools), any
        ``source_keywords``, ``required_keywords`` (all present),
        ``excluded_keywords`` (none present), and ``roles``. Empty for an unknown
        rule id. Mirror of TS
        ``allyUnitsFor``; pinned by the ``ally_units_for`` conformance query.
        """
        rule = self.allied_rules.get(rule_id)
        if rule is None:
            return []
        source_faction = rule.get("source_faction_id")
        base = (
            [v.raw for v in self.units.by_faction(source_faction)]
            if source_faction
            else [v.raw for v in self.units.all]
        )
        source_keywords = [k.lower() for k in (rule.get("source_keywords") or [])]
        required = [k.lower() for k in (rule.get("required_keywords") or [])]
        excluded = [k.lower() for k in (rule.get("excluded_keywords") or [])]
        roles = set(rule.get("roles") or [])
        datasheet_ids = set(rule.get("source_datasheet_ids") or [])

        def matches(unit: dict[str, Any]) -> bool:
            have = {
                k.lower()
                for k in (unit.get("keywords") or []) + (unit.get("faction_keywords") or [])
            }
            if datasheet_ids and unit.get("id") not in datasheet_ids:
                return False
            if source_keywords and not any(k in have for k in source_keywords):
                return False
            if required and not all(k in have for k in required):
                return False
            if any(k in have for k in excluded):
                return False
            if roles and unit.get("role") not in roles:
                return False
            return True

        pool = [u for u in base if matches(u)]
        pool.sort(key=lambda u: u["name"])
        return [UnitView(u, self) for u in pool]

    def wargear_options_of(self, unit: dict[str, Any]) -> list[dict[str, Any]]:
        """Wargear options authored for the given unit, in declared order.

        Scoped to the unit's own faction (``(faction_id, unit_id)``): a chassis
        shared across factions reuses the same option ids for different swaps, so the
        lookup never unions across factions. Empty for a unit with no options.
        """
        return self._wargear_options_by_unit.get(f"{unit['faction_id']}::{unit['id']}", [])

    def unit_composition_of(self, unit: dict[str, Any]) -> dict[str, Any] | None:
        """The unit-composition row for the given unit, faction-scoped.

        A shared chassis diverges per faction, so the composition is matched on
        both ``unit_id`` and ``faction_id``. ``None`` when the unit has no
        recorded composition. Mirror of TS ``unitCompositionOf``.
        """
        return self._composition_by_unit.get((unit["id"], unit.get("faction_id")))

    def loadout_of(self, unit: dict[str, Any]) -> UnitLoadout:
        """The unit's wargear legality at any model count.

        Its MFM loadout rules where the dump has them, else its authored wargear
        options (see :class:`~wh40kdc.data.unit_loadout.UnitLoadout`). Faction-scoped
        like :meth:`unit_composition_of`; one view per unit, kept for the dataset's
        life. Mirror of TS ``loadoutOf``.
        """
        key = f"{unit['faction_id']}::{unit['id']}"
        view = self._loadout_by_unit.get(key)
        if view is None:
            view = unit_loadout(unit, self.unit_composition_of(unit), self.wargear_options_of(unit))
            self._loadout_by_unit[key] = view
        return view

    def leaders_attachable_to(
        self, bodyguard_unit_id: str, roster_unit_ids: set[str] | None = None
    ) -> list[UnitView]:
        """Leaders that can attach to a bodyguard, sorted by name.

        The attachment is stored on the leader pointing down to its bodyguards,
        so answering "which leaders can attach to this unit?" means scanning
        the attachment list. A shared leader chassis carries one attachment
        record per faction, so leaders are deduped by id. Without roster context
        this returns the union of every possible conditional attachment. With
        it, only conditional groups whose required ids are present and excluded
        ids absent contribute.
        """
        bodyguard = self.units.get_any(bodyguard_unit_id)
        seen: set[str] = set()
        out = []
        for la in self.leader_attachments:
            # Keyword eligibility (e.g. an Inquisitor leading any Imperium
            # Battleline Infantry unit) matches on the bodyguard's keyword set.
            if bodyguard_unit_id not in _eligible_bodyguard_ids(la, roster_unit_ids) and not (
                bodyguard is not None and _matches_bodyguard_keywords(la, bodyguard.raw)
            ):
                continue
            # Attachment data is faction-agnostic (no faction context
            # here); accept first-wins for a shared chassis via get_any.
            unit = self.units.get_any(la["leader_id"])
            if unit is not None and self._listed(unit.raw) and unit.id not in seen:
                seen.add(unit.id)
                out.append(unit)
        return sorted(out, key=lambda u: u.name)

    def bodyguard_ids_attachable_from(
        self, leader_unit_id: str, roster_unit_ids: set[str] | None = None
    ) -> list[str]:
        """The declared id-based bodyguard candidates, in data order."""
        seen: set[str] = set()
        ids: list[str] = []
        for la in self.leader_attachments:
            if la.get("leader_id") != leader_unit_id:
                continue
            for bodyguard_id in _eligible_bodyguard_ids(la, roster_unit_ids):
                if bodyguard_id not in seen:
                    seen.add(bodyguard_id)
                    ids.append(bodyguard_id)
        return ids

    def bodyguards_attachable_from(
        self, leader_unit_id: str, roster_unit_ids: set[str] | None = None
    ) -> list[UnitView]:
        """The inverse of :meth:`leaders_attachable_to`, deduped by id, sorted by name.

        Without roster context this returns the union of every possible
        conditional attachment. Empty for a non-leader unit.
        """
        seen: set[str] = set()
        out: list[UnitView] = []
        for bodyguard_id in self.bodyguard_ids_attachable_from(leader_unit_id, roster_unit_ids):
            # Faction-agnostic attachment data — get_any, as above.
            unit = self.units.get_any(bodyguard_id)
            if unit is None or not self._listed(unit.raw) or unit.id in seen:
                continue
            seen.add(unit.id)
            out.append(unit)
        for la in self.leader_attachments:
            if la.get("leader_id") != leader_unit_id or not la.get("eligible_bodyguard_keywords"):
                continue
            # Keyword eligibility is unconditional; every matching unit remains
            # an eligible bodyguard regardless of conditional id groups.
            for unit in self.units.all:
                if unit.id not in seen and _matches_bodyguard_keywords(la, unit.raw):
                    seen.add(unit.id)
                    out.append(unit)
        return sorted(out, key=lambda u: u.name)

    def effective_attachment_role(
        self,
        leader_unit_id: str,
        roster_unit_ids: set[str] | None = None,
        faction_id: str | None = None,
    ) -> str | None:
        """The leader/support role selected by this roster's conditional groups.

        Applicable conditional groups override the flat role, with leader
        winning when multiple groups apply. Without a roster context the
        unit's flat role remains authoritative.
        """
        conditional_role = None
        if roster_unit_ids is not None:
            for la in self.leader_attachments:
                if la.get("leader_id") != leader_unit_id:
                    continue
                for group in la.get("conditional_groups") or []:
                    # Only a group naming roster units sets a role: a detachment- or
                    # keyword-gated group carries its datasheet's own role, and a shared
                    # leader id would carry it across factions.
                    if not group.get("required_roster_unit_ids") and not group.get(
                        "excluded_roster_unit_ids"
                    ):
                        continue
                    if not _conditional_group_applies(group, roster_unit_ids):
                        continue
                    if group.get("role") == "leader":
                        return "leader"
                    if group.get("role") == "support":
                        conditional_role = "support"
        if conditional_role is not None:
            return conditional_role
        unit = (
            self.units.get_in_faction(leader_unit_id, faction_id)
            if faction_id is not None
            else None
        ) or self.units.get_any(leader_unit_id)
        return unit.raw.get("attachment_role") if unit is not None else None


    def eligible_abilities(self, input: dict[str, Any], phase: str) -> list[dict[str, Any]]:
        """Every ability that could apply to the given unit in ``phase``, by source."""
        from wh40kdc.abilities_resolver import resolve_eligible_abilities

        return resolve_eligible_abilities(self, input, phase)

    def _historical_snapshot_abilities(
        self, input: dict[str, Any], context: dict[str, Any], perspective: str, phase: str
    ) -> list[dict[str, Any]]:
        """Recover source-owned abilities attested by a recipient snapshot after detachment."""
        unit_id = input.get("unitId")
        faction_id = input.get("factionId")
        if not isinstance(unit_id, str):
            return []
        out: list[dict[str, Any]] = []
        seen: set[tuple[str, str]] = set()
        for snapshot in context.get("recipientSnapshots") or []:
            if not isinstance(snapshot, dict):
                continue
            if (
                snapshot.get("perspective") != perspective
                or snapshot.get("recipientUnitId") != unit_id
            ):
                continue
            source = snapshot.get("source")
            if not isinstance(source, dict) or source.get("kind") != "ability":
                continue
            ability_kind = source.get("abilityKind")
            source_unit_id = snapshot.get("sourceUnitId")
            if (
                ability_kind not in ("unit", "attached", "support")
                or not isinstance(source_unit_id, str)
            ):
                continue
            if ability_kind == "unit" and source_unit_id != unit_id:
                continue
            owner = (
                self.units.get_in_faction(source_unit_id, faction_id)
                if faction_id
                else self.units.get_any(source_unit_id)
            )
            ability_id = source.get("abilityId")
            ability = (
                self.abilities.get_in_faction(ability_id, faction_id)
                if isinstance(ability_id, str) and faction_id
                else self.abilities.get_any(ability_id)
                if isinstance(ability_id, str)
                else None
            )
            if owner is None or ability is None:
                continue
            intrinsic = ability.id in {held.id for held in owner.abilities}
            from wh40kdc.data.lever_providers import can_take_enhancement

            # The detachment's own Enhancements, whatever mode they list in: the
            # detachment id is a reference, so a combat-patrol one still resolves.
            enhancement = any(
                item.get("ability_id") == ability.id
                and item.get("detachment_id") == input.get("detachmentId")
                and can_take_enhancement(
                    self, item, owner, (input.get("keywordOverrides") or {}).get(owner.id) or ()
                )
                for item in self.for_game_mode("all").enhancements
            )
            if not intrinsic and not enhancement:
                continue
            if ability.phases and phase not in ability.phases:
                continue
            key = (str(ability_kind), ability.id)
            if key in seen:
                continue
            seen.add(key)
            if ability_kind == "unit":
                entry_source = {"kind": "unit", "unitId": source_unit_id}
            elif ability_kind == "attached":
                entry_source = {"kind": "attached", "unitId": source_unit_id}
            else:
                entry_source = {"kind": "support", "sourceUnitId": source_unit_id}
            out.append({"ability": ability, "source": entry_source, "phases": [phase]})
        return out

    def mortal_wound_sources_for(
        self, input: dict[str, Any], context: dict[str, Any]
    ) -> dict[str, Any]:
        """The mortal wounds a unit's abilities inflict on an enemy unit outside its attacks:
        after a Charge move, at the start of a phase, when it is selected to shoot. Each source
        gives the expected mortal wounds per occurrence of its moment, before Feel No Pain,
        assuming each of its ``needs`` holds (answer one false in ``context["conditionFacts"]``
        to remove it). ``phase-is`` conditions never gate a source, so the context's phase does
        not filter them. Mortal wounds an attack's own rolls inflict are buffs
        (:meth:`buffs_for`), not sources; mortal wounds the unit inflicts on itself are not
        reported."""
        from wh40kdc.cruncher.mortal_sources import mortal_wound_sources

        ctx = self._buff_context(input, context, "attacker")
        sources: list[dict[str, Any]] = []
        unsupported: list[dict[str, Any]] = []
        seen: set[str] = set()
        # A source happens at its own moment, whatever phase the attack is made in: walk every
        # phase.
        eligible: list[dict[str, Any]] = []
        if input.get("unitId") is not None:
            for phase in _MORTAL_PHASES:
                eligible.extend(self.eligible_abilities(input, phase))
        for entry in eligible:
            ability = entry["ability"]
            if ability.id in seen:
                continue
            seen.add(ability.id)
            translation = mortal_wound_sources(
                ability.id,
                ability.raw.get("effect"),
                ability.raw.get("trigger"),
                ctx,
                entry.get("rating"),
            )
            source_info = entry["source"]
            is_stratagem = source_info["kind"] == "detachment-stratagem"
            cp = source_info.get("cpCost") if is_stratagem else None
            for found in translation["sources"]:
                row = {**found, "abilityId": ability.id, "label": ability.name}
                if cp is not None:
                    row["cp"] = cp
                sources.append(row)
            for fragment in translation["unsupported"]:
                unsupported.append({**fragment, "abilityId": ability.id})
        return {"sources": sources, "unsupported": unsupported}

    def buffs_for(self, input: dict[str, Any], context: dict[str, Any]) -> list[dict[str, Any]]:
        """Attacker-perspective buff stack for a (unit, phase) combination.

        Intrinsic weapon-profile keywords plus every eligible ability whose
        DSL effect translates to an attacker-side buff. Only buffs the buff
        layer can express are included — the ``unsupported`` half of the
        translation is dropped here.
        """
        return self._collect_buffs(input, context, "attacker")

    def defensive_buffs_for(
        self, input: dict[str, Any], context: dict[str, Any]
    ) -> list[dict[str, Any]]:
        """Defender-perspective buff stack: walks the same eligible-abilities
        set as :meth:`buffs_for` but translates each ability's DSL effect as
        defensive (FNP, save/toughness mods, save rerolls, incoming hit
        penalties). ``weaponProfiles`` are ignored under target perspective."""
        return self._collect_buffs(input, context, "target")

    def defensive_needs_for(
        self, input: dict[str, Any], context: dict[str, Any]
    ) -> list[dict[str, Any]]:
        """The leaf conditions :meth:`defensive_buffs_for` leaves undecided for the
        defending unit, each with the ability that raised it (``abilityId``, ``label``).
        Answering one in ``context["conditionFacts"]`` under its ``key`` decides it."""
        needs: list[dict[str, Any]] = []
        self._collect_buffs(input, context, "target", needs)
        return needs

    def defensive_levers_for(
        self, input: dict[str, Any], context: dict[str, Any]
    ) -> dict[str, Any]:
        """The defending unit's player decisions: the activatable levers of the abilities
        :meth:`defensive_buffs_for` walks (an optional ability, a usage-limited activation, a
        ``choice`` branch), each off by default, with the pools that cap them. Returns
        ``{"buffs": [StackableBuff], "groups": [StackableBuffGroup]}`` in the lever shape of
        :meth:`stackable_buffs_for`; :meth:`defensive_buffs_for` never applies these. A lever
        behind an undecided condition appears once that condition is answered true in
        ``context["conditionFacts"]``. Append each chosen lever's ``buffs`` to the defensive
        stack to crunch it. A lever that raises another pool's cap or applies only under a
        stance option is not listed."""
        levers: dict[str, Any] = {"buffs": [], "groups": []}
        self._collect_buffs(input, context, "target", None, levers)
        return levers

    def stackable_buffs_for(self, input: dict[str, Any], context: dict[str, Any]) -> dict[str, Any]:
        """Enumerate every attacker-side buff a unit could stack in
        ``context`` as toggleable levers plus their activation groups.

        Unlike :meth:`buffs_for` — which returns only the buffs that
        auto-apply — this surfaces the *player decisions* too: stratagems and
        the activatable gates the DSL models as dice-pool options, ``choice``
        branches, or timing-gated activations. Returns
        ``{"buffs": [StackableBuff], "groups": [StackableBuffGroup], "needs": [AbilityNeed]}``.
        ``needs`` lists the leaf conditions the context leaves undecided, each with the ability
        that raised it; answering one in ``context["conditionFacts"]`` under its ``key`` decides
        it on the next call.

        A lever may also carry ``cost`` (``{"cp"}`` for a Stratagem, ``{"points"}`` for an
        Enhancement), ``requires`` (DSL fragments the player vouches for), ``requiresLever`` (the
        lever providing it), ``requiresOption`` (the stance option lever it applies under),
        ``excludesOption`` (the stance option lever it does not apply under) and ``raisesCap``
        (``{"group", "by"}``: it raises a pool's cap instead of adding buffs). Supporting units'
        levers are opt-in and name the supporting unit in their source's ``sourceUnitId``.
        """
        from wh40kdc.data.lever_providers import (
            AbilityLevers,
            ability_levers,
            combined_keywords_lower,
            combined_toughness,
            combined_unit,
            enhancement_levers,
            resolve_cap_raises,
            resolve_option_requirements,
            shared_keywords_lower,
            stance_option_name,
        )

        buffs: list[dict[str, Any]] = []
        groups: list[dict[str, Any]] = []
        cap_raises: dict[int, Any] = {}
        option_requirements: dict[int, Any] = {}
        needs: list[dict[str, Any]] = []

        def take(levers: AbilityLevers) -> None:
            buffs.extend(levers.buffs)
            for group in levers.groups:
                if not any(g["id"] == group["id"] for g in groups):
                    groups.append(group)
            cap_raises.update(levers.cap_raises)
            option_requirements.update(levers.option_requirements)
            for need in levers.needs:
                if not any(
                    n["key"] == need["key"] and n["abilityId"] == need["abilityId"] for n in needs
                ):
                    needs.append(need)

        unit_id = input.get("unitId") or ""
        unit, faction_id, combined = combined_unit(self, input)

        # Surface actual attachment membership and the combined unit's keywords to the DSL
        # translator so attachment-role conditions and keyword filters evaluate.
        # Clone — never mutate the caller's context. An explicitly-set value wins.
        ctx = self._with_rule_copies(self._derived_context(input, context), faction_id)
        # The input's faction is the army whose rules the resolver walks, so it is the Army Faction.
        if ctx.get("armyFaction") is None:
            ctx["armyFaction"] = faction_id
        if ctx.get("attackerKeywords") is None and combined:
            ctx["attackerKeywords"] = combined_keywords_lower(combined)
        if ctx.get("attackerModelKeywords") is None and combined:
            ctx["attackerModelKeywords"] = shared_keywords_lower(combined)
        if ctx.get("attackerToughness") is None:
            ctx["attackerToughness"] = combined_toughness(combined, input.get("attachmentRoles"))

        # Intrinsic weapon-profile keywords — always on. Weapon ids are
        # shared across factions with divergent stats, so resolve within the
        # input unit's faction (get_any fallback for a cross-faction id).
        weapon_faction = input.get("factionId")
        if weapon_faction is None and unit is not None:
            weapon_faction = unit.raw.get("faction_id")
        for ref in input.get("weaponProfiles") or []:
            weapon = (
                self.weapons.get_in_faction(ref["weaponId"], weapon_faction)
                if weapon_faction
                else None
            ) or self.weapons.get_any(ref["weaponId"])
            if weapon is None:
                continue
            wk = weapon.profile_buffs(ref.get("profileIndex"), ctx)
            if not wk:
                continue
            buffs.append(
                {
                    "id": f"weapon:{ref['weaponId']}:{ref['profileIndex']}",
                    "label": f"{weapon.name} keywords",
                    "buffs": wk,
                    "enabled": True,
                    "source": wk[0]["source"],
                }
            )

        eligible = self.eligible_abilities(input, ctx["phase"])
        eligible.extend(
            self._historical_snapshot_abilities(input, ctx, "attacker", ctx["phase"])
        )
        # A record the unit already holds is not granted again by another ability.
        held = {entry["ability"].id for entry in eligible if entry["source"]["kind"] != "support"}
        for entry in eligible:
            kind = entry["source"]["kind"]
            take(
                ability_levers(
                    self,
                    ability=entry["ability"],
                    source=_buff_source_from_eligible(entry),
                    rating=entry.get("rating"),
                    ctx=ctx,
                    faction_id=faction_id,
                    id_base=f"{kind}:{entry['ability'].id}",
                    label=entry["ability"].name,
                    # Another unit's ability reaches this one only where the player places it
                    # (range, selection), so its levers are opt-in.
                    enabled=kind != "support",
                    # Stratagems cost CP — opt-in, not on by default.
                    gate=(
                        {
                            "cost": {"cp": entry["source"]["cpCost"]},
                            **self._secondary_cost(entry["source"]["stratagemId"]),
                        }
                        if kind == "detachment-stratagem"
                        else None
                    ),
                    held=held,
                )
            )

        # Enhancements a character in the combined unit could take from the detachment.
        take(
            enhancement_levers(
                self,
                detachment_id=input.get("detachmentId"),
                crunched_unit_id=unit_id,
                bearers=combined,
                ctx=ctx,
                faction_id=faction_id,
                held=held,
                keyword_overrides=input.get("keywordOverrides"),
            )
        )

        def option_name(option: dict[str, str]) -> str:
            ability = self.abilities.get_in_faction(
                option["ability_id"], faction_id
            ) or self.abilities.get_any(option["ability_id"])
            name = stance_option_name(
                ability.raw.get("effect") if ability is not None else None, option["option_id"]
            )
            return name if name else option["option_id"]

        # A gate on a parent rule's option binds to the stance the chapter army picks: its copy.
        copies = self._parent_rule_copies(faction_id)

        def on_copy(option: dict[str, Any]) -> dict[str, Any]:
            return {**option, "ability_id": copies.get(option["ability_id"], option["ability_id"])}

        for key, (lever, gate) in list(option_requirements.items()):
            option_requirements[key] = (
                lever,
                {
                    **(
                        {"requiresOption": on_copy(gate["requiresOption"])}
                        if gate.get("requiresOption")
                        else {}
                    ),
                    **(
                        {"excludesOption": on_copy(gate["excludesOption"])}
                        if gate.get("excludesOption")
                        else {}
                    ),
                },
            )
        for key, (lever, raise_) in list(cap_raises.items()):
            moved = {**raise_, "ability": copies.get(raise_["ability"], raise_["ability"])}
            if raise_.get("option"):
                moved["option"] = on_copy(raise_["option"])
            if raise_.get("options"):
                moved["options"] = [on_copy(option) for option in raise_["options"]]
            cap_raises[key] = (lever, moved)

        resolved = resolve_option_requirements(
            resolve_cap_raises(buffs, cap_raises, groups, option_requirements),
            option_requirements,
            groups,
            option_name,
        )
        return {"buffs": resolved, "groups": groups, "needs": needs}

    def _weapon_faction(self, input: dict[str, Any]) -> str | None:
        """The faction to scope ``weaponProfiles`` lookups by: the explicit
        ``factionId`` when given, else the input unit's own faction."""
        faction = input.get("factionId")
        if faction:
            return faction
        unit = self.units.get_any(input.get("unitId") or "")
        return unit.raw.get("faction_id") if unit is not None else None

    def _parent_rule_copies(self, faction_id: str | None) -> dict[str, str]:
        """A chapter army's own copies of its parent faction's rules, keyed by the parent rule's
        id: a record of the chapter named like a parent record and suffixed with the chapter's
        faction. Mirrors TS ``parentRuleCopies``."""
        copies: dict[str, str] = {}
        faction = self.factions.get_any(faction_id) if faction_id else None
        parent = faction.raw.get("parent_faction_id") if faction is not None else None
        if not faction_id or not parent:
            return copies
        suffix = f"-{faction_id}"
        for ability in self.abilities.all:
            if ability.raw.get("faction_id") != faction_id or not ability.id.endswith(suffix):
                continue
            parent_id = f"{ability.id[: -len(suffix)]}-{parent}"
            original = self.abilities.get_in_faction(parent_id, parent)
            if (
                original is not None
                and original.raw.get("faction_id") == parent
                and original.name == ability.name
            ):
                copies[parent_id] = ability.id
        return copies

    def _with_rule_copies(
        self, context: dict[str, Any], faction_id: str | None
    ) -> dict[str, Any]:
        """``context`` with each declared parent rule and its chapter copy standing for the
        other in ``activeRules``. Mirrors TS ``withRuleCopies``."""
        rules = context.get("activeRules")
        if rules is None:
            return context
        copies = self._parent_rule_copies(faction_id)
        if not copies:
            return context
        counterpart = {**copies, **{copy: parent for parent, copy in copies.items()}}
        out = list(rules)
        seen = [json.dumps(rule, sort_keys=True) for rule in out]
        for rule in rules:
            rule_id = rule if isinstance(rule, str) else rule.get("ability_id")
            other = counterpart.get(rule_id) if isinstance(rule_id, str) else None
            if other is None:
                continue
            mirrored = other if isinstance(rule, str) else {**rule, "ability_id": other}
            key = json.dumps(mirrored, sort_keys=True)
            if key not in seen:
                seen.append(key)
                out.append(mirrored)
        return {**context, "activeRules": out}

    def _derived_context(self, input: dict[str, Any], context: dict[str, Any]) -> dict[str, Any]:
        """Derive current attachment identity without inventing member roles."""
        ctx = dict(context)
        roles = input.get("attachmentRoles")
        unit_id = input.get("unitId")
        if ctx.get("attackerAttached") is None:
            ctx["attackerAttached"] = bool(input.get("attachedUnitIds"))
        if ctx.get("attackerUnitId") is None:
            ctx["attackerUnitId"] = unit_id
        if ctx.get("attackerAttachmentRole") is None and isinstance(roles, dict):
            ctx["attackerAttachmentRole"] = roles.get(unit_id)
        if ctx.get("attachmentRoles") is None:
            ctx["attachmentRoles"] = roles
        return ctx

    def _stratagem_context(
        self, input: dict[str, Any], entry: dict[str, Any], ctx: dict[str, Any]
    ) -> dict[str, Any]:
        """``ctx`` with ``stratagemTargets`` filled in for an opted-in Stratagem: which of its
        named friendly targets the input unit (with the units attached to it) can be. Mirrors
        TS ``stratagemContext``."""
        from wh40kdc.abilities_resolver import _printed_keyword, stratagem_target_names

        if ctx.get("stratagemTargets") is not None:
            return ctx
        stratagem = self.stratagems.get(entry["source"]["stratagemId"])
        faction_id = input.get("factionId")
        unit = (
            self.units.get_in_faction(input["unitId"], faction_id) if faction_id else None
        ) or self.units.get_any(input.get("unitId") or "")
        if stratagem is None or unit is None:
            return ctx
        faction_id = faction_id or unit.raw.get("faction_id")
        members = [unit] + [
            (self.units.get_in_faction(member_id, faction_id) if faction_id else None)
            or self.units.get_any(member_id)
            for member_id in input.get("attachedUnitIds") or []
        ]
        keywords = [
            {
                keyword.lower()
                for keyword in (member.raw.get("keywords") or [])
                + (member.raw.get("faction_keywords") or [])
            }
            if member is not None
            else set()
            for member in members
        ]
        trigger = entry["ability"].raw.get("trigger")
        subject = trigger.get("subject") if isinstance(trigger, dict) else None
        targets = stratagem_target_names(stratagem, keywords, subject, _printed_keyword(self))
        return {**ctx, "stratagemTargets": targets} if targets else ctx

    def _buff_context(
        self, input: dict[str, Any], context: dict[str, Any], perspective: str
    ) -> dict[str, Any]:
        """The engine context the buff collectors translate under: ``context`` with the input
        unit's attachment, keywords, army faction and Toughness filled in where ``context``
        leaves them unset."""
        from wh40kdc.data.lever_providers import (
            combined_keywords_lower,
            combined_toughness,
            shared_keywords_lower,
        )

        unit = (
            self.units.get_in_faction(input["unitId"], input["factionId"])
            if input.get("factionId")
            else None
        ) or self.units.get_any(input.get("unitId") or "")
        faction_id = input.get("factionId") or (
            unit.raw.get("faction_id") if unit is not None else None
        )
        combined = [unit] if unit is not None else []
        for member_id in input.get("attachedUnitIds") or []:
            member = (
                self.units.get_in_faction(member_id, faction_id)
                if faction_id
                else None
            ) or self.units.get_any(member_id)
            if member is not None:
                combined.append(member)
        keywords = combined_keywords_lower(combined) if combined else None
        model_keywords = shared_keywords_lower(combined) if combined else None
        attached = bool(input.get("attachedUnitIds"))
        roles = input.get("attachmentRoles")
        context = self._with_rule_copies(context, faction_id)
        if perspective == "attacker":
            ctx = {
                **context,
                "attackerAttached": (
                    attached
                    if context.get("attackerAttached") is None
                    else context["attackerAttached"]
                ),
                "attackerUnitId": (
                    input.get("unitId")
                    if context.get("attackerUnitId") is None
                    else context["attackerUnitId"]
                ),
                # The input's faction is the army whose rules the resolver walks.
                "armyFaction": (
                    faction_id if context.get("armyFaction") is None else context["armyFaction"]
                ),
                "attackerAttachmentRole": (
                    roles.get(input.get("unitId")) if isinstance(roles, dict) else None
                )
                if context.get("attackerAttachmentRole") is None
                else context["attackerAttachmentRole"],
                "attackerKeywords": (
                    keywords
                    if context.get("attackerKeywords") is None
                    else context["attackerKeywords"]
                ),
                "attackerModelKeywords": (
                    model_keywords
                    if context.get("attackerModelKeywords") is None
                    else context["attackerModelKeywords"]
                ),
                "attachmentRoles": (
                    roles
                    if context.get("attachmentRoles") is None
                    else context["attachmentRoles"]
                ),
                "attackerToughness": (
                    combined_toughness(combined, roles if isinstance(roles, dict) else None)
                    if context.get("attackerToughness") is None
                    else context["attackerToughness"]
                ),
            }
        else:
            ctx = {
                **context,
                "targetAttached": (
                    attached
                    if context.get("targetAttached") is None
                    else context["targetAttached"]
                ),
                "targetUnitId": (
                    input.get("unitId")
                    if context.get("targetUnitId") is None
                    else context["targetUnitId"]
                ),
                # The input's faction is the defending army whose rules the resolver walks.
                "targetArmyFaction": (
                    faction_id
                    if context.get("targetArmyFaction") is None
                    else context["targetArmyFaction"]
                ),
                "targetAttachmentRole": (
                    roles.get(input.get("unitId")) if isinstance(roles, dict) else None
                )
                if context.get("targetAttachmentRole") is None
                else context["targetAttachmentRole"],
                "targetKeywords": (
                    keywords
                    if context.get("targetKeywords") is None
                    else context["targetKeywords"]
                ),
                "targetModelKeywords": (
                    model_keywords
                    if context.get("targetModelKeywords") is None
                    else context["targetModelKeywords"]
                ),
                "attachmentRoles": (
                    roles
                    if context.get("attachmentRoles") is None
                    else context["attachmentRoles"]
                ),
            }
        return ctx

    def _collect_buffs(
        self,
        input: dict[str, Any],
        context: dict[str, Any],
        perspective: str,
        needs: list[dict[str, Any]] | None = None,
        levers: dict[str, Any] | None = None,
    ) -> list[dict[str, Any]]:
        """Shared implementation for buffs_for / defensive_buffs_for. When ``needs`` is
        given, every undecided leaf condition of the walked abilities is appended to it. When
        ``levers`` is given, every activatable of the walked abilities is appended to it as an
        opt-in lever (first id wins), with the pools it names; one that raises a pool's cap or
        is gated on a stance option is left out. Mirrors TS ``collectBuffs``."""
        from wh40kdc.data.lever_providers import ability_needs

        out: list[dict[str, Any]] = []
        ctx = self._buff_context(input, context, perspective)
        # Weapon-profile keywords are attacker-only. Faction-scoped like
        # stackable_buffs_for — first-wins would crunch the wrong faction's stats.
        if perspective == "attacker":
            weapon_faction = self._weapon_faction(input)
            for ref in input.get("weaponProfiles") or []:
                weapon = (
                    self.weapons.get_in_faction(ref["weaponId"], weapon_faction)
                    if weapon_faction
                    else None
                ) or self.weapons.get_any(ref["weaponId"])
                if weapon is None:
                    continue
                out.extend(weapon.profile_buffs(ref.get("profileIndex"), ctx))

        opted_in = set(input.get("optedInStratagemIds") or [])
        entries = self.eligible_abilities(input, ctx["phase"])
        entries.extend(self._historical_snapshot_abilities(input, ctx, perspective, ctx["phase"]))
        for entry in entries:
            source_info = entry["source"]
            if (
                source_info["kind"] == "detachment-stratagem"
                and source_info["stratagemId"] not in opted_in
            ):
                continue
            source = _buff_source_from_eligible(entry)
            ability = entry["ability"]
            at = (
                self._stratagem_context(input, entry, ctx)
                if source_info["kind"] == "detachment-stratagem"
                else ctx
            )
            translation = ability.describe_buffs(source, at, perspective, entry.get("rating"))
            if needs is not None:
                for need in ability_needs(translation["unsupported"], ability.id, ability.name):
                    if not any(
                        n["key"] == need["key"] and n["abilityId"] == need["abilityId"]
                        for n in needs
                    ):
                        needs.append(need)
            if levers is not None:
                secondary = (
                    self._secondary_cost(source_info["stratagemId"])
                    if source_info["kind"] == "detachment-stratagem"
                    else {}
                )
                _push_levers(
                    levers,
                    translation["activatable"],
                    ability,
                    source,
                    secondary.get("secondaryCost"),
                )
            out.extend(translation["applied"])

        return out

    def _secondary_cost(self, stratagem_id: str) -> dict[str, Any]:
        """The extra CP a Stratagem's secondary effect costs, as a lever gate's
        ``secondaryCost``."""
        stratagem = self.stratagems.get(stratagem_id)
        extra = stratagem.get("secondary_effect_extra_cp") if stratagem else None
        return {} if extra is None else {"secondaryCost": {"cp": extra}}

    def _build_indexes(self, raw: RawData) -> None:
        for pm in raw["phase_mappings"]:
            key = f"{pm['source_type']}:{pm['source_id']}"
            existing = self._phase_index.setdefault(key, [])
            for phase in pm["phases"]:
                if phase not in existing:
                    existing.append(phase)
        for unit in raw["units"]:
            for ability_id in unit_ability_ids(unit.get("ability_ids")):
                self._units_by_ability.setdefault(ability_id, []).append(unit)
            for weapon_id in unit.get("weapon_ids") or []:
                self._units_by_weapon.setdefault(weapon_id, []).append(unit)
            seen_kw: set[str] = set()
            for kw in (unit.get("keywords") or []) + (unit.get("faction_keywords") or []):
                key = kw.lower()
                if key in seen_kw:
                    continue
                seen_kw.add(key)
                self._units_by_keyword.setdefault(key, []).append(unit)
        for option in raw["wargear_options"]:
            # Faction-scoped: a chassis shared across factions reuses the same option
            # ids for different swaps, so key on (faction_id, unit_id). Mirrors TS.
            key = f"{option['faction_id']}::{option['unit_id']}"
            self._wargear_options_by_unit.setdefault(key, []).append(option)
        seen_by_keyword: dict[str, set[str]] = {}
        for weapon in raw["weapons"]:
            for profile in weapon["profiles"]:
                for ref in profile.get("keywords") or []:
                    seen = seen_by_keyword.setdefault(ref["keyword_id"], set())
                    if weapon["id"] in seen:
                        continue
                    seen.add(weapon["id"])
                    self._weapons_by_keyword.setdefault(ref["keyword_id"], []).append(weapon)
