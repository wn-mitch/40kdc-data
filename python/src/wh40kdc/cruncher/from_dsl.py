"""Translate an Ability DSL ``effect`` tree into the Buff stack it contributes
(for an attacker-perspective crunch) along with a list of effect fragments the
translator could not auto-apply.

The buff layer is intentionally a subset of the DSL: it covers the math the
cruncher's expected-value engine reads and reports everything else — choice
nodes (player decisions), dice-gated effects (stochastic), defender-side
Ballistic Skill modifiers, attack-restrictions, unsupported ability grants, mortal wound
triggers — as ``unsupported`` so a UI can surface "this ability has effects
we can't auto-apply" rather than silently dropping them.

Python mirror of ``tools/src/cruncher/from-dsl.ts``. Applied-buff list order
and unsupported-reason strings are pinned by
``conformance/abilities-resolver/from-dsl.json`` /
``defensive-from-dsl.json``.
"""

from __future__ import annotations

import json
import math
from collections.abc import Callable, Mapping, Sequence
from typing import Any, TypeGuard, cast

from wh40kdc.cruncher import from_dsl_levers as _levers
from wh40kdc.cruncher import from_dsl_selection as _selection
from wh40kdc.cruncher.buffs import Buff, BuffSource, EngineContext
from wh40kdc.cruncher.condition_facts import ConditionNeed, condition_fact_key, condition_needs
from wh40kdc.cruncher.damage_roll import quantity_distribution
from wh40kdc.cruncher.from_dsl_shapes import (
    UNSUPPORTED_SHAPE_REASONS,
    StanceGate,
    enumerate_roll_allocation,
    own_definitions,
    own_designation_gate,
    roll_label,
    scaled_to_cap,
    spent_at_most,
    spent_maxima,
    stance_gate_fields,
    unsized_value_reason,
)
from wh40kdc.cruncher.scenario_conditions import (
    attachment_from_members,
    attack_comparison,
    evaluate_controls,
    evaluate_in_region,
    evaluate_rule_active,
    is_neighbour_filter,
    within_neighbour,
)
from wh40kdc.cruncher.scenario_facts import (
    bounds_verdict,
    evaluate_designated,
    evaluate_own_move,
    evaluate_phase_event,
    evaluate_test_result,
    keyword_model_bounds,
    objective_matches,
)
from wh40kdc.cruncher.unsupported_scope import (
    OUT_OF_SCOPE,
    UNDECIDED_CONDITION,
    UNRESOLVED,
    effect_scope,
    fragment_scope,
    wider_scope,
)
from wh40kdc.cruncher.weapon_bindings import resolve_named_weapon_bindings
from wh40kdc.scope import unit_matches_applies_to

EffectTranslation = dict[str, Any]

#: Targets that resolve to the buffed unit itself.
_SELF_TARGETS = frozenset(["this-unit", "ability-unit", "this-model", "selected-unit", "recipient"])
#: Unit-refs naming a single *model* (the bearer, or one model of the unit) rather
#: than its unit. Core rule 19.04: a rule affecting one specified model applies
#: only to that model, even while it is part of an attached unit.
_MODEL_TARGETS = frozenset(["this-model", "model-in-this-unit"])
#: Unit-refs that name a unit the buff layer cannot identify with the buffed unit.
_UNRESOLVED_TARGETS = frozenset(
    ["event-subject", "event-object", "stratagem-target", "bearer-transport"]
)
#: Diagnostic emitted for a model-scoped effect pooled in from an attached member.
_MODEL_SCOPED_REASON = (
    "model-scoped effect from an attached model: applies to that model only (core rule 19.04)"
)
_ATTACKER_TARGET = "attacker"
#: The unit-ref that names the other side of an attack from the attacker's view.
_DEFENDER_TARGETS = frozenset(["defender"])


RECIPIENT_SNAPSHOT_UNAVAILABLE = (
    "trigger-time recipient snapshot is unavailable; current membership cannot "
    "establish historical recipients"
)
_STOCHASTIC_DICE_GATED_REASON = "dice-gated effect: stochastic; not expressible as a buff"


# The failed dice a re-roll can take, narrowest first.
_REROLL_SUBSETS = ("ones", "ones-and-twos", "all-failures")


def effect_to_buffs(
    effect: Any,
    source: BuffSource,
    context: EngineContext,
    perspective: str = "attacker",
    activation: dict[str, Any] | None = None,
) -> EffectTranslation:
    """Translate an effect tree and preserve player-controlled activation metadata. Every
    unsupported fragment carries its ``scope`` (see ``unsupported_scope``)."""
    out = _translate_effect(effect, source, context, perspective, activation)
    for fragment in out["unsupported"]:
        fragment["scope"] = _scope_of(fragment, source, context, perspective, 0)
    return out


#: How deep an undecided condition's body is translated to find its scope.
_SCOPE_DEPTH = 4


def _scope_of(
    fragment: dict[str, Any],
    source: BuffSource,
    context: EngineContext,
    perspective: str,
    depth: int,
) -> str:
    """The scope of a fragment. An undecided condition matters only as much as what it gates: its
    body is translated as if the condition held, and a body that yields no buff or lever takes the
    widest scope of its own fragments; a body that could change the attack stays unresolved. An
    undecided trigger moment is reported as the ability part it gates, whose body is its effect."""
    if not UNDECIDED_CONDITION.match(fragment["reason"]):
        return fragment_scope(
            fragment["reason"], fragment.get("effectFragment"), POST_ATTACK_MOMENT
        )
    node = fragment.get("effectFragment")
    if (
        depth >= _SCOPE_DEPTH
        or not _is_object(node)
        or node.get("type") not in ("conditional", "ability-part")
        or node.get("effect") is None
    ):
        return UNRESOLVED
    body = _translate_effect(node["effect"], source, context, perspective)
    if body["applied"] or body["activatable"]:
        return UNRESOLVED
    scope = OUT_OF_SCOPE
    for inner in body["unsupported"]:
        scope = wider_scope(scope, _scope_of(inner, source, context, perspective, depth + 1))
    return scope


def _translate_effect(
    effect: Any,
    source: BuffSource,
    context: EngineContext,
    perspective: str = "attacker",
    activation: dict[str, Any] | None = None,
) -> EffectTranslation:
    out: EffectTranslation = {"applied": [], "unsupported": [], "activatable": []}
    if recipient_snapshot_reason(None, effect) is not None:
        snapshot = resolve_recipient_snapshots(None, effect, source, context, perspective)
        if snapshot.get("reason"):
            out["unsupported"].append(
                {
                    "reason": snapshot["reason"],
                    "effectFragment": effect,
                }
            )
            return out
        out["unsupported"].extend(snapshot.get("scoped", []))
        effect = snapshot["effect"]
    effect = resolve_named_weapon_bindings(effect)
    effect = _lasting_setup(effect, activation.get("duration") if activation else None)
    ability_id = source.get("abilityId", "effect") if source.get("kind") == "ability" else "effect"
    opts = {
        "context": context,
        "perspective": perspective,
        "abilityId": ability_id,
        "duration": activation.get("duration") if activation else None,
        "usage": activation.get("usage") if activation else None,
        # The abilities the owning record prints, by definition id, for a grant naming one by
        # reference.
        "definitions": own_definitions(effect, ability_id),
    }
    # The record's own hit or wound trigger is the roll its effect acts on, as an ability part's is.
    effect, opts = _on_attack_roll(activation.get("trigger") if activation else None, effect, opts)
    _walk(
        effect,
        source,
        {
            **opts,
            "selections": _selection.selection_order(effect),
            "spentMax": spent_maxima(effect),
        },
        out,
    )
    if activation and (
        activation.get("usage") is not None
        or activation.get("cost") is not None
        or activation.get("optional") is True
    ):
        limits_value = activation.get("usage")
        limits = limits_value if isinstance(limits_value, list) else [limits_value]
        counts: list[float] = []
        for limit in limits:
            if not _is_object(limit) or limit.get("per") == "model":
                continue
            count = limit.get("count")
            if isinstance(count, (int, float)) and not isinstance(count, bool):
                counts.append(float(count))
            elif limit.get("frequency") != "n-per-battle":
                counts.append(1)
        group = {"id": f"{ability_id}?usage", "maxActivations": min(counts)} if counts else None
        if out["applied"]:
            lever: dict[str, Any] = {
                "id": f"{ability_id}#activate",
                "label": _label_for_buffs(out["applied"]),
                "buffs": out["applied"],
            }
            if group:
                lever["group"] = group
            out["activatable"].append(lever)
            out["applied"] = []
        for lever in out["activatable"]:
            # The usage limit counts activations of the ability. Options picked within one
            # activation (a dice pool, choice, stance or order) are capped by their own pool.
            pooled = _is_activation_pool((lever.get("group") or {}).get("id"), ability_id)
            if group and not pooled and lever.get("group", {}).get("id") != group["id"]:
                if lever.get("group"):
                    lever["groups"] = [*(lever.get("groups") or []), group]
                else:
                    lever["group"] = group
            requirement = {
                key: value
                for key, value in activation.items()
                if key not in ("duration", "trigger")
            }
            lever["requires"] = [requirement, *(lever.get("requires") or [])]
    return out


def _is_activation_pool(group_id: Any, ability_id: str) -> bool:
    """Whether ``group_id`` is a pool of ``ability_id`` picked together in one activation."""
    return isinstance(group_id, str) and any(
        group_id == f"{ability_id}{suffix}" for suffix in ("", "?choice", "?stance", "?order")
    )


def _is_object(value: Any) -> TypeGuard[dict[str, Any]]:
    return isinstance(value, dict)


def _is_model_scoped_from_attached_member(node: dict[str, Any], source: BuffSource) -> bool:
    """Is this node a model-scoped effect reaching the buffed unit from *another*
    member of the combined unit? Core rule 19.04 keeps those on their own model:
    an attached Librarian's personal 4+ invulnerable save is not a 4+ invulnerable
    save for the ten Intercessors it joined.

    Keyed on the buff *source*, not on the DSL condition — the leak is not limited
    to abilities gated on an attachment-role condition (an Archon's Shadowfield
    says only "the bearer"), and the resolver already tags pooled member abilities
    as ``abilityKind: "attached"``. An ability read as the chosen unit's own
    (``abilityKind: "unit"``) is unaffected."""
    if source.get("kind") != "ability" or source.get("abilityKind") != "attached":
        return False
    target = node.get("target")
    return isinstance(target, str) and target in _MODEL_TARGETS


def _aura_filter_keywords(
    node: dict[str, Any],
    modifier: dict[str, Any],
    opts: dict[str, Any],
    out: EffectTranslation,
) -> bool:
    """Apply an aura's recipient gate, rejecting filters the buff context cannot resolve."""
    if "recipient_filter" in modifier:
        recipient = modifier.get("recipient_filter")
        if not _is_object(recipient):
            out["unsupported"].append(
                {
                    "reason": "aura recipient keywords are unavailable or its filter is malformed",
                    "effectFragment": node,
                }
            )
            return False
        all_of = recipient.get("all_of", [])
        any_of = recipient.get("any_of", [])
        none_of = recipient.get("none_of", [])
        not_all_of = recipient.get("not_all_of", [])
        if set(recipient) - {"all_of", "any_of", "none_of", "not_all_of"} or any(
            not isinstance(keywords, list)
            or any(not isinstance(keyword, str) or not keyword for keyword in keywords)
            for keywords in (all_of, any_of, none_of, not_all_of)
        ):
            out["unsupported"].append(
                {
                    "reason": "aura recipient keywords are unavailable or its filter is malformed",
                    "effectFragment": node,
                }
            )
            return False
        context_key = "attackerKeywords" if opts["perspective"] == "attacker" else "targetKeywords"
        context_keywords = opts["context"].get(context_key)
        if not isinstance(context_keywords, list) or any(
            not isinstance(keyword, str) or not keyword for keyword in context_keywords
        ):
            out["unsupported"].append(
                {
                    "reason": "aura recipient keywords are unavailable or its filter is malformed",
                    "effectFragment": node,
                }
            )
            return False
        available = {keyword.lower() for keyword in context_keywords}
        if any(keyword.lower() not in available for keyword in all_of):
            return False
        if any_of and not any(keyword.lower() in available for keyword in any_of):
            return False
        if any(keyword.lower() in available for keyword in none_of):
            return False
        if not_all_of and all(keyword.lower() in available for keyword in not_all_of):
            return False
    if "emitter_filter" in modifier:
        out["unsupported"].append(
            {
                "reason": "aura emitter filter requires the source unit's keywords",
                "effectFragment": node,
            }
        )
        return False
    return True


#: An aura whose emitter's identity the context cannot establish.
_AURA_EMITTER_REASON = "aura emitter filter requires the source unit's keywords"

#: Nodes that only carry a granted definition's aura to its recipients (see ``auraEmitter``).
_AURA_EMITTER_NODES = frozenset({"aura", "sequence", "rules-bundle", "ability-part"})


def _contains_aura(node: Any) -> bool:
    """Whether ``node`` applies an ``aura`` anywhere beneath it."""
    if isinstance(node, list):
        return any(_contains_aura(item) for item in node)
    if not isinstance(node, dict):
        return False
    return node.get("type") == "aura" or any(_contains_aura(v) for v in node.values())


#: Diagnostic emitted for a model-scoped effect of a Stratagem that targets one model.
_STRATAGEM_MODEL_REASON = "model-only target"


def _is_model_scoped_from_stratagem(
    node: dict[str, Any], source: BuffSource, opts: dict[str, Any]
) -> bool:
    """Is this node a model-scoped effect of a Stratagem that targets one model (``selectsModel``)?

    It reaches that model alone, so it is a buff on the buffed unit only when the unit is that
    one model; an unknown model count is not assumed to be one. Mirrors TS
    ``isModelScopedFromStratagem``."""
    if source.get("kind") != "ability" or source.get("selectsModel") is not True:
        return False
    target = node.get("target")
    if not (isinstance(target, str) and target in _MODEL_TARGETS):
        return False
    key = "attackerModelCount" if opts["perspective"] == "attacker" else "targetModelCount"
    return opts["context"].get(key) != 1


def _designate_entry(
    node: dict[str, Any],
    applies: dict[str, Any],
    source: BuffSource,
    opts: dict[str, Any],
    out: EffectTranslation,
) -> None:
    """One ``applies`` entry of a designate-target: a lever for attacks on the unit, or a debuff."""
    if applies.get("to") in ("attackers-of-target", "bearer-attacks-target"):
        for filt in (
            applies.get("attacker"),
            applies.get("attacker_filter"),
            applies.get("attacker_unit_filter"),
        ):
            if filt is None:
                continue
            verdict = _attacker_verdict(filt, opts["context"])
            if verdict is False:
                return
            if verdict == "unknown":
                out["unsupported"].append(
                    {
                        "reason": "designate-target attacker filter is unresolved",
                        "effectFragment": node,
                    }
                )
                return
        # A designation restricted to units the target is not (e.g. an enemy VEHICLE) never
        # marks it.
        select = node.get("select")
        selector = (
            select.get("selector") if _is_object(select) and select.get("kind") == "unit" else None
        )
        if (
            _is_object(selector)
            and "filter" in selector
            and _matches_unit_filter(selector["filter"], opts["context"], "target", "enemy")
            is False
        ):
            return
        sub: EffectTranslation = {"applied": [], "unsupported": [], "activatable": []}
        _walk(applies.get("effect"), source, opts, sub)
        out["unsupported"].extend(sub["unsupported"])
        requirement = {
            "select": node.get("select"),
            "duration": node.get("duration"),
        }
        for lever in sub["activatable"]:
            lever["requires"] = [requirement, *(lever.get("requires") or [])]
        out["activatable"].extend(sub["activatable"])
        if sub["applied"]:
            designation_value = node.get("designation")
            designation = designation_value if isinstance(designation_value, str) else "designated"
            out["activatable"].append(
                {
                    "id": f"{opts['abilityId']}#{designation}",
                    "label": f"Designated target: {_label_for_buffs(sub['applied'])}",
                    "buffs": sub["applied"],
                    "requires": [requirement],
                }
            )
    else:
        out["unsupported"].append(
            {
                "reason": ("designate-target debuff on the marked unit: not a buff on the bearer"),
                "effectFragment": node,
            }
        )


