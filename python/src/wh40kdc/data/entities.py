"""Linked views over the richly-connected entity types.

Each wraps a raw record (a plain dict, mirroring the TS reference operating on
JSON objects) and resolves its relationships lazily against the owning
:class:`~wh40kdc.data.dataset.Dataset`; the full underlying record is always
available via ``.raw``.

Python mirror of ``tools/src/data/entities.ts``. Buff-translation methods
import the cruncher lazily so the data layer stands alone.
"""

from __future__ import annotations

from typing import TYPE_CHECKING, Any

from wh40kdc.data.ability_refs import (
    ability_ref_id,
    ability_ref_value,
    unit_ability_ids,
    with_rating,
)

if TYPE_CHECKING:
    from wh40kdc.data.dataset import Dataset


def _resolve_all(ids: list[str] | None, get: Any) -> list[Any]:
    """Resolve a list of ids, dropping any that don't resolve."""
    out = []
    for id_ in ids or []:
        v = get(id_)
        if v is not None:
            out.append(v)
    return out


def usage_gated(ability_type: Any, usage: Any, effect: Any) -> Any:
    """An ability's effect gated on its usage limit ("once per battle", "once per turn").

    Using it is the player's choice, so its buffs are an opt-in lever (``<ability>@<frequency>``).
    Called only when no trigger already gates the effect. A stratagem is already opt-in.
    """
    # Several limits that all apply are still one player-chosen use; the first limit names
    # the lever.
    limit = (usage[0] if usage else None) if isinstance(usage, list) else usage
    frequency = limit.get("frequency") if isinstance(limit, dict) else None
    if effect is None or not isinstance(frequency, str) or ability_type == "stratagem":
        return effect
    return {
        "type": "conditional",
        "condition": {"type": "timing-is", "parameters": {"timing": frequency}},
        "effect": effect,
    }


def trigger_gated(behavior: Any, trigger: Any, effect: Any) -> Any:
    """A reactive ability's effect gated on its trigger, the way a ``timing-is`` condition gates it.

    The moment is one the player opts into, so a triggered buff is an activatable lever
    (``<ability>@<event>``) rather than always on. Several triggers are alternatives. A trigger
    on an attack step is met by every attack, and an activated ability (a stratagem) is already
    opt-in, so neither is gated.
    """
    from wh40kdc.cruncher.from_dsl import is_attack_step, moment_gate

    if behavior != "reactive":
        return effect
    triggers = trigger if isinstance(trigger, list) else [trigger]
    # An ability firing on an attack step applies to every attack; its trigger condition is
    # already how the authored data gates such abilities (in the effect), so nothing is added.
    if any(is_attack_step(item) for item in triggers):
        return effect
    return moment_gate(trigger, effect)


def _contains_for_each_unit(effect: Any) -> bool:
    """Whether an effect tree recipient depends on a per-unit selection."""
    if isinstance(effect, list):
        return any(_contains_for_each_unit(item) for item in effect)
    if not isinstance(effect, dict):
        return False
    if effect.get("type") == "for-each-unit":
        return True
    return any(_contains_for_each_unit(value) for value in effect.values())


def _recipient_snapshot_unavailable(behavior: Any, trigger: Any, effect: Any) -> bool:
    """Triggered recipient selections cannot retain membership after detachment."""
    if behavior != "reactive" or not _contains_for_each_unit(effect):
        return False
    from wh40kdc.cruncher.from_dsl import is_attack_step

    triggers = trigger if isinstance(trigger, list) else [trigger]
    return any(
        isinstance(item, dict)
        and isinstance(item.get("event"), str)
        and not is_attack_step(item)
        for item in triggers
    )


