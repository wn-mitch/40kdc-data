import type { Dataset } from "./data/dataset.js";
import { crunch, type Buff, type BuffSource, type EngineContext, type RecipientSnapshot, type WeaponKeywordRef } from "./cruncher/index.js";
import { effectToBuffs, type ActivatableBuff, type EffectTranslation } from "./cruncher/from-dsl.js";
import { conditionFactKey } from "./cruncher/condition-facts.js";

/** The keys of every need a translation reports, in order. */
export function needKeys(result: EffectTranslation): string[] {
  return result.unsupported.flatMap((item) => (item.needs ?? []).map((need) => need.key));
}
import type { Trigger, UnitSelector } from "./generated.js";

export const RECIPIENT_CASE_PREFIX = "canonical/recipient-snapshot/";
export const HALF_WEAPON_RANGE_CASE_PREFIX = "canonical/half-weapon-range/";
export const NEGATED_CONJUNCTION_CASE_PREFIX = "canonical/negated-conjunction/";
export const TARGET_DEBUFF_CASE_PREFIX = "canonical/target-debuff/";
export const SCENARIO_CASE_PREFIX = "canonical/scenario/";
export const TRIGGER_SUBJECT_CASE_PREFIX = "canonical/trigger-subject/";
export const STRATAGEM_MODEL_CASE_PREFIX = "canonical/stratagem-model/";
export const STRATAGEM_TARGET_CASE_PREFIX = "canonical/stratagem-target/";
export const NAMED_REGION_BENEFICIARY_CASE_PREFIX = "canonical/named-region-beneficiary/";
export const DESIGNATION_CASE_PREFIX = "canonical/designation/";
export const MOVE_TYPE_CASE_PREFIX = "canonical/move-type/";
export const REMOVED_KEYWORD_CASE_PREFIX = "canonical/removed-keyword/";

export interface DslInput {
  caseId: string;
  abilityId: string;
  effect: unknown;
  source: Extract<BuffSource, { kind: "ability" }>;
  context: EngineContext;
  perspective: "attacker" | "target";
}

/** Fabricated, source-attested history; deliberately no current attachment-role evidence. */
export function canonicalRecipientCases() {
  const source = { kind: "ability", abilityId: "snapshot-example", abilityKind: "attached", sourceUnitId: "source" } as const;
  const trigger: Trigger = { event: "battle-started", condition: { type: "attachment", parameters: { subject: "this-model", role: "leading" } } };
  const selector: UnitSelector = { filter: { level: "model", member_of: "this-unit", attachment_role: "bodyguard" } };
  const pool = { type: "for-each-unit", selector, effect: { type: "sequence", steps: [
    { type: "stat-modifier", target: "recipient", modifier: { stat: "S", operation: "add", value: 1, weapons: { type: "melee" } } },
    { type: "stat-modifier", target: "recipient", modifier: { stat: "T", operation: "add", value: 1 } },
  ] } };
  // from-dsl consumes an effect, not an ability record. A real local part trigger carries
  // the same activation without pre-resolving the historical recipient in the generator.
  const effect = { type: "ability-part", trigger, duration: "battle", effect: pool };
  const snapshot: RecipientSnapshot = { source, sourceUnitId: "source", trigger, selector, selectionPath: "/effect", perspective: "attacker", recipientUnitId: "recipient", selected: true };
  const context: EngineContext = { phase: "fight", attackerUnitId: "recipient", attackerKeywords: ["INFANTRY", "CHARACTER"], attackerAttached: false };
  const cases: DslInput[] = [];
  const add = (id: string, snapshots: RecipientSnapshot[], overrides: Partial<DslInput> = {}) => {
    cases.push({ caseId: `${RECIPIENT_CASE_PREFIX}${id}`, abilityId: source.abilityId, source, effect,
      context: { ...context, recipientSnapshots: snapshots }, perspective: "attacker", ...overrides });
  };
  add("attested-strength-after-detachment", [snapshot]);
  add("attested-toughness-after-detachment", [], {
    perspective: "target",
    context: { phase: "fight", targetUnitId: "recipient", targetKeywords: ["INFANTRY", "CHARACTER"], targetAttached: false, recipientSnapshots: [{ ...snapshot, perspective: "target" }] },
  });
  add("missing", []);
  // A loop that only marks units grants nothing, so it needs no snapshot and leaves the rest of the part scored.
  const marking = { type: "for-each-unit", selector: { filter: { owner: "friendly" } }, effect: { type: "designate", target: "recipient", modifier: { tag: "example-mark" } } };
  add("mark-only-loop-needs-none", [], { effect: { ...effect, effect: { type: "sequence", steps: [marking,
    { type: "stat-modifier", target: "this-unit", modifier: { stat: "S", operation: "add", value: 1, weapons: { type: "melee" } } }] } } });
  add("wrong-source-unit", [{ ...snapshot, sourceUnitId: "outsider" }]);
  add("wrong-source-identity", [{ ...snapshot, source: { ...source, sourceUnitId: "outsider" } }]);
  add("conflicting", [snapshot, { ...snapshot, selected: false }]);
  add("known-nonrecipient", [{ ...snapshot, selected: false }]);
  add("wrong-recipient", [{ ...snapshot, recipientUnitId: "source" }]);
  add("wrong-perspective", [{ ...snapshot, perspective: "target" }]);
  add("wrong-trigger", [{ ...snapshot, trigger: { event: "turn-started" } }]);
  add("wrong-selection-path", [{ ...snapshot, selectionPath: "" }]);
  add("wrong-selector-role", [{ ...snapshot, selector: { filter: { ...selector.filter, attachment_role: "leader" } } }]);
  add("reordered-object-fields", [{ ...snapshot, selector: { filter: { attachment_role: "bodyguard", member_of: "this-unit", level: "model" } }, trigger: { condition: trigger.condition, event: "battle-started" } }]);
  add("nested-local-trigger-path", [{ ...snapshot, selectionPath: "/steps/0/effect" }], { effect: { type: "sequence", steps: [effect] } });
  add("recipient-relative-ap-ws-bs", [snapshot], { effect: { ...effect, effect: { ...pool, effect: { type: "sequence", steps: ["AP", "WS", "BS"].map((stat) => ({
    type: "stat-modifier", target: "recipient", modifier: { stat, operation: "improve", value: 1 },
  })) } } } });
  // A named menu option is its own lever: only the option whose pool is unresolved is refused.
  const hit = { type: "roll-modifier", target: "this-unit", modifier: { roll: "hit", operation: "add", value: 1 } };
  const menu = (type: string) => ({ type, mode: "consumable", options: [{ id: "keen", name: "Keen", effect: hit }, { id: "rally", name: "Rally", effect }] });
  add("stance-option-missing", [], { effect: menu("stance-select") });
  add("stance-option-attested", [{ ...snapshot, selectionPath: "/options/1/effect/effect" }], { effect: menu("stance-select") });
  add("orders-option-missing", [], { effect: menu("issue-orders") });
  add("choice-composition-refused", [], { effect: { type: "choice", options: [hit, effect] } });
  return cases.map((row) => {
    const result = effectToBuffs(row.effect, row.source, row.context, row.perspective);
    return { ...row, expected: dslProjection(result) };
  });
}

/**
 * Fabricated moments with no `subject`: a unit's own moment (selected to shoot) is the ability's own
 * unit's, so `event-subject` binds to it; a clock moment (start of phase) names no unit and stays unbound.
 */
export function canonicalTriggerSubjectCases() {
  const source = { kind: "ability", abilityId: "trigger-subject-example", abilityKind: "unit" } as const;
  const grant = { type: "weapon-ability-grant", target: "event-subject", modifier: { keywords: [{ keyword_id: "sustained-hits", parameters: { value: 1 } }] } };
  const holderGated = (abilityId: string) => ({ type: "conditional", condition: { type: "matches", parameters: { subject: "event-subject", filter: { has_ability: [abilityId] } } }, effect: grant });
  const cases: DslInput[] = [
    { caseId: `${TRIGGER_SUBJECT_CASE_PREFIX}owned-moment-defaults-to-this-unit`, effect: { type: "ability-part", trigger: { event: "selected", filter: { to: "shoot" } }, effect: grant } },
    { caseId: `${TRIGGER_SUBJECT_CASE_PREFIX}clock-moment-stays-unbound`, effect: { type: "ability-part", trigger: { event: "phase-started", condition: { type: "phase-is", parameters: { phase: "shooting" } } }, effect: grant } },
    // "Each time a unit with this ability is selected to shoot": the holder has the ability it resolves.
    { caseId: `${TRIGGER_SUBJECT_CASE_PREFIX}condition-subject-holds-own-ability`, effect: { type: "ability-part", trigger: { event: "selected", filter: { to: "shoot" } }, effect: holderGated(source.abilityId) } },
    { caseId: `${TRIGGER_SUBJECT_CASE_PREFIX}condition-subject-other-ability-unknown`, effect: { type: "ability-part", trigger: { event: "selected", filter: { to: "shoot" } }, effect: holderGated("another-ability") } },
  ].map((row) => ({ ...row, abilityId: source.abilityId, source, context: { phase: "shooting" }, perspective: "attacker" as const }));
  // "When a friendly PALADIN SQUAD unit is selected to fight": only in the Fight phase, and only for a unit with those keywords.
  const fightSelection = (subject?: Record<string, unknown>) => ({ type: "ability-part", trigger: { event: "selected", filter: { to: "fight" }, ...(subject ? { subject } : {}) }, effect: grant });
  const paladins = { owner: "friendly", all_of: ["PALADIN SQUAD"] };
  const selection: Array<{ id: string; effect: unknown; context: EngineContext }> = [
    { id: "selected-to-fight-outside-fight", effect: fightSelection(), context: { phase: "shooting" } },
    { id: "selected-to-fight-in-fight", effect: fightSelection(), context: { phase: "fight" } },
    { id: "subject-keywords-held", effect: fightSelection(paladins), context: { phase: "fight", attackerKeywords: ["Infantry", "Paladin Squad"] } },
    { id: "subject-keywords-missing", effect: fightSelection(paladins), context: { phase: "fight", attackerKeywords: ["Vehicle", "Titanic"] } },
  ];
  cases.push(...selection.map(({ id, ...row }) => ({ caseId: `${TRIGGER_SUBJECT_CASE_PREFIX}${id}`, ...row, abilityId: source.abilityId, source, perspective: "attacker" as const })));
  return cases.map((row) => {
    const result = effectToBuffs(row.effect, row.source, row.context, row.perspective);
    return { ...row, expected: dslProjection(result) };
  });
}