def _walk(node: Any, source: BuffSource, opts: dict[str, Any], out: EffectTranslation) -> None:
    if not _is_object(node):
        return
    # Core rule 19.04 gate, applied before any leaf translation and under both
    # perspectives. Safe at this level because no container node (`sequence`,
    # `conditional`, `choice`, …) carries a model-scoped target — only leaves
    # do — so this can never swallow a subtree holding unit-scoped effects too.
    if _is_model_scoped_from_attached_member(node, source):
        out["unsupported"].append({"reason": _MODEL_SCOPED_REASON, "effectFragment": node})
        return
    if _is_model_scoped_from_stratagem(node, source, opts):
        out["unsupported"].append({"reason": _STRATAGEM_MODEL_REASON, "effectFragment": node})
        return
    if node.get("target") == "model-in-this-unit":
        out["unsupported"].append(
            {
                "reason": "model-in-this-unit: individual model identity is unresolved",
                "effectFragment": node,
            }
        )
        return
    # An ability grant reports its own unresolved holders.
    if (
        isinstance(node.get("target"), str)
        and node["target"] in _UNRESOLVED_TARGETS
        and node.get("type") != "ability-grant"
    ):
        out["unsupported"].append(
            {
                "reason": f'target "{node["target"]}" is not resolved by the buff engine',
                "effectFragment": node,
            }
        )
        return
    if opts.get("defaultTarget") is not None and "target" not in node:
        node = {**node, "target": opts["defaultTarget"]}
    # A unit selection reaching the selected unit is a player lever; its eligibility is what the
    # player vouches for, so it is planned before the fidelity check below.
    if node.get("type") == "select-units":
        plan = _selection.plan_selection(node, source, opts["perspective"], opts["context"])
        if plan["kind"] != "none":
            _selection.translate_selection(plan, node, source, opts, out)
            return
    if node.get("type") == "for-each-unit":
        bound = _selection.bind_each_recipient(node)
        if bound is not None:
            _walk(bound, source, opts, out)
            return
    if _has_unresolved_fidelity_binding(node):
        out["unsupported"].append({"reason": _FIDELITY_BINDING_REASON, "effectFragment": node})
        return
    # "add the number of YP you just spent": a lever at the most the spend can spend; the player
    # vouches for spending it.
    spent_most = spent_at_most(node, opts.get("spentMax"))
    if spent_most is not None:
        _selection.offer_lever(
            spent_most[0],
            source,
            opts,
            out,
            {
                "id": f"{opts['abilityId']}#spent-max",
                "label": "Spending the most",
                "requires": [spent_most[1]],
            },
        )
        return
    # A scaled or bound value (a count on the board, the battle size, a bound roll) has no fixed
    # size here: applying the printed value would over- or under-state it.
    unsized = unsized_value_reason(node)
    if unsized is not None:
        # A capped scaling ("+2 A per embarked model, to a maximum of +22") is a lever at its cap;
        # the player vouches for the count that reaches it.
        at_cap = scaled_to_cap(node)
        if at_cap is not None:
            _selection.offer_lever(
                at_cap,
                source,
                opts,
                out,
                {
                    "id": f"{opts['abilityId']}#at-cap",
                    "label": "At its maximum",
                    "requires": [node.get("scaling")],
                },
            )
            return
        out["unsupported"].append({"reason": unsized, "effectFragment": node})
        return
    # An ability another unit provides reaches the crunched unit only through a friendly filter,
    # an aura's recipient or a selection; its own unit and model are the provider, not the
    # crunched unit.
    if (
        _selection.is_provided_by_another_unit(source)
        and isinstance(node.get("target"), str)
        and node["target"] in _selection.PROVIDER_TARGETS
    ):
        return
    # Walking a granted definition for a non-holder: what is not an aura is the holder's own.
    if opts.get("auraEmitter") is not None and node.get("type") not in _AURA_EMITTER_NODES:
        if _contains_aura(node):
            out["unsupported"].append({"reason": _AURA_EMITTER_REASON, "effectFragment": node})
        return
    target = node.get("target")
    if _is_object(target):
        if target.get("member_of") == "attacker":
            side = "attacker"
        elif target.get("member_of") == "defender" or target.get("owner") == "enemy":
            side = "target"
        else:
            side = "attacker" if opts["perspective"] == "attacker" else "target"
        verdict = _matches_unit_filter(
            _without_own_holding(target, source, opts["context"]),
            opts["context"],
            side,
            "enemy" if target.get("owner") == "enemy" else "friendly",
        )
        # A printed grant's holders emit its auras: a unit that is not a holder can still be a
        # recipient.
        grant_modifier = node.get("modifier")
        definition = grant_modifier.get("definition") if _is_object(grant_modifier) else None
        if (
            verdict is False
            and node.get("type") == "ability-grant"
            and _is_object(definition)
            and _contains_aura(definition)
        ):
            _walk(definition, source, {**opts, "auraEmitter": target}, out)
            return
        if verdict is False:
            return
        if verdict == "unknown":
            out["unsupported"].append(
                {
                    "reason": (
                        "unit-filter target: identity, state or model membership is unresolved"
                    ),
                    "effectFragment": node,
                }
            )
            return
    # An `incoming` change modifies attacks made against its target. On the buffed unit it is the
    # attacker's side of those attacks, which the `target: "attacker"` form already models; it never
    # modifies the buffed unit's own attacks.
    # On the defender it changes every friendly attack against that unit, the buffed unit's among
    # them, so the attacker perspective reads it as a change for friendly units; the target
    # perspective has no such attack.
    node_modifier = node.get("modifier")
    if (
        _is_object(node_modifier)
        and node_modifier.get("incoming") is True
        and _classify_target(node) == "defender"
    ):
        if opts["perspective"] != "attacker":
            return
        stripped = {k: v for k, v in node_modifier.items() if k != "incoming"}
        _walk({**node, "target": {"owner": "friendly"}, "modifier": stripped}, source, opts, out)
        return
    if (
        _is_object(node_modifier)
        and node_modifier.get("incoming") is True
        and _classify_target(node) == "self"
    ):
        if opts["perspective"] == "attacker":
            return
        if node.get("type") in ("roll-modifier", "stat-modifier"):
            stripped = {k: v for k, v in node_modifier.items() if k != "incoming"}
            _walk({**node, "target": _ATTACKER_TARGET, "modifier": stripped}, source, opts, out)
        else:
            out["unsupported"].append(
                {
                    "reason": (
                        f"{_js_str(node.get('type'))}: an incoming change to attacks "
                        "against the unit is not modelled"
                    ),
                    "effectFragment": node,
                }
            )
        return
    node_type = node.get("type")
    if node_type == "re-roll":
        _translate_reroll(node, source, opts, out)
    elif node_type == "roll-modifier":
        _translate_roll_modifier(node, source, opts, out)
    elif node_type == "stat-modifier":
        _translate_stat_modifier(node, source, opts, out)
    elif node_type == "feel-no-pain":
        _translate_feel_no_pain(node, source, opts, out)
    elif node_type == "weapon-ability-grant":
        _translate_keyword_grant(node, source, opts, out)
    elif node_type == "damage-reduction":
        _translate_damage_reduction(node, source, opts, out)
    elif node_type == "invulnerable-save":
        _translate_invulnerable_save(node, source, opts, out)
    elif node_type == "named-region-state":
        _translate_named_region_state(node, source, opts, out)
    elif node_type == "conditional":
        _translate_conditional(node, source, opts, out)
    elif node_type in ("rules-bundle", "sequence"):
        steps = node.get("steps") or []
        floors = _complementary_floors(steps, source, opts)
        for index, step in enumerate(steps):
            floor = floors.get(index)
            if floor is None:
                _walk(step, source, opts, out)
            elif floor == "weaker":
                _walk(step.get("effect"), source, opts, out)
            else:
                out["unsupported"].append(
                    {
                        "reason": complement_reason(step["condition"]),
                        "effectFragment": step,
                        "needs": _undecided_needs(
                            step["condition"],
                            opts["context"],
                            opts["perspective"],
                            None if opts.get("grantedHolder") else source,
                        ),
                    }
                )
    elif node_type == "ability-part":
        # Orders are issued at their own moment and last for the part's duration: each Order is a
        # lever for the attacks made while it lasts, as a stance option is.
        effect = node.get("effect")
        if isinstance(effect, dict) and effect.get("type") == "issue-orders":
            order_opts = {
                **opts,
                "duration": node.get("duration", opts.get("duration")),
                "usage": opts.get("usage") if node.get("usage") is None else node["usage"],
            }
            _walk(effect, source, order_opts, out)
            return
        if node.get("trigger") is not None:
            effect = node.get("effect")
            bound = _selection.bind_event_subject(
                node["trigger"], effect, opts["context"], opts["perspective"]
            )
            if bound is not effect:
                _walk({**node, "effect": bound}, source, opts, out)
                return
        part_opts = {
            **opts,
            "duration": node.get("duration", opts.get("duration")),
            "usage": opts.get("usage") if node.get("usage") is None else node["usage"],
        }
        step_effect, step_opts = _on_attack_roll(node.get("trigger"), node.get("effect"), part_opts)
        # An untriggered part with its own duration is a record root of its own (_lasting_setup).
        if node.get("trigger") is None and "duration" in node:
            step_effect = _lasting_setup(step_effect, node["duration"])
        part = node if step_effect is node.get("effect") else {**node, "effect": step_effect}
        if (
            node.get("optional") is True
            or node.get("cost") is not None
            or node.get("usage") is not None
        ):
            _translate_named_effect(part, source, step_opts, out)
        else:
            gated = moment_gate(part.get("trigger"), part.get("effect"), node)
            _walk(gated, source, step_opts, out)
    elif node_type == "choice":
        # Player decision — each branch becomes an opt-in lever (pick one).
        _enumerate_choice(node, source, opts, out)
    elif node_type == "dice-gated":
        # Probabilistic; the buff layer is deterministic.
        out["unsupported"].append(
            {
                "reason": _STOCHASTIC_DICE_GATED_REASON,
                "effectFragment": node,
            }
        )
    elif node_type == "dice-table":
        _translate_dice_table(node, source, opts, out)
    elif node_type == "dice-pool-allocation":
        # Player spends dice on options at runtime — each buff-bearing option
        # becomes an opt-in lever, grouped under the pool's activation cap.
        _enumerate_dice_pool(node, source, opts, out)
    elif node_type == "roll":
        # A pool roll whose dice are allocated to named options (Blessings of Khorne) is the
        # same lever set dice-pool-allocation produced; any other bound roll only scopes its
        # nested effect.
        if not enumerate_roll_allocation(
            node, source, opts, out, _collect_option_buffs, _label_for_buffs
        ):
            _walk(node.get("effect"), source, opts, out)
    elif node_type in UNSUPPORTED_SHAPE_REASONS:
        out["unsupported"].append(
            {"reason": UNSUPPORTED_SHAPE_REASONS[node_type], "effectFragment": node}
        )
    elif node_type == "select-units":
        # Targeting wrapper — the selected units receive the nested effect.
        _walk(node.get("effect"), source, opts, out)
    elif node_type == "aura":
        # An aura's own target names the side it reaches, not a unit-ref: friendly
        # recipients are the buffed side, enemy ones the other.
        aura_target = node.get("target")
        side = (
            "self"
            if aura_target == "friendly-within-aura"
            else "defender"
            if aura_target == "enemy-within-aura"
            else "unknown"
        )
        if side == "unknown" or (side == "defender" and opts["perspective"] != "target"):
            return
        modifier = node.get("modifier")
        if not _is_object(modifier):
            out["unsupported"].append(
                {
                    "reason": "aura without nested effect: not a combat buff",
                    "effectFragment": node,
                }
            )
            return
        # ``eligible`` names the units the aura reaches (its owner relative to the aura's
        # holder); the buffed unit is the recipient, so it must match before the effect applies.
        if "eligible" in modifier:
            eligible = _matches_unit_filter(
                modifier["eligible"],
                opts["context"],
                "attacker" if opts["perspective"] == "attacker" else "target",
                "enemy" if side == "defender" else "friendly",
            )
            if eligible is False:
                return
            if eligible == "unknown":
                out["unsupported"].append(
                    {
                        "reason": (
                            "aura recipient keywords are unavailable or its filter is malformed"
                        ),
                        "effectFragment": node,
                    }
                )
                return
        if not _aura_filter_keywords(node, modifier, opts, out):
            return
        # A granted aura's emitter is one of the grant's holders; like an emitter filter, an
        # unknown source identity does not establish it.
        emitter = opts.get("auraEmitter")
        if emitter is not None and (
            _matches_unit_filter(emitter, {"phase": opts["context"].get("phase")}, "attacker")
            is not True
        ):
            out["unsupported"].append({"reason": _AURA_EMITTER_REASON, "effectFragment": node})
            return
        effect = modifier.get("effect")
        if isinstance(effect, dict):
            recipient_opts = {k: v for k, v in opts.items() if k != "auraEmitter"}
            _walk(effect, source, recipient_opts, out)
        else:
            out["unsupported"].append(
                {
                    "reason": "aura without nested effect: not a combat buff",
                    "effectFragment": node,
                }
            )
    elif node_type == "designate-target":
        # Mark an enemy unit; when `to: attackers-of-target` or
        # `to: bearer-attacks-target` the nested effect is a buff the attacks
        # against that unit receive (Oath of Moment). Which enemy unit is
        # designated is the player's pick, so its buffs are one opt-in lever
        # ("this defender is the designated unit"); the player vouches for the
        # selection's eligibility (range, visibility, "hit by those attacks").
        # A `to: target` debuff lands on the enemy, not the bearer, so it is not
        # a buff in this perspective.
        # "applies" is one entry, or a list with one entry per `to` (a direct effect and attacks
        # against the unit).
        applies_raw = node.get("applies")
        if isinstance(applies_raw, list):
            for entry in applies_raw:
                if isinstance(entry, dict):
                    _designate_entry(node, entry, source, opts, out)
        else:
            _designate_entry(
                node, applies_raw if isinstance(applies_raw, dict) else {}, source, opts, out
            )
    elif node_type == "risk-reward":
        # The reward is the buff; the risk (self-damage on a failed test) is not.
        _walk(node.get("reward"), source, opts, out)
    elif node_type == "move-type":
        # What follows a move type applies to a unit once it has made that move: the player's
        # pick, vouched for by the move. Before and while it moves are movement rules, not buffs.
        if "after" not in node:
            return
        move_modifier: dict[str, Any] = {"move_type": node.get("move_type")}
        if "mode" in node:
            move_modifier["mode"] = node.get("mode")
        move = {"type": "move", "target": "this-unit", "modifier": move_modifier}
        kind = _js_str(node.get("move_type"))
        if "mode" in node:
            kind += f"-{_js_str(node.get('mode'))}"
        name = node["name"] if isinstance(node.get("name"), str) else kind
        _selection.offer_lever(
            node["after"],
            source,
            opts,
            out,
            {
                "id": f"{opts['abilityId']}#move:{kind}",
                "label": f"After {name}",
                "requires": [move],
            },
        )
    elif node_type == "stance-selection-capacity":
        _translate_stance_capacity(node, source, opts, out)
    elif node_type == "mortal-wounds":
        _translate_mortal_wounds(node, source, opts, out)
    elif node_type == "stance-select":
        # Pick-one modal buff — each option is an opt-in lever (pick one).
        _enumerate_named_options(node, source, opts, out, f"{opts['abilityId']}?stance", 1)
    elif node_type == "issue-orders":
        # Officer issues one Order from the menu — each is an opt-in lever.
        _enumerate_named_options(node, source, opts, out, f"{opts['abilityId']}?order", 1)
    elif node_type == "resource-action-menu":
        # Each action is an INDEPENDENT reactive lever, not a pick-one group:
        # unlike stance-select/issue-orders, multiple actions (and repeats of
        # the same action by different units — see
        # `usage.repeatable_if_different_unit`) can fire in the same phase,
        # so no shared `group`/`maxActivations` cap is attached here.
        _enumerate_menu_actions(node, source, opts, out)
    elif node_type == "roll-result":
        _levers.translate_roll_result(node, source, opts, out)
    elif node_type == "ignore-modifiers":
        _levers.translate_ignore_modifiers(node, source, opts, out)
    elif node_type == "ability-grant":
        _levers.translate_ability_grant(node, source, opts, out)
    elif node_type == "rule-state":
        # Changes to which abilities a unit has (a named ability suppressed or exchanged) persist
        # beyond the attack; the buff engine does not track ownership.
        modifier = node.get("modifier")
        persistent = isinstance(modifier, dict) and (
            isinstance(modifier.get("rule"), dict)
            or modifier.get("direction") == "exchanged"
            or "except_from" in modifier
        )
        out["unsupported"].append(
            {
                "reason": (
                    "rule-state: persistent ability ownership and suppression are not resolved"
                    " by the buff engine"
                    if persistent
                    else 'effect type "rule-state" is not modelled by the buff layer'
                ),
                "effectFragment": node,
            }
        )
    elif node_type == "ability-modifier":
        _levers.translate_ability_modifier(node, source, opts, out)
    else:
        # Unknown effect — record it. Covers ability-grant, deep-strike,
        # mortal-wounds, cp-gain, movement-modifier, etc.
        out["unsupported"].append(
            {
                "reason": f'effect type "{_js_str(node_type)}" is not modelled by the buff layer',
                "effectFragment": node,
            }
        )


# ---------------------------------------------------------------------------
# Leaf translators
# ---------------------------------------------------------------------------


def _classify_target(node: dict[str, Any]) -> str:
    """Classify a node's ``target`` field: ``"self"`` / ``"attacker"`` /
    ``"defender"`` / ``"unknown"``."""
    target = node.get("target")
    # A unit filter reaches every unit it matches: friendly ones are the buffed side,
    # enemy ones the other.
    if _is_object(target) and "event_var" not in target and "selection_var" not in target:
        if target.get("member_of") in ("attacker", "defender"):
            return target["member_of"]
        # A Stratagem's named target is the unit it was used on: the unit opted into it.
        if isinstance(target.get("stratagem_target"), str):
            return "self"
        if isinstance(target.get("unit_ids"), list) and target.get("owner") in (None, "any"):
            return "self"
        if target.get("owner") == "friendly" or (
            target.get("owner") is None and target.get("member_of") == "this-unit"
        ):
            return "self"
        if target.get("owner") == "enemy":
            return "defender"
        return "unknown"
    if not isinstance(target, str):
        return "unknown"
    if target == _ATTACKER_TARGET:
        return "attacker"
    if target in _DEFENDER_TARGETS:
        return "defender"
    if target in _SELF_TARGETS:
        return "self"
    return "unknown"


def _applies_to_buffed_unit(node: dict[str, Any], perspective: str) -> bool:
    """Does this node's target match the buffed unit under the perspective?"""
    cls = _classify_target(node)
    if cls == "self":
        return True
    if cls == "attacker":
        return perspective == "attacker"
    if cls == "defender":
        return perspective == "target"
    return False


def _translate_reroll(
    node: dict[str, Any], source: BuffSource, opts: dict[str, Any], out: EffectTranslation
) -> None:
    # Rerolls are inherently attacker-side. Apply only under the matching
    # perspective so a target-perspective walk doesn't grab the attacker's
    # reroll-failed-hits buff.
    if opts["perspective"] == "attacker" and not _applies_to_buffed_unit(node, "attacker"):
        return
    modifier = node.get("modifier")
    if not _is_object(modifier):
        out["unsupported"].append(
            {"reason": "re-roll: missing modifier object", "effectFragment": node}
        )
        return
    narrowed = _unhonorable_narrowing(modifier)
    if narrowed:
        out["unsupported"].append(
            {
                "reason": (
                    f're-roll: narrows by "{narrowed}" which the cruncher can\'t resolve here'
                ),
                "effectFragment": node,
            }
        )
        return
    roll = modifier.get("roll")
    # A `value: 1` on a re-roll modifier unambiguously means "re-roll rolls of
    # 1". A historical migration mis-defaulted such nodes to `subset:
    # "all-failures"`; honor the value as the source of truth. An unrestricted
    # optional re-roll (`result_scope: "any-result"`, no `subset`) is
    # "all-failures" to the expected-value engine: a rational player re-rolls
    # only failures.
    subset: Any
    if modifier.get("value") == 1:
        subset = "ones"
    elif modifier.get("subset") is None and modifier.get("result_scope") == "any-result":
        subset = "all-failures"
    else:
        subset = modifier.get("subset")
    # Under target perspective, only "save" rerolls fire on the buffed unit.
    if opts["perspective"] == "target" and roll != "save":
        return
    damage_path = roll in ("hit", "wound", "save", "damage")
    applicability = combine_optional(
        combine_optional(
            _attack_type_applicability(modifier), _weapon_type_applicability(modifier)
        ),
        weapon_applicability(modifier),
    )
    # Re-rolling a random Attacks characteristic: the engine re-rolls each model's dice below the
    # mean.
    if roll == "attacks" and modifier.get("count") is None and subset in _REROLL_SUBSETS:
        if opts["perspective"] == "attacker":
            out["applied"].append(
                with_applicability(
                    {
                        "source": source,
                        "contribution": {"type": "reroll", "roll": roll, "subset": subset},
                    },
                    applicability,
                )
            )
        return
    # "Re-roll one Hit roll": one die across the pool, which the engine prices
    # (engine.py). A larger finite permission is non-linear in a
    # way the engine does not model; applying it as an uncapped reroll would
    # silently overstate the effect.
    if modifier.get("count") is not None and damage_path:
        if modifier.get("count") == 1 and subset == "all-failures":
            out["applied"].append(
                with_applicability(
                    {"source": source, "contribution": {"type": "reroll-one", "roll": roll}},
                    applicability,
                )
            )
            return
        out["unsupported"].append(
            {
                "reason": (
                    "re-roll: a count-capped permission other than one die of any result "
                    "is not modelled by the expected-value engine"
                ),
                "effectFragment": node,
            }
        )
        return
    if damage_path and subset in _REROLL_SUBSETS:
        out["applied"].append(
            with_applicability(
                {
                    "source": source,
                    "contribution": {"type": "reroll", "roll": roll, "subset": subset},
                },
                applicability,
            )
        )
        return
    out["unsupported"].append(
        {
            "reason": (
                f're-roll on "{roll_label(roll)}" (subset "{_js_str(subset)}") '
                "is outside the damage path"
            ),
            "effectFragment": node,
        }
    )


def _translate_roll_modifier(
    node: dict[str, Any], source: BuffSource, opts: dict[str, Any], out: EffectTranslation
) -> None:
    modifier = node.get("modifier")
    if not _is_object(modifier):
        out["unsupported"].append(
            {"reason": "roll-modifier: missing modifier object", "effectFragment": node}
        )
        return
    narrowed = _unhonorable_narrowing(modifier)
    if narrowed:
        out["unsupported"].append(
            {
                "reason": (
                    f'roll-modifier: narrows by "{narrowed}" which the cruncher can\'t resolve here'
                ),
                "effectFragment": node,
            }
        )
        return
    value = _signed_value(modifier)
    if value is None:
        out["unsupported"].append(
            {
                "reason": (
                    f'roll-modifier: operation "{_js_str(modifier.get("operation"))}" not supported'
                ),
                "effectFragment": node,
            }
        )
        return
    roll = modifier.get("roll")
    # A change to the attacker's roll belongs to the side it favours: one that helps the attacker
    # is the attacking side's own rule, one that hinders it defends the unit being attacked.
    attacker_change = _classify_target(node) == "attacker"
    # Each roll type is intrinsically on one side. Hit / wound / damage are
    # attacker-side; save is defender-side.
    if opts["perspective"] == "attacker":
        if attacker_change and value < 0:
            return
        if not _applies_to_buffed_unit(node, "attacker"):
            return
        if roll == "save":
            return  # saves apply to the defender, not the attacker.
    else:
        # Target perspective accepts: self+save (own save rolls), or
        # attacker+hit/wound (penalty to incoming attacker rolls).
        cls = _classify_target(node)
        if cls == "attacker":
            if roll not in ("hit", "wound"):
                return
            if attacker_change and value > 0:
                return
        elif cls == "self":
            if roll != "save":
                return
        else:
            return
    contribution_type = (
        {
            "hit": "hit-mod",
            "wound": "wound-mod",
            "save": "save-mod",
            "damage": "damage-mod",
        }.get(roll)
        if isinstance(roll, str)
        else None
    )
    if contribution_type is None:
        out["unsupported"].append(
            {
                "reason": f'roll-modifier on "{roll_label(roll)}" is outside the damage path',
                "effectFragment": node,
            }
        )
        return
    out["applied"].append(
        with_applicability(
            {"source": source, "contribution": {"type": contribution_type, "value": value}},
            combine_optional(_weapon_type_applicability(modifier), weapon_applicability(modifier)),
        )
    )