class UnitView:
    """A unit, linked to its faction, weapons, and abilities."""

    def __init__(self, raw: dict[str, Any], ds: Dataset) -> None:
        #: The full generated ``Unit`` record.
        self.raw = raw
        self._ds = ds

    @property
    def id(self) -> str:
        return self.raw["id"]

    @property
    def name(self) -> str:
        return self.raw["name"]

    @property
    def faction(self) -> FactionView | None:
        """The unit's faction, or ``None`` if its ``faction_id`` is unknown."""
        return self._ds.factions.get(self.raw["faction_id"])

    @property
    def weapons(self) -> list[WeaponView]:
        """Weapons referenced by ``weapon_ids``, resolved within the unit's own
        faction — a bare id shared across factions (e.g. ``close-combat-weapon``)
        resolves to the wielder's own copy (issue #59), falling back to global
        first-wins for a genuinely cross-faction id. Unresolved ids are skipped."""
        faction_id = self.raw.get("faction_id", "")
        return _resolve_all(
            self.raw.get("weapon_ids"),
            lambda id_: (
                self._ds.weapons.get_in_faction(id_, faction_id) or self._ds.weapons.get_any(id_)
            ),
        )

    @property
    def abilities(self) -> list[AbilityView]:
        """Abilities referenced by ``ability_ids``; unresolved ids are skipped. Ability ids
        are unique, so a chapter unit's supplement ability resolves like any other."""
        return _resolve_all(
            unit_ability_ids(self.raw.get("ability_ids")),
            lambda id_: self._ds.abilities.get(id_),
        )

    def rating_of(self, ability_id: str) -> str | int | float | None:
        """The rating this unit's datasheet prints for a rated rule (the D3 of Deadly
        Demise D3), if any."""
        for ref in self.raw.get("ability_ids") or []:
            if ability_ref_id(ref) == ability_id:
                return ability_ref_value(ref)
        return None

    @property
    def wargear_options(self) -> list[dict[str, Any]]:
        """Wargear options (weapon swaps, add-ons, choices) authored for this unit."""
        return self._ds.wargear_options_of(self.raw)

    @property
    def faction_id(self) -> str:
        return self.raw["faction_id"]

    @property
    def role(self) -> str | None:
        return self.raw.get("role")

    @property
    def keywords(self) -> list[str]:
        return self.raw.get("keywords") or []

    @property
    def faction_keywords(self) -> list[str]:
        return self.raw.get("faction_keywords") or []

    @property
    def model_count(self) -> dict[str, Any] | None:
        return self.raw.get("model_count")

    @property
    def points(self) -> list[dict[str, Any]]:
        return self.raw.get("points") or []

    @property
    def profiles(self) -> list[dict[str, Any]]:
        """All stat profiles for this unit (at least one is always present)."""
        return self.raw["profiles"]

    @property
    def profile_count(self) -> int:
        return len(self.raw["profiles"])

    def profile_at(self, i: int = 0) -> dict[str, Any]:
        """The stat profile at index ``i`` (default 0)."""
        profiles = self.raw["profiles"]
        if i < 0 or i >= len(profiles):
            raise IndexError(
                f"UnitView({self.raw['id']}).profile_at({i}): "
                f"only {len(profiles)} profile(s) defined"
            )
        return profiles[i]