/**
 * Fabricated Stratagem effects on `this-model`. A Stratagem that targets one model (`selectsModel`)
 * buffs the unit only when the unit is that one model; a multi-model or uncounted unit gets nothing.
 */
export function canonicalStratagemModelCases() {
  const selecting = { kind: "ability", abilityId: "stratagem-model-example", abilityKind: "detachment-stratagem", selectsModel: true } as const;
  const unitWide = { kind: "ability", abilityId: "stratagem-model-example", abilityKind: "detachment-stratagem" } as const;
  const attacks = { type: "stat-modifier", target: "this-model", modifier: { stat: "A", operation: "add", value: 1, weapons: { type: "melee" } } };
  const toughness = { type: "stat-modifier", target: "this-model", modifier: { stat: "T", operation: "add", value: 1 } };
  const rows: Array<Omit<DslInput, "abilityId" | "caseId"> & { id: string }> = [
    { id: "multi-model-unit", source: selecting, effect: attacks, context: { phase: "fight", attackerModelCount: 6 }, perspective: "attacker" },
    { id: "uncounted-unit", source: selecting, effect: attacks, context: { phase: "fight" }, perspective: "attacker" },
    { id: "one-model-unit", source: selecting, effect: attacks, context: { phase: "fight", attackerModelCount: 1 }, perspective: "attacker" },
    { id: "unit-target-stratagem", source: unitWide, effect: attacks, context: { phase: "fight", attackerModelCount: 6 }, perspective: "attacker" },
    { id: "multi-model-defender", source: selecting, effect: toughness, context: { phase: "shooting", targetModelCount: 6 }, perspective: "target" },
  ];
  return rows.map(({ id, ...row }) => {
    const result = effectToBuffs(row.effect, row.source, row.context, row.perspective);
    return { caseId: `${STRATAGEM_MODEL_CASE_PREFIX}${id}`, abilityId: row.source.abilityId, ...row, expected: dslProjection(result) };
  });
}

/**
 * A fabricated two-target Stratagem whose effect names each target: the context says which named
 * friendly targets the crunched unit is, and a name it does not list stays unresolved.
 */
export function canonicalStratagemTargetCases() {
  const source = { kind: "ability", abilityId: "stratagem-target-example", abilityKind: "detachment-stratagem" } as const;
  const fnp = (name: string, threshold: number) => ({ type: "feel-no-pain", target: { stratagem_target: name }, modifier: { threshold } });
  const effect = { type: "sequence", steps: [fnp("first", 5), fnp("second", 4)] };
  const rows: Array<Omit<DslInput, "abilityId" | "caseId"> & { id: string }> = [
    { id: "unit-is-first-only", source, effect, context: { phase: "shooting", stratagemTargets: { first: true, second: false } }, perspective: "target" },
    { id: "unit-is-both", source, effect, context: { phase: "shooting", stratagemTargets: { first: true, second: true } }, perspective: "target" },
    { id: "targets-unknown", source, effect, context: { phase: "shooting" }, perspective: "target" },
    { id: "unlisted-name", source, effect: fnp("third", 5), context: { phase: "shooting", stratagemTargets: { first: true } }, perspective: "target" },
  ];
  return rows.map(({ id, ...row }) => {
    const result = effectToBuffs(row.effect, row.source, row.context, row.perspective);
    return { caseId: `${STRATAGEM_TARGET_CASE_PREFIX}${id}`, abilityId: row.source.abilityId, ...row, expected: dslProjection(result) };
  });
}

/**
 * A fabricated named region whose beneficiary filter is read as a unit filter against the
 * attacker's facts: keyword lists, a model-level filter, and a filter with no facts to read.
 */
export function canonicalNamedRegionBeneficiaryCases() {
  const source = { kind: "ability", abilityId: "named-region-example", abilityKind: "army" } as const;
  const region = { region_id: "example-region", owner_faction: "example-faction" };
  const effect = (filter: Record<string, unknown>) => ({
    type: "named-region-state",
    target: { owner: "friendly" },
    modifier: {
      region_ref: region,
      consumer: {
        state_ref: region,
        beneficiary_filter: { owner: "friendly", ...filter },
        membership: { unit_scope: "whole-unit", relation: "wholly-within" },
        qualified_condition: { type: "matches", parameters: { filter: { all_of: ["EXAMPLE"] } } },
        default_branch: { effect: { type: "re-roll", target: "this-unit", modifier: { roll: "hit", subset: "ones" } } },
        qualified_branch: { effect: { type: "re-roll", target: "this-unit", modifier: { roll: "hit", subset: "all-failures" } } },
      },
    },
  });
  const context = { phase: "shooting" as const, attackerKeywords: ["infantry", "example"] };
  const rows: Array<Omit<DslInput, "abilityId" | "caseId"> & { id: string }> = [
    { id: "any-of-held", source, effect: effect({ any_of: ["VEHICLE", "INFANTRY"] }), context, perspective: "attacker" },
    { id: "none-of-held", source, effect: effect({ none_of: ["VEHICLE", "INFANTRY"] }), context, perspective: "attacker" },
    { id: "none-of-clear", source, effect: effect({ none_of: ["VEHICLE"] }), context, perspective: "attacker" },
    { id: "not-all-of-held", source, effect: effect({ not_all_of: ["INFANTRY", "EXAMPLE"] }), context, perspective: "attacker" },
    { id: "model-level-unknown", source, effect: effect({ level: "model", all_of: ["EXAMPLE"] }), context, perspective: "attacker" },
    { id: "model-level-every-model", source, effect: effect({ level: "model", all_of: ["EXAMPLE"] }), context: { ...context, attackerModelKeywords: ["infantry", "example"] }, perspective: "attacker" },
    { id: "no-keywords", source, effect: effect({ any_of: ["INFANTRY"] }), context: { phase: "shooting" as const }, perspective: "attacker" },
  ];
  return rows.map(({ id, ...row }) => {
    const result = effectToBuffs(row.effect, row.source, row.context, row.perspective);
    return { caseId: `${NAMED_REGION_BENEFICIARY_CASE_PREFIX}${id}`, abilityId: row.source.abilityId, ...row, expected: dslProjection(result) };
  });
}

/**
 * A fabricated designation with one entry on the designated unit and one on attacks against it: the
 * attacks' entry is the lever, the unit's own entry is reported unsupported, whatever the entry order.
 */
export function canonicalDesignationCases() {
  const source = { kind: "ability", abilityId: "designation-example", abilityKind: "unit" } as const;
  const cover = { to: "target", effect: { type: "rule-state", target: "selected-unit", modifier: { direction: "suppressed", rule_kind: "core-rule", rule: "benefit-of-cover" } } };
  const strength = { to: "attackers-of-target", effect: { type: "stat-modifier", target: { owner: "friendly" }, modifier: { stat: "S", operation: "improve", value: 2 } } };
  const designation = (applies: unknown[]) => ({ type: "designate-target", designation: "combined-fire-target", select: { kind: "unit", selector: { filter: { owner: "enemy" }, count: { min: 1, max: 1 } } }, applies, duration: "phase" });
  const rows: Array<Omit<DslInput, "abilityId" | "caseId"> & { id: string }> = [
    { id: "applies-list-unit-first", source, effect: designation([cover, strength]), context: { phase: "shooting" as const }, perspective: "attacker" },
    { id: "applies-list-attacks-first", source, effect: designation([strength, cover]), context: { phase: "shooting" as const }, perspective: "attacker" },
  ];
  return rows.map(({ id, ...row }) => {
    const result = effectToBuffs(row.effect, row.source, row.context, row.perspective);
    return { caseId: `${DESIGNATION_CASE_PREFIX}${id}`, abilityId: row.source.abilityId, ...row, expected: dslProjection(result) };
  });
}

/**
 * Fabricated move types: what follows a move is a lever vouched for by that move (a disembark mode's
 * lever names its mode), a move type with nothing after it offers nothing, and a non-buff after
 * (a charge ban) is reported unsupported rather than applied.
 */
export function canonicalMoveTypeCases() {
  const source = { kind: "ability", abilityId: "move-type-example", abilityKind: "army" } as const;
  const penalty = { type: "ability-part", duration: "until-start-next-turn", effect: { type: "roll-modifier", target: "this-unit", modifier: { roll: "hit", operation: "subtract", value: 1, incoming: true } } };
  const noCharge = { type: "ability-part", duration: "turn", effect: { type: "permission", target: "this-unit", modifier: { activity: "declare-charge", allow: false } } };
  const jet = { type: "move-type", name: "Example Jet Move", move_type: "pulse-jet", distance: "D6+18", after: { type: "sequence", steps: [noCharge, penalty] } };
  const drop = { type: "move-type", name: "Example Drop Move", move_type: "disembark", mode: "assault", setup_distance: { inches: 3 }, after: penalty };
  const bare = { type: "move-type", name: "Example Bare Move", move_type: "disembark", mode: "shock", setup_distance: { inches: 3 } };
  const rows: Array<Omit<DslInput, "abilityId" | "caseId"> & { id: string }> = [
    { id: "after-lever-defending", source, effect: jet, context: { phase: "shooting" as const }, perspective: "target" },
    { id: "after-lever-mode", source, effect: drop, context: { phase: "shooting" as const }, perspective: "target" },
    { id: "nothing-after", source, effect: bare, context: { phase: "shooting" as const }, perspective: "target" },
    { id: "after-lever-attacking", source, effect: jet, context: { phase: "shooting" as const }, perspective: "attacker" },
  ];
  return rows.map(({ id, ...row }) => {
    const result = effectToBuffs(row.effect, row.source, row.context, row.perspective);
    return { caseId: `${MOVE_TYPE_CASE_PREFIX}${id}`, abilityId: row.source.abilityId, ...row, expected: dslProjection(result) };
  });
}