def _translate_stat_modifier(
    node: dict[str, Any], source: BuffSource, opts: dict[str, Any], out: EffectTranslation
) -> None:
    modifier = node.get("modifier")
    if not _is_object(modifier):
        out["unsupported"].append(
            {"reason": "stat-modifier: missing modifier object", "effectFragment": node}
        )
        return
    narrowed = _unhonorable_narrowing(modifier)
    if narrowed:
        out["unsupported"].append(
            {
                "reason": (
                    f'stat-modifier: narrows by "{narrowed}" which the cruncher can\'t resolve here'
                ),
                "effectFragment": node,
            }
        )
        return
    stat = modifier.get("stat")
    is_on_buffed_unit = _applies_to_buffed_unit(node, opts["perspective"])
    # Attack classification and structured weapon scopes both become phase/name/keyword gates.
    applicability = combine_optional(
        combine_optional(
            _attack_type_applicability(modifier),
            _weapon_type_applicability(modifier),
        ),
        weapon_applicability(modifier),
    )

    def emit(contribution: dict[str, Any]) -> None:
        out["applied"].append(
            with_applicability({"source": source, "contribution": contribution}, applicability)
        )

    # AP has an inverted sign convention and offensive/defensive variants.
    if stat == "AP":
        _translate_ap_modifier(node, modifier, opts, out, emit)
        return

    # WS/BS on the attacker is a defender-side rule: it penalises incoming hit rolls of that
    # attack type (e.g. Benefit of Cover), so it is a `hit-mod` under target perspective. On the
    # buffed unit it changes the characteristic its own attacks hit on.
    if stat in ("BS", "WS"):
        phases = ["shooting" if stat == "BS" else "fight"]
        if _classify_target(node) == "attacker":
            if opts["perspective"] != "target":
                return
            skill = _signed_value(modifier)
            if skill is not None:
                out["applied"].append(
                    {
                        "source": source,
                        "applicableWhen": {"phases": phases},
                        "contribution": {"type": "hit-mod", "value": skill},
                    }
                )
            return
        if opts["perspective"] != "attacker" or not is_on_buffed_unit:
            return
        operation = modifier.get("operation")
        # Only a numeric value sizes the change; a missing or null one is not read as 0.
        raw = _numeric_value(modifier)
        improvement = raw if operation == "improve" else -raw if operation == "worsen" else math.nan
        if not math.isfinite(improvement):
            out["unsupported"].append(
                {
                    "reason": (
                        f'stat-modifier {stat}: operation "{_js_str(operation)}" not supported'
                    ),
                    "effectFragment": node,
                }
            )
            return
        emit({"type": "skill-mod", "stat": stat, "value": _intify(improvement + 0.0)})
        return

    # Setting the Save characteristic is defender-side. A set A, S or D on the buffed unit replaces
    # its weapons' characteristic before modifiers; other set stats are off the damage path.
    if modifier.get("operation") == "set":
        if stat == "Sv":
            if opts["perspective"] != "target":
                out["unsupported"].append(
                    {
                        "reason": (
                            "stat-modifier Sv: defender-side stat; applies when the "
                            "buffed unit is the target"
                        ),
                        "effectFragment": node,
                    }
                )
                return
            save_value = _numeric_value(modifier)
            if not is_on_buffed_unit:
                return
            if math.isfinite(save_value) and save_value.is_integer() and 2 <= save_value <= 6:
                emit({"type": "save-characteristic", "value": int(save_value)})
            elif math.isnan(save_value):
                out["unsupported"].append(
                    {"reason": "stat-modifier Sv: set has no numeric value", "effectFragment": node}
                )
            else:
                out["unsupported"].append(
                    {
                        "reason": (
                            f'stat-modifier Sv: set value "{_num_str(save_value)}" '
                            "is not a save characteristic"
                        ),
                        "effectFragment": node,
                    }
                )
            return
        if stat == "W":
            if opts["perspective"] != "target":
                out["unsupported"].append(
                    {
                        "reason": (
                            "stat-modifier W: defender-side stat; applies when the "
                            "buffed unit is the target"
                        ),
                        "effectFragment": node,
                    }
                )
                return
            if not is_on_buffed_unit:
                return
            raw_wounds = modifier.get("value")
            if (
                isinstance(raw_wounds, (int, float))
                and not isinstance(raw_wounds, bool)
                and math.isfinite(raw_wounds)
                and float(raw_wounds).is_integer()
                and raw_wounds >= 1
            ):
                emit({"type": "wounds-characteristic", "value": int(raw_wounds)})
            else:
                out["unsupported"].append(
                    {
                        "reason": (
                            f'stat-modifier W: set value "{_js_str(raw_wounds)}" '
                            "is not a characteristic"
                        ),
                        "effectFragment": node,
                    }
                )
            return
        if stat not in ("A", "S", "T", "D"):
            out["unsupported"].append(
                {
                    "reason": f'stat-modifier on "{_js_str(stat)}" is outside the damage path',
                    "effectFragment": node,
                }
            )
            return
        if stat == "T":
            out["unsupported"].append(
                {
                    "reason": (
                        "stat-modifier T: setting the Toughness characteristic is not modelled"
                    ),
                    "effectFragment": node,
                }
            )
            return
        if stat == "D" and _classify_target(node) == "attacker":
            if opts["perspective"] == "target":
                out["unsupported"].append(
                    {
                        "reason": (
                            "stat-modifier D: setting the Damage of incoming attacks "
                            "is not modelled"
                        ),
                        "effectFragment": node,
                    }
                )
            return
        if opts["perspective"] != "attacker" or not is_on_buffed_unit:
            return
        set_value = _numeric_value(modifier)
        if not (math.isfinite(set_value) and set_value.is_integer() and set_value >= 0):
            out["unsupported"].append(
                {
                    "reason": (
                        f'stat-modifier {stat}: set value "{_js_str(modifier.get("value"))}" '
                        "is not a characteristic"
                    ),
                    "effectFragment": node,
                }
            )
            return
        emit({"type": "stat-set", "stat": stat, "value": int(set_value)})
        return

    value = _signed_value(modifier)
    if value is None:
        out["unsupported"].append(
            {
                "reason": (
                    f'stat-modifier: operation "{_js_str(modifier.get("operation"))}" not supported'
                ),
                "effectFragment": node,
            }
        )
        return
    # The attacker's rule changing a characteristic of the unit its attacks target.
    debuffs_target = opts["perspective"] == "attacker" and _classify_target(node) == "defender"
    if stat == "A":
        if opts["perspective"] != "attacker" or not is_on_buffed_unit:
            return
        emit({"type": "attacks-mod", "value": value})
    elif stat == "S":
        if opts["perspective"] != "attacker" or not is_on_buffed_unit:
            return
        emit({"type": "strength-mod", "value": value})
    elif stat == "T":
        # Defender stat: the buffed unit's own under target perspective, or the attack's target
        # when the attacker's rule changes it ("enemy units within Contagion Range get -1
        # Toughness").
        if opts["perspective"] != "target" and not debuffs_target:
            out["unsupported"].append(
                {
                    "reason": (
                        "stat-modifier T: defender-side stat; applies when the "
                        "buffed unit is the target"
                    ),
                    "effectFragment": node,
                }
            )
            return
        if not is_on_buffed_unit and not debuffs_target:
            return
        emit({"type": "toughness-mod", "value": value})
    elif stat == "W":
        # Defender stat: the buffed unit's own Wounds, under target perspective.
        if opts["perspective"] != "target":
            out["unsupported"].append(
                {
                    "reason": (
                        "stat-modifier W: defender-side stat; applies when the "
                        "buffed unit is the target"
                    ),
                    "effectFragment": node,
                }
            )
            return
        if not is_on_buffed_unit:
            return
        emit({"type": "wounds-mod", "value": value})
    elif stat == "D":
        # The Damage of attacks against the buffed unit is defender-side: a reduction (Necrodermis)
        # under target perspective. On the buffed unit it changes the Damage of its own attacks.
        if _classify_target(node) == "attacker":
            if opts["perspective"] != "target":
                return
            if value < 0:
                emit({"type": "damage-reduction", "value": -value})
            else:
                out["unsupported"].append(
                    {
                        "reason": "stat-modifier D: raising the Damage of incoming attacks"
                        " is not modelled",
                        "effectFragment": node,
                    }
                )
            return
        if opts["perspective"] != "attacker" or not is_on_buffed_unit:
            return
        emit({"type": "damage-mod", "value": value})
    elif stat == "Sv":
        # Improvement is a save-roll bonus; literal characteristic addition worsens the Save.
        # Like T, the attacker's rule can change the attack's target's.
        if opts["perspective"] != "target" and not debuffs_target:
            out["unsupported"].append(
                {
                    "reason": (
                        "stat-modifier Sv: defender-side stat; applies when the "
                        "buffed unit is the target"
                    ),
                    "effectFragment": node,
                }
            )
            return
        if not is_on_buffed_unit and not debuffs_target:
            return
        # A capped improvement ("cannot improve a Save to better than N+") changes the Save
        # characteristic itself, not the save roll.
        minimum = modifier.get("minimum")
        if (
            modifier.get("operation") == "improve"
            and isinstance(minimum, (int, float))
            and not isinstance(minimum, bool)
        ):
            emit({"type": "save-improve", "value": value, "best": minimum})
            return
        save_mod = value if modifier.get("operation") in ("improve", "worsen") else -value
        emit({"type": "save-mod", "value": save_mod})
    else:
        out["unsupported"].append(
            {
                "reason": f'stat-modifier on "{_js_str(stat)}" is outside the damage path',
                "effectFragment": node,
            }
        )


def _translate_ap_modifier(
    node: dict[str, Any],
    modifier: dict[str, Any],
    opts: dict[str, Any],
    out: EffectTranslation,
    emit: Any,
) -> None:
    """AP stat-modifier: offensive (self/unit target) → attacker-side
    ``ap-mod``; defensive (``target: "attacker"``) → an ``ap-mod`` on incoming
    attacks under the target perspective (the engine floors AP at 0)."""
    if _classify_target(node) == "attacker":
        if opts["perspective"] != "target":
            out["unsupported"].append(
                {
                    "reason": (
                        "stat-modifier AP on the attacker: defender-side stat; applies when "
                        "the buffed unit is the target"
                    ),
                    "effectFragment": node,
                }
            )
            return
        if modifier.get("operation") == "set":
            out["unsupported"].append(
                {
                    "reason": (
                        "stat-modifier AP: setting the AP of incoming attacks is not modelled"
                    ),
                    "effectFragment": node,
                }
            )
            return
        incoming_delta = _ap_delta(modifier)
        if incoming_delta is None:
            out["unsupported"].append(
                {
                    "reason": (
                        f'stat-modifier AP: operation "{_js_str(modifier.get("operation"))}" '
                        "not supported"
                    ),
                    "effectFragment": node,
                }
            )
            return
        emit({"type": "ap-mod", "value": incoming_delta})
        return
    if opts["perspective"] != "attacker" or not _applies_to_buffed_unit(node, "attacker"):
        return
    if modifier.get("operation") == "set":
        # The DSL carries the AP magnitude ("an AP of -2" is value 2); the profile stores it
        # negative.
        magnitude = _numeric_value(modifier)
        if not (math.isfinite(magnitude) and magnitude.is_integer()):
            out["unsupported"].append(
                {
                    "reason": (
                        f'stat-modifier AP: set value "{_js_str(modifier.get("value"))}" '
                        "is not a characteristic"
                    ),
                    "effectFragment": node,
                }
            )
            return
        emit({"type": "stat-set", "stat": "AP", "value": -abs(int(magnitude))})
        return
    delta = _ap_delta(modifier)
    if delta is None:
        out["unsupported"].append(
            {
                "reason": (
                    f'stat-modifier AP: operation "{_js_str(modifier.get("operation"))}" '
                    "not supported"
                ),
                "effectFragment": node,
            }
        )
        return
    emit({"type": "ap-mod", "value": delta})


def _translate_feel_no_pain(
    node: dict[str, Any], source: BuffSource, opts: dict[str, Any], out: EffectTranslation
) -> None:
    # FNP applies when the buffed unit is the *target*. Under attacker
    # perspective drop silently rather than as `unsupported`.
    if opts["perspective"] != "target":
        return
    modifier = node.get("modifier")
    if not _is_object(modifier):
        out["unsupported"].append(
            {"reason": "feel-no-pain: missing modifier object", "effectFragment": node}
        )
        return
    threshold = _js_number(modifier.get("threshold"))
    if not math.isfinite(threshold):
        out["unsupported"].append(
            {"reason": "feel-no-pain: threshold not numeric", "effectFragment": node}
        )
        return
    threshold = _intify(threshold)
    # `modifier.against` ∈ {"all", "mortal", "psychic", "psychic-and-mortal"}
    # (default "all"); anything else is routed to unsupported so a malformed value can't
    # masquerade as an all-FNP. `psychic-and-mortal` folds into the mortal
    # stream (its mortal-wound coverage is exact; the psychic-attack half is
    # invisible to the buff layer); bare `psychic` has no stream to attach to,
    # so it stays unsupported rather than overstating defence.
    raw_scope = modifier.get("against")
    scope = "all"
    if raw_scope is not None:
        if isinstance(raw_scope, list):
            # A list naming mortal wounds folds into the mortal stream; psychic attacks and
            # Devastating Wounds criticals are invisible to the buff layer.
            if "mortal" not in raw_scope:
                out["unsupported"].append(
                    {
                        "reason": (
                            "feel-no-pain: against a list without mortal wounds (psychic attacks "
                            "and Devastating Wounds criticals are not tracked by the buff layer)"
                        ),
                        "effectFragment": node,
                    }
                )
                return
            scope = "mortal"
        elif raw_scope in ("all", "mortal"):
            scope = raw_scope
        elif raw_scope == "psychic-and-mortal":
            scope = "mortal"
        elif raw_scope == "damage-1-unmodified":
            out["unsupported"].append(
                {
                    "reason": (
                        'feel-no-pain: against "damage-1-unmodified" (the buff layer does not '
                        "split Feel No Pain by an attack's Damage)"
                    ),
                    "effectFragment": node,
                }
            )
            return
        elif raw_scope == "psychic":
            out["unsupported"].append(
                {
                    "reason": (
                        'feel-no-pain: against "psychic" '
                        "(psychic attacks are not tracked by the buff layer)"
                    ),
                    "effectFragment": node,
                }
            )
            return
        else:
            out["unsupported"].append(
                {
                    "reason": (
                        f'feel-no-pain: unrecognised against "{_js_str(raw_scope)}" '
                        '(expected "all" or "mortal")'
                    ),
                    "effectFragment": node,
                }
            )
            return
    contribution = (
        {"type": "feel-no-pain", "threshold": threshold, "scope": "mortal"}
        if scope == "mortal"
        else {"type": "feel-no-pain", "threshold": threshold}
    )
    out["applied"].append({"source": source, "contribution": contribution})


def _translate_keyword_grant(
    node: dict[str, Any], source: BuffSource, opts: dict[str, Any], out: EffectTranslation
) -> None:
    """Translate catalog-backed weapon keyword grants without parsing display text."""
    if opts["perspective"] != "attacker" or not _applies_to_buffed_unit(node, "attacker"):
        return
    modifier = node.get("modifier")
    if not _is_object(modifier):
        return
    removes = modifier.get("removes")
    if isinstance(removes, list):
        # The weapons the scope names lose the keyword, whatever its rating.
        narrowed_removal = _unhonorable_narrowing(modifier)
        removal_applicability = combine_optional(
            _weapon_type_applicability(modifier), weapon_applicability(modifier)
        )
        for keyword in removes:
            keyword_id = keyword.get("keyword_id") if _is_object(keyword) else None
            if not isinstance(keyword_id, str) or not keyword_id:
                out["unsupported"].append(
                    {
                        "reason": "weapon-ability-removal: invalid structured keyword reference",
                        "effectFragment": {"removes": [keyword]},
                    }
                )
            elif narrowed_removal:
                out["unsupported"].append(
                    {
                        "reason": f"weapon-ability-removal: unresolved {narrowed_removal}",
                        "effectFragment": {"removes": [keyword]},
                    }
                )
            else:
                removal: Buff = {
                    "source": source,
                    "contribution": {"type": "removed-keyword", "keyword_id": keyword_id},
                }
                out["applied"].append(
                    {**removal, "applicableWhen": removal_applicability}
                    if removal_applicability
                    else removal
                )
    if modifier.get("if_present") is not None:
        out["unsupported"].append(
            {
                "reason": (
                    "weapon-ability-grant: incrementing an existing keyword rating is not modelled"
                ),
                "effectFragment": node,
            }
        )
        return
    narrowed = _unhonorable_narrowing(modifier)
    if narrowed:
        out["unsupported"].append(
            {"reason": f"weapon-ability-grant: unresolved {narrowed}", "effectFragment": node}
        )
        return
    keywords = modifier.get("keywords")
    if not isinstance(keywords, list):
        return
    applicability = combine_optional(
        _weapon_type_applicability(modifier), weapon_applicability(modifier)
    )
    for ref in keywords:
        if not _is_weapon_keyword_ref(ref):
            out["unsupported"].append(
                {
                    "reason": "keyword-grant: malformed catalog keyword reference",
                    "effectFragment": {"keyword": ref},
                }
            )
            continue
        parameters = ref.get("parameters")
        if (
            isinstance(parameters, dict)
            and "value" in parameters
            and (
                not isinstance(parameters["value"], (int, float, str))
                or isinstance(parameters["value"], bool)
            )
        ):
            out["unsupported"].append(
                {
                    "reason": "weapon-ability-grant: keyword rating quantity is unresolved",
                    "effectFragment": {"keyword": ref},
                }
            )
            continue
        buff: Buff = {
            "source": source,
            "contribution": {"type": "extra-keyword", "keywordRef": ref},
        }
        out["applied"].append({**buff, "applicableWhen": applicability} if applicability else buff)


def _is_weapon_keyword_ref(value: Any) -> bool:
    return (
        isinstance(value, dict)
        and isinstance(value.get("keyword_id"), str)
        and bool(value["keyword_id"])
    )


def _weapon_scope(modifier: dict[str, Any]) -> dict[str, Any]:
    scope = modifier.get("weapons")
    return scope if isinstance(scope, dict) else {}


def _weapon_type_applicability(modifier: dict[str, Any]) -> dict[str, Any] | None:
    scope = _weapon_scope(modifier)
    if scope.get("type") == "melee":
        return {"phases": ["fight"]}
    if scope.get("type") == "ranged":
        return {"phases": ["shooting"]}
    return None


def _attack_type_applicability(modifier: dict[str, Any]) -> dict[str, Any] | None:
    """Map an attack classification to the phase in which it occurs."""
    kind = modifier.get("attack_type")
    if kind == "melee":
        return {"phases": ["fight"]}
    if kind == "ranged":
        return {"phases": ["shooting"]}
    return None


_UNHONORABLE_NARROWING = (
    "weapon_profile",
    "weapon_filter",
    "model_filter",
    "model_scope",
)


def _unhonorable_narrowing(modifier: dict[str, Any]) -> str | None:
    for key in _UNHONORABLE_NARROWING:
        if modifier.get(key) is not None:
            return key
    scope = _weapon_scope(modifier)
    if scope.get("ref") is not None:
        return "weapons.ref"
    return None


def _numeric_value(modifier: dict[str, Any]) -> float:
    """``modifier.value`` when it is a number (JS ``typeof value === "number"``), else NaN."""
    value = modifier.get("value")
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        return float(value)
    return math.nan


def weapon_applicability(modifier: dict[str, Any]) -> dict[str, Any] | None:
    """Translate the canonical structured weapon scope into buff gates."""
    scope = _weapon_scope(modifier)
    out: dict[str, Any] = {}
    name = scope.get("name")
    if isinstance(name, str):
        out["weaponName"] = name.lower()
    excluded_name = scope.get("exclude_name")
    if isinstance(excluded_name, str):
        out["excludedWeaponNames"] = [excluded_name.lower()]
    elif isinstance(excluded_name, list):
        out["excludedWeaponNames"] = [x.lower() for x in excluded_name if isinstance(x, str)]
    keyword = scope.get("keyword")
    if _is_weapon_keyword_ref(keyword):
        out["weaponKeywords"] = [keyword]
    elif isinstance(keyword, list) and keyword and all(_is_weapon_keyword_ref(x) for x in keyword):
        out["weaponKeywords"] = keyword
    excluded_keyword = scope.get("exclude_keyword")
    if _is_weapon_keyword_ref(excluded_keyword):
        out["excludedWeaponKeywords"] = [excluded_keyword]
    elif isinstance(excluded_keyword, list) and all(
        _is_weapon_keyword_ref(x) for x in excluded_keyword
    ):
        out["excludedWeaponKeywords"] = excluded_keyword
    return out or None


def combine_optional(a: dict[str, Any] | None, b: dict[str, Any] | None) -> dict[str, Any] | None:
    """Combine two optional applicabilities (TS ``combineOptional``)."""
    if a and b:
        return _combine_applicability(a, b)
    return a if a is not None else b


def _weapon_gate_part(applicability: dict[str, Any]) -> dict[str, Any]:
    fields = {
        "weaponName",
        "excludedWeaponNames",
        "weaponKeywords",
        "excludedWeaponKeywords",
        "weaponRequirements",
    }
    return {key: value for key, value in applicability.items() if key in fields}


def with_applicability(buff: Buff, applicability: dict[str, Any] | None) -> Buff:
    """Attach ``applicability`` to ``buff`` when present."""
    return {**buff, "applicableWhen": applicability} if applicability else buff


def _zeroing_uses(usage: Any) -> dict[str, Any]:
    """How many attacks a damage-zeroing ability zeroes in one activation, from
    its usage limit: the smallest count among its limits (a once-per limit is
    1, an n-per-battle limit its count), shared by the unit unless every limit
    counts per model. Without a limit, each use zeroes one attack."""
    candidates = usage if isinstance(usage, list) else [usage]
    limits = [limit for limit in candidates if _is_object(limit)]
    if not limits:
        return {"uses": 1, "per": "unit"}
    counts = []
    for limit in limits:
        count = limit.get("count")
        whole = isinstance(count, int) and not isinstance(count, bool)
        whole = whole or (isinstance(count, float) and count.is_integer())
        counts.append(int(count) if whole and isinstance(count, (int, float)) and count > 0 else 1)
    per = "model" if all(limit.get("per") == "model" for limit in limits) else "unit"
    return {"uses": min(counts), "per": per}


def _translate_damage_reduction(
    node: dict[str, Any], source: BuffSource, opts: dict[str, Any], out: EffectTranslation
) -> None:
    """Defender-side damage-reduction. A number subtracts from each Damage
    roll; ``"half"`` halves each Damage roll, rounding up; ``"to-zero"`` is a
    damage-zeroing defence, counted from the usage limit, for the allocation stage;
    setting Damage to 1 is unsupported."""
    if opts["perspective"] != "target":
        return
    if not _applies_to_buffed_unit(node, "target"):
        return
    modifier = node.get("modifier")
    if not _is_object(modifier):
        out["unsupported"].append(
            {"reason": "damage-reduction: missing modifier object", "effectFragment": node}
        )
        return
    narrowed = _unhonorable_narrowing(modifier)
    if narrowed:
        out["unsupported"].append(
            {
                "reason": f"damage-reduction: unresolved {narrowed} selector",
                "effectFragment": node,
            }
        )
        return
    # A reduction against melee or ranged attacks, or named or keyworded weapons, applies to
    # those only.
    gate = combine_optional(
        combine_optional(
            _attack_type_applicability(modifier), _weapon_type_applicability(modifier)
        ),
        weapon_applicability(modifier),
    )
    reduction = modifier.get("reduction")
    if (
        isinstance(reduction, (int, float))
        and not isinstance(reduction, bool)
        and math.isfinite(reduction)
        and reduction > 0
    ):
        out["applied"].append(
            with_applicability(
                {
                    "source": source,
                    "contribution": {"type": "damage-reduction", "value": reduction},
                },
                gate,
            )
        )
        return
    if reduction == "to-zero":
        out["applied"].append(
            with_applicability(
                {
                    "source": source,
                    "contribution": {
                        "type": "damage-zeroing",
                        **_zeroing_uses(opts.get("usage")),
                    },
                },
                gate,
            )
        )
        return
    if reduction == "half":
        out["applied"].append(
            with_applicability({"source": source, "contribution": {"type": "damage-halving"}}, gate)
        )
        return
    if reduction == "to-one":
        out["unsupported"].append(
            {
                "reason": "damage-reduction: setting Damage to 1 is not modelled by the buff layer",
                "effectFragment": node,
            }
        )
        return
    out["unsupported"].append(
        {
            "reason": f'damage-reduction: unrecognised reduction "{_js_str(reduction)}"',
            "effectFragment": node,
        }
    )