class AbilityView:
    """An ability, linked to the phases it acts in and the units that have it.

    Phases are not stored on the ability — they live in ``phase-mappings``
    records.
    """

    def __init__(self, raw: dict[str, Any], ds: Dataset) -> None:
        #: The full generated ability record.
        self.raw = raw
        self._ds = ds

    @property
    def id(self) -> str:
        """The ability's id (``ability_id`` in the raw record)."""
        return self.raw["ability_id"]

    @property
    def name(self) -> str:
        return self.raw["name"]

    @property
    def is_stub(self) -> bool:
        """Whether this record is a seeded placeholder awaiting DSL authoring."""
        return self.raw.get("stub") is True

    @property
    def is_provisional(self) -> bool:
        """Whether this record's ``game_version.dataslate`` is still
        ``"pre-launch-provisional"`` (or missing), meaning its DSL has not been
        verified against the current 11th-edition dataslate."""
        gv = self.raw.get("game_version")
        dataslate = gv.get("dataslate") if isinstance(gv, dict) else None
        return not dataslate or dataslate == "pre-launch-provisional"

    @property
    def is_verified(self) -> bool:
        """Whether this record is authored (not a stub) and verified against a
        published dataslate (``not is_stub and not is_provisional``)."""
        return not self.is_stub and not self.is_provisional

    def describe(self) -> str:
        """Generated plain-English approximation of this ability's effect + scope.

        Rendered from the DSL by the conformance-pinned describer
        (``translate/effect.py``). The dataset carries no rules prose; this is
        the displayable stand-in.
        """
        from wh40kdc.translate.effect import describe_ability

        return describe_ability(self.raw)

    @property
    def phases(self) -> list[str]:
        """Game phases this ability acts in, unioned across its phase-mappings."""
        return self._ds.phases_for("ability", self.raw["ability_id"])

    @property
    def units(self) -> list[UnitView]:
        """Units that list this ability in their ``ability_ids``."""
        return self._ds.units_with_ability(self.raw["ability_id"])

    @property
    def applies_to(self) -> dict[str, Any] | None:
        """The curated ``applies_to`` keyword filter, or ``None`` when this
        ability declares no resolvable unit scope. When present, it names which
        datasheet units the ability benefits — the contract for roster-side
        highlighting (e.g. a detachment rule that only buffs ``POSSESSED``
        units)."""
        return self.raw.get("applies_to")

    def affects_unit(self, unit: UnitView) -> bool:
        """Whether this ability's ``applies_to`` scope includes ``unit`` — true
        iff the unit carries every ``required_keywords`` entry and no
        ``excluded_keywords``, across its ``keywords`` + ``faction_keywords``.
        Always ``False`` when the ability has no ``applies_to``. Pinned by the
        ``conformance/applies-to`` corpus."""
        from wh40kdc.scope import ability_applies_to_unit

        return ability_applies_to_unit(self.raw.get("applies_to"), unit.raw)

    def affected_units(self, candidates: list[UnitView]) -> list[UnitView]:
        """The subset of ``candidates`` (typically a roster's units) this
        ability's ``applies_to`` scope benefits, preserving input order. Empty
        when the ability declares no scope."""
        return [u for u in candidates if self.affects_unit(u)]

    def _resolve_rules_bundles(
        self,
        effect: Any,
        seen: frozenset[str] | None = None,
    ) -> Any:
        """Expand entity-backed grants into reusable bundle effect trees.

        Unresolved, malformed, and cyclic references remain untouched so the
        DSL translator emits its normal unsupported diagnostic.
        """
        seen = seen or frozenset([self.id])
        if isinstance(effect, list):
            copy: list[Any] | None = None
            for index, value in enumerate(effect):
                resolved = self._resolve_rules_bundles(value, seen)
                if resolved is not value:
                    if copy is None:
                        copy = list(effect)
                    copy[index] = resolved
            return copy if copy is not None else effect
        if not isinstance(effect, dict):
            return effect

        modifier = effect.get("modifier")
        ability_id = modifier.get("ability") if isinstance(modifier, dict) else None
        if (
            effect.get("type") == "ability-grant"
            and isinstance(modifier, dict)
            and modifier.get("rules_bundle") is True
            and isinstance(ability_id, str)
            and ability_id not in seen
        ):
            target = self._ds.abilities.get(ability_id)
            target_effect = target.raw.get("effect") if target is not None else None
            if isinstance(target_effect, dict) and target_effect.get("type") == "rules-bundle":
                return self._resolve_rules_bundles(target_effect, seen | frozenset([ability_id]))

        copy_dict: dict[str, Any] | None = None
        for key, value in effect.items():
            resolved = self._resolve_rules_bundles(value, seen)
            if resolved is not value:
                if copy_dict is None:
                    copy_dict = dict(effect)
                copy_dict[key] = resolved
        return copy_dict if copy_dict is not None else effect

    def get_buffs(
        self,
        source: dict[str, Any],
        context: dict[str, Any] | None = None,
        perspective: str = "attacker",
        rating: str | int | float | None = None,
    ) -> list[dict[str, Any]]:
        """Buff stack this ability contributes against ``context``.

        Provenance is tagged via ``source``. DSL branches the buff layer can't
        auto-apply are dropped here; call :meth:`describe_buffs` if you also
        want the diagnostics.
        """
        return self.describe_buffs(source, context, perspective, rating)["applied"]

    def describe_buffs(
        self,
        source: dict[str, Any],
        context: dict[str, Any] | None = None,
        perspective: str = "attacker",
        rating: str | int | float | None = None,
    ) -> dict[str, Any]:
        """Full DSL→Buff translation, including the ``unsupported`` list. ``rating`` is
        the rating the owning unit prints for a rated rule (``{rating: true}``)."""
        from wh40kdc.cruncher.from_dsl import (
            effect_to_buffs,
            resolve_recipient_snapshots,
        )
        from wh40kdc.cruncher.from_dsl_selection import bind_event_subject

        ctx = context if context is not None else {"phase": "shooting"}
        # A rated rule ({rating: true}) reads the rating the owning unit prints.
        resolved = with_rating(self._resolve_rules_bundles(self.raw.get("effect")), rating)
        snapshot = resolve_recipient_snapshots(
            self.raw.get("trigger"),
            resolved,
            source,
            ctx,
            perspective,
        ) if self.raw.get("behavior") == "reactive" else {"effect": resolved}
        if snapshot.get("reason"):
            return {
                "applied": [],
                "unsupported": [
                    {"reason": snapshot["reason"], "effectFragment": resolved}
                ],
                "activatable": [],
            }
        resolved = snapshot.get("effect", resolved)
        if _recipient_snapshot_unavailable(
            self.raw.get("behavior"),
            self.raw.get("trigger"),
            resolved,
        ):
            return {
                "applied": [],
                "unsupported": [
                    {
                        "reason": (
                            "trigger-time recipient snapshot is unavailable; "
                            "current membership cannot establish historical recipients"
                        ),
                        "effectFragment": resolved,
                    }
                ],
                "activatable": [],
            }
        trigger = self.raw.get("trigger")
        # A snapshot-resolved recipient effect is already bound to its trigger-time recipients.
        bound = (
            resolved
            if trigger is None or snapshot.get("resolved")
            else bind_event_subject(trigger, resolved, ctx, perspective)
        )
        moment = trigger_gated(self.raw.get("behavior"), trigger, bound)
        translated = effect_to_buffs(
            moment,
            source,
            ctx,
            perspective,
            {
                "usage": self.raw.get("usage"),
                "duration": (self.raw.get("scope") or {}).get("duration"),
                "trigger": trigger,
            },
        )
        # A menu option whose pool the snapshots cannot resolve is refused alone, ahead of the rest.
        if snapshot.get("scoped"):
            translated = {
                **translated,
                "unsupported": [*snapshot["scoped"], *translated.get("unsupported", [])],
            }
        # An aura (an effect whose target filter reaches units `within` N", e.g. a
        # "within 18\"" reroll) gates on distance to the target. Stamp it here, not
        # in the effect translator, so the effect-translation corpus (bare effects)
        # is unaffected; the gate is permissive until a caller sets distanceInches.
        # Only a single inch range gates.
        rng = aura_inches(resolved)
        if rng is None:
            return translated

        def gate(b: dict[str, Any]) -> dict[str, Any]:
            return {
                **b,
                "applicableWhen": {**(b.get("applicableWhen") or {}), "maxRangeInches": rng},
            }

        return {
            "applied": translated.get("applied", []),
            "unsupported": translated.get("unsupported", []),
            "activatable": [
                {**a, "buffs": [gate(b) for b in a.get("buffs", [])]}
                for a in translated.get("activatable", [])
            ],
        }