/** A fabricated weapon-ability removal: "this unit's ranged weapons do not have [Blast]". */
function removal(weapons: unknown, removes: unknown[] = [{ keyword_id: "blast" }]) {
  return { type: "weapon-ability-grant", target: "this-unit", modifier: { keywords: [], removes, weapons } };
}

/**
 * Fabricated weapon-ability removals: each valid reference is a `removed-keyword` buff gated like a
 * grant, an invalid reference or a weapon ref the cruncher cannot resolve is reported, and a lever
 * that removes a keyword is labelled "loses <keyword>".
 */
export function canonicalRemovedKeywordCases() {
  const source = { kind: "ability", abilityId: "removed-keyword-example", abilityKind: "unit" } as const;
  const lethal = { type: "weapon-ability-grant", target: "this-unit", modifier: { keywords: [{ keyword_id: "lethal-hits" }] } };
  const rows: Array<{ id: string; effect: unknown }> = [
    { id: "ranged", effect: removal({ type: "ranged" }) },
    { id: "torrent-scoped", effect: removal({ type: "ranged", keyword: { keyword_id: "torrent" } }) },
    { id: "invalid-reference", effect: removal({ type: "ranged" }, [{ keyword_id: "" }, "blast"]) },
    { id: "unresolved-weapon-ref", effect: removal({ ref: "example-weapon" }) },
    { id: "choice-label", effect: { type: "choice", options: [removal({ type: "ranged" }), lethal] } },
  ];
  return rows.map((row) => withGates(dslExpectation({
    caseId: `${REMOVED_KEYWORD_CASE_PREFIX}${row.id}`,
    abilityId: source.abilityId,
    source,
    effect: row.effect,
    context: { phase: "shooting" },
    perspective: "attacker",
  })));
}

/** A lever's stance-option gate, projected only when it has one so ungated goldens keep their shape. */
export function stanceOptionFields(lever: ActivatableBuff): Pick<ActivatableBuff, "requiresOption" | "excludesOption"> {
  return {
    ...(lever.requiresOption ? { requiresOption: lever.requiresOption } : {}),
    ...(lever.excludesOption ? { excludesOption: lever.excludesOption } : {}),
  };
}

/** Fabricated conditional buff cases for the attacker/defender half-weapon relationship. */
export function canonicalHalfWeaponRangeCases() {
  const source = { kind: "ability", abilityId: "fabricated-half-weapon-range", abilityKind: "unit" } as const;
  const baseWithin = { range: "half-weapon", of: "attacker" };
  const buff = { type: "stat-modifier", target: "this-unit", modifier: { stat: "S", operation: "add", value: 1 } };
  const conditional = (within: unknown) => ({
    type: "conditional",
    condition: { type: "matches", parameters: { subject: "defender", filter: { owner: "enemy", level: "unit", within } } },
    effect: buff,
  });
  const inputs: Array<{ id: string; context: EngineContext; effect: unknown }> = [
    { id: "known-true", context: { phase: "shooting", withinHalfRange: true }, effect: conditional(baseWithin) },
    { id: "known-false", context: { phase: "shooting", withinHalfRange: false }, effect: conditional(baseWithin) },
    { id: "missing-unknown", context: { phase: "shooting" }, effect: conditional(baseWithin) },
    { id: "wholly-unknown", context: { phase: "shooting", withinHalfRange: true }, effect: conditional({ ...baseWithin, wholly: true }) },
    { id: "unrelated-unknown", context: { phase: "shooting", withinHalfRange: true }, effect: conditional({ ...baseWithin, of: "defender" }) },
  ];
  return inputs.map((input) => {
    const row: DslInput = {
      caseId: `${HALF_WEAPON_RANGE_CASE_PREFIX}${input.id}`,
      abilityId: source.abilityId,
      source,
      effect: input.effect,
      context: input.context,
      perspective: "attacker",
    };
    const result = effectToBuffs(row.effect, row.source, row.context, row.perspective);
    return { ...row, expected: dslProjection(result) };
  });
}

/**
 * A negated conjunction mixing unit and attack-scoped operands (Blight Bombardment's "ranged, and not
 * (ranged and Blast)"): its unit operands are decided first, leaving the attack-scoped operand's
 * negation as the per-weapon gate, the negation holding outright, or the condition unresolved.
 */
export function canonicalNegatedConjunctionCases() {
  const source = { kind: "ability", abilityId: "fabricated-negated-conjunction", abilityKind: "unit" } as const;
  const ranged = { type: "attack-is", parameters: { attack_type: "ranged" } };
  const blast = { type: "attack-is", parameters: { weapons: { keyword: { keyword_id: "blast" } } } };
  const lateRounds = { type: "battle-round", parameters: { min: 3 } };
  const rerollOnes = (condition: unknown) => ({
    type: "conditional",
    condition,
    effect: { type: "re-roll", target: "this-unit", modifier: { roll: "hit", subset: "ones" } },
  });
  const notBoth = (left: unknown) => ({ operator: "not", operands: [{ operator: "and", operands: [left, blast] }] });
  const blightShape = { operator: "and", operands: [ranged, notBoth(ranged)] };
  const inputs: Array<{ id: string; context: EngineContext; effect: unknown }> = [
    { id: "unit-operand-true-gates-per-weapon", context: { phase: "shooting" }, effect: rerollOnes(blightShape) },
    { id: "enclosing-operand-fails", context: { phase: "fight" }, effect: rerollOnes(blightShape) },
    { id: "unit-operand-false-holds-outright", context: { phase: "fight" }, effect: rerollOnes(notBoth(ranged)) },
    { id: "unit-operand-undecided", context: { phase: "shooting" }, effect: rerollOnes(notBoth(lateRounds)) },
  ];
  return inputs.map((input) => {
    const row: DslInput = {
      caseId: `${NEGATED_CONJUNCTION_CASE_PREFIX}${input.id}`,
      abilityId: source.abilityId,
      source,
      effect: input.effect,
      context: input.context,
      perspective: "attacker",
    };
    const result = effectToBuffs(row.effect, row.source, row.context, row.perspective);
    return { ...row, expected: dslProjection(result) };
  });
}

/**
 * The attacker's rule changing the attack target's Toughness or Save (Nurgle's Gift on Afflicted
 * enemies): a target-side contribution from the attacker perspective, gated by the enemy filter.
 */
export function canonicalTargetDebuffCases() {
  const source = { kind: "ability", abilityId: "fabricated-target-debuff", abilityKind: "army" } as const;
  const afflicted = { owner: "enemy", designated: "afflicted" };
  const toughness = { type: "stat-modifier", target: afflicted, modifier: { stat: "T", operation: "subtract", value: 1 } };
  const save = { type: "stat-modifier", target: afflicted, modifier: { stat: "Sv", operation: "worsen", value: 1 } };
  const onDefender = { type: "stat-modifier", target: "defender", modifier: { stat: "T", operation: "subtract", value: 1 } };
  const inputs: Array<{ id: string; context: EngineContext; effect: unknown }> = [
    { id: "toughness-on-designated-target", context: { phase: "fight", targetDesignations: ["afflicted"] }, effect: toughness },
    { id: "save-on-designated-target", context: { phase: "fight", targetDesignations: ["afflicted"] }, effect: save },
    { id: "target-not-designated", context: { phase: "fight", targetDesignations: [] }, effect: toughness },
    { id: "designation-undecided", context: { phase: "fight" }, effect: save },
    { id: "toughness-on-defender", context: { phase: "shooting" }, effect: onDefender },
  ];
  return inputs.map((input) => {
    const row: DslInput = {
      caseId: `${TARGET_DEBUFF_CASE_PREFIX}${input.id}`,
      abilityId: source.abilityId,
      source,
      effect: input.effect,
      context: input.context,
      perspective: "attacker",
    };
    const result = effectToBuffs(row.effect, row.source, row.context, row.perspective);
    return { ...row, expected: dslProjection(result) };
  });
}

/**
 * A translation's from-dsl expectation as every port projects it: contributions, reasons, each
 * reason's scope, need keys and levers.
 */
export function dslProjection(result: EffectTranslation) {
  return {
    applied: result.applied.map((applied) => applied.contribution),
    unsupportedReasons: result.unsupported.map((item) => item.reason),
    unsupportedScopes: result.unsupported.map((item) => item.scope ?? "unresolved"),
    needKeys: needKeys(result),
    activatable: result.activatable.map((lever) => ({
      id: lever.id, label: lever.label, group: lever.group ?? null,
      requires: lever.requires ?? null, capRaise: lever.capRaise ?? null,
      ...stanceOptionFields(lever),
      // Projected only on a secondary-effect lever, so other goldens keep their shape.
      ...(lever.secondary ? { secondary: true } : {}),
      // Each buff's gate (null when ungated), projected only on a lever with a gated buff.
      ...(lever.buffs.some((applied) => applied.applicableWhen) ? { gates: lever.buffs.map((applied) => applied.applicableWhen ?? null) } : {}),
      buffs: lever.buffs.map((applied) => applied.contribution),
    })),
  };
}

/** The from-dsl row's expectation: contributions, reasons and levers, as every port projects them. */
export function dslExpectation(row: DslInput) {
  const result = effectToBuffs(row.effect, row.source, row.context, row.perspective);
  return { ...row, expected: dslProjection(result) };
}

/**
 * Fabricated conditional buffs gated on declared scenario state: active rules, regions, objective
 * control, combined-unit members, nearby units, and conjunctions that mix unit and attack predicates.
 */