def _translate_invulnerable_save(
    node: dict[str, Any], source: BuffSource, opts: dict[str, Any], out: EffectTranslation
) -> None:
    """Defender-side ability-granted invulnerable save."""
    if opts["perspective"] != "target":
        return
    if not _applies_to_buffed_unit(node, "target"):
        return
    modifier = node.get("modifier")
    if not _is_object(modifier):
        out["unsupported"].append(
            {"reason": "invulnerable-save: missing modifier object", "effectFragment": node}
        )
        return
    threshold = _js_number(modifier.get("invuln_sv"))
    if not math.isfinite(threshold) or threshold < 2 or threshold > 7:
        out["unsupported"].append(
            {
                "reason": (
                    f'invulnerable-save: invuln_sv "{_js_str(modifier.get("invuln_sv"))}" '
                    "is not a valid save threshold (2–7)"
                ),
                "effectFragment": node,
            }
        )
        return
    out["applied"].append(
        {
            "source": source,
            "contribution": {"type": "invulnerable-save", "threshold": _intify(threshold)},
        }
    )


def _translate_named_region_state(
    node: dict[str, Any], source: BuffSource, opts: dict[str, Any], out: EffectTranslation
) -> None:
    """Recover a named region's default attacker branch when its gate matches."""
    if opts["perspective"] != "attacker":
        return
    modifier_raw = node.get("modifier")
    modifier: dict[str, Any] = {}
    if _is_object(modifier_raw):
        modifier = modifier_raw
    consumer_raw = modifier.get("consumer")
    # A producer-only state (a region declaration) gives no unit anything to apply.
    if not _is_object(consumer_raw):
        out["unsupported"].append(
            {
                "reason": (
                    "named-region-state without a consumer declares a region only; "
                    "it is not modelled by the buff layer"
                ),
                "effectFragment": node,
            }
        )
        return
    consumer: dict[str, Any] = consumer_raw
    # The beneficiary filter is a unit filter on the attacker, read like every other one.
    eligible = _matches_unit_filter(
        consumer.get("beneficiary_filter"), opts["context"], "attacker", "friendly"
    )
    if eligible == "unknown":
        out["unsupported"].append(
            {
                "reason": (
                    "named-region-state beneficiary filter cannot be evaluated "
                    "against current attacker facts"
                ),
                "effectFragment": node,
            }
        )
        return
    if not eligible:
        return
    default_branch_raw = consumer.get("default_branch")
    default_branch: dict[str, Any] | None = (
        default_branch_raw if _is_object(default_branch_raw) else None
    )
    if default_branch is None:
        out["unsupported"].append(
            {
                "reason": "named-region-state default branch is missing",
                "effectFragment": node,
            }
        )
        return
    _walk(default_branch.get("effect"), source, opts, out)
    qualified_branch_raw = consumer.get("qualified_branch")
    qualified_branch = qualified_branch_raw if _is_object(qualified_branch_raw) else None
    if qualified_branch is not None:
        out["unsupported"].append(
            {
                "reason": (
                    "named-region-state qualified branch: region membership is unavailable "
                    "in EngineContext; qualified replacement is unsupported"
                ),
                "effectFragment": qualified_branch,
            }
        )


def _is_weapon_scoped_condition(condition: dict[str, Any]) -> bool:
    """An ``attack-is`` naming weapons, an ``attack-compare``, a critical ``roll-result``, or a
    negation of one: the resolver and the engine gate these per attack."""
    if condition.get("operator") == "not":
        operands = condition.get("operands")
        if not isinstance(operands, list) or len(operands) != 1 or not _is_object(operands[0]):
            return False
        return operands[0].get("operator") is None and _is_weapon_scoped_condition(operands[0])
    if condition.get("type") == "attack-compare":
        return True
    params = condition.get("parameters")
    if condition.get("type") == "roll-result":
        return _is_object(params) and params.get("result") == "critical"
    return (
        condition.get("type") == "attack-is"
        and _is_object(params)
        and params.get("weapons") is not None
    )


def _reduce_negated_conjunctions(
    condition: dict[str, Any], evaluate: Callable[[dict[str, Any]], Any]
) -> dict[str, Any] | bool:
    """``condition`` with each negated conjunction decided as far as the context allows.

    In ``not (A and B)`` the operands that are not attack-scoped are evaluated: one false makes
    the negation hold, so it drops out of an enclosing ``and`` (and the whole condition holds when
    nothing is left); all true leave ``not`` of the one attack-scoped operand, which gates per
    attack. Any undecided operand, or more than one attack-scoped operand, leaves the negation as
    authored. Returns ``True`` when the condition holds outright and ``condition`` itself when
    nothing changes. Mirrors ``reduceNegatedConjunctions`` in ``tools/src/cruncher/from-dsl.ts``.
    """
    operator = condition.get("operator")
    raw = condition.get("operands")
    if operator == "not" and isinstance(raw, list) and len(raw) == 1:
        inner = raw[0]
        if not _is_object(inner) or inner.get("operator") != "and":
            return condition
        inner_raw = inner.get("operands")
        if not isinstance(inner_raw, list):
            return condition
        operands = [operand for operand in inner_raw if _is_object(operand)]
        if len(operands) != len(inner_raw):
            return condition
        scoped = [
            operand
            for operand in operands
            if operand.get("operator") is None and _is_weapon_scoped_condition(operand)
        ]
        rest = [operand for operand in operands if not any(operand is s for s in scoped)]
        if not scoped or not rest:
            return condition
        verdicts = [evaluate(operand) for operand in rest]
        if any(verdict is False for verdict in verdicts):
            return True
        if any(verdict == "unknown" for verdict in verdicts) or len(scoped) != 1:
            return condition
        return {"operator": "not", "operands": [scoped[0]]}
    if operator == "and" and isinstance(raw, list):
        changed = False
        kept: list[Any] = []
        for operand in raw:
            reduced = (
                _reduce_negated_conjunctions(operand, evaluate) if _is_object(operand) else operand
            )
            if reduced is not operand:
                changed = True
            if reduced is not True:
                kept.append(reduced)
        if not changed:
            return condition
        if not kept:
            return True
        if len(kept) == 1 and _is_object(kept[0]):
            return cast(dict[str, Any], kept[0])
        return {**condition, "operands": kept}
    return condition


def _negated_weapon_applicability(operands: list[Any]) -> Any:
    """``not attack-is {weapons: {keyword}}`` as a weapon exclusion: the effect applies to attacks
    with none of those weapon keywords. Any other negation needs the attack context."""
    if len(operands) != 1 or not _is_object(operands[0]):
        return "context"
    operand = operands[0]
    params = operand.get("parameters")
    if operand.get("type") != "attack-is" or not _is_object(params):
        return "context"
    weapons = params.get("weapons")
    if (
        any(k != "weapons" for k in params)
        or not _is_object(weapons)
        or _unhonorable_narrowing(params)
    ):
        return "context"
    if any(k != "keyword" for k in weapons):
        return "context"
    included = (weapon_applicability(params) or {}).get("weaponKeywords")
    return {"excludedWeaponKeywords": included} if included else "context"


def _split_attack_scoped(
    condition: dict[str, Any], perspective: str, own_toughness: Any = None
) -> tuple[dict[str, Any], dict[str, Any]] | None:
    """An ``and`` whose operands mix attack-scoped predicates (a weapon, the attack's Strength
    against the target's Toughness) with predicates on the units: the attack-scoped operands as
    one buff gate, and the rest to evaluate. Nested ``and``s flatten. None when no operand is
    attack-scoped, when every operand is, or when an attack-scoped operand has no gate."""
    if condition.get("operator") != "and" or not isinstance(condition.get("operands"), list):
        return None
    operands: list[Any] = []

    def flatten(items: list[Any]) -> None:
        for operand in items:
            if (
                _is_object(operand)
                and operand.get("operator") == "and"
                and isinstance(operand.get("operands"), list)
            ):
                flatten(operand["operands"])
            else:
                operands.append(operand)

    flatten(condition["operands"])
    applicability: dict[str, Any] = {}
    rest: list[Any] = []
    for operand in operands:
        if not _is_object(operand) or not _is_weapon_scoped_condition(operand):
            rest.append(operand)
            continue
        gate = _condition_to_applicability(operand, perspective, own_toughness)
        if isinstance(gate, str):
            return None
        applicability = _combine_applicability(applicability, gate)
    if not rest or len(rest) == len(operands):
        return None
    remainder = (
        rest[0] if len(rest) == 1 and _is_object(rest[0]) else {"operator": "and", "operands": rest}
    )
    return applicability, remainder


def _walk_gated(
    effect: Any,
    applicability: dict[str, Any],
    source: BuffSource,
    opts: dict[str, Any],
    out: EffectTranslation,
) -> None:
    """Walk ``effect`` and attach ``applicability`` to every buff it yields."""
    sub: EffectTranslation = {"applied": [], "unsupported": [], "activatable": []}
    _walk(effect, source, opts, sub)
    out["applied"].extend(_apply_applicability(b, applicability) for b in sub["applied"])
    out["activatable"].extend(
        {**lever, "buffs": [_apply_applicability(b, applicability) for b in lever["buffs"]]}
        for lever in sub["activatable"]
    )
    out["unsupported"].extend(sub["unsupported"])


# Timing conditions that, around a stance or order choice, say when the choice is made.
_SELECTION_WINDOW = frozenset({"phase-is", "player-turn-is", "battle-round"})


def _without_selection_window(condition: dict[str, Any], effect: Any) -> dict[str, Any] | None:
    """A stance or order choice's guard without its selection window. The phase, player turn
    and battle round operands time the choice, and the chosen option lasts past them, so they do
    not gate its effect; other operands still do. Returns the guard unchanged when there is
    nothing to drop, and None when only the window was there. Mirrors TS
    ``withoutSelectionWindow``."""
    if not _is_object(effect) or effect.get("type") not in ("stance-select", "issue-orders"):
        return condition

    def operands(node: dict[str, Any]) -> list[dict[str, Any]]:
        if node.get("operator") == "and" and isinstance(node.get("operands"), list):
            items = [item for item in node["operands"] if _is_object(item)]
            return [leaf for item in items for leaf in operands(item)]
        return [node]

    every = operands(condition)
    kept = [operand for operand in every if operand.get("type") not in _SELECTION_WINDOW]
    if len(kept) == len(every):
        return condition
    if not kept:
        return None
    return kept[0] if len(kept) == 1 else {"operator": "and", "operands": kept}


def _outlasts_phase(duration: Any) -> bool:
    """A record duration that outlasts the phase its top-level gate names ("until the end of the
    turn"). Mirrors TS ``outlastsPhase``."""
    return isinstance(duration, str) and (
        duration in ("turn", "battle-round", "battle") or duration.startswith("until-")
    )


# Selections made in the gate's phase whose result lasts the record's duration.
_LASTING_SELECTIONS = frozenset({"choice", "select-units", "designate-target", "designate"})


def _has_phase_clock(condition: dict[str, Any]) -> bool:
    if condition.get("type") == "phase-is":
        return True
    operands = condition.get("operands")
    return (
        condition.get("operator") == "and"
        and isinstance(operands, list)
        and any(_is_object(operand) and _has_phase_clock(operand) for operand in operands)
    )


def _lasting_activation_condition(condition: dict[str, Any], duration: Any) -> dict[str, Any]:
    """A lasting activation's clock is historical; its other eligibility still applies. Mirrors
    TS ``activationCondition``."""
    expiry = duration if isinstance(duration, str) else ""
    spans_phases = expiry in {
        "turn",
        "battle-round",
        "battle",
        "permanent",
        "while-leading",
        "one-use",
        "control-lost",
    } or expiry.startswith("until-")
    clock = condition.get("type")
    if spans_phases and (
        clock == "phase-is"
        or (clock == "player-turn-is" and expiry != "turn")
        or (clock == "battle-round" and expiry not in ("turn", "battle-round"))
    ):
        return {"type": "timing-is", "parameters": {"timing": "activation"}}
    operands = condition.get("operands")
    if isinstance(condition.get("operator"), str) and isinstance(operands, list):
        return {
            **condition,
            "operands": [
                _lasting_activation_condition(operand, duration) if _is_object(operand) else operand
                for operand in operands
            ],
        }
    return condition


def _lasting_setup(effect: Any, duration: Any) -> Any:
    """A record's top-level phase gate under a duration that outlasts the phase says when the
    effect is set up, not when it applies. Around a selection the window only times the pick, so
    it is dropped; around any other effect the gate still holds in its own phase, and in a later
    phase it is the player-timed activation clock. Mirrors TS ``lastingSetup``."""
    if (
        not _is_object(effect)
        or effect.get("type") != "conditional"
        or not _is_object(effect.get("condition"))
        or not _outlasts_phase(duration)
    ):
        return effect
    condition = effect["condition"]
    if not _has_phase_clock(condition):
        return effect
    inner = effect.get("effect")
    if _is_object(inner) and str(inner.get("type")) in _LASTING_SELECTIONS:

        def operands(node: dict[str, Any]) -> list[dict[str, Any]]:
            if node.get("operator") == "and" and isinstance(node.get("operands"), list):
                items = [item for item in node["operands"] if _is_object(item)]
                return [leaf for item in items for leaf in operands(item)]
            return [node]

        kept = [
            operand
            for operand in operands(condition)
            if not (isinstance(operand.get("type"), str) and operand["type"] in _SELECTION_WINDOW)
        ]
        if not kept:
            return inner
        guard = kept[0] if len(kept) == 1 else {"operator": "and", "operands": kept}
        return {**effect, "condition": guard}
    return {
        **effect,
        "condition": {
            "operator": "or",
            "operands": [condition, _lasting_activation_condition(condition, duration)],
        },
    }


_DICE_TABLE_REASON = 'effect type "dice-table" is not modelled by the buff layer'


def _translate_dice_table(
    node: dict[str, Any], source: BuffSource, opts: dict[str, Any], out: EffectTranslation
) -> None:
    """A rolled table. Each outcome that could change the attack is gated on a generated
    ``dice-table-result`` leaf naming the ability, the dice and the outcome's results: the roll is
    a fact of the game, so the leaf is undecided until the caller answers it in ``conditionFacts``,
    and an unanswered outcome applies nothing. The outcomes with no damage content are reported
    together, as the table restricted to them."""
    raw = node.get("outcomes")
    outcomes = [o for o in raw if _is_object(o)] if isinstance(raw, list) else []
    if not outcomes or not isinstance(node.get("dice"), str):
        out["unsupported"].append({"reason": _DICE_TABLE_REASON, "effectFragment": node})
        return
    rest = [o for o in outcomes if effect_scope(o.get("effect")) != UNRESOLVED]
    for outcome in outcomes:
        if any(outcome is kept for kept in rest):
            continue
        condition = {
            "type": "dice-table-result",
            "parameters": {
                "ability": opts["abilityId"],
                "dice": node["dice"],
                "results": outcome.get("results"),
            },
        }
        _translate_conditional(
            {"type": "conditional", "condition": condition, "effect": outcome.get("effect")},
            source,
            opts,
            out,
        )
    if rest:
        fragment = node if len(rest) == len(outcomes) else {**node, "outcomes": rest}
        out["unsupported"].append({"reason": _DICE_TABLE_REASON, "effectFragment": fragment})


def _translate_conditional(
    node: dict[str, Any], source: BuffSource, opts: dict[str, Any], out: EffectTranslation
) -> None:
    condition = node.get("condition")
    effect = node.get("effect")
    if not _is_object(condition):
        return
    guard = _without_selection_window(condition, effect)
    if guard is None:
        _walk(effect, source, opts, out)
        return
    if guard is not condition:
        _translate_conditional({**node, "condition": guard}, source, opts, out)
        return
    reduced = _reduce_negated_conjunctions(
        condition,
        lambda leaf: _evaluate_condition(
            leaf,
            opts["context"],
            opts["perspective"],
            None if opts.get("grantedHolder") else source,
        ),
    )
    if reduced is not condition:
        if reduced is True:
            _walk(effect, source, opts, out)
            return
        _translate_conditional({**node, "condition": reduced}, source, opts, out)
        return
    if _is_weapon_scoped_condition(condition):
        applicability = _condition_to_applicability(
            condition, opts["perspective"], opts["context"].get("attackerToughness")
        )
        if isinstance(applicability, dict):
            _walk_gated(effect, applicability, source, opts, out)
            return
    if node.get("_activation_source") is not None and is_post_own_attack_moment(
        node.get("_activation_trigger")
    ):
        out["unsupported"].append(
            {"reason": POST_ATTACK_MOMENT, "effectFragment": node["_activation_source"]}
        )
        return
    designation = own_designation_gate(condition, opts)
    if designation is not None:
        _offer_own_designated(node, designation, source, opts, out)
        return
    stance = _split_stance_option(condition) if opts["context"].get("activeRules") is None else None
    if stance is not None:
        _offer_stance_gated(node, stance, source, opts, out)
        return
    split = (
        None
        if node.get("_activation_source") is not None
        else _split_attack_scoped(
            condition, opts["perspective"], opts["context"].get("attackerToughness")
        )
    )
    if split is not None:
        rest_verdict = _evaluate_condition(
            split[1],
            opts["context"],
            opts["perspective"],
            None if opts.get("grantedHolder") else source,
        )
        if rest_verdict != "unknown":
            if rest_verdict:
                _walk_gated(effect, split[0], source, opts, out)
            return
    evaluated = condition
    if node.get("_activation_source") is not None:
        evaluated = _activation_condition(node, opts.get("duration"))
    verdict = _evaluate_condition(
        evaluated,
        opts["context"],
        opts["perspective"],
        None if opts.get("grantedHolder") else source,
    )
    if verdict == "unknown":
        if _condition_mentions_timing(evaluated):
            _enumerate_timing_gate({**node, "condition": evaluated}, source, opts, out)
        else:
            out["unsupported"].append(
                {
                    "reason": _undecided_condition_reason(condition),
                    "effectFragment": node.get("_activation_source", node),
                    "needs": _undecided_needs(
                        evaluated,
                        opts["context"],
                        opts["perspective"],
                        None if opts.get("grantedHolder") else source,
                    ),
                }
            )
        return
    if verdict:
        _walk(effect, source, opts, out)


def _undecided_condition_reason(condition: dict[str, Any]) -> str:
    """The reason a conditional whose condition the context leaves undecided is reported under.

    An operator condition (`not`, `and`, `or`) is named by its operator.
    """
    condition_name = condition.get("type")
    if condition_name is None:
        condition_name = condition.get("operator")
    name = _js_str(condition_name)
    return f'conditional: cannot evaluate condition "{name}" against current context'


def complement_reason(condition: dict[str, Any]) -> str:
    """The reason the stronger of a complementary re-roll pair is reported under while undecided.

    It is an undecided conditional like any other, so callers decide it through its ``needs``; the
    suffix notes that the weaker re-roll applies meanwhile.
    """
    suffix = "the weaker re-roll of its complementary pair applies"
    return f"{_undecided_condition_reason(condition)}; {suffix}"


_REROLL_SUBSET_RANK = {"ones": 1, "ones-and-twos": 2, "all-failures": 3}


def _stable_json(value: Any) -> str:
    """JSON with object keys sorted, so equal values compare equal whatever their key order."""
    return json.dumps(value, sort_keys=True, separators=(",", ":"))


def _reroll_rank(modifier: dict[str, Any]) -> int | None:
    """How much of a roll a re-roll covers: a higher rank re-rolls every die a lower one does."""
    if modifier.get("result_scope") == "any-result":
        return 4
    return _REROLL_SUBSET_RANK.get(str(modifier.get("subset")))


def _reroll_identity(effect: Any) -> str | None:
    """The re-roll effect's target and modifier without its coverage, which two comparable
    re-rolls share."""
    if not _is_object(effect) or effect.get("type") != "re-roll":
        return None
    modifier = effect.get("modifier")
    if not _is_object(modifier) or _reroll_rank(modifier) is None:
        return None
    rest = {k: v for k, v in modifier.items() if k not in ("subset", "result_scope")}
    identity: dict[str, Any] = {"modifier": rest}
    if "target" in effect:
        identity["target"] = effect["target"]
    return _stable_json(identity)


def _complementary_floors(
    steps: list[Any], source: BuffSource, opts: dict[str, Any]
) -> dict[int, str]:
    """Steps of a sequence that form complementary conditionals ("C: A", "not C: B") whose
    condition is undecided and whose effects are re-rolls of the same roll, one covering the
    other. Exactly one of them applies, so the weaker always does: it is marked ``weaker``
    (applied without its condition) and the stronger ``stronger`` (reported as needing it)."""
    floors: dict[int, str] = {}
    missing = object()

    def negation_of(condition: Any) -> Any:
        if (
            _is_object(condition)
            and condition.get("operator") == "not"
            and isinstance(condition.get("operands"), list)
            and len(condition["operands"]) == 1
        ):
            return condition["operands"][0]
        return missing

    def same(left: Any, right: Any) -> bool:
        return left is not missing and _stable_json(left) == _stable_json(right)

    for left in range(len(steps)):
        for right in range(left + 1, len(steps)):
            if left in floors or right in floors:
                continue
            a, b = steps[left], steps[right]
            if not _is_object(a) or not _is_object(b):
                continue
            if a.get("type") != "conditional" or b.get("type") != "conditional":
                continue
            if same(negation_of(a.get("condition")), b.get("condition")):
                positive = b.get("condition")
            elif same(negation_of(b.get("condition")), a.get("condition")):
                positive = a.get("condition")
            else:
                continue
            if not _is_object(positive):
                continue
            verdict = _evaluate_condition(
                positive,
                opts["context"],
                opts["perspective"],
                None if opts.get("grantedHolder") else source,
            )
            if verdict != "unknown":
                continue
            identity = _reroll_identity(a.get("effect"))
            if identity is None or identity != _reroll_identity(b.get("effect")):
                continue
            rank_a = _reroll_rank(a["effect"]["modifier"]) or 0
            rank_b = _reroll_rank(b["effect"]["modifier"]) or 0
            floors[left] = "weaker" if rank_a <= rank_b else "stronger"
            floors[right] = "stronger" if rank_a <= rank_b else "weaker"
    return floors