class WeaponView:
    """A weapon, linked to the units that carry it."""

    def __init__(self, raw: dict[str, Any], ds: Dataset) -> None:
        #: The full generated ``Weapon`` record.
        self.raw = raw
        self._ds = ds

    @property
    def id(self) -> str:
        return self.raw["id"]

    @property
    def name(self) -> str:
        return self.raw["name"]

    @property
    def units(self) -> list[UnitView]:
        """Units that list this weapon in their ``weapon_ids``."""
        return self._ds.units_with_weapon(self.raw["id"])

    @property
    def type(self) -> str:
        return self.raw["type"]

    @property
    def profiles(self) -> list[dict[str, Any]]:
        """All stat profiles for this weapon (at least one is always present)."""
        return self.raw["profiles"]

    @property
    def profile_count(self) -> int:
        return len(self.raw["profiles"])

    def profile_at(self, i: int = 0) -> dict[str, Any]:
        """The stat profile at index ``i`` (default 0)."""
        profiles = self.raw["profiles"]
        if i < 0 or i >= len(profiles):
            raise IndexError(
                f"WeaponView({self.raw['id']}).profile_at({i}): "
                f"only {len(profiles)} profile(s) defined"
            )
        return profiles[i]

    def keywords_at(self, i: int = 0) -> list[dict[str, Any]]:
        """Catalog views for each keyword referenced by profile ``i``.

        Each entry is ``{"keyword": WeaponKeywordView, "parameters": ...}``;
        unresolved keyword ids are skipped.
        """
        profile = self.profile_at(i)
        out = []
        for ref in profile.get("keywords") or []:
            view = self._ds.weapon_keywords.get(ref["keyword_id"])
            if view is None:
                continue
            out.append({"keyword": view, "parameters": ref.get("parameters")})
        return out

    def profile_buffs(self, i: int | None, context: dict[str, Any]) -> list[dict[str, Any]]:
        """Buffs contributed by profile ``i``'s intrinsic keywords against ``context``."""
        from wh40kdc.cruncher.from_keyword import buffs_from_keyword

        index = i if i is not None else 0
        out: list[dict[str, Any]] = []
        for entry in self.keywords_at(index):
            keyword = entry["keyword"]
            out.extend(
                buffs_from_keyword(
                    keyword_id=keyword.id,
                    weapon_id=self.raw["id"],
                    effect=keyword.raw.get("effect"),
                    parameters=entry["parameters"],
                    context=context,
                )
            )
        return out