export function canonicalScenarioCases() {
  const source = { kind: "ability", abilityId: "fabricated-scenario", abilityKind: "unit" } as const;
  const attached = { kind: "ability", abilityId: "fabricated-scenario", abilityKind: "attached", sourceUnitId: "leader" } as const;
  const rollMortals = (filter: Record<string, unknown>, target: string, modifier: Record<string, unknown>) => ({
    type: "ability-part", trigger: { event: "after-roll", filter }, effect: { type: "mortal-wounds", target, modifier },
  });
  const gated = (condition: unknown) => ({
    type: "conditional", condition,
    effect: { type: "roll-modifier", target: "this-unit", modifier: { roll: "hit", operation: "add", value: 1 } },
  });
  const defensive = (condition: unknown) => ({
    type: "conditional", condition,
    effect: { type: "roll-modifier", target: "attacker", modifier: { roll: "hit", operation: "subtract", value: 1 } },
  });
  const doctrine = { type: "rule-active", parameters: { rule: { ability_id: "example-doctrines", option_id: "assault" } } };
  const ruleId = { type: "rule-active", parameters: { rule: "example-rule" } };
  const notDoctrine = { operator: "not", operands: [doctrine] };
  const fabricatedId = "fabricated-scenario";
  const readyHolders = { type: "designate", target: { owner: "friendly", has_ability: [fabricatedId] }, modifier: { tag: "readied" } };
  const readied = { type: "matches", parameters: { subject: "this-unit", filter: { designated: "readied" } } };
  const nearSelf = (of: string, wholly = false) => ({
    type: "roll-modifier",
    target: { owner: "friendly", all_of: ["EXAMPLE SQUAD"], within: { range: { inches: 6 }, of, ...(wholly ? { wholly: true } : {}) } },
    modifier: { roll: "hit", operation: "add", value: 1 },
  });
  // No subject: the schema's default, this unit.
  const riledUp = { type: "matches", parameters: { filter: { designated: "riled-up" } } };
  const atOrBelowHalf = { type: "strength", parameters: { subject: "this-unit", below: "half", at_or_below: true } };
  const shooting = { type: "phase-is", parameters: { phase: "shooting" } };
  const hitPlus = { type: "roll-modifier", target: "this-unit", modifier: { roll: "hit", operation: "add", value: 1 } };
  const woundPlus = { type: "roll-modifier", target: "this-unit", modifier: { roll: "wound", operation: "add", value: 1 } };
  const apImprove = { type: "stat-modifier", target: "this-unit", modifier: { stat: "AP", operation: "improve", value: 1 } };
  const region = { type: "in-region", parameters: { subject: "this-unit", region: { rule_region: { owner_faction: "example", region_id: "example-region" } } } };
  const whollyTerrain = { type: "in-region", parameters: { subject: "this-unit", models: "every", region: { terrain_area: {} } } };
  const yourTerritory = { type: "in-region", parameters: { region: { territory: "your-territory" } } };
  const half = { type: "controls", parameters: { by: "friendly", proportion: { comparison: "gte", fraction: 0.5 } } };
  const more = { type: "controls", parameters: { compare: { owner: "enemy", comparison: "gt" } } };
  const leadingWith = { type: "attachment", parameters: { role: "leading", subject: "this-model", with: { all_of: ["EXAMPLE SQUAD"] } } };
  const ledBy = { type: "attachment", parameters: { role: "led", with: { all_of: ["CHARACTER"] } } };
  const near = { type: "matches", parameters: { filter: { within: { of: { all_of: ["BATTLELINE"], owner: "friendly" }, range: { inches: 6 } } } } };
  const ranged = { type: "attack-is", parameters: { weapons: { type: "ranged" } } };
  const sAboveT = { type: "attack-compare", parameters: { left: { of: "attacker", stat: "S" }, comparison: "gt", right: { of: "defender", stat: "T" } } };
  const attacksAbove = { type: "attack-compare", parameters: { left: { of: "attacker", stat: "A" }, comparison: "gt", right: { value: 3 } } };
  const woundGated = (condition: unknown) => ({
    type: "conditional", condition,
    effect: { type: "roll-modifier", target: "this-unit", modifier: { roll: "wound", operation: "add", value: 1 } },
  });
  // Slayer of Tyrants: melee attacks against a unit with a higher Toughness than this unit's.
  const tougherTarget = { operator: "and", operands: [
    { type: "attack-is", parameters: { attack_type: "melee" } },
    { type: "attack-compare", parameters: { left: { of: "defender", stat: "T" }, comparison: "gt", right: { of: "attacker", stat: "T" } } },
  ] };
  // A defender's rule naming the attacker's Toughness: the translation cannot know it.
  const enemyWeaker = { type: "attack-compare", parameters: { left: { of: "attacker", stat: "T" }, comparison: "lt", right: { of: "defender", stat: "T" } } };
  const eachLoop = (filter: Record<string, unknown>, also?: Record<string, unknown>) => {
    const bs = { type: "stat-modifier", target: "recipient", modifier: { stat: "BS", operation: "improve", value: 1 } };
    return { type: "for-each-unit", selector: { filter }, effect: also ? { type: "sequence", steps: [bs, also] } : bs };
  };
  const members = (bodyguard: string[]) => [
    { unitId: "leader", role: "leader" as const, keywords: ["CHARACTER"] },
    { unitId: "squad", role: "bodyguard" as const, keywords: bodyguard },
  ];
  // A Support unit leads its bodyguard as a Leader does (core rule 19.01).
  const supported = (bodyguard: string[]) => [
    { unitId: "leader", role: "support" as const, keywords: ["CHARACTER"] },
    { unitId: "squad", role: "bodyguard" as const, keywords: bodyguard },
  ];
  // "In your Command phase, while leading, select one protocol": the phase and turn time the
  // choice; leading still gates it; the option lasts into the Fight phase.
  const protocols = (gate: unknown[]) => ({
    type: "conditional",
    condition: { operator: "and", operands: [{ operator: "and", operands: [{ type: "phase-is", parameters: { phase: "command" } }, { type: "player-turn-is", parameters: { turn: "your-turn" } }] }, ...gate] },
    effect: { type: "stance-select", mode: "re-selectable", options: [{ id: "example-protocol", name: "Example Protocol", effect: hitPlus }], min_choices: 1, max_choices: 1 },
  });
  // "+1 to Hit for the EXAMPLE SQUAD models in this unit."
  const squadModels = { type: "roll-modifier", target: { level: "model", member_of: "this-unit", all_of: ["EXAMPLE SQUAD"] }, modifier: { roll: "hit", operation: "add", value: 1 } };
  const neighbour = { keywords: ["BATTLELINE", "INFANTRY"], owner: "friendly" as const, distanceInches: 5 };
  const guided = { type: "guided", parameters: {} };
  const defenderWounds = { type: "wounds", parameters: { subject: "defender", remaining_max: 3 } };
  const championCount = { type: "model-count", parameters: { subject: "this-unit", keyword: "EXAMPLE CHAMPION", min: 1 } };
  const noChampion = { type: "model-count", parameters: { subject: "this-unit", keyword: "EXAMPLE CHAMPION", max: 0 } };
  const marksApplied = { type: "designated", parameters: { tag: "example-mark", by: "this-unit", count: { min: 2 } } };
  const markedObjective = { type: "designated", parameters: { subject: { objective: { role: "central" } }, tag: "example-mark" } };
  const holdsOutlying = { type: "controls", parameters: { objective: { role: "non-home" }, count: { min: 2 } } };
  const markedTerrain = { type: "in-region", parameters: { subject: "this-unit", region: { terrain_area: { designated: "example-ruin" } } } };
  const advanced = { type: "happened", parameters: { event: "move-ended", filter: { move_types: ["advance", "fall-back"] }, window: "turn" } };
  const defenderCharged = { type: "happened", parameters: { subject: "defender", event: "move-ended", filter: { move_types: ["charge"] }, window: "turn" } };
  const testFailed = { type: "roll-result", parameters: { roll: "leadership", result: "failure" } };
  const criticalWound = { type: "roll-result", parameters: { roll: "wound", result: "critical" } };
  const modelLed = (filter: Record<string, unknown>) => ({ type: "attachment", parameters: { role: "leading", subject: "this-model", with: { level: "model", ...filter } } });
  const phaseEvent = (parameters: Record<string, unknown>) => ({ type: "happened", parameters: { window: "phase", ...parameters } });
  const selectedToFight = phaseEvent({ event: "selected", filter: { to: "fight" } });
  const killedModel = (by: string) => phaseEvent({ event: "model-destroyed", object: { owner: "enemy", level: "model" }, filter: { by } });
  const killedUnits = phaseEvent({ event: "destroyed", object: { owner: "enemy" }, filter: { by: "this-unit" }, count: { min: 2 } });
  const lostThisModel = phaseEvent({ event: "model-destroyed", object: "this-model", count: { min: 1 } });
  const lostModel = phaseEvent({ event: "model-destroyed", object: "model-in-this-unit" });
  const pactPassed = phaseEvent({ event: "after-roll", filter: { roll: "dark-pact", result: "success" } });
  const hitByRanged = phaseEvent({ event: "after-roll", object: "defender", filter: { roll: "hit", result: "success", attack_type: "ranged" } });
  const hitDefender = phaseEvent({ event: "after-roll", object: "defender", filter: { roll: "hit", result: "success" } });
  // Leaves no context field decides: an engagement with this unit, a disembark this turn, and a
  // filter whose keys are out of order and whose keyword carries a typographic apostrophe.
  const engagedWith = { type: "matches", parameters: { subject: "event-subject", filter: { engaged_with: "this-unit" } } };
  const disembarked = { type: "happened", parameters: { event: "disembarked", window: "turn" } };
  const apostropheKeyword = { type: "matches", parameters: { subject: "selected-unit", filter: { none_of: ["EXAMPLE’S HOST"], all_of: ["VEHICLE"] } } };
  const outlying = (controller: "attacker" | "target" | undefined) => controller === undefined ? { role: "non-home" as const } : { role: "non-home" as const, controller };
  const inputs: Array<{ id: string; effect: unknown; context: Partial<EngineContext>; source?: DslInput["source"]; perspective?: DslInput["perspective"] }> = [
    { id: "rule-active-option", effect: gated(doctrine), context: { activeRules: [{ ability_id: "example-doctrines", option_id: "assault" }] } },
    { id: "rule-active-other-option", effect: gated(doctrine), context: { activeRules: [{ ability_id: "example-doctrines", option_id: "tactical" }] } },
    { id: "rule-active-id-by-option", effect: gated(ruleId), context: { activeRules: [{ ability_id: "example-rule", definition_id: "one" }] } },
    { id: "rule-active-undeclared", effect: gated(ruleId), context: {} },
    { id: "rule-active-option-lever", effect: gated(doctrine), context: {} },
    { id: "rule-active-option-with-condition", effect: gated({ operator: "and", operands: [doctrine, shooting] }), context: {} },
    { id: "rule-active-option-with-failed-condition", effect: gated({ operator: "and", operands: [doctrine, { type: "phase-is", parameters: { phase: "fight" } }] }), context: {} },
    { id: "rule-active-option-shared-lever", effect: { type: "sequence", steps: [gated(doctrine), woundGated(doctrine)] }, context: {} },
    // A Stratagem's secondary effect: the option the choice marks is the only secondary lever.
    { id: "choice-secondary-option", effect: { type: "choice", secondary_option: 1, options: [gated(sAboveT), hitPlus] }, context: {} },
    { id: "choice-secondary-option-out-of-range", effect: { type: "choice", secondary_option: 2, options: [hitPlus, woundPlus] }, context: {} },
    { id: "rule-active-option-in-choice", effect: { type: "choice", options: [hitPlus, { type: "sequence", steps: [gated(doctrine), { type: "conditional", condition: doctrine, effect: apImprove }] }] }, context: {} },
    { id: "rule-active-option-mixed-choice", effect: { type: "choice", options: [{ type: "sequence", steps: [woundPlus, gated(doctrine)] }] }, context: {} },
    { id: "rule-active-option-negated", effect: gated(notDoctrine), context: {} },
    { id: "self-designation-gate", effect: { type: "sequence", steps: [readyHolders, gated(readied)] }, context: {} },
    // A designation another of the player's rules applies (Waaagh! riles a unit up) is the player's toggle too.
    { id: "own-designation-other-rule", effect: { type: "sequence", steps: [readyHolders, gated({ ...readied, parameters: { ...readied.parameters, filter: { designated: "marked" } } })] }, context: {} },
    { id: "self-designation-declared", effect: { type: "sequence", steps: [readyHolders, gated(readied)] }, context: { attackerDesignations: [] } },
    // "A friendly unit within 6" of this model": the holder's own unit is within range of itself, so
    // only the keywords gate it. Another unit providing the rule leaves the range undecided unless
    // the context declares it in range; "wholly within" stays undecided.
    { id: "own-range-unit", effect: nearSelf("this-model"), context: { attackerKeywords: ["example squad"] } },
    { id: "own-range-attached", effect: nearSelf("this-unit"), context: { attackerKeywords: ["example squad"] }, source: attached },
    { id: "own-range-keyword-miss", effect: nearSelf("this-model"), context: { attackerKeywords: ["other"] } },
    { id: "own-range-support", effect: nearSelf("this-model"), context: { attackerKeywords: ["example squad"] }, source: { ...attached, abilityKind: "support" as const } },
    { id: "own-range-wholly", effect: nearSelf("this-model", true), context: { attackerKeywords: ["example squad"] } },
    // A provider declared in range (providersInRange) meets its own range; "wholly within" still does not.
    { id: "provider-in-range", effect: nearSelf("this-model"), context: { attackerKeywords: ["example squad"], providersInRange: true }, source: { ...attached, abilityKind: "support" as const } },
    { id: "provider-in-range-keyword-miss", effect: nearSelf("this-model"), context: { attackerKeywords: ["other"], providersInRange: true }, source: { ...attached, abilityKind: "support" as const } },
    { id: "provider-in-range-wholly", effect: nearSelf("this-model", true), context: { attackerKeywords: ["example squad"], providersInRange: true }, source: { ...attached, abilityKind: "support" as const } },
    { id: "own-designation-default-subject", effect: gated(riledUp), context: {} },
    { id: "own-designation-declared-other", effect: gated(riledUp), context: { attackerDesignations: ["spotted"] } },
    { id: "own-designation-target-lever", effect: defensive(riledUp), context: { attackerDesignations: [] }, perspective: "target" },
    { id: "own-designation-target-declared", effect: defensive(riledUp), context: { targetDesignations: ["riled-up"] }, perspective: "target" },
    { id: "own-designation-other-subject", effect: gated({ type: "matches", parameters: { subject: "defender", filter: { designated: "riled-up" } } }), context: {} },
    { id: "rule-active-option-both-sides", effect: { type: "sequence", steps: [gated({ operator: "and", operands: [notDoctrine, shooting] }), woundGated(doctrine)] }, context: {} },
    { id: "in-region-rule-region", effect: gated(region), context: { attackerRegions: [{ ruleRegion: "example-region" }] } },
    { id: "in-region-elsewhere", effect: gated(region), context: { attackerRegions: [{ ruleRegion: "other-region" }] } },
    { id: "in-region-not-wholly", effect: gated(whollyTerrain), context: { attackerRegions: [{ terrainArea: true }] } },
    { id: "in-region-wholly", effect: gated(whollyTerrain), context: { attackerRegions: [{ terrainArea: true, wholly: true }] } },
    { id: "in-region-defender-territory", effect: defensive(yourTerritory), context: { targetRegions: [{ territory: "target" }] }, perspective: "target" },
    { id: "controls-half", effect: gated(half), context: { objectivesControlled: { attacker: 3, target: 1, total: 6 } } },
    { id: "controls-below-half", effect: gated(half), context: { objectivesControlled: { attacker: 2, target: 1, total: 6 } } },
    { id: "controls-tied", effect: gated(more), context: { objectivesControlled: { attacker: 2, target: 2, total: 5 } } },
    { id: "controls-defender-side", effect: defensive(half), context: { objectivesControlled: { attacker: 3, target: 1, total: 6 } }, perspective: "target" },
    { id: "attachment-leading-with", effect: gated(leadingWith), context: { attackerMembers: members(["EXAMPLE SQUAD"]) }, source: attached },
    { id: "attachment-leading-other", effect: gated(leadingWith), context: { attackerMembers: members(["OTHER SQUAD"]) }, source: attached },
    { id: "attachment-with-flags-only", effect: gated(leadingWith), context: { attackerAttached: true, attachmentRoles: { leader: "leader" } }, source: attached },
    { id: "attachment-led-by", effect: gated(ledBy), context: { attackerUnitId: "squad", attackerMembers: members([]) } },
    { id: "attachment-support-leading-with", effect: gated(leadingWith), context: { attackerMembers: supported(["EXAMPLE SQUAD"]) }, source: attached },
    { id: "attachment-led-by-support", effect: gated(ledBy), context: { attackerUnitId: "squad", attackerMembers: supported([]) } },
    { id: "stance-selection-window", effect: protocols([]), context: { phase: "fight" } },
    { id: "stance-selection-window-leading", effect: protocols([leadingWith]), context: { phase: "fight", attackerMembers: supported(["EXAMPLE SQUAD"]) }, source: attached },
    { id: "stance-selection-window-not-leading", effect: protocols([leadingWith]), context: { phase: "fight", attackerMembers: supported(["OTHER SQUAD"]) }, source: attached },
    { id: "member-of-every-model", effect: squadModels, context: { attackerKeywords: ["EXAMPLE SQUAD", "CHARACTER"], attackerModelKeywords: ["EXAMPLE SQUAD"] } },
    { id: "member-of-no-model", effect: squadModels, context: { attackerKeywords: ["CHARACTER"], attackerModelKeywords: ["CHARACTER"] } },
    // The leader attacks: the combined unit has EXAMPLE SQUAD, but the leader's models can't carry it.
    { id: "member-of-combined-keywords-unbounded", effect: squadModels, context: { attackerKeywords: ["EXAMPLE SQUAD", "CHARACTER"], attackerModelKeywords: ["CHARACTER"] } },
    { id: "member-of-member-keywords", effect: squadModels, context: { attackerKeywords: ["EXAMPLE SQUAD", "CHARACTER"], attackerModelKeywords: ["CHARACTER"], attackerMemberKeywords: ["CHARACTER"] } },
    { id: "neighbour-in-range", effect: gated(near), context: { attackerNeighbours: [neighbour] } },
    { id: "neighbour-out-of-range", effect: gated(near), context: { attackerNeighbours: [{ ...neighbour, distanceInches: 7 }] } },
    { id: "neighbour-undeclared", effect: gated(near), context: {} },
    { id: "split-unit-and-weapon", effect: gated({ operator: "and", operands: [{ type: "phase-is", parameters: { phase: "shooting" } }, ranged] }), context: {} },
    { id: "split-unit-false", effect: gated({ operator: "and", operands: [{ type: "phase-is", parameters: { phase: "fight" } }, ranged] }), context: {} },
    // A step of a phase: false outside the phase, unknown inside it (the engine knows no step).
    { id: "phase-step-other-phase", effect: gated({ type: "phase-is", parameters: { phase: "command", step: "battle-shock" } }), context: { phase: "shooting" } },
    { id: "phase-step-same-phase", effect: gated({ type: "phase-is", parameters: { phase: "command", step: "battle-shock" } }), context: { phase: "command" } },
    { id: "split-nested-compare", effect: gated({ operator: "and", operands: [{ operator: "and", operands: [ruleId, sAboveT] }] }), context: { activeRules: ["example-rule"] } },
    { id: "split-unknown-rest", effect: gated({ operator: "and", operands: [ruleId, sAboveT] }), context: {} },
    { id: "attack-compare-unsupported-stat", effect: gated(attacksAbove), context: {} },
    { id: "own-toughness-bound", effect: woundGated(tougherTarget), context: { phase: "fight", attackerToughness: 7 } },
    { id: "own-toughness-unbound", effect: woundGated(tougherTarget), context: { phase: "fight" } },
    { id: "own-toughness-defender-unbound", effect: defensive(enemyWeaker), context: { attackerToughness: 7 }, perspective: "target" },
    { id: "guided-true", effect: gated(guided), context: { attackerGuided: true } },
    { id: "guided-false", effect: gated(guided), context: { attackerGuided: false } },
    { id: "guided-undeclared", effect: gated(guided), context: {} },
    // "attacker" names the attacking unit, the one attackerGuided describes.
    { id: "guided-attacker-subject", effect: gated({ type: "guided", parameters: { subject: "attacker" } }), context: { attackerGuided: true } },
    // "Each model from your army": every model of a friendly unit, so the whole unit.
    { id: "every-friendly-model-target", effect: { type: "stat-modifier", target: { owner: "friendly", level: "model" }, modifier: { stat: "BS", operation: "improve", value: 1 } }, context: {} },
    // A loop binds its recipient to the selector's filter, then reads that filter like any unit-filter target.
    { id: "each-bodyguard-model-recipient", effect: eachLoop({ level: "model", member_of: "this-unit", attachment_role: "bodyguard" }), context: { attackerMembers: members(["EXAMPLE SQUAD"]) }, source: attached },
    { id: "each-friendly-recipient", effect: eachLoop({ owner: "friendly" }), context: {} },
    // A body that also targets another unit, or a selector with eligibility, is not bound as one pool.
    { id: "each-recipient-and-other-target", effect: eachLoop({ owner: "friendly" }, { type: "stat-modifier", target: "this-unit", modifier: { stat: "T", operation: "improve", value: 1 } }), context: {} },
    { id: "each-recipient-eligibility", effect: { ...eachLoop({ owner: "friendly" }), selector: { filter: { owner: "friendly" }, eligibility: { type: "happened", parameters: { subject: "this-unit", event: "charge" } } } }, context: {} },
    { id: "wounds-defender-remaining", effect: gated(defenderWounds), context: { targetWounds: { remaining: 2, starting: 6 } } },
    { id: "wounds-defender-unhurt", effect: gated(defenderWounds), context: { targetWounds: { remaining: 6, starting: 6 } } },
    { id: "model-count-keyword-declared", effect: gated(championCount), context: { attackerKeywordModels: { "example champion": 1 } } },
    { id: "model-count-keyword-declared-none", effect: gated(championCount), context: { attackerKeywordModels: { "EXAMPLE CHAMPION": 0 } } },
    { id: "model-count-keyword-every-model", effect: gated(noChampion), context: { attackerModelKeywords: ["EXAMPLE CHAMPION"], attackerModelCount: 3 } },
    { id: "model-count-keyword-unit-only", effect: gated(championCount), context: { attackerKeywords: ["INFANTRY"], attackerModelCount: 3 } },
    { id: "designated-applied-count", effect: gated(marksApplied), context: { attackerDesignationsApplied: { "example-mark": 2 } } },
    { id: "designated-applied-below", effect: gated(marksApplied), context: { attackerDesignationsApplied: { "example-mark": 1, "other-mark": 3 } } },
    { id: "designated-applied-undeclared", effect: gated(marksApplied), context: {} },
    { id: "designated-applied-defender", effect: defensive(marksApplied), context: { attackerDesignationsApplied: { "example-mark": 2 }, targetDesignationsApplied: {} }, perspective: "target" },
    { id: "designated-objective", effect: gated(markedObjective), context: { objectives: [{ role: "central", designations: ["EXAMPLE-MARK"] }, { role: "home" }] } },
    { id: "designated-objective-unmarked", effect: gated(markedObjective), context: { objectives: [{ role: "central", designations: [] }] } },
    { id: "designated-objective-unknown", effect: gated(markedObjective), context: { objectives: [{ role: "central" }] } },
    { id: "controls-objective-filter", effect: gated(holdsOutlying), context: { objectives: [outlying("attacker"), outlying("attacker"), { role: "home", controller: "attacker" }] } },
    { id: "controls-objective-filter-short", effect: gated(holdsOutlying), context: { objectives: [outlying("attacker"), outlying("target"), { role: "home", controller: "attacker" }] } },
    { id: "controls-objective-filter-uncontrolled-unknown", effect: gated(holdsOutlying), context: { objectives: [outlying("attacker"), outlying(undefined)] } },
    { id: "controls-objective-filter-defender", effect: defensive(holdsOutlying), context: { objectives: [outlying("target"), outlying("target"), outlying("attacker")] }, perspective: "target" },
    { id: "controls-from-objectives", effect: gated(half), context: { objectives: [outlying("attacker"), outlying("target")] } },
    { id: "in-region-designated-terrain", effect: gated(markedTerrain), context: { attackerRegions: [{ terrainArea: true, designations: ["example-ruin"] }] } },
    { id: "in-region-designated-other", effect: gated(markedTerrain), context: { attackerRegions: [{ terrainArea: true, designations: ["other-ruin"] }, { ruleRegion: "example-region" }] } },
    { id: "in-region-designated-unknown", effect: gated(markedTerrain), context: { attackerRegions: [{ terrainArea: true }] } },
    { id: "happened-own-move", effect: gated(advanced), context: { attackerMoves: ["fall-back"] } },
    { id: "happened-own-other-move", effect: gated(advanced), context: { attackerMoves: ["normal"] } },
    { id: "happened-own-move-undeclared", effect: gated(advanced), context: {} },
    { id: "happened-defender-charged", effect: gated(defenderCharged), context: { targetMoves: ["charge"], attackerMoves: [] } },
    { id: "happened-defender-not-charged", effect: gated(defenderCharged), context: { targetMoves: ["normal"], attackerCharged: true } },
    { id: "roll-result-declared", effect: gated(testFailed), context: { testResults: { leadership: "failure" } } },
    { id: "roll-result-other", effect: gated(testFailed), context: { testResults: { leadership: "success", "battle-shock": "failure" } } },
    { id: "roll-result-undeclared", effect: gated(testFailed), context: {} },
    { id: "attachment-with-model-keyword", effect: gated(modelLed({ all_of: ["EXAMPLE SQUAD"] })), context: { attackerMembers: members(["EXAMPLE SQUAD"]) }, source: attached },
    { id: "attachment-with-model-name-unknown", effect: gated(modelLed({ all_of: ["EXAMPLE SERGEANT"] })), context: { attackerMembers: members(["EXAMPLE SQUAD"]) }, source: attached },
    { id: "attachment-with-model-excluded", effect: gated(modelLed({ none_of: ["EXAMPLE SQUAD"] })), context: { attackerMembers: members(["EXAMPLE SQUAD"]) }, source: attached },
    { id: "attachment-with-model-level-unit", effect: gated({ type: "attachment", parameters: { role: "leading", subject: "this-model", with: { level: "unit", all_of: ["OTHER SQUAD"] } } }), context: { attackerMembers: members(["EXAMPLE SQUAD"]) }, source: attached },
    { id: "happened-selected-to-fight", effect: gated(selectedToFight), context: { phase: "fight", attackerSelected: ["fight"] } },
    { id: "happened-selected-other", effect: gated(selectedToFight), context: { phase: "fight", attackerSelected: ["shoot"] } },
    { id: "happened-selected-undeclared", effect: gated(selectedToFight), context: { phase: "fight" } },
    { id: "happened-selected-event-subject", effect: gated(phaseEvent({ subject: "event-subject", event: "selected", filter: { to: "fight" } })), context: { phase: "fight", attackerSelected: ["fight"] } },
    { id: "happened-selected-defender", effect: defensive(selectedToFight), context: { phase: "fight", attackerSelected: [], targetSelected: ["fight"] }, perspective: "target" },
    { id: "happened-killed-model", effect: gated(killedModel("this-unit")), context: { attackerKills: { models: 2, units: 0 } } },
    { id: "happened-killed-none", effect: gated(killedModel("this-unit")), context: { attackerKills: { models: 0, units: 0 } } },
    { id: "happened-killed-by-model-unknown", effect: gated(killedModel("this-model")), context: { attackerKills: { models: 3, units: 1 } } },
    { id: "happened-killed-by-model-none", effect: gated(killedModel("this-model")), context: { attackerKills: { models: 0, units: 0 } } },
    { id: "happened-killed-units-short", effect: gated(killedUnits), context: { attackerKills: { models: 9, units: 1 } } },
    { id: "happened-killed-units", effect: gated(killedUnits), context: { attackerKills: { models: 9, units: 2 } } },
    { id: "happened-killed-undeclared", effect: gated(killedUnits), context: {} },
    { id: "happened-lost-this-model-none", effect: gated(lostThisModel), context: { attackerLosses: 0 } },
    { id: "happened-lost-this-model-unknown", effect: gated(lostThisModel), context: { attackerLosses: 2 } },
    { id: "happened-lost-model", effect: gated(lostModel), context: { attackerLosses: 2 } },
    { id: "happened-rolled-critical-success", effect: gated(pactPassed), context: { attackerRolls: [{ roll: "dark-pact", result: "critical" }] } },
    { id: "happened-rolled-failure", effect: gated(pactPassed), context: { attackerRolls: [{ roll: "dark-pact", result: "failure" }, { roll: "hit", result: "success" }] } },
    { id: "happened-rolled-undeclared", effect: gated(pactPassed), context: {} },
    { id: "happened-rolled-against", effect: gated(hitDefender), context: { targetRolledAgainst: [{ roll: "hit", result: "success" }], attackerRolledAgainst: [] } },
    { id: "happened-rolled-against-narrowed", effect: gated(hitByRanged), context: { targetRolledAgainst: [{ roll: "hit", result: "success" }] } },
    { id: "happened-rolled-against-none", effect: gated(hitByRanged), context: { targetRolledAgainst: [] } },
    { id: "roll-result-critical-wound-gate", effect: gated(criticalWound), context: { testResults: { leadership: "failure" } } },
    { id: "roll-result-critical-hit-unknown", effect: gated({ type: "roll-result", parameters: { roll: "hit", result: "critical" } }), context: {} },
    { id: "roll-result-critical-wound-defender-unknown", effect: defensive(criticalWound), context: {}, perspective: "target" },
    // At or below half strength: a unit known only to be below starting may be exactly at half.
    { id: "strength-at-or-below-half-below-half", effect: gated(atOrBelowHalf), context: { attackerStrength: "below-half" } },
    { id: "strength-at-or-below-half-full", effect: gated(atOrBelowHalf), context: { attackerStrength: "full" } },
    { id: "strength-at-or-below-half-below-starting", effect: gated(atOrBelowHalf), context: { attackerStrength: "below-starting" } },
    // Declared answers for leaves the rest of the context leaves undecided.
    { id: "condition-fact-undeclared", effect: gated(engagedWith), context: {} },
    { id: "condition-fact-true", effect: gated(engagedWith), context: { conditionFacts: { [conditionFactKey(engagedWith, "attacker")]: true } } },
    { id: "condition-fact-false", effect: gated(engagedWith), context: { conditionFacts: { [conditionFactKey(engagedWith, "attacker")]: false } } },
    { id: "condition-fact-other-perspective", effect: gated(engagedWith), context: { conditionFacts: { [conditionFactKey(engagedWith, "target")]: true } } },
    { id: "condition-fact-under-not", effect: gated({ operator: "not", operands: [engagedWith] }), context: { conditionFacts: { [conditionFactKey(engagedWith, "attacker")]: true } } },
    { id: "condition-fact-one-of-two", effect: gated({ operator: "and", operands: [engagedWith, disembarked] }), context: { conditionFacts: { [conditionFactKey(engagedWith, "attacker")]: true } } },
    { id: "condition-fact-decided-and", effect: gated({ operator: "and", operands: [{ type: "phase-is", parameters: { phase: "fight" } }, engagedWith] }), context: {} },
    { id: "condition-fact-context-wins", effect: gated(guided), context: { attackerGuided: false, conditionFacts: { [conditionFactKey(guided, "attacker")]: true } } },
    { id: "condition-fact-key-text", effect: gated(apostropheKeyword), context: { conditionFacts: { [conditionFactKey(apostropheKeyword, "attacker")]: true } } },
    { id: "condition-fact-defender", effect: defensive(engagedWith), context: { conditionFacts: { [conditionFactKey(engagedWith, "target")]: true } }, perspective: "target" },
    // Mortal wounds an attack's own hit or wound roll inflicts on the target.
    { id: "mortal-wounds-per-wound", effect: rollMortals({ roll: "wound", result: "success" }, "defender", { count: "D3" }), context: { phase: "fight" } },
    { id: "mortal-wounds-per-critical-hit", effect: rollMortals({ roll: "hit", result: "critical" }, "defender", { count: 1 }), context: { phase: "fight" } },
    { id: "mortal-wounds-roll-outcome-unstated", effect: rollMortals({ roll: "wound" }, "defender", { count: 1 }), context: { phase: "fight" } },
    { id: "mortal-wounds-failed-roll", effect: rollMortals({ roll: "save", result: "failure" }, "defender", { count: 1 }), context: { phase: "fight" } },
    { id: "mortal-wounds-roll-on-self", effect: rollMortals({ roll: "hit", result: "success" }, "this-unit", { count: 1 }), context: { phase: "fight" } },
    { id: "mortal-wounds-roll-per-success", effect: rollMortals({ roll: "wound", result: "success" }, "defender", { count: 1, per: "success", roll: { dice: 1, threshold: 4 } }), context: { phase: "fight" } },
    { id: "mortal-wounds-roll-defender-perspective", effect: rollMortals({ roll: "wound", result: "success" }, "defender", { count: 1 }), context: { phase: "fight" }, perspective: "target" },
    // The trigger's attack type gates the roll's mortal wounds; a narrowing the attack cannot carry is reported.
    { id: "mortal-wounds-melee-trigger-shooting", effect: rollMortals({ roll: "wound", result: "success", attack_type: "melee" }, "defender", { count: 1 }), context: { phase: "shooting" } },
    { id: "mortal-wounds-melee-trigger-fight", effect: rollMortals({ roll: "wound", result: "success", attack_type: "melee" }, "defender", { count: 1 }), context: { phase: "fight" } },
    { id: "mortal-wounds-trigger-unmodelled-filter", effect: rollMortals({ roll: "wound", result: "success", phase: "fight" }, "defender", { count: 1 }), context: { phase: "fight" } },
    { id: "mortal-wounds-in-choice", effect: { type: "choice", options: [rollMortals({ roll: "hit", result: "critical" }, "defender", { count: 1 }), rollMortals({ roll: "wound", result: "success" }, "defender", { count: 1 })] }, context: { phase: "fight" } },
    { id: "mortal-wounds-outside-attack", effect: { type: "ability-part", trigger: { event: "move-ended", filter: { move_types: ["charge"] } }, effect: { type: "mortal-wounds", target: "defender", modifier: { count: "D3" } } }, context: { phase: "fight" } },
  ];
  return inputs.map((input) => withGates(dslExpectation({
    caseId: `${SCENARIO_CASE_PREFIX}${input.id}`,
    abilityId: source.abilityId,
    source: input.source ?? source,
    effect: input.effect,
    context: { phase: input.context.phase ?? "shooting", ...input.context },
    perspective: input.perspective ?? "attacker",
  })));
}