def _stance_option_of(operand: Any) -> dict[str, str] | None:
    """The stance option a ``rule-active`` condition names, if it names one."""
    if (
        not _is_object(operand)
        or operand.get("type") != "rule-active"
        or not _is_object(operand.get("parameters"))
    ):
        return None
    rule = operand["parameters"].get("rule")
    if (
        _is_object(rule)
        and isinstance(rule.get("ability_id"), str)
        and isinstance(rule.get("option_id"), str)
    ):
        return {"ability_id": rule["ability_id"], "option_id": rule["option_id"]}
    return None


def _stance_gate_of(operand: Any) -> StanceGate | None:
    """The stance gate an operand is: ``rule-active`` on a stance option, or its single-operand
    ``not``."""
    option = _stance_option_of(operand)
    if option is not None:
        return {"option": option, "negated": False}
    if not _is_object(operand) or operand.get("operator") != "not":
        return None
    operands = operand.get("operands")
    if not isinstance(operands, list) or len(operands) != 1:
        return None
    negated = _stance_option_of(operands[0])
    return {"option": negated, "negated": True} if negated is not None else None


def _split_stance_option(
    condition: dict[str, Any],
) -> tuple[StanceGate, dict[str, Any] | None] | None:
    """A condition that is, or is an ``and`` with exactly one top-level operand that is,
    ``rule-active`` on a stance option or its single-operand ``not``: the gate and the other
    operands (None when there are none)."""
    gate = _stance_gate_of(condition)
    if gate is not None:
        return gate, None
    operands = condition.get("operands")
    if condition.get("operator") != "and" or not isinstance(operands, list):
        return None
    matches = [operand for operand in operands if _stance_gate_of(operand) is not None]
    if len(matches) != 1:
        return None
    rest = [operand for operand in operands if operand is not matches[0]]
    gate = _stance_gate_of(matches[0])
    assert gate is not None
    remainder = (
        rest[0] if len(rest) == 1 and _is_object(rest[0]) else {"operator": "and", "operands": rest}
    )
    return gate, remainder


def _offer_stance_gated(
    node: dict[str, Any],
    stance: tuple[StanceGate, dict[str, Any] | None],
    source: BuffSource,
    opts: dict[str, Any],
    out: EffectTranslation,
) -> None:
    """A rule gated on a stance option the context does not declare follows the player's stance
    pick: what the effect (under any remaining condition) gives becomes a lever requiring that
    option, or, for a negated gate, excluding it. Buffs under the same gate within one ability
    share one lever."""
    gate, rest = stance
    sub: EffectTranslation = {"applied": [], "unsupported": [], "activatable": []}
    if rest is not None:
        # The activation source rides on the node's private keys, so the copy keeps it.
        _walk({**node, "condition": rest}, source, opts, sub)
    else:
        _walk(node.get("effect"), source, opts, sub)
    out["unsupported"].extend(sub["unsupported"])
    fields = stance_gate_fields(gate)
    out["activatable"].extend({**lever, **fields} for lever in sub["activatable"])
    if not sub["applied"]:
        return
    option_id = gate["option"]["option_id"]
    name = f"not-{option_id}" if gate["negated"] else option_id
    lever_id = f"{opts['abilityId']}#{name}"
    existing = next((lever for lever in out["activatable"] if lever["id"] == lever_id), None)
    if existing is not None:
        existing["buffs"].extend(sub["applied"])
        existing["label"] = f"{name}: {_label_for_buffs(existing['buffs'])}"
        return
    out["activatable"].append(
        {
            "id": lever_id,
            "label": f"{name}: {_label_for_buffs(sub['applied'])}",
            "buffs": sub["applied"],
            **fields,
        }
    )


def _offer_own_designated(
    node: dict[str, Any],
    tag: str,
    source: BuffSource,
    opts: dict[str, Any],
    out: EffectTranslation,
) -> None:
    """What an own-designation gate opens becomes opt-in levers requiring that designation."""
    sub: EffectTranslation = {"applied": [], "unsupported": [], "activatable": []}
    _walk(node.get("effect"), source, opts, sub)
    out["unsupported"].extend(sub["unsupported"])
    requirement = {"designated": tag}
    out["activatable"].extend(
        {**lever, "requires": [requirement, *(lever.get("requires") or [])]}
        for lever in sub["activatable"]
    )
    if sub["applied"]:
        out["activatable"].append(
            {
                "id": f"{opts['abilityId']}#{tag}",
                "label": f"{tag}: {_label_for_buffs(sub['applied'])}",
                "buffs": sub["applied"],
                "requires": [requirement],
            }
        )


def _translate_named_effect(
    node: dict[str, Any], source: BuffSource, opts: dict[str, Any], out: EffectTranslation
) -> None:
    """Walk a named sub-ability, making activation requirements opt-in."""
    if (
        node.get("optional") is not True
        and node.get("cost") is None
        and node.get("trigger") is None
        and node.get("usage") is None
    ):
        _walk(node.get("effect"), source, opts, out)
        return
    gated = moment_gate(node.get("trigger"), node.get("effect"), node)
    body = gated
    if _is_object(gated) and _is_object(gated.get("condition")):
        condition = _activation_condition(gated, opts.get("duration"))
        verdict = _evaluate_condition(
            condition,
            opts["context"],
            opts["perspective"],
            None if opts.get("grantedHolder") else source,
        )
        if _condition_mentions_timing(condition) and verdict is not False:
            body = node.get("effect")
    sub: EffectTranslation = {"applied": [], "unsupported": [], "activatable": []}
    _walk(body, source, opts, sub)
    out["unsupported"].extend(sub["unsupported"])
    requirement = {key: value for key, value in node.items() if key != "effect"}
    for lever in sub["activatable"]:
        lever["requires"] = [requirement, *(lever.get("requires") or [])]
    out["activatable"].extend(sub["activatable"])
    if sub["applied"]:
        name_value = node.get("name")
        name = name_value if isinstance(name_value, str) else _label_for_buffs(sub["applied"])
        out["activatable"].append(
            {
                "id": f"{opts['abilityId']}#{name}",
                "label": name,
                "buffs": sub["applied"],
                "requires": [requirement],
            }
        )


# ---------------------------------------------------------------------------
# Activatable-lever enumeration
# ---------------------------------------------------------------------------


# Rolls inside every attack: a trigger on one applies to each attack it modifies.
_ATTACK_STEP_ROLLS: frozenset[str] = frozenset({"hit", "wound", "save", "damage"})


def _attack_roll_of(trigger: Any) -> dict[str, Any] | None:
    """The hit or wound roll a single after-roll trigger fires on, with its outcome (``None`` when
    the trigger does not state one); ``None`` for any other trigger. A result of "failure" is not
    a scoring roll, so it gives no attack roll."""
    if (
        not _is_object(trigger)
        or trigger.get("event") != "after-roll"
        or not _is_object(trigger.get("filter"))
    ):
        return None
    roll = trigger["filter"].get("roll")
    result = trigger["filter"].get("result")
    if roll not in ("hit", "wound"):
        return None
    if result is not None and result not in ("success", "critical"):
        return None
    return {"roll": roll, "outcome": result}


#: Who makes a hit or wound roll the attack's own: the unit or model holding the ability.
_ROLLING_SUBJECTS: frozenset[str] = frozenset({"this-unit", "this-model", "bearer"})


def is_own_attack_roll_trigger(trigger: Any) -> bool:
    """Whether a trigger fires on a hit or wound roll of the unit's own attacks, whatever its
    outcome: mortal wounds there belong to the attack, never to a moment outside it."""
    if (
        not _is_object(trigger)
        or trigger.get("event") != "after-roll"
        or not _is_object(trigger.get("filter"))
    ):
        return False
    if trigger["filter"].get("roll") not in ("hit", "wound"):
        return False
    subject = trigger.get("subject")
    return subject is None or (isinstance(subject, str) and subject in _ROLLING_SUBJECTS)


def _on_attack_roll(trigger: Any, effect: Any, opts: dict[str, Any]) -> tuple[Any, dict[str, Any]]:
    """An effect under a hit or wound trigger and the walk options carrying that roll. The
    trigger's attack type and weapon scope narrow which attacks fire it, so they gate the effect
    as an ``attack-is`` condition; any other narrowing (another filter key, another unit rolling,
    an object) is named in the roll's ``unmodelled``. Under any other trigger both are returned
    unchanged."""
    roll = _attack_roll_of(trigger)
    if roll is None:
        return effect, opts
    parameters: dict[str, Any] = {}
    unmodelled: list[str] = []
    # Keys in sorted order, so every port names them alike.
    for key, value in sorted(trigger["filter"].items()):
        if key in ("roll", "result"):
            continue
        if key == "attack_type" and value in ("ranged", "melee"):
            parameters["attack_type"] = value
        elif key == "weapons":
            parameters["weapons"] = value
        else:
            unmodelled.append(f"filter.{key}")
    subject = trigger.get("subject")
    if subject is not None and not (isinstance(subject, str) and subject in _ROLLING_SUBJECTS):
        unmodelled.append("subject")
    if trigger.get("object") is not None:
        unmodelled.append("object")
    gated = (
        {
            "type": "conditional",
            "condition": {"type": "attack-is", "parameters": parameters},
            "effect": effect,
        }
        if parameters
        else effect
    )
    if unmodelled:
        roll = {**roll, "unmodelled": unmodelled}
    return gated, {**opts, "attackRoll": roll}


def _translate_mortal_wounds(
    node: dict[str, Any], source: BuffSource, opts: dict[str, Any], out: EffectTranslation
) -> None:
    """Mortal wounds an attack's own hit or wound roll inflicts on the target. Mortal wounds
    outside an attack are not a buff: ``Dataset.mortal_wound_sources_for`` reports them."""
    roll = opts.get("attackRoll")
    if not roll:
        out["unsupported"].append(
            {
                "reason": "mortal-wounds: inflicted outside an attack, not a change to it",
                "effectFragment": node,
            }
        )
        return
    if roll["outcome"] is None:
        out["unsupported"].append(
            {
                "reason": f"mortal-wounds: the {roll['roll']} roll's outcome is not stated",
                "effectFragment": node,
            }
        )
        return
    if _classify_target(node) != "defender":
        out["unsupported"].append(
            {
                "reason": (
                    "mortal-wounds: the attack's rolls inflict them on a unit other than the target"
                ),
                "effectFragment": node,
            }
        )
        return
    if roll.get("unmodelled"):
        out["unsupported"].append(
            {
                "reason": (
                    f"mortal-wounds: the {roll['roll']} roll's trigger "
                    f"{', '.join(roll['unmodelled'])} is not modelled"
                ),
                "effectFragment": node,
            }
        )
        return
    if opts["perspective"] != "attacker":
        return
    raw_modifier = node.get("modifier")
    modifier = raw_modifier if _is_object(raw_modifier) else {}
    extra = [key for key in modifier if key != "count"]
    if extra:
        out["unsupported"].append(
            {
                "reason": f"mortal-wounds: {', '.join(extra)} on an attack roll is not modelled",
                "effectFragment": node,
            }
        )
        return
    try:
        distribution = quantity_distribution(modifier.get("count"))
        count = sum(value * probability for value, probability in distribution)
    except ValueError:
        shown = "undefined" if "count" not in modifier else _json_compact(modifier["count"])
        out["unsupported"].append(
            {
                "reason": f"mortal-wounds: count {shown} is not a fixed or dice quantity",
                "effectFragment": node,
            }
        )
        return
    out["applied"].append(
        {
            "source": source,
            "contribution": {
                "type": "mortal-wounds-on-roll",
                "roll": roll["roll"],
                "outcome": roll["outcome"],
                "count": _intify(count),
            },
        }
    )


def _json_compact(value: Any) -> str:
    """JS ``JSON.stringify`` for the values that flow into reason strings."""
    return json.dumps(value, separators=(",", ":"), ensure_ascii=False)


def is_attack_step(trigger: Any) -> bool:
    """A trigger on a step of every attack (a hit, wound, save or damage roll, or allocating
    damage)."""
    if not _is_object(trigger):
        return False
    if trigger.get("event") == "damage-allocated":
        return True
    filt = trigger.get("filter")
    roll = filt.get("roll") if _is_object(filt) else None
    return (
        trigger.get("event") in ("before-roll", "after-roll")
        and isinstance(roll, str)
        and roll in _ATTACK_STEP_ROLLS
    )


def moment_key(trigger: dict[str, Any]) -> str:
    """The lever key of a trigger: its event family and the filter value that tells moments
    apart (``<event>[:<detail>]``)."""
    filt = trigger.get("filter")
    f = filt if _is_object(filt) else {}
    move_types = f.get("move_types")
    candidates = [
        f.get("to"),
        f.get("kind"),
        f.get("roll"),
        "+".join(_js_str(t) for t in move_types) if isinstance(move_types, list) else None,
        f.get("from"),
    ]
    detail = next((v for v in candidates if isinstance(v, str) and len(v) > 0), None)
    event = _js_str(trigger.get("event"))
    return f"{event}:{detail}" if detail else event


def _own_move_fact(trigger: dict[str, Any]) -> dict[str, Any] | None:
    """The unit's own move the engine context records: a Charge move is "charged this turn"."""
    subject = trigger.get("subject")
    if trigger.get("event") != "move-ended" or (subject is not None and subject != "this-unit"):
        return None
    filt = trigger.get("filter")
    types = filt.get("move_types") if _is_object(filt) else None
    types = types if isinstance(types, list) else []
    if len(types) != 1 or types[0] not in ("charge", "advance"):
        return None
    return {
        "type": "happened",
        "parameters": {"event": "move-ended", "filter": {"move_types": types}, "window": "turn"},
    }


#: Reported for a moment after the triggering unit's own attacks: it acts only on later attacks.
POST_ATTACK_MOMENT = "post-attack moment: applies only to attacks made after the triggering unit's"


def is_post_own_attack_moment(trigger: Any) -> bool:
    """Whether every alternative trigger fires just after the ability's own side resolved its
    attacks (``attacks-resolved`` with no subject, ``this-unit``, ``this-model`` or a friendly
    filter). The attacks that fire it are already resolved, so nothing it grants changes them."""
    values = trigger if isinstance(trigger, list) else [trigger]
    triggers = [value for value in values if _is_object(value)]

    def own(item: dict[str, Any]) -> bool:
        if item.get("event") != "attacks-resolved":
            return False
        subject = item.get("subject")
        return (
            subject is None
            or subject == "this-unit"
            or subject == "this-model"
            or (_is_object(subject) and subject.get("owner") == "friendly")
        )

    return len(triggers) > 0 and all(own(item) for item in triggers)


def moment_gate(trigger: Any, effect: Any, source_fragment: Any = None) -> Any:
    """Wrap non-attack triggers as synthetic activation-time conditions."""
    if effect is None:
        return effect
    values = trigger if isinstance(trigger, list) else [trigger]
    triggers = [
        value for value in values if _is_object(value) and isinstance(value.get("event"), str)
    ]
    if not triggers or any(is_attack_step(item) for item in triggers):
        return effect
    condition = _moment_condition(triggers, None)
    source_value = source_fragment or {
        "type": "ability-part",
        "trigger": trigger,
        "effect": effect,
    }
    return {
        "type": "conditional",
        "condition": condition,
        "effect": effect,
        "_activation_source": source_value,
        "_activation_trigger": trigger,
    }


def _moment_condition(triggers: list[dict[str, Any]], duration: Any) -> dict[str, Any]:
    """The activation condition of non-attack ``triggers``: per trigger, its moment (an own-move
    fact or a ``timing-is`` leaf), its selection facts and its own condition, joined by ``and``;
    several triggers are alternatives joined by ``or``. ``duration`` is the effect's lifetime
    (``None`` when unknown)."""
    gates: list[dict[str, Any]] = []
    for item in triggers:
        moment = _own_move_fact(item) or {
            "type": "timing-is",
            "parameters": {"timing": moment_key(item)},
        }
        parts: list[dict[str, Any]] = [moment, *_selection_facts(item, duration)]
        if _is_object(item.get("condition")):
            parts.append(item["condition"])
        gates.append(parts[0] if len(parts) == 1 else {"operator": "and", "operands": parts})
    return gates[0] if len(gates) == 1 else {"operator": "or", "operands": gates}


def _activation_condition(node: dict[str, Any], duration: Any) -> dict[str, Any]:
    """A moment-gated node's condition for an effect lasting ``duration``: its moment condition
    rebuilt for that lifetime, with each trigger clock the lifetime outlasts made historical."""
    condition: dict[str, Any] = node["condition"]
    if duration is not None:
        trigger = node.get("_activation_trigger")
        values = trigger if isinstance(trigger, list) else [trigger]
        triggers = [
            value for value in values if _is_object(value) and isinstance(value.get("event"), str)
        ]
        if triggers:
            condition = _moment_condition(triggers, duration)
    return _elide_historical_clocks(condition, duration)


_SELECTED_PHASE = {"fight": "fight", "shoot": "shooting"}


def _selection_facts(trigger: dict[str, Any], duration: Any) -> list[dict[str, Any]]:
    """What a "selected to shoot/fight" trigger says about the moment it opens: the phase it
    happens in, while the effect lasts no longer than that phase (``duration`` ``None`` or
    ``"phase"``), and the keywords a friendly subject names, which the buffed unit must carry.
    Other triggers add nothing."""
    if trigger.get("event") != "selected":
        return []
    facts: list[dict[str, Any]] = []
    filter_ = trigger.get("filter")
    to = filter_.get("to") if _is_object(filter_) else None
    phase = _SELECTED_PHASE.get(to) if isinstance(to, str) else None
    if phase is not None and duration in (None, "phase"):
        facts.append({"type": "phase-is", "parameters": {"phase": phase}})
    subject = trigger.get("subject")
    if _is_object(subject) and subject.get("owner") in (None, "friendly"):
        lists = {
            key: subject[key]
            for key in ("all_of", "any_of", "none_of")
            if isinstance(subject.get(key), list) and subject[key]
        }
        if lists:
            facts.append(
                {"type": "matches", "parameters": {"subject": "this-unit", "filter": lists}}
            )
    return facts


def same_snapshot_value(left: Any, right: Any) -> bool:
    """Compare snapshot records with order-insensitive object keys and ordered arrays."""
    if left == right:
        return True
    if isinstance(left, list) or isinstance(right, list):
        return (
            isinstance(left, list)
            and isinstance(right, list)
            and len(left) == len(right)
            and all(same_snapshot_value(a, b) for a, b in zip(left, right, strict=True))
        )
    if not isinstance(left, dict) or not isinstance(right, dict):
        return False
    left_keys = {key for key, value in left.items() if value is not None}
    right_keys = {key for key, value in right.items() if value is not None}
    return left_keys == right_keys and all(
        same_snapshot_value(left[key], right[key]) for key in left_keys
    )


def marks_only(node: Any) -> bool:
    """Whether an effect only marks units: designations, possibly under selections, loops,
    gates and sequences. It grants no buff, so a loop over it needs no trigger-time recipients;
    the marks it leaves are scenario facts."""
    if not _is_object(node):
        return False
    kind = node.get("type")
    if kind == "designate":
        return True
    if kind in ("select-units", "for-each-unit"):
        return marks_only(node.get("effect"))
    if kind == "conditional":
        return marks_only(node.get("effect")) and (
            node.get("on_fail") is None or marks_only(node.get("on_fail"))
        )
    if kind == "sequence":
        steps = node.get("steps")
        return (
            isinstance(steps, list) and len(steps) > 0 and all(marks_only(step) for step in steps)
        )
    return False


def recipient_snapshot_reason(trigger: Any, effect: Any) -> str | None:
    """Detect trigger-time recipient sets that require caller-attested history."""

    def check(value: Any, active_trigger: Any) -> bool:
        if isinstance(value, list):
            return any(check(child, active_trigger) for child in value)
        if not _is_object(value):
            return False
        inherited = (
            value.get("trigger")
            if value.get("type") == "ability-part" and "trigger" in value
            else active_trigger
        )
        triggers = inherited if isinstance(inherited, list) else [inherited]
        # A loop that only marks units grants nothing to snapshot (marks_only).
        if value.get("type") == "for-each-unit" and marks_only(value):
            return False
        if value.get("type") == "for-each-unit" and any(
            _is_object(item) and isinstance(item.get("event"), str) and not is_attack_step(item)
            for item in triggers
        ):
            return True
        return any(key != "trigger" and check(child, inherited) for key, child in value.items())

    return RECIPIENT_SNAPSHOT_UNAVAILABLE if check(effect, trigger) else None