class WeaponKeywordView:
    """A weapon-keyword catalog entry, linked to the weapons that reference it."""

    def __init__(self, raw: dict[str, Any], ds: Dataset) -> None:
        #: The full generated ``WeaponKeyword`` record.
        self.raw = raw
        self._ds = ds

    @property
    def id(self) -> str:
        return self.raw["id"]

    @property
    def name(self) -> str:
        return self.raw["name"]

    @property
    def weapons(self) -> list[WeaponView]:
        """Weapons whose profiles reference this keyword id."""
        return self._ds.weapons_with_keyword(self.raw["id"])

    def get_buffs(
        self,
        parameters: dict[str, Any] | None,
        weapon_id: str,
        context: dict[str, Any],
    ) -> list[dict[str, Any]]:
        """Buff contributions from this catalog entry, for one reference site."""
        from wh40kdc.cruncher.from_keyword import buffs_from_keyword

        return buffs_from_keyword(
            keyword_id=self.raw["id"],
            weapon_id=weapon_id,
            effect=self.raw.get("effect"),
            parameters=parameters,
            context=context,
        )


class FactionView:
    """A faction, linked to its units and the records scoped to it."""

    def __init__(self, raw: dict[str, Any], ds: Dataset) -> None:
        #: The full generated ``Faction`` record.
        self.raw = raw
        self._ds = ds

    @property
    def id(self) -> str:
        return self.raw["id"]

    @property
    def name(self) -> str:
        return self.raw["name"]

    @property
    def logo_url(self) -> str | None:
        """URL to the faction's logo/emblem image, or ``None`` if unset."""
        return self.raw.get("logo_url")

    @property
    def units(self) -> list[UnitView]:
        """Units whose ``faction_id`` is this faction (may be empty for successors)."""
        return self._ds.units.by_faction(self.raw["id"])

    @property
    def abilities(self) -> list[AbilityView]:
        """Faction-scoped abilities (abilities whose ``faction_id`` is this faction)."""
        return self._ds.abilities.by_faction(self.raw["id"])

    @property
    def weapons(self) -> list[WeaponView]:
        """Distinct weapons carried by this faction's units."""
        seen: set[str] = set()
        out: list[WeaponView] = []
        for unit in self.units:
            for weapon in unit.weapons:
                if weapon.id in seen:
                    continue
                seen.add(weapon.id)
                out.append(weapon)
        return out


def aura_inches(effect: Any) -> float | int | None:
    """The one inch range every aura-filtered effect target in ``effect`` reaches,
    if there is exactly one (``target.within.range.inches``)."""
    found: list[float | int] = []

    def walk(node: Any) -> None:
        if isinstance(node, list):
            for item in node:
                walk(item)
            return
        if not isinstance(node, dict):
            return
        target = node.get("target")
        if isinstance(node.get("type"), str) and isinstance(target, dict):
            within = target.get("within")
            # A range from a Stratagem's named target is not one from this ability's unit.
            of = within.get("of") if isinstance(within, dict) else None
            if isinstance(of, dict) and "stratagem_target" in of:
                within = None
            rng = within.get("range") if isinstance(within, dict) else None
            inches = rng.get("inches") if isinstance(rng, dict) else None
            if (
                isinstance(inches, (int, float))
                and not isinstance(inches, bool)
                and inches not in found
            ):
                found.append(inches)
        for value in node.values():
            walk(value)

    walk(effect)
    return found[0] if len(found) == 1 else None