/** Pin each applied buff's gate as well: these rows exist to fix how a condition becomes a gate. */
export function withGates<T extends DslInput & { expected: Record<string, unknown> }>(row: T): T {
  const result = effectToBuffs(row.effect, row.source, row.context, row.perspective);
  return { ...row, expected: { ...row.expected, applicableWhen: result.applied.map((buff) => buff.applicableWhen ?? null) } };
}

/**
 * Pin the attack-comparison gate in the damage path: the attack's modified Strength against the
 * target's Toughness, read after the Strength and Toughness the other buffs give.
 */
export function canonicalAttackCompareCases(ds: Dataset) {
  const source = { kind: "ability", abilityId: "fabricated-attack-compare", abilityKind: "unit" } as const;
  const woundBonus = (comparison: string, right: Record<string, unknown>) => ({
    type: "conditional",
    condition: { type: "attack-compare", parameters: { left: { of: "attacker", stat: "S" }, comparison, right } },
    effect: { type: "roll-modifier", target: "this-unit", modifier: { roll: "wound", operation: "add", value: 1 } },
  });
  const above = woundBonus("gt", { of: "defender", stat: "T" });
  const gatedStrength = {
    type: "conditional",
    condition: { type: "attack-compare", parameters: { left: { of: "attacker", stat: "S" }, comparison: "gte", right: { of: "defender", stat: "T" } } },
    effect: { type: "stat-modifier", target: "this-unit", modifier: { stat: "S", operation: "add", value: 1 } },
  };
  const strength = { type: "stat-modifier", target: "this-unit", modifier: { stat: "S", operation: "add", value: 1 } };
  const inputs: { id: string; effects: unknown[] }[] = [
    { id: "s-equals-t-no-bonus", effects: [above] },
    { id: "s-lifted-above-t", effects: [strength, above] },
    { id: "s-below-value", effects: [woundBonus("lt", { value: 5 })] },
    { id: "gated-strength-feeds-no-comparison", effects: [gatedStrength, above] },
  ];
  const weapon = ds.weapons.getAny("bolt-rifle");
  const unit = ds.units.getAny("intercessor-squad");
  if (!weapon || !unit) throw new Error("canonical attack-compare corpus requires bolt-rifle and intercessor-squad");
  return inputs.map((row) => {
    const context: EngineContext = { phase: "shooting", withinHalfRange: true, attackerStationary: false };
    const buffs = row.effects.flatMap((effect) => {
      const translated = effectToBuffs(effect, source, context);
      if (translated.unsupported.length || translated.activatable.length) throw new Error(`canonical attack-compare ${row.id}: expected extracted buffs`);
      return translated.applied;
    });
    const result = crunch({ attacker: { weapon: weapon.raw, profileIndex: 0 }, target: { unit: unit.raw, profileIndex: 0 }, modelsFiring: 5, context, buffs }, ds);
    return { filename: `canonical-attack-compare-${row.id}.json`, value: {
      name: `Canonical attack comparison: ${row.id}`,
      attacker: { weaponId: weapon.id, profileIndex: 0 }, target: { unitId: unit.id, profileIndex: 0 },
      modelsFiring: 5, context, buffs,
      expected: { stages: Object.fromEntries(result.stages.map((stage) => [stage.name, Math.round(stage.expected * 1e4) / 1e4])) },
    } };
  });
}