def resolve_recipient_snapshots(
    trigger: Any,
    effect: Any,
    source: BuffSource,
    context: EngineContext,
    perspective: str,
    base_path: str = "",
) -> dict[str, Any]:
    """Resolve caller-attested historical for-each recipients before trigger gating.

    A ``reason`` refuses the whole effect; ``scoped`` lists the named menu options
    refused alone (their effect is emptied).
    """
    side_id = context.get("attackerUnitId" if perspective == "attacker" else "targetUnitId")
    source_id = source.get("sourceUnitId")
    if source.get("abilityKind") == "unit" and source_id is None:
        source_id = side_id
    snapshots = context.get("recipientSnapshots") or []
    resolved = False
    reason: str | None = None
    scoped: list[dict[str, Any]] = []

    def visit(node: Any, path: str, event: Any) -> Any:
        nonlocal resolved, reason
        if not isinstance(node, dict):
            return node
        events = event if isinstance(event, list) else [event]
        historical = [
            item
            for item in events
            if isinstance(item, dict)
            and isinstance(item.get("event"), str)
            and not is_attack_step(item)
        ]
        if node.get("type") == "for-each-unit" and historical and marks_only(node):
            return {"type": "sequence", "steps": []}
        if node.get("type") == "for-each-unit" and historical:
            matches = [
                snap
                for snap in snapshots
                if isinstance(snap, dict)
                and source.get("kind") == "ability"
                and source_id is not None
                and side_id is not None
                and same_snapshot_value(snap.get("source"), source)
                and snap.get("sourceUnitId") == source_id
                and snap.get("perspective") == perspective
                and snap.get("recipientUnitId") == side_id
                and snap.get("selectionPath") == path
                and same_snapshot_value(snap.get("selector"), node.get("selector"))
                and any(same_snapshot_value(snap.get("trigger"), item) for item in historical)
            ]
            if not matches:
                reason = RECIPIENT_SNAPSHOT_UNAVAILABLE
                return {"type": "sequence", "steps": []}
            if any(snap.get("selected") != matches[0].get("selected") for snap in matches):
                reason = "conflicting trigger-time recipient snapshots"
                return {"type": "sequence", "steps": []}
            resolved = True
            if not matches[0].get("selected"):
                return {"type": "sequence", "steps": []}
            bound = _selection.bind_each_recipient(node, "recipient")
            if bound is None:
                reason = "recipient snapshot cannot bind mixed or unresolved recipient effects"
                return {"type": "sequence", "steps": []}
            return bound
        if node.get("type") == "for-each-unit":
            return node
        node_type = node.get("type")
        if node_type in ("sequence", "rules-bundle"):
            return {
                **node,
                "steps": [
                    visit(step, f"{path}/steps/{index}", event)
                    for index, step in enumerate(node.get("steps") or [])
                ],
            }
        if node_type == "conditional":
            return {**node, "effect": visit(node.get("effect"), f"{path}/effect", event)}
        if node_type == "ability-part":
            local = node.get("trigger", event)
            return {
                **{key: value for key, value in node.items() if key != "trigger"},
                "effect": visit(node.get("effect"), f"{path}/effect", local),
            }
        if node_type in ("stance-select", "issue-orders") and isinstance(node.get("options"), list):
            # Each named option is its own lever: a pool one option cannot resolve
            # refuses that option alone.
            options: list[Any] = []
            for index, option in enumerate(node["options"]):
                if not isinstance(option, dict):
                    options.append(option)
                    continue
                outer, reason = reason, None
                inner = visit(option.get("effect"), f"{path}/options/{index}/effect", event)
                refused, reason = reason, outer
                if refused is None:
                    options.append({**option, "effect": inner})
                else:
                    scoped.append({"reason": refused, "effectFragment": option.get("effect")})
                    options.append({**option, "effect": {"type": "sequence", "steps": []}})
            return {**node, "options": options}
        # A menu/choice establishes its own activation. Do not silently lower a
        # historical recipient nested in an unhandled composition as a current filter.
        if _contains_pool(node):
            reason = "recipient snapshot is nested in an unsupported activation composition"
            return {"type": "sequence", "steps": []}
        return node

    transformed = visit(effect, base_path, trigger)
    return {
        "effect": transformed,
        "resolved": resolved,
        "scoped": scoped,
        **({"reason": reason} if reason else {}),
    }


def _contains_pool(value: Any) -> bool:
    """Whether a recipient pool (``for-each-unit``) sits anywhere in ``value``."""
    if isinstance(value, list):
        return any(_contains_pool(item) for item in value)
    return isinstance(value, dict) and (
        value.get("type") == "for-each-unit" or any(_contains_pool(item) for item in value.values())
    )


def _enumerate_choice(
    node: dict[str, Any], source: BuffSource, opts: dict[str, Any], out: EffectTranslation
) -> None:
    """Emit one lever per ``choice`` branch that yields a buff (pick one)."""
    options = node.get("options")
    if not isinstance(options, list):
        options = []
    max_choices = node.get("max_choices")
    if not isinstance(max_choices, (int, float)) or isinstance(max_choices, bool):
        max_choices = 1
    group = {"id": f"{opts['abilityId']}?choice", "maxActivations": max_choices}
    for i, opt in enumerate(options):
        diagnostics: list[dict[str, Any]] = []
        buffs, gate = _collect_option_buffs(opt, source, opts, diagnostics)
        lever = f"{opts['abilityId']}?{i}"
        label = _label_for_buffs(buffs) if buffs else f"option {i + 1}"
        # A record grant is expanded by its consumer, which must keep it behind this option's pick.
        for item in diagnostics:
            fragment = item.get("effectFragment")
            grant = _is_object(fragment) and fragment.get("type") == "ability-grant"
            if grant and "choice" not in item:
                choice: dict[str, Any] = {"lever": lever, "label": label, "group": group}
                if _is_index(node.get("secondary_option"), i):
                    choice["secondary"] = True
                item = {**item, "choice": choice}
            out["unsupported"].append(item)
        if not buffs:
            continue
        out["activatable"].append(
            {
                "id": lever,
                "label": label,
                "buffs": buffs,
                **stance_gate_fields(gate),
                "group": group,
                # The option a choice marks as a Stratagem's secondary effect (its extra CP).
                **({"secondary": True} if _is_index(node.get("secondary_option"), i) else {}),
            }
        )


def _is_index(value: Any, i: int) -> bool:
    """Whether ``value`` is the integer index ``i`` (never a bool)."""
    return isinstance(value, (int, float)) and not isinstance(value, bool) and value == i


def _enumerate_dice_pool(
    node: dict[str, Any], source: BuffSource, opts: dict[str, Any], out: EffectTranslation
) -> None:
    """Emit one lever per buff-bearing dice-pool option, capped by
    ``max_activations``."""
    options = node.get("options")
    if not isinstance(options, list):
        options = []
    max_activations = node.get("max_activations")
    if not isinstance(max_activations, (int, float)) or isinstance(max_activations, bool):
        max_activations = len(options)
    for opt in options:
        if not _is_object(opt):
            continue
        buffs, gate = _collect_option_buffs(opt.get("effect"), source, opts, out["unsupported"])
        if not buffs:
            continue
        opt_name = opt.get("name")
        name = opt_name if isinstance(opt_name, str) and opt_name else _label_for_buffs(buffs)
        out["activatable"].append(
            {
                "id": f"{opts['abilityId']}#{name}",
                "label": name,
                "buffs": buffs,
                **stance_gate_fields(gate),
                "group": {"id": opts["abilityId"], "maxActivations": max_activations},
            }
        )


def _translate_stance_capacity(
    node: dict[str, Any], _source: BuffSource, opts: dict[str, Any], out: EffectTranslation
) -> None:
    modifier = node.get("modifier")
    if not _is_object(modifier):
        modifier = {}
    ability_id = modifier.get("ability_id")
    additional = modifier.get("additional_selections")
    allocation = modifier.get("allocation")

    def is_ref(value: Any) -> bool:
        return (
            _is_object(value)
            and isinstance(value.get("ability_id"), str)
            and isinstance(value.get("option_id"), str)
        )

    option = modifier.get("option")
    options = modifier.get("options")
    valid = (
        isinstance(ability_id, str)
        and isinstance(additional, (int, float))
        and not isinstance(additional, bool)
        and allocation in ("fixed-option", "choose-one-option")
        and (allocation != "fixed-option" or is_ref(option))
        and (options is None or (isinstance(options, list) and all(is_ref(ref) for ref in options)))
    )
    if not valid:
        out["unsupported"].append(
            {
                "reason": "stance-selection-capacity: unresolved option reference",
                "effectFragment": node,
            }
        )
        return
    cap_raise: dict[str, Any] = {
        "ability": ability_id,
        "by": additional,
        "allocation": allocation,
    }
    if is_ref(option):
        cap_raise["option"] = option
    if isinstance(options, list):
        cap_raise["options"] = options
    out["activatable"].append(
        {
            "id": f"{opts['abilityId']}#cap",
            "label": f"{additional} more {ability_id} selections",
            "buffs": [],
            "capRaise": cap_raise,
        }
    )


def _enumerate_named_options(
    node: dict[str, Any],
    source: BuffSource,
    opts: dict[str, Any],
    out: EffectTranslation,
    group_id: str,
    max_activations: int,
) -> None:
    """Emit one opt-in lever per buff-bearing named option (stance-select /
    issue-orders)."""
    options = node.get("options")
    if not isinstance(options, list):
        options = []
    for opt in options:
        if not _is_object(opt):
            continue
        buffs, gate = _collect_option_buffs(opt.get("effect"), source, opts, out["unsupported"])
        if not buffs:
            continue
        if node.get("type") == "stance-select":
            option_id = opt.get("id")
            if not isinstance(option_id, str) or not option_id:
                continue
        else:
            option_id = opt.get("name")
        opt_name = opt.get("name")
        name = opt_name if isinstance(opt_name, str) and opt_name else _label_for_buffs(buffs)
        out["activatable"].append(
            {
                "id": f"{opts['abilityId']}#{option_id}",
                "label": name,
                "buffs": buffs,
                **stance_gate_fields(gate),
                "group": {"id": group_id, "maxActivations": max_activations},
            }
        )


def _enumerate_menu_actions(
    node: dict[str, Any], source: BuffSource, opts: dict[str, Any], out: EffectTranslation
) -> None:
    """Emit independent opt-in levers for modelable resource menu actions."""
    actions = node.get("actions")
    if not isinstance(actions, list):
        actions = []
    for action in actions:
        if not _is_object(action):
            continue
        eligibility = action.get("eligibility")
        eligibility = eligibility if _is_object(eligibility) else None
        if eligibility is not None and eligibility.get("filter") is not None:
            side = "attacker" if opts["perspective"] == "attacker" else "target"
            verdict = _matches_unit_filter(eligibility["filter"], opts["context"], side, "friendly")
            if verdict is False:
                continue
            if verdict == "unknown":
                out["unsupported"].append(
                    {
                        "reason": "resource-action-menu eligibility filter is unresolved",
                        "effectFragment": action,
                    }
                )
                continue
        requirements = eligibility.get("requires") if eligibility is not None else None
        if isinstance(requirements, list) and any(
            _is_object(condition)
            and _evaluate_condition(
                condition,
                opts["context"],
                opts["perspective"],
                None if opts.get("grantedHolder") else source,
            )
            is False
            for condition in requirements
        ):
            continue
        action_id = action.get("id")
        if not isinstance(action_id, str) or not action_id:
            out["unsupported"].append(
                {
                    "reason": "resource-action-menu action has no stable id",
                    "effectFragment": action,
                }
            )
            continue
        buffs, gate = _collect_option_buffs(action.get("effect"), source, opts, out["unsupported"])
        if not buffs:
            continue
        label_value = action.get("label")
        label = (
            label_value if isinstance(label_value, str) and label_value else _label_for_buffs(buffs)
        )
        requirement = {key: value for key, value in action.items() if key != "effect"}
        shared_usage = node.get("shared_usage")
        shared_usage = shared_usage if _is_object(shared_usage) else None
        cap = shared_usage.get("unit_max_manoeuvres_per_phase") if shared_usage else None
        lever: dict[str, Any] = {
            "id": f"{opts['abilityId']}#{action_id}",
            "label": label,
            "buffs": buffs,
            "requires": [
                {
                    "menu_id": node.get("menu_id"),
                    "pool_id": node.get("pool_id"),
                    "shared_usage": node.get("shared_usage"),
                    "capacity": node.get("capacity"),
                    "action": requirement,
                }
            ],
        }
        if isinstance(cap, (int, float)) and not isinstance(cap, bool):
            lever["group"] = {
                "id": f"{opts['abilityId']}?menu",
                "maxActivations": cap,
            }
        lever.update(stance_gate_fields(gate))
        out["activatable"].append(lever)


def _enumerate_timing_gate(
    node: dict[str, Any], source: BuffSource, opts: dict[str, Any], out: EffectTranslation
) -> None:
    """Surface a timing-gated activation: inner decisions surface their own
    levers; inner always-on buffs bundle into a single timing lever."""
    condition = node.get("condition")
    if not _is_object(condition):
        return
    activation = node.get("_activation_source")
    requirement = None
    if _is_object(activation):
        requirement = {key: value for key, value in activation.items() if key != "effect"}
    buffs: list[Buff] = []
    _collect_gated_buffs(node.get("effect"), source, opts, {}, buffs)
    sub: EffectTranslation = {"applied": [], "unsupported": [], "activatable": []}
    _walk(node.get("effect"), source, opts, sub)
    out["unsupported"].extend(
        fragment
        for fragment in sub["unsupported"]
        if not (
            _is_object(fragment)
            and fragment.get("reason") == _STOCHASTIC_DICE_GATED_REASON
            and _is_object(fragment.get("effectFragment"))
            and fragment["effectFragment"].get("type") == "dice-gated"
        )
    )
    if requirement:
        for lever in sub["activatable"]:
            lever["requires"] = [requirement, *(lever.get("requires") or [])]
    out["activatable"].extend(sub["activatable"])
    if buffs:
        timing = _extract_timing(condition) or "timing"
        lever = {
            "id": f"{opts['abilityId']}@{timing}",
            "label": _label_for_buffs(buffs),
            "buffs": buffs,
        }
        if requirement:
            lever["requires"] = [requirement]
        out["activatable"].append(lever)


def _collect_option_buffs(
    node: Any,
    source: BuffSource,
    opts: dict[str, Any],
    diagnostics: list[dict[str, Any]],
) -> tuple[list[Buff], StanceGate | None]:
    """The buffs one activation gives, as :func:`_collect_gated_buffs` finds them, and the stance
    gate on them. Buffs under a gate on a stance option the context does not declare make the
    activation carry that gate when they are all it gives; mixed with ungated buffs, or under
    different gates, they are reported and left out."""
    buffs: list[Buff] = []
    stance: dict[str, list[Any]] = {"buffs": [], "gates": []}
    _collect_gated_buffs(node, source, opts, {}, buffs, diagnostics, stance)
    if not stance["buffs"]:
        return buffs, None
    gate = stance["gates"][0]
    single = all(
        other["negated"] == gate["negated"]
        and other["option"]["ability_id"] == gate["option"]["ability_id"]
        and other["option"]["option_id"] == gate["option"]["option_id"]
        for other in stance["gates"]
    )
    if not buffs and single:
        return stance["buffs"], gate
    diagnostics.append(
        {
            "reason": "activation mixes stance-gated buffs with other buffs",
            "effectFragment": node,
        }
    )
    return buffs, None


def _collect_gated_buffs(
    node: Any,
    source: BuffSource,
    opts: dict[str, Any],
    applicability: dict[str, Any],
    out_buffs: list[Buff],
    diagnostics: list[dict[str, Any]] | None = None,
    stance: dict[str, list[Any]] | None = None,
) -> None:
    """Walk the body of a player gate, collecting the buffs it would
    contribute. Conditions are deferred to ``applicableWhen`` where
    expressible; nested decisions and stochastic rolls are not modelled.

    With ``stance`` (``{"buffs", "gates"}``), buffs under a gate on a stance option the context
    does not declare go to ``stance["buffs"]`` and the gate to ``stance["gates"]``."""
    if not _is_object(node):
        return
    node_type = node.get("type")
    if node_type == "conditional":
        condition = node.get("condition")
        if not _is_object(condition):
            return
        split = (
            _split_stance_option(condition)
            if stance is not None and opts["context"].get("activeRules") is None
            else None
        )
        if split is not None:
            assert stance is not None
            gate, rest = split
            stance["gates"].append(gate)
            gated = {**node, "condition": rest} if rest is not None else node.get("effect")
            _collect_gated_buffs(
                gated, source, opts, applicability, stance["buffs"], diagnostics, stance
            )
            return
        app = _condition_to_applicability(
            condition, opts["perspective"], opts["context"].get("attackerToughness")
        )
        if app == "gate":
            # A nested timing gate: opting into the activation satisfies it.
            _collect_gated_buffs(
                node.get("effect"), source, opts, applicability, out_buffs, diagnostics, stance
            )
            return
        if app == "context":
            # Can't express as a buff gate — only descend when the condition
            # is definitely active against the current context.
            verdict = _evaluate_condition(
                condition,
                opts["context"],
                opts["perspective"],
                None if opts.get("grantedHolder") else source,
            )
            if verdict is True:
                _collect_gated_buffs(
                    node.get("effect"), source, opts, applicability, out_buffs, diagnostics, stance
                )
            elif verdict == "unknown" and diagnostics is not None:
                diagnostics.append(
                    {
                        "reason": (
                            "activation condition cannot be evaluated against current context"
                        ),
                        "effectFragment": node.get("_activation_source", node),
                        "needs": _undecided_needs(
                            condition,
                            opts["context"],
                            opts["perspective"],
                            None if opts.get("grantedHolder") else source,
                        ),
                    }
                )
            return
        _collect_gated_buffs(
            node.get("effect"),
            source,
            opts,
            _combine_applicability(applicability, app),
            out_buffs,
            diagnostics,
            stance,
        )
        return
    if node_type in ("rules-bundle", "sequence"):
        for step in node.get("steps") or []:
            _collect_gated_buffs(step, source, opts, applicability, out_buffs, diagnostics, stance)
        return
    if node_type == "ability-part":
        part_opts = (
            opts if node.get("duration") is None else {**opts, "duration": node.get("duration")}
        )
        if node.get("trigger") is not None or (
            node.get("optional") is not True
            and node.get("cost") is None
            and node.get("usage") is None
        ):
            step_effect, step_opts = _on_attack_roll(
                node.get("trigger"), node.get("effect"), part_opts
            )
            _collect_gated_buffs(
                moment_gate(node.get("trigger"), step_effect, node),
                source,
                step_opts,
                applicability,
                out_buffs,
                diagnostics,
                stance,
            )
        return
    if node_type in ("choice", "dice-pool-allocation", "dice-gated"):
        # A decision (or stochastic roll) nested inside an activation. The
        # outer lever already stands for a player choice.
        return
    # Leaf effect — run the normal leaf translators into a throwaway sink,
    # then attach the accumulated applicability.
    tmp: EffectTranslation = {"applied": [], "unsupported": [], "activatable": []}
    _walk(node, source, opts, tmp)
    if diagnostics is not None:
        diagnostics.extend(tmp["unsupported"])
    for b in tmp["applied"]:
        out_buffs.append(_apply_applicability(b, applicability))


def _duration_spans_clock(duration: Any, clock: str) -> bool:
    if not isinstance(duration, str):
        return False
    spans_phases = duration in {
        "turn",
        "battle-round",
        "battle",
        "permanent",
        "while-leading",
        "one-use",
        "control-lost",
    } or duration.startswith("until-")
    if not spans_phases:
        return False
    if clock == "phase":
        return True
    if clock == "turn":
        return duration != "turn"
    return duration not in ("turn", "battle-round")


def _elide_historical_clocks(condition: dict[str, Any], duration: Any) -> dict[str, Any]:
    """Replace only trigger clocks whose effect lifetime can outlast that clock."""
    operator = condition.get("operator")
    operands = condition.get("operands")
    if isinstance(operator, str) and isinstance(operands, list):
        return {
            **condition,
            "operands": [
                _elide_historical_clocks(item, duration) if _is_object(item) else item
                for item in operands
            ],
        }
    condition_type = condition.get("type")
    clock = (
        {
            "phase-is": "phase",
            "player-turn-is": "turn",
            "battle-round": "battle-round",
        }.get(condition_type)
        if isinstance(condition_type, str)
        else None
    )
    if clock is None or not _duration_spans_clock(duration, clock):
        return condition
    return {"type": "timing-is", "parameters": {"timing": f"historical-{clock}"}}


def _condition_mentions_timing(condition: dict[str, Any]) -> bool:
    """Does this condition (or any operand) gate on a player-controlled timing?"""
    if condition.get("type") == "timing-is":
        return True
    if isinstance(condition.get("operator"), str) and isinstance(condition.get("operands"), list):
        return any(_is_object(o) and _condition_mentions_timing(o) for o in condition["operands"])
    return False


def _extract_timing(condition: dict[str, Any]) -> str | None:
    """Pull the first ``timing-is`` timing value out of a (possibly compound)
    condition."""
    if condition.get("type") == "timing-is":
        t = (condition.get("parameters") or {}).get("timing")
        return t if isinstance(t, str) else None
    if isinstance(condition.get("operands"), list):
        for o in condition["operands"]:
            if _is_object(o):
                t = _extract_timing(o)
                if t:
                    return t
    return None