/**
 * Pin buffs that apply only on a critical wound in the damage path: those wounds take their save at
 * their own AP and deal their own Damage, including as Devastating Wounds' mortal wounds.
 */
export function canonicalCriticalWoundCases(ds: Dataset) {
  const source = { kind: "ability", abilityId: "fabricated-critical-wound", abilityKind: "unit" } as const;
  const onCritical = (effect: unknown) => ({ type: "conditional", condition: { type: "roll-result", parameters: { roll: "wound", result: "critical" } }, effect });
  const apImprove = onCritical({ type: "stat-modifier", target: "this-unit", modifier: { stat: "AP", operation: "improve", value: 2 } });
  const damageAdd = onCritical({ type: "stat-modifier", target: "this-unit", modifier: { stat: "D", operation: "add", value: 1 } });
  const devastating = { type: "weapon-ability-grant", target: "this-unit", modifier: { keywords: [{ keyword_id: "devastating-wounds" }] } };
  const sustained = { type: "weapon-ability-grant", target: "this-unit", modifier: { keywords: [{ keyword_id: "sustained-hits", parameters: { value: 1 } }] } };
  const defender: Buff = { source: { kind: "ability", abilityId: "fabricated-defender", abilityKind: "unit" }, contribution: { type: "reroll-one", roll: "save" } };
  const damageRerollOne: Buff = { source: { kind: "ability", abilityId: "fabricated-damage-reroll", abilityKind: "unit" }, contribution: { type: "reroll-one", roll: "damage" } };
  const woundMortals = (count: number) => ({ type: "ability-part", trigger: { event: "after-roll", filter: { roll: "wound", result: "success" } }, effect: { type: "mortal-wounds", target: "defender", modifier: { count } } });
  const inputs: { id: string; effects: unknown[]; extra?: Buff[]; weaponId?: string; unitId?: string }[] = [
    { id: "ap", effects: [apImprove] },
    { id: "damage", effects: [damageAdd] },
    { id: "ap-and-damage", effects: [apImprove, damageAdd] },
    { id: "devastating-damage", effects: [devastating, damageAdd] },
    // A critical hit's extra hit wounds after it: normal and critical Damage land in hit order,
    // which decides kills against models whose Wounds neither Damage divides.
    { id: "sustained-damage", effects: [sustained, damageAdd], unitId: "aggressor-squad" },
    { id: "ap-with-save-reroll-one", effects: [apImprove], extra: [defender] },
    // D1 and D2 on a critical wound: two fixed Damage rolls leave one re-roll nothing to gain.
    { id: "damage-with-damage-reroll-one", effects: [damageAdd], extra: [damageRerollOne] },
    // D6 and D6+1: each roll gains against its own kind's mean.
    { id: "variable-damage-with-damage-reroll-one", effects: [damageAdd], extra: [damageRerollOne], weaponId: "multi-melta" },
    // Mortal wounds on a critical wound only, beside ones on every wound.
    { id: "mortal-wounds", effects: [onCritical(woundMortals(2)), woundMortals(1)] },
  ];
  return inputs.map((row) => {
    const weapon = ds.weapons.getAny(row.weaponId ?? "bolt-rifle");
    const unit = ds.units.getAny(row.unitId ?? "intercessor-squad");
    if (!weapon || !unit) throw new Error(`canonical critical-wound ${row.id}: weapon or target is missing`);
    const context: EngineContext = { phase: "shooting", withinHalfRange: true, attackerStationary: false };
    const buffs = [...row.effects.flatMap((effect) => {
      const translated = effectToBuffs(effect, source, context);
      if (translated.unsupported.length || translated.activatable.length) throw new Error(`canonical critical-wound ${row.id}: expected extracted buffs`);
      return translated.applied;
    }), ...(row.extra ?? [])];
    const result = crunch({ attacker: { weapon: weapon.raw, profileIndex: 0 }, target: { unit: unit.raw, profileIndex: 0 }, modelsFiring: 5, context, buffs }, ds);
    return { filename: `canonical-critical-wound-${row.id}.json`, value: {
      name: `Canonical critical wound: ${row.id}`,
      attacker: { weaponId: weapon.id, profileIndex: 0 }, target: { unitId: unit.id, profileIndex: 0 },
      modelsFiring: 5, context, buffs,
      expected: { stages: Object.fromEntries(result.stages.map((stage) => [stage.name, Math.round(stage.expected * 1e4) / 1e4])) },
    } };
  });
}

/**
 * Pin which failed dice each re-roll subset takes: "ones-and-twos" re-rolls a failed 1 or 2 and never
 * a passing 2, and the widest of two stacked subsets wins.
 */
export function canonicalRerollSubsetCases(ds: Dataset) {
  const source = { kind: "ability", abilityId: "fabricated-reroll-subset", abilityKind: "unit" } as const;
  const reroll = (roll: string, subset: string) => ({ type: "re-roll", target: "this-unit", modifier: { roll, subset } });
  const inputs: { id: string; effects: unknown[]; weaponId: string }[] = [
    // Bolt rifle hits on 3+: a 1 and a 2 both fail, so the wider subset gains twice the narrower one.
    { id: "hit-ones", effects: [reroll("hit", "ones")], weaponId: "bolt-rifle" },
    { id: "hit-ones-and-twos", effects: [reroll("hit", "ones-and-twos")], weaponId: "bolt-rifle" },
    { id: "hit-stacked-ones-under-ones-and-twos", effects: [reroll("hit", "ones"), reroll("hit", "ones-and-twos")], weaponId: "bolt-rifle" },
    // Multi-melta's D6 Damage: a total of 1 or 2 is below a fresh roll's mean, so both are re-rolled.
    { id: "damage-ones-and-twos", effects: [reroll("damage", "ones-and-twos")], weaponId: "multi-melta" },
  ];
  return inputs.map((row) => {
    const weapon = ds.weapons.getAny(row.weaponId);
    const unit = ds.units.getAny("intercessor-squad");
    if (!weapon || !unit) throw new Error(`canonical reroll subset ${row.id}: weapon or target is missing`);
    const context: EngineContext = { phase: "shooting", withinHalfRange: false, attackerStationary: false };
    const buffs = row.effects.flatMap((effect) => {
      const translated = effectToBuffs(effect, source, context);
      if (translated.unsupported.length || translated.activatable.length) throw new Error(`canonical reroll subset ${row.id}: expected extracted buffs`);
      return translated.applied;
    });
    const result = crunch({ attacker: { weapon: weapon.raw, profileIndex: 0 }, target: { unit: unit.raw, profileIndex: 0 }, modelsFiring: 5, context, buffs }, ds);
    return { filename: `canonical-reroll-subset-${row.id}.json`, value: {
      name: `Canonical reroll subset: ${row.id}`,
      attacker: { weaponId: weapon.id, profileIndex: 0 }, target: { unitId: unit.id, profileIndex: 0 },
      modelsFiring: 5, context, buffs,
      expected: { stages: Object.fromEntries(result.stages.map((stage) => [stage.name, Math.round(stage.expected * 1e4) / 1e4])) },
    } };
  });
}