def _condition_to_applicability(
    condition: dict[str, Any], perspective: str, own_toughness: Any = None
) -> Any:
    """Translate a condition into a buff applicability the resolver can gate
    on. Returns ``"gate"`` for a player-controlled timing, or ``"context"``
    when the condition has no declarative buff representation. Under the
    attacker perspective, ``own_toughness`` binds the attacker's Toughness in
    an attack comparison."""
    if isinstance(condition.get("operator"), str) and isinstance(condition.get("operands"), list):
        if condition["operator"] == "not":
            return _negated_weapon_applicability(condition["operands"])
        if condition["operator"] != "and":
            return "context"
        merged: dict[str, Any] = {}
        for operand in condition["operands"]:
            if not _is_object(operand):
                return "context"
            a = _condition_to_applicability(operand, perspective, own_toughness)
            if a == "gate":
                continue  # timing operand: satisfied by opting in.
            if a == "context":
                return "context"
            merged = _combine_applicability(merged, a)
        return merged
    params = condition.get("parameters")
    params = params if _is_object(params) else None
    ctype = condition.get("type")
    if ctype == "timing-is":
        return "gate"
    if ctype == "roll-result":
        # A critical wound is a property of the attack: the engine applies the buff to the attacks
        # that score one. Other rolls are read from the scenario.
        critical_wound = (
            params is not None
            and params.get("roll") == "wound"
            and params.get("result") == "critical"
            and len(params) == 2
            and perspective == "attacker"
        )
        return {"onCritical": "wound"} if critical_wound else "context"
    if ctype == "phase-is":
        phase = params.get("phase") if params else None
        # A step of a phase is a narrower window than the phase the engine knows.
        if params and "step" in params:
            return "context"
        return {"phases": [phase]} if isinstance(phase, str) else "context"
    if ctype == "matches":
        filt = params.get("filter") if params else None
        if not _is_object(filt) or any(key != "all_of" for key in filt):
            return "context"
        kw = _single_keyword(filt)
        if kw is None:
            return "context"
        subject = params.get("subject") if params else None
        if subject == "defender":
            return {"requiresTargetKeyword": kw}
        if subject == "attacker":
            return {"requiresAttackerKeyword": kw}
        if not _is_buffed_unit(subject):
            return "context"
        return (
            {"requiresTargetKeyword": kw}
            if perspective == "target"
            else {"requiresAttackerKeyword": kw}
        )
    if ctype == "attack-compare":
        comparison = attack_comparison(params, own_toughness if perspective == "attacker" else None)
        return {"attackComparisons": [comparison]} if comparison is not None else "context"
    if ctype == "attack-is":
        if (
            params is None
            or any(k not in ("attack_type", "weapons") for k in params)
            or _unhonorable_narrowing(params)
        ):
            return "context"
        applicability = combine_optional(
            _attack_type_applicability(params),
            combine_optional(_weapon_type_applicability(params), weapon_applicability(params)),
        )
        return applicability if applicability is not None else "context"
    return "context"


def _combine_applicability(a: dict[str, Any], b: dict[str, Any]) -> dict[str, Any]:
    """Merge two applicabilities; ``phases`` intersect, the rest narrow."""
    out = dict(a)
    left_weapon = _weapon_gate_part(a)
    right_weapon = _weapon_gate_part(b)
    if left_weapon and right_weapon:
        for field in set(left_weapon) | set(right_weapon):
            out.pop(field, None)
        out["weaponRequirements"] = [
            left_weapon,
            right_weapon,
        ]
    if b.get("phases"):
        out["phases"] = (
            [p for p in a["phases"] if p in b["phases"]] if a.get("phases") else b["phases"]
        )
    if b.get("rollType"):
        out["rollType"] = b["rollType"]
    if b.get("onCritical"):
        out["onCritical"] = b["onCritical"]
    for side_filter in ("attackerFilter", "targetFilter"):
        if side_filter in b:
            out[side_filter] = b[side_filter]
    if b.get("requiresTargetKeyword"):
        out["requiresTargetKeyword"] = b["requiresTargetKeyword"]
    if b.get("requiresAttackerKeyword"):
        out["requiresAttackerKeyword"] = b["requiresAttackerKeyword"]
    if b.get("weaponName"):
        out["weaponName"] = b["weaponName"]
    if b.get("weaponKeyword"):
        out["weaponKeyword"] = b["weaponKeyword"]
    if b.get("attackComparisons") is not None:
        out["attackComparisons"] = [
            *(a.get("attackComparisons") or []),
            *b["attackComparisons"],
        ]
    if b.get("excludedTargetKeywords") is not None:
        out["excludedTargetKeywords"] = list(
            dict.fromkeys([*(a.get("excludedTargetKeywords") or []), *b["excludedTargetKeywords"]])
        )
    if not (left_weapon and right_weapon):
        for field in _weapon_gate_part(b):
            out[field] = b[field]
    return out


def _apply_applicability(buff: Buff, applicability: dict[str, Any]) -> Buff:
    """Attach an accumulated applicability to a buff (no-op when empty)."""
    if not applicability:
        return buff
    merged = (
        _combine_applicability(buff["applicableWhen"], applicability)
        if buff.get("applicableWhen")
        else applicability
    )
    return {**buff, "applicableWhen": merged}


def _label_for_buffs(buffs: list[Buff]) -> str:
    """A lever's fallback label: its buffs' effects in player terms, each once."""
    return summarize_buffs(buffs) or "buff"


def summarize_buffs(buffs: Sequence[Buff]) -> str:
    """What a list of buffs does, in player terms (``+1 to wound, re-roll hit``): each distinct
    effect once, in order, joined with commas. Empty for no buffs."""
    seen: set[str] = set()
    parts: list[str] = []
    for b in buffs:
        p = describe_contribution(b["contribution"])
        if p not in seen:
            seen.add(p)
            parts.append(p)
    return ", ".join(parts)


def describe_contribution(c: Mapping[str, Any]) -> str:
    """One buff contribution in player terms: ``+1 to hit``, ``Lethal Hits``, ``5+ invuln``."""
    ctype = c.get("type")
    if ctype == "extra-keyword":
        return _keyword_label(c["keywordRef"])
    if ctype == "removed-keyword":
        return f"loses {_keyword_label({'keyword_id': c['keyword_id']})}"
    if ctype == "hit-mod":
        return f"{_signed(c['value'])} to hit"
    if ctype == "wound-mod":
        return f"{_signed(c['value'])} to wound"
    if ctype == "save-mod":
        return f"{_signed(c['value'])} to save"
    if ctype == "damage-mod":
        return f"{_signed(c['value'])} damage"
    if ctype == "attacks-mod":
        return f"{_signed(c['value'])} attacks"
    if ctype == "strength-mod":
        return f"{_signed(c['value'])} strength"
    if ctype == "toughness-mod":
        return f"{_signed(c['value'])} toughness"
    if ctype == "wounds-mod":
        return f"{_signed(c['value'])} wounds"
    if ctype == "wounds-characteristic":
        return f"Wounds {_num_str(c['value'])}"
    if ctype == "ap-mod":
        return f"AP {_num_str(c['value'])}"
    if ctype == "reroll":
        if c.get("subset") == "all-failures" and c.get("roll") in ("hit", "wound", "save"):
            return f"re-roll failed {c['roll']}s"
        ones = {"ones": " 1s", "ones-and-twos": " 1s and 2s"}.get(str(c.get("subset")), "")
        return f"re-roll {c['roll']}{ones}"
    if ctype == "reroll-one":
        return f"re-roll one {c['roll']}"
    if ctype == "feel-no-pain":
        if c.get("scope") == "mortal":
            return f"feel no pain {_num_str(c['threshold'])}+ vs mortals"
        return f"feel no pain {_num_str(c['threshold'])}+"
    if ctype == "damage-reduction":
        return f"-{_num_str(c['value'])} damage"
    if ctype == "damage-halving":
        return "half damage"
    if ctype == "damage-zeroing":
        uses = c["uses"]
        per = " per model" if c["per"] == "model" else ""
        return f"zero the damage of {_num_str(uses)} attack{'' if uses == 1 else 's'}{per}"
    if ctype == "invulnerable-save":
        return f"{_num_str(c['threshold'])}+ invuln"
    if ctype == "crit-threshold":
        return f"critical {c['roll']} on {_num_str(c['value'])}+"
    if ctype == "ignore-modifiers":
        return f"ignore {c['roll']} modifiers"
    if ctype == "skill-mod":
        return f"{c['stat']} improved by {_num_str(c['value'])}"
    if ctype == "save-characteristic":
        return f"{_num_str(c['value'])}+ save"
    if ctype == "save-improve":
        return f"Save improved by {_num_str(c['value'])} (no better than {_num_str(c['best'])}+)"
    if ctype == "stat-set":
        name = {"A": "Attacks", "S": "Strength", "D": "Damage"}.get(str(c["stat"]), str(c["stat"]))
        return f"{name} set to {_num_str(c['value'])}"
    if ctype == "mortal-wounds-on-roll":
        crit = "critical " if c["outcome"] == "critical" else ""
        plural = "" if c["count"] == 1 else "s"
        return f"{_num_str(c['count'])} mortal wound{plural} per {crit}{c['roll']}"
    return "cover"


def _signed(n: float) -> str:
    return f"+{_num_str(n)}" if n >= 0 else _num_str(n)


def _num_str(n: Any) -> str:
    if isinstance(n, float) and n.is_integer():
        return str(int(n))
    return str(n)


def _keyword_label(ref: dict[str, Any]) -> str:
    """Render a weapon-keyword ref back to its printed form (best-effort)."""
    params = ref.get("parameters") or {}
    if ref.get("keyword_id") == "anti" and isinstance(params.get("target_keyword"), str):
        th = params.get("threshold")
        is_num = isinstance(th, (int, float)) and not isinstance(th, bool)
        suffix = f" {_num_str(th)}+" if is_num else ""
        return f"Anti-{params['target_keyword']}{suffix}"
    base = " ".join(w[0].upper() + w[1:] if w else w for w in ref.get("keyword_id", "").split("-"))
    value = params.get("value")
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        return f"{base} {_num_str(value)}"
    return base


# ---------------------------------------------------------------------------
# Condition evaluator
# ---------------------------------------------------------------------------


def _is_buffed_unit(subject: Any) -> bool:
    """The buffed unit: the ability's own unit (or model), or the unit an aura is applied to."""
    return subject is None or subject in ("this-unit", "ability-unit", "this-model", "recipient")


def _condition_side(subject: Any, perspective: str) -> str | None:
    """Which unit of the attack a condition's subject names, or None for another unit."""
    if subject == "defender":
        return "target"
    if subject == "attacker":
        return "attacker"
    if _is_buffed_unit(subject):
        return "attacker" if perspective == "attacker" else "target"
    return None


def _is_num(value: Any) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool)


def _single_keyword(params: dict[str, Any] | None) -> str | None:
    """The one keyword a ``has-keyword`` names, else None."""
    all_of = params.get("all_of") if params else None
    all_of = all_of if isinstance(all_of, list) else []
    if (params or {}).get("any_of") is not None or len(all_of) != 1:
        return None
    return all_of[0] if isinstance(all_of[0], str) else None


def _matches_unit_filter(
    filt: Any,
    ctx: EngineContext,
    side: str,
    owner: str = "friendly",
) -> bool | str:
    """Evaluate only unit facts carried by the crunch context.

    ``owner`` says whose the filter is relative to the filtered unit: the ability belongs to
    ``side`` when the unit is friendly, and to the other side when it is an enemy.
    """
    if not _is_object(filt):
        return "unknown"
    # A Stratagem's named target is the crunched unit when the Stratagem was used on it as
    # that target.
    if isinstance(filt.get("stratagem_target"), str):
        verdict = (ctx.get("stratagemTargets") or {}).get(filt["stratagem_target"])
        return "unknown" if verdict is None else verdict
    ability_side = side if owner == "friendly" else ("target" if side == "attacker" else "attacker")
    unknown = False
    predicates: dict[str, list[str]] = {}
    member_side = filt.get("member_of") == "this-unit" or filt.get("member_of") == (
        "attacker" if side == "attacker" else "defender"
    )
    keywords = ctx.get("attackerKeywords" if side == "attacker" else "targetKeywords")
    for key in ("all_of", "any_of", "none_of", "not_all_of"):
        value = filt.get(key)
        if value is None:
            continue
        if not isinstance(value, list) or not all(isinstance(item, str) for item in value):
            return "unknown"
        predicates[key] = value
    model_predicate = filt.get("level") == "model" and bool(predicates)
    every_model_matches = False
    if model_predicate:
        verdict = _model_keyword_verdict(
            predicates,
            _context_keywords(
                ctx.get("attackerModelKeywords" if side == "attacker" else "targetModelKeywords")
            ),
            # A combined unit's member bounds what its models can carry (core rule 19.01).
            _context_keywords(
                ctx.get("attackerMemberKeywords" if side == "attacker" else "targetMemberKeywords")
                or keywords
            ),
        )
        if verdict is False:
            return False
        if verdict == "unknown":
            unknown = True
        every_model_matches = verdict is True
    elif predicates:
        if not isinstance(keywords, list) or not all(isinstance(item, str) for item in keywords):
            unknown = True
        elif not unit_matches_applies_to(predicates, keywords):
            return False
    for key, value in filt.items():
        if key in predicates:
            continue
        if key == "owner":
            if value != "any" and value != owner:
                return False
        elif key == "unit_ids":
            if (
                filt.get("level") != "unit"
                or not isinstance(value, list)
                or not value
                or not all(isinstance(unit_id, str) for unit_id in value)
            ):
                return "unknown"
            identity = ctx.get("attackerUnitId" if side == "attacker" else "targetUnitId")
            if not isinstance(identity, str):
                unknown = True
            elif identity not in value:
                return False
        elif key == "any_of_filters":
            if not isinstance(value, list) or not value:
                return "unknown"
            results = [_matches_unit_filter(item, ctx, side, owner) for item in value]
            if True not in results:
                if "unknown" not in results:
                    return False
                unknown = True
        elif key == "state" and value == "benefit-of-cover":
            covered = ctx.get("attackerInCover" if side == "attacker" else "targetInCover")
            if covered is False:
                return False
            if covered is None:
                unknown = True
        elif key == "state" and value == "on-battlefield":
            continue
        elif key == "state" and value in ("in-strategic-reserves", "in-cult-ambush"):
            return False
        elif key == "state" and isinstance(value, str) and value in _LISTED_STATES:
            states = ctx.get("attackerStates" if side == "attacker" else "targetStates")
            if states is None:
                unknown = True
            elif value not in states:
                return False
        elif key == "designated" and isinstance(value, str):
            designations = ctx.get(
                "attackerDesignations" if side == "attacker" else "targetDesignations"
            )
            if designations is None:
                unknown = True
            elif not any(d.lower() == value.lower() for d in designations):
                return False
        elif (
            key == "within"
            and _is_object(value)
            and value.get("wholly") is not True
            and _is_object(value.get("of"))
            and _is_object(value["of"].get("objective"))
        ):
            verdict = (
                _within_objective(
                    value["of"]["objective"],
                    ctx.get("attackerObjectives" if side == "attacker" else "targetObjectives"),
                    ability_side,
                )
                if value.get("range") == "objective-control"
                else "unknown"
            )
            if verdict is False:
                return False
            if verdict == "unknown":
                unknown = True
        elif (
            key == "within"
            and _is_object(value)
            and value.get("wholly") is not True
            and (
                (side == "attacker" and value.get("of") == "defender")
                or (side == "target" and value.get("of") == "attacker")
                or (value.get("of") in ("this-unit", "ability-unit") and ability_side != side)
            )
        ):
            range_ref = value.get("range")
            if range_ref == "half-weapon":
                half_range = ctx.get("withinHalfRange")
                if half_range is False:
                    return False
                if half_range is not True:
                    unknown = True
                continue
            if (
                _is_object(range_ref)
                and isinstance(range_ref.get("per_battle_round"), list)
                and isinstance(ctx.get("battleRound"), (int, float))
                and not isinstance(ctx.get("battleRound"), bool)
            ):
                tiers = range_ref["per_battle_round"]
                index = max(int(ctx["battleRound"]) - 1, 0)
                range_ref = tiers[min(index, len(tiers) - 1)] if tiers else None
            inches = range_ref.get("inches") if _is_object(range_ref) else None
            distance = ctx.get("distanceInches")
            if (
                not isinstance(inches, (int, float))
                or isinstance(inches, bool)
                or not isinstance(distance, (int, float))
                or isinstance(distance, bool)
            ):
                unknown = True
            elif distance > inches:
                return False
        elif (
            key == "within"
            and _is_object(value)
            and value.get("wholly") is not True
            and _is_object(value.get("of"))
            and is_neighbour_filter(value["of"])
        ):
            verdict = within_neighbour(
                value,
                ctx.get("attackerNeighbours" if side == "attacker" else "targetNeighbours"),
                side == ability_side,
            )
            if verdict is False:
                return False
            if verdict == "unknown":
                unknown = True
        elif (
            key == "visible"
            and side == "target"
            and isinstance(value, dict)
            and len(value) == 1
            and value.get("to") == "attacker"
        ):
            # The attack's target as the attacking model sees it is a declared fact.
            visible = ctx.get("targetVisible")
            if visible is False:
                return False
            if not isinstance(visible, bool):
                unknown = True
        elif key == "level" and value == "unit":
            continue
        elif (
            key == "level" and value == "model" and all(name in ("level", "owner") for name in filt)
        ):
            # "Each model from your army": every model of a unit on that side, so the whole unit.
            continue
        elif (
            key == "level"
            and value == "model"
            and every_model_matches
            and filt.get("attachment_role") is None
        ):
            # Every model meets the keyword predicate, so the filter selects the whole unit.
            continue
        elif (
            key == "level"
            and value == "model"
            and filt.get("attachment_role") is not None
            and member_side
        ):
            continue
        elif key == "attachment_role" and filt.get("level") == "model" and member_side:
            role = ctx.get(
                "attackerAttachmentRole" if side == "attacker" else "targetAttachmentRole"
            )
            if role is None:
                unknown = True
            elif role != value:
                return False
        elif (
            key == "member_of"
            and member_side
            and (
                filt.get("attachment_role") is not None
                or (filt.get("level") == "model" and every_model_matches)
            )
        ):
            # The unit is a member of the combined unit, and its role or its every model's
            # keywords place it among the selected models.
            continue
        else:
            unknown = True
    return "unknown" if unknown else True


def _context_keywords(value: Any) -> list[str] | None:
    """A context keyword list, or None when absent or malformed."""
    if isinstance(value, list) and all(isinstance(item, str) for item in value):
        return value
    return None


def _model_keyword_verdict(
    predicates: dict[str, list[str]],
    every: list[str] | None,
    most: list[str] | None,
) -> bool | str:
    """A keyword predicate over a unit's models: True when every model meets it, False when no
    model can, else "unknown". Every model carries ``every`` and none carries more than ``most``.
    Clauses that need more keywords (all_of, any_of) are settled for every model by ``every`` and
    for none by ``most``; clauses that need fewer (none_of, not_all_of) the other way round.
    """
    all_models = True
    for key in ("all_of", "any_of", "none_of", "not_all_of"):
        value = predicates.get(key)
        if value is None:
            continue
        clause = {key: value}
        least, upper = (every, most) if key in ("all_of", "any_of") else (most, every)
        if upper is not None and not unit_matches_applies_to(clause, upper):
            return False
        if least is None or not unit_matches_applies_to(clause, least):
            all_models = False
    return True if all_models else "unknown"


#: States the context lists per unit; the rest are fixed for a unit in an attack, or unknown.
_LISTED_STATES = frozenset(("engaged", "battle-shocked", "hidden"))


def _within_objective(filt: dict[str, Any], objectives: Any, ability_side: str) -> bool | str:
    """Whether one of the unit's objectives meets every property of an objective filter.

    Ownership and territory are read from the ability's side.
    """
    if objectives is None:
        return "unknown"
    unknown = False
    for objective in objectives:
        verdict = objective_matches(filt, objective, ability_side)
        if verdict is True:
            return True
        if verdict == "unknown":
            unknown = True
    return "unknown" if unknown else False


def _evaluate_condition(
    condition: dict[str, Any],
    ctx: EngineContext,
    perspective: str = "attacker",
    source: BuffSource | None = None,
) -> Any:
    """Evaluate a condition against the context. A leaf the context leaves undecided takes its
    declared answer from ``ctx["conditionFacts"]`` when the caller gave one."""
    verdict = _evaluate_condition_from_context(condition, ctx, perspective, source)
    facts = ctx.get("conditionFacts")
    if verdict != "unknown" or facts is None or isinstance(condition.get("operator"), str):
        return verdict
    answer = facts.get(condition_fact_key(condition, perspective))
    return answer if isinstance(answer, bool) else "unknown"


def _undecided_needs(
    condition: dict[str, Any],
    ctx: EngineContext,
    perspective: str,
    source: BuffSource | None,
) -> list[ConditionNeed]:
    """The leaves of an undecided condition, as an unsupported entry's ``needs``. A
    ``timing-is`` leaf is the activation's own moment, which the player opts into as a lever, so
    it is never a need."""
    needs = condition_needs(
        condition,
        perspective,
        lambda node: _evaluate_condition(node, ctx, perspective, source),
    )
    return [need for need in needs if need["condition"].get("type") != "timing-is"]


def _without_own_holding(
    filter_: dict[str, Any], source: BuffSource, ctx: dict[str, Any]
) -> dict[str, Any]:
    """A friendly unit filter without the clauses its holder always meets: a ``has_ability`` naming
    only the ability being resolved ("units with this ability"), and a ``within`` (not wholly) of
    this model or this unit, since the ability is resolved for the holder's own unit, which holds
    it and is within range of itself. An ability another unit provides is not the crunched unit's
    own, so its ``has_ability`` clause stays, and its range holds only when the context declares
    ``providersInRange``."""
    if source.get("kind") != "ability" or filter_.get("owner") != "friendly":
        return filter_
    own = source.get("abilityKind") != "support"
    ids = filter_.get("has_ability")
    held = (
        own and isinstance(ids, list) and len(ids) == 1 and ids[0] == source.get("abilityId")
    )
    within = filter_.get("within")
    in_range = (
        (own or ctx.get("providersInRange") is True)
        and isinstance(within, dict)
        and within.get("wholly") is not True
        and within.get("of") in ("this-model", "this-unit")
    )
    if not held and not in_range:
        return filter_
    dropped = {"has_ability"} if held else set()
    if in_range:
        dropped.add("within")
    return {key: value for key, value in filter_.items() if key not in dropped}