/**
 * Pin a removed keyword in the damage path: a lobba's Blast 3 against ten cultists adds 6 attacks,
 * which a removal over ranged weapons takes away and one scoped to Torrent weapons leaves in place.
 */
export function canonicalRemovedKeywordCruncherCases(ds: Dataset) {
  const source = { kind: "ability", abilityId: "fabricated-removed-keyword", abilityKind: "unit" } as const;
  const inputs: { id: string; effect: unknown }[] = [
    { id: "blast-ranged", effect: removal({ type: "ranged" }) },
    { id: "blast-torrent-scoped", effect: removal({ type: "ranged", keyword: { keyword_id: "torrent" } }) },
  ];
  const weapon = ds.weapons.getAny("lobba");
  const unit = ds.units.getAny("cultist-mob");
  if (!weapon || !unit) throw new Error("canonical removed-keyword corpus requires lobba and cultist-mob");
  return inputs.map((row) => {
    const context: EngineContext = { phase: "shooting" };
    const translated = effectToBuffs(row.effect, source, context);
    if (translated.unsupported.length || translated.activatable.length) throw new Error(`canonical removed-keyword ${row.id}: expected unconditional extracted buffs`);
    const target = { unit: unit.raw, profileIndex: 0, modelCount: 10 };
    const result = crunch({ attacker: { weapon: weapon.raw, profileIndex: 0 }, target, modelsFiring: 1, context, buffs: translated.applied }, ds);
    return { filename: `canonical-removed-keyword-${row.id}.json`, value: {
      name: `Canonical removed keyword: ${row.id}`,
      attacker: { weaponId: weapon.id, profileIndex: 0 }, target: { unitId: unit.id, profileIndex: 0, modelCount: 10 },
      modelsFiring: 1, context, buffs: translated.applied,
      expected: { stages: Object.fromEntries(result.stages.map((stage) => [stage.name, Math.round(stage.expected * 1e4) / 1e4])) },
    } };
  });
}

/** Pin gates in the actual damage path: from-dsl's contribution projection omits applicability. */
export function canonicalWeaponScopeCases(ds: Dataset) {
  const source = { kind: "ability", abilityId: "fabricated-weapon-scope", abilityKind: "unit" } as const;
  const vehicle: WeaponKeywordRef = { keyword_id: "anti", parameters: { target_keyword: "VEHICLE", threshold: 4 } };
  const infantry: WeaponKeywordRef = { keyword_id: "anti", parameters: { target_keyword: "INFANTRY", threshold: 3 } };
  const effect = { type: "stat-modifier", target: "this-unit", modifier: { stat: "S", operation: "add", value: 2, weapons: { keyword: vehicle } } };
  const nested = { type: "conditional", condition: { type: "attack-is", parameters: { weapons: { keyword: vehicle } } },
    effect: { ...effect, modifier: { ...effect.modifier, weapons: { keyword: infantry } } } };
  const inputs: { id: string; effect: unknown; keywords: WeaponKeywordRef[] }[] = [
    { id: "exact-anti-match", effect, keywords: [vehicle] },
    { id: "same-id-wrong-target", effect, keywords: [{ ...vehicle, parameters: { target_keyword: "INFANTRY", threshold: 4 } }] },
    { id: "same-id-wrong-rating", effect, keywords: [{ ...vehicle, parameters: { target_keyword: "VEHICLE", threshold: 3 } }] },
    { id: "same-id-unknown-parameters", effect, keywords: [{ keyword_id: "anti" }] },
    { id: "nested-both-match", effect: nested, keywords: [vehicle, infantry] },
    { id: "nested-outer-only", effect: nested, keywords: [vehicle] },
    { id: "nested-inner-only", effect: nested, keywords: [infantry] },
    { id: "nested-crossed-parameters", effect: nested, keywords: [
      { keyword_id: "anti", parameters: { target_keyword: "VEHICLE", threshold: 3 } },
      { keyword_id: "anti", parameters: { target_keyword: "INFANTRY", threshold: 4 } },
    ] },
  ];
  const weapon = ds.weapons.getAny("bolt-rifle");
  const unit = ds.units.getAny("intercessor-squad");
  if (!weapon || !unit) throw new Error("canonical weapon-scope corpus requires bolt-rifle and intercessor-squad");
  return inputs.map((row) => {
    const context: EngineContext = { phase: "shooting", withinHalfRange: true, attackerStationary: false, weaponKeywordRefs: row.keywords };
    const translated = effectToBuffs(row.effect, source, context);
    if (translated.unsupported.length || translated.activatable.length) throw new Error(`canonical weapon-scope ${row.id}: expected unconditional extracted buffs`);
    const result = crunch({ attacker: { weapon: weapon.raw, profileIndex: 0 }, target: { unit: unit.raw, profileIndex: 0 }, modelsFiring: 5, context, buffs: translated.applied }, ds);
    return { filename: `canonical-weapon-scope-${row.id}.json`, value: {
      name: `Canonical weapon scope: ${row.id}`,
      attacker: { weaponId: weapon.id, profileIndex: 0 }, target: { unitId: unit.id, profileIndex: 0 },
      modelsFiring: 5, context, buffs: translated.applied,
      expected: { stages: Object.fromEntries(result.stages.map((stage) => [stage.name, Math.round(stage.expected * 1e4) / 1e4])) },
    } };
  });
}