def _holds_own_ability(filter_: Any, source: BuffSource | None) -> bool:
    """Whether a filter only asks that the unit have the ability being resolved.

    "A unit with this ability": the ability is resolved for its holder, so the holder has it.
    """
    if source is None or source.get("kind") != "ability" or not isinstance(filter_, dict):
        return False
    ids = filter_.get("has_ability")
    return (
        len(filter_) == 1
        and isinstance(ids, list)
        and len(ids) == 1
        and ids[0] == source.get("abilityId")
    )


def _evaluate_condition_from_context(
    condition: dict[str, Any],
    ctx: EngineContext,
    perspective: str = "attacker",
    source: BuffSource | None = None,
) -> Any:
    # Compound conditions use {operator, operands}; dispatch on shape.
    if isinstance(condition.get("operator"), str) and isinstance(condition.get("operands"), list):
        return _evaluate_compound(
            condition["operator"], condition["operands"], ctx, perspective, source
        )
    ctype = condition.get("type")
    params = condition.get("parameters") if _is_object(condition.get("parameters")) else None
    if ctype == "phase-is":
        wanted = params.get("phase") if params else None
        if not isinstance(wanted, str):
            return "unknown"
        # The engine knows the phase, not the step: outside the phase it is false, inside it
        # unknown.
        if params and "step" in params:
            return "unknown" if ctx.get("phase") == wanted else False
        return ctx.get("phase") == wanted
    if ctype == "attack-is":
        if any(k != "attack_type" for k in (params or {})):
            return "unknown"
        attack_type = params.get("attack_type") if params else None
        if attack_type == "melee":
            return ctx.get("phase") == "fight"
        if attack_type == "ranged":
            return ctx.get("phase") == "shooting"
        return "unknown"
    if ctype == "timing-is":
        wanted = params.get("timing") if params else None
        if not isinstance(wanted, str):
            return "unknown"
        if ctx.get("timing") is None:
            return "unknown"
        return ctx["timing"] == wanted
    if ctype == "happened":
        p = params or {}
        moved = evaluate_own_move(p, ctx, _condition_side(p.get("subject"), perspective))
        if moved is not None:
            return moved
        phase_event = evaluate_phase_event(p, ctx, lambda ref: _condition_side(ref, perspective))
        if phase_event is not None:
            return phase_event
        filt = p.get("filter")
        types = filt.get("move_types") if _is_object(filt) else None
        types = types if isinstance(types, list) else []
        count = p.get("count")
        own = (
            p.get("subject") is None
            and p.get("object") is None
            and (count is None or count == {"min": 1, "max": 1})
            and p.get("window") == "turn"
        )
        if (
            not own
            or p.get("event") != "move-ended"
            or len(types) != 1
            or not _is_object(filt)
            or len(filt) != 1
        ):
            return "unknown"
        # Player-controlled context flags for the buffed unit's own move this turn. An undefined
        # charge flag means the caller couldn't pin it down: stay "unknown" so the SPA surfaces it.
        if types[0] == "remain-stationary":
            return ctx.get("attackerStationary") is True
        if types[0] == "charge":
            charged = ctx.get("attackerCharged")
            return "unknown" if charged is None else charged
        return "unknown"
    if ctype == "has-keyword":
        p = params or {}
        # A keyword the player picked is not in the context.
        if p.get("chosen_by") is not None:
            return "unknown"
        subject = p.get("subject")
        if subject == "defender":
            pool = ctx.get("targetKeywords")
        elif _is_buffed_unit(subject):
            pool = ctx.get("attackerKeywords")
        else:
            return "unknown"
        have = [k.lower() for k in (pool or [])]
        raw_all, raw_any = p.get("all_of"), p.get("any_of")
        all_of: list[Any] = raw_all if isinstance(raw_all, list) else []
        any_of: list[Any] = raw_any if isinstance(raw_any, list) else []
        if not all(isinstance(k, str) for k in [*all_of, *any_of]):
            return "unknown"
        return all(k.lower() in have for k in all_of) and (
            len(any_of) == 0 or any(k.lower() in have for k in any_of)
        )
    if ctype == "matches":
        p = params or {}
        side = _condition_side(p.get("subject"), perspective)
        if side is None:
            return "unknown"
        # Ownership is relative to the side whose ability it is.
        own_side = "attacker" if perspective == "attacker" else "target"
        if side == own_side and _holds_own_ability(p.get("filter"), source):
            return True
        return _matches_unit_filter(
            p.get("filter"), ctx, side, "friendly" if side == own_side else "enemy"
        )
    if ctype == "designated":
        p = params or {}
        by_side = None if p.get("by") is None else _condition_side(p["by"], perspective)
        return evaluate_designated(
            p, ctx, by_side, "attacker" if perspective == "attacker" else "target"
        )
    if ctype == "roll-result":
        return evaluate_test_result(params or {}, ctx)
    if ctype == "army-faction":
        # "Your Army Faction" is the army of the side whose ability it is.
        faction = params.get("faction") if params else None
        army = ctx.get("targetArmyFaction" if perspective == "target" else "armyFaction")
        if not isinstance(faction, str) or army is None:
            return "unknown"
        return army == faction
    if ctype == "model-count":
        # "contains N or more models": min and max are inclusive. A keyword-restricted count
        # reads the declared per-keyword model counts, or every model when all of them carry it.
        p = params or {}
        side = _condition_side(p.get("subject"), perspective)
        if p.get("keyword") is not None:
            if not isinstance(p["keyword"], str) or side is None:
                return "unknown"
            prefix = "attacker" if side == "attacker" else "target"
            keyword_bounds = keyword_model_bounds(
                p["keyword"],
                ctx.get(f"{prefix}KeywordModels"),
                ctx.get(f"{prefix}ModelKeywords"),
                ctx.get(f"{prefix}ModelCount"),
            )
            return "unknown" if keyword_bounds is None else bounds_verdict(p, keyword_bounds)
        if side is None:
            return "unknown"
        count = ctx.get("attackerModelCount" if side == "attacker" else "targetModelCount")
        if count is None:
            return "unknown"
        minimum, maximum = p.get("min"), p.get("max")
        if isinstance(minimum, int) and count < minimum:
            return False
        if isinstance(maximum, int) and count > maximum:
            return False
        return True
    if ctype == "unit-wargear":
        # Read from the side's chosen loadout. With ``models``, the bounds count the models that
        # carry the item (state carry) or lack it (state lack, which needs the unit's model count).
        p = params or {}
        side = _condition_side(p.get("subject"), perspective)
        wargear = (
            ctx.get("attackerWargear" if side == "attacker" else "targetWargear")
            if side is not None
            else None
        )
        if not isinstance(p.get("wargear"), str) or not isinstance(wargear, dict):
            return "unknown"
        carried = wargear.get(p["wargear"], 0)
        if "models" not in p:
            return carried > 0
        raw_models = p["models"]
        models: dict[str, Any] = raw_models if _is_object(raw_models) else {}
        raw_bounds = models.get("count")
        bounds: dict[str, Any] = raw_bounds if _is_object(raw_bounds) else {}
        model_count = ctx.get("attackerModelCount" if side == "attacker" else "targetModelCount")
        if models.get("state") == "carry":
            counted = carried
        elif models.get("state") == "lack" and model_count is not None:
            counted = model_count - carried
        else:
            return "unknown"
        for key in ("min", "max"):
            bound = bounds.get(key)
            if key in bounds and (not isinstance(bound, int) or isinstance(bound, bool)):
                return "unknown"
        if "min" in bounds and counted < bounds["min"]:
            return False
        if "max" in bounds and counted > bounds["max"]:
            return False
        return True
    if ctype == "battle-size":
        size = params.get("size") if params else None
        if not isinstance(size, str) or ctx.get("battleSize") is None:
            return "unknown"
        return ctx["battleSize"] == size
    if ctype == "battle-round":
        p = params or {}
        battle_round = ctx.get("battleRound")
        if not _is_num(battle_round):
            return "unknown"
        if _is_num(p.get("min")) and battle_round < p["min"]:
            return False
        if _is_num(p.get("max")) and battle_round > p["max"]:
            return False
        return True
    if ctype == "player-turn-is":
        # "Your turn" is the turn of the player whose ability it is.
        turn = params.get("turn") if params else None
        attacker_turn = ctx.get("attackerTurn")
        if turn not in ("your-turn", "opponent-turn") or not isinstance(attacker_turn, bool):
            return "unknown"
        yours = attacker_turn if perspective == "attacker" else not attacker_turn
        return yours if turn == "your-turn" else not yours
    if ctype == "strength":
        p = params or {}
        side = _condition_side(p.get("subject"), perspective)
        strength = (
            ctx.get("attackerStrength" if side == "attacker" else "targetStrength")
            if side is not None
            else None
        )
        below = p.get("below")
        if strength is None or below not in ("starting", "half"):
            return "unknown"
        # At or below half: a unit only known to be below starting may be exactly at half,
        # so it stays undecided.
        if below == "half" and p.get("at_or_below") is True:
            return True if strength == "below-half" else False if strength == "full" else "unknown"
        return strength == "below-half" if below == "half" else strength != "full"
    if ctype == "wounds":
        # Each listed property must hold; the Damaged bracket needs datasheet data the
        # context lacks.
        p = params or {}
        side = _condition_side(p.get("subject"), perspective)
        wounds = (
            ctx.get("attackerWounds" if side == "attacker" else "targetWounds")
            if side is not None
            else None
        )
        if wounds is None:
            return "unknown"
        unknown = "damaged" in p
        if p.get("lost") is True and wounds["remaining"] >= wounds["starting"]:
            return False
        if "remaining_max" in p:
            if not _is_num(p["remaining_max"]):
                unknown = True
            elif wounds["remaining"] > p["remaining_max"]:
                return False
        return "unknown" if unknown else True
    if ctype == "closest":
        # Only "the target is the closest eligible target to the attacker" is in the context.
        p = params or {}
        to = p.get("to")
        to_attacker = (
            to is None or to == "attacker" or (perspective == "attacker" and _is_buffed_unit(to))
        )
        if (
            _condition_side(p.get("subject"), perspective) != "target"
            or p.get("among") != "eligible-targets"
            or not to_attacker
        ):
            return "unknown"
        closest = ctx.get("targetClosest")
        if closest is None:
            return "unknown"
        if not closest:
            return False
        if "range" not in p:
            return True
        range_ref = p["range"]
        distance = ctx.get("distanceInches")
        if not _is_object(range_ref) or not _is_num(range_ref.get("inches")) or distance is None:
            return "unknown"
        return distance <= range_ref["inches"]
    if ctype == "guided":
        # Guided is read for the attacking unit: a For the Greater Good unit, not an
        # Observer, targeting a Spotted unit.
        # "attacker" names that unit in either perspective.
        subject = params.get("subject") if params else None
        if (
            subject is not None and subject != "attacker" and not _is_buffed_unit(subject)
        ) or ctx.get("attackerGuided") is None:
            return "unknown"
        return ctx["attackerGuided"]
    if ctype == "attachment":
        p = params or {}
        subject = p.get("subject")
        explicit_side = (
            "attacker" if subject == "attacker" else "target" if subject == "defender" else None
        )
        if explicit_side is None and subject not in (
            None,
            "this-model",
            "this-unit",
            "ability-unit",
        ):
            return "unknown"
        flags = _attachment_from_flags(p, ctx, perspective, source)
        if flags is False:
            return False
        side = explicit_side or ("attacker" if perspective == "attacker" else "target")
        sourced = (
            explicit_side is None
            and source is not None
            and source.get("kind") == "ability"
            and source.get("abilityKind") in ("attached", "support")
        )
        own = (
            source.get("sourceUnitId")
            if sourced and source is not None
            else ctx.get("attackerUnitId" if side == "attacker" else "targetUnitId")
        )
        members = attachment_from_members(
            p.get("role"),
            p.get("with"),
            ctx.get("attackerMembers" if side == "attacker" else "targetMembers"),
            own,
        )
        if members != "unknown":
            return members
        return flags if p.get("with") is None else "unknown"
    if ctype == "rule-active":
        return evaluate_rule_active(params or {}, ctx)
    if ctype == "in-region":
        p = params or {}
        side = _condition_side(p.get("subject"), perspective)
        if side is None:
            return "unknown"
        return evaluate_in_region(
            p, ctx, side, "attacker" if perspective == "attacker" else "target"
        )
    if ctype == "controls":
        return evaluate_controls(
            params or {}, ctx, "attacker" if perspective == "attacker" else "target"
        )
    return "unknown"


def _attachment_from_flags(
    p: dict[str, Any],
    ctx: EngineContext,
    perspective: str,
    source: BuffSource | None,
) -> bool | str:
    """``attachment`` from the attachment flags and roles alone; ``with`` filters are left to the
    members."""
    subject = p.get("subject")
    explicit_side = (
        "attacker" if subject == "attacker" else "target" if subject == "defender" else None
    )
    side = explicit_side or ("attacker" if perspective == "attacker" else "target")
    attached = ctx.get("attackerAttached" if side == "attacker" else "targetAttached")
    role = ctx.get("attackerAttachmentRole" if side == "attacker" else "targetAttachmentRole")
    if (
        explicit_side is None
        and source is not None
        and source.get("kind") == "ability"
        and source.get("abilityKind") in ("attached", "support")
    ):
        source_id = source.get("sourceUnitId")
        roles = ctx.get("attachmentRoles")
        role = roles.get(source_id) if _is_object(roles) and source_id is not None else None
        attached = True if source.get("abilityKind") == "attached" or role is not None else None
    if attached is False:
        return False
    wanted_role = p.get("role")
    if wanted_role == "attached":
        return "unknown" if attached is None else bool(attached)
    if wanted_role == "leading":
        return "unknown" if role is None else role == "leader"
    # A bodyguard is known to be led; other combined-unit leadership needs more facts.
    if wanted_role == "led" and role == "bodyguard":
        return True
    return "unknown"


def _evaluate_compound(
    operator: str,
    operands: list[Any],
    ctx: EngineContext,
    perspective: str,
    source: BuffSource | None,
) -> Any:
    """Kleene three-valued evaluator for compound conditions. ``and``
    short-circuits to False on any false operand; ``or`` to True
    symmetrically; ``not`` flips its single operand. Unknown operands that
    don't get short-circuited propagate as ``"unknown"``."""
    if operator == "not":
        first = operands[0] if operands else None
        if not _is_object(first):
            return "unknown"
        v = _evaluate_condition(first, ctx, perspective, source)
        if v == "unknown":
            return "unknown"
        return not v
    if operator not in ("and", "or"):
        return "unknown"
    saw_unknown = False
    for operand in operands:
        if not _is_object(operand):
            saw_unknown = True
            continue
        v = _evaluate_condition(operand, ctx, perspective, source)
        if v == "unknown":
            saw_unknown = True
            continue
        if operator == "and" and v is False:
            return False
        if operator == "or" and v is True:
            return True
    if saw_unknown:
        return "unknown"
    return operator == "and"  # all true for AND, all false for OR


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


def _js_str(v: Any) -> str:
    """JS ``String(x)`` for the values that flow into reason strings."""
    if v is None:
        return "undefined"
    if v is True:
        return "true"
    if v is False:
        return "false"
    if isinstance(v, float) and v.is_integer():
        return str(int(v))
    return str(v)


def _js_number(v: Any) -> float:
    """JS ``Number()`` semantics for the inputs that occur here.

    Note ``null`` → 0 in JS, but a missing key → NaN; dict.get can't tell
    them apart, so absent-or-null both map to NaN (the data never carries an
    explicit null in these positions)."""
    if isinstance(v, bool):
        return 1.0 if v else 0.0
    if isinstance(v, (int, float)):
        return float(v)
    if isinstance(v, str):
        try:
            return float(v.strip()) if v.strip() else 0.0
        except ValueError:
            return math.nan
    return math.nan


def _intify(n: float) -> Any:
    """Collapse integral floats back to int so JSON round-trips match TS
    (JS has one number type; 5.0 serializes as 5)."""
    if isinstance(n, float) and n.is_integer():
        return int(n)
    return n


def _signed_value(modifier: dict[str, Any]) -> Any:
    """Read a signed numeric value out of a modifier ``{operation, value}``
    pair. "add"/"improve" keep the sign; "subtract"/"worsen" negate; anything
    else returns None (surfaced as unsupported)."""
    value = _js_number(modifier.get("value"))
    if not math.isfinite(value):
        return None
    operation = modifier.get("operation")
    if operation in ("add", "improve"):
        return _intify(value)
    if operation in ("subtract", "worsen"):
        return _intify(-value)
    # set / halve / multiply: not a single signed delta — left unsupported.
    return None


def _ap_delta(modifier: dict[str, Any]) -> Any:
    """Read the AP delta out of a stat-modifier. AP is stored negative (more
    negative = more piercing), so "improve" makes it more negative and
    "worsen" less; the legacy add/subtract forms pass the signed value
    through."""
    value = _js_number(modifier.get("value"))
    if not math.isfinite(value):
        return None
    operation = modifier.get("operation")
    if operation == "improve":
        return _intify(-abs(value))
    if operation == "worsen":
        return _intify(abs(value))
    if operation == "add":
        return _intify(value)
    if operation == "subtract":
        return _intify(-value)
    return None


_FIDELITY_BINDING_REASON = (
    "selection/history/model/attack predicates are not resolved by the buff engine"
)

_ALTERNATIVES_REASON = (
    "unit-filter alternatives (any_of_filters): the unit's keywords are unavailable "
    "or an alternative names more than keywords"
)


def _keyword_list(value: Any) -> bool:
    return isinstance(value, list) and all(isinstance(k, str) and k for k in value)


def _alternatives_match(node: dict[str, Any], opts: dict[str, Any]) -> bool | str:
    """Whether a unit-filter target with ``any_of_filters`` reaches the unit crunched.

    True when any alternative matches, False when none can, "unknown" when the keywords are
    missing or an alternative whose keywords hold also names something else (a state). A
    friendly filter is read against the crunched side's own keywords; an enemy one only from the
    target's perspective. Nodes without alternatives are left to the target classification.
    """
    target = node.get("target")
    if not _is_object(target) or not isinstance(target.get("any_of_filters"), list):
        return True
    if target.get("owner") == "friendly":
        key = "attackerKeywords" if opts["perspective"] == "attacker" else "targetKeywords"
    elif target.get("owner") == "enemy" and opts["perspective"] == "target":
        key = "targetKeywords"
    else:
        return True
    keywords = opts["context"].get(key)
    if not _keyword_list(keywords):
        return "unknown"
    have = {keyword.lower() for keyword in keywords}
    saw_unknown = False
    for alternative in target["any_of_filters"]:
        matched = _alternative_matches(alternative, have)
        if matched is True:
            return True
        if matched == "unknown":
            saw_unknown = True
    return "unknown" if saw_unknown else False


def _alternative_matches(alternative: Any, have: set[str]) -> bool | str:
    """One alternative: False when its keyword fields fail, whatever else it names; True when they
    hold and it names nothing else; "unknown" when they hold but it also names something else (a
    state), or a keyword field is malformed."""
    if not _is_object(alternative):
        return "unknown"
    other = False
    for key, value in alternative.items():
        if key in ("all_of", "any_of", "none_of"):
            if not _keyword_list(value):
                return "unknown"
        else:
            other = True
    any_of = alternative.get("any_of")
    holds = (
        all(k.lower() in have for k in alternative.get("all_of", []))
        and (any_of is None or any(k.lower() in have for k in any_of))
        and not any(k.lower() in have for k in alternative.get("none_of", []))
    )
    if not holds:
        return False
    return "unknown" if other else True


def _trigger_has_unresolved_source(trigger: Any) -> bool:
    if not _is_object(trigger):
        return False
    filt = trigger.get("filter")
    by = filt.get("by") if _is_object(filt) else None
    return by is not None or trigger.get("source_ability") is not None


def _has_unresolved_fidelity_binding(node: dict[str, Any]) -> bool:
    # A list of entries never binds a beneficiary or reference (bound-unit-attacks-reference).
    applies_raw = node.get("applies")
    applies: dict[str, Any] = applies_raw if isinstance(applies_raw, dict) else {}
    modifier = node.get("modifier") or {}
    consumer = modifier.get("consumer") or {}
    node_type = node.get("type")
    # TS `hasUnresolvedFidelityBinding`: any selector names a binding the buff engine cannot hold.
    selection_binding = node_type in ("select-units", "for-each-unit") and _is_object(
        node.get("selector")
    )
    # A designation's own selection (range, visibility, eligibility) is what its
    # lever's player vouches for, so only the `applies` bindings are unresolved.
    designation_binding = node_type == "designate-target" and (
        applies.get("attacker_keywords") is not None
        or applies.get("attacker_unit_keywords") is not None
        or applies.get("beneficiary") is not None
        or applies.get("reference") is not None
    )
    trigger_value = node.get("trigger")
    triggers = trigger_value if isinstance(trigger_value, list) else [trigger_value]
    source_binding = node_type == "ability-part" and any(
        _trigger_has_unresolved_source(trigger) for trigger in triggers
    )
    return (
        selection_binding
        or designation_binding
        or source_binding
        or (node_type == "named-region-state" and consumer.get("attack_condition") is not None)
    )


def _attacker_verdict(filt: Any, ctx: Any) -> Any:
    """Whether the crunched attacker is the one a designation's attacker entry names.

    The entry is a unit filter, a unit-ref, or a list of unit-refs any one of which may attack.
    """
    if not isinstance(filt, list):
        return _matches_unit_filter(filt, ctx, "attacker", "friendly")
    verdicts = [_matches_unit_filter(ref, ctx, "attacker", "friendly") for ref in filt]
    if any(verdict is True for verdict in verdicts):
        return True
    return False if all(verdict is False for verdict in verdicts) else "unknown"
