import type { Compiled, CompileOptions } from "./compile.js";
import { narrowUnitIds } from "./compile-unit-names.js";
import { forEachTail } from "./compile-for-each-tail.js";
import { battleStartSnapshot } from "./compile-recipient-snapshot.js";
import { armyCoreChecks } from "./compile-army.js";
import { foldConditionalTestModifiers } from "./compile-preceding-roll.js";
import { CompileError, type CompileLeaf } from "./compile-fragments.js";
import { foldUnitFilters } from "./compile-unit-filters.js";
import { allOf, condition } from "./compile-conditions.js";
import { durationPart, placeInWindow } from "./compile-durations.js";
import { laterPartWindow, nestInSelection, withPartWindow } from "./compile-later-part.js";
import { passOffer, wrapNamedChain } from "./compile-named-selections.js";
import { refuseUnwrappedThatMany, wrapThatMany } from "./compile-that-many.js";
import { isRollMarker, resolveRolls } from "./compile-dice.js";
import { foldBandSelection } from "./compile-band-selection.js";
import { boundAttackDesignation, designation, directEntry, MOMENT_UNIT, selectUnit, wrapAura, wrapForEachUnit, wrapLeaderTarget, wrapRulesBundle } from "./compile-wrappers.js";
import { filterObjectMoment, wrapModelAura } from "./compile-model-level.js";
import { auraPart, namesUnboundRecipient } from "./compile-aura-parts.js";
import { isForbiddenSetUp } from "./compile-set-up-placement.js";
import { momentsAfterOwnUse, momentsEndingEarlierPart, momentsUnderUse, momentsWhileMarked } from "./compile-nested-moment.js";
import { gatedMoment } from "./compile-usability-gate.js";
import { isTargetRef, resolveEntry } from "./compile-target-refs.js";
import { optionalTargetGroup, severalTargets } from "./compile-target-groups.js";
import { type ConditionOfPlan } from "./compile-connective-plan.js";
import { lowerConditionOf } from "./compile-connective-lower.js";
import { wrapOptionalSpends } from "./compile-optional-cost.js";
import { isAttackMoment } from "./compile-attack-window.js";
import { AURA_RECIPIENT } from "./compile-antecedent.js";
import type { PartFrame } from "./compile-part-classify.js";
import type { planEffects } from "./compile-part-plan.js";
import { loopUnderBand, stepsBeforeLoop, wrapBandLoop } from "./compile-band-loop.js";
import { loopTail } from "./compile-loop-tail.js";
import { firstPartContradicted } from "./compile-round-sections.js";
import { firstPartLoop, loopInSelection, selectionPerPass, type PartBindings } from "./compile-part-bindings.js";

type Node = Record<string, unknown>;

const gated = (gate: Node[], body: Node): Node => {
  const node = allOf(gate);
  return node ? { type: "conditional", condition: node, effect: body } : body;
};

/**
 * A condition on the attacker of the attack a designation changes ("that disembarked from this
 * TRANSPORT this turn" + "makes an attack"): it is checked per attack, not once when the
 * designation starts, because the attacker is not the unit that made the selection.
 */
const isAttackerGate = (node: Node): boolean => node.type === "happened" && (node.parameters as { subject?: unknown } | undefined)?.subject === "attacker";

/** Leaves only a stratagem has: its phase window and its TARGET. */
const STRATAGEM_FAMILIES = new Set(["use-window", "stratagem-target", "triggering-target", "target-binding"]);

/**
 * Effects that keep changing the game until something ends them, so a duration bounds them. One-off
 * results (mortal wounds, a move, a test, a set-up, regained wounds, CP) and effects that end by
 * their own rule (a designation, a sticky objective, a state change, an activated option) are not.
 */
const LASTING_EFFECTS = new Set([
  "ability-grant", "ability-modifier", "act-on-death", "borrow-weapons", "cost-modifier", "counts-as", "damage-reduction",
  "destruction-rule", "feel-no-pain", "ignore-modifiers", "invulnerable-save", "keyword-grant",
  "move-modifier", "named-region-state", "order-share", "orders-modifier", "permission", "re-roll", "roll-modifier", "roll-result", "rule-state", "stat-modifier",
  "targeting", "test-exemption", "transport-capacity", "weapon-ability-grant", "weapon-ability-range", "weapon-grant",
]);

/** Restrictions that hold for the rest of the turn: "made an advance or fall-back move this turn". */
const TURN_RESTRICTIONS = new Set(["advanced", "fell-back", "disembarked-this-turn"]);
/** The same restrictions named by the move a permission comes after (`after`). */
const TURN_RESTRICTING_MOVES = new Set(["advance", "fall-back"]);

/** Whether an effect tree lifts a restriction that lasts the turn ("that fall-back move does not prevent …"). */
function waivesTurnRestriction(node: unknown): boolean {
  if (Array.isArray(node)) return node.some(waivesTurnRestriction);
  if (node === null || typeof node !== "object") return false;
  const record = node as Node;
  const modifier = record.modifier as Node | undefined;
  const lists = (key: string, names: Set<string>) => Array.isArray(modifier?.[key]) && (modifier![key] as unknown[]).some((name) => names.has(String(name)));
  if (record.type === "permission" && modifier?.allow === true
    && (lists("despite", TURN_RESTRICTIONS) || lists("after", TURN_RESTRICTING_MOVES))) return true;
  return Object.values(record).some(waivesTurnRestriction);
}

/**
 * The period a window gives an effect. A waiver of a restriction that lasts the turn lasts the turn: the
 * eligibility it restores is checked in a later phase, so ending it with the window's phase (core rule
 * 01.02.02) would waive nothing.
 */
function lifetimeOf(period: "phase" | "turn" | null, body: unknown): "phase" | "turn" | null {
  return period === "phase" && waivesTurnRestriction(body) ? "turn" : period;
}

/** Whether an effect tree holds a lasting effect. */
function hasLastingEffect(node: unknown): boolean {
  if (Array.isArray(node)) return node.some(hasLastingEffect);
  if (node === null || typeof node !== "object") return false;
  const record = node as Node;
  // An extra use "but not in the same phase" can only be spent after this phase, so the window cannot bound it.
  if (record.type === "ability-modifier" && (record.modifier as Node | undefined)?.not_same === "phase") return false;
  // A part that prints its own duration ("Until the end of the turn, …" inside a Ritual) lasts that long, whatever the window.
  if (typeof record.duration === "string" && record.duration !== "permanent") return false;
  return (typeof record.type === "string" && LASTING_EFFECTS.has(record.type)) || isForbiddenSetUp(record) || Object.values(record).some(hasLastingEffect);
}

/**
 * The period a used or triggered ability's window names, which its effects last for when no
 * duration is printed (core rule 01.02.02: "In the Shooting phase" with no duration lasts until the
 * end of that Shooting phase). A window of phases is a phase; "in your turn" alone is the turn.
 */
function windowPeriod(list: readonly CompileLeaf[], phaseEnd = false): "phase" | "turn" | null {
  // A folded either-phase window ("in your Shooting phase and the Fight phase") is one any-of whose
  // alternatives are each one phase window; those alternatives are the windows. Other any-of leaves
  // (an "or" with a non-window condition) hold no window.
  const flat = list.flatMap((leaf) => {
    if (leaf.family_id !== "__any-of") return [leaf];
    const alternatives = leaf.parameters.alternatives as CompileLeaf[][];
    return alternatives.every((alternative) => alternative.length === 1 && alternative[0]!.family_id === "phase-window") ? alternatives.flat() : [];
  });
  const windows = flat.filter((leaf) => leaf.family_id === "use-window" || leaf.family_id === "activation-window"
    || (leaf.family_id === "phase-window" && leaf.parameters.phase !== "any"));
  if (windows.some((leaf) => leaf.family_id !== "phase-window" || leaf.parameters.phase !== undefined)) return "phase";
  if (windows.length) return "turn";
  // "At the start of the Fight phase, …" names the phase it happens in, as a window does (core rule 01.02.02).
  // So does "when … is selected to fight" or "to shoot": that activation happens in its phase.
  // With `phaseEnd`, "At the end of your opponent's Charge phase" names its phase too.
  return flat.some((leaf) => leaf.family_id === "event" && (((leaf.parameters.kind === "phase-start" || (phaseEnd && leaf.parameters.kind === "phase-end")) && leaf.parameters.phase !== undefined && leaf.parameters.phase !== "any")
    || (leaf.parameters.kind === "selected" && (leaf.parameters.to === "fight" || leaf.parameters.to === "shoot")))) ? "phase" : null;
}


/**
 * Builds a part's entry from its planned effects and bindings: durations and windows, the
 * selection, aura, leader and for-each wraps, the moments and later parts, and the Stratagem's
 * core target restrictions. Runs only once the earlier phases found no refusal.
 */
export function assemblePart(
  frame: PartFrame, plan: ReturnType<typeof planEffects>, bindings: PartBindings, conditionOf: ConditionOfPlan[], signature: string,
  sourceText: string | undefined, options: CompileOptions,
): Compiled {
  const {
    list, places, errors, attempt, consumedByContainer, designationOptional, global, triggers, triggerIndexes, nestedMoments, nestedTriggers,
    bandTriggers, durations, durationAt, selections, rolls, usages, usageIndexes, usabilityNodes, optionalSpend, checks, targetParts, auraLeaf, leaderLeaf,
    forEachLeaf, rulesBundle, rawOf, eligibilityIndexes, pairCandidates, battleSizeCount, countOf,
  } = frame;
  let { optional, optionalSentence } = frame;
  const { planned, split, boundDuration, window } = plan;
  const { firstEffectIndex, partStarts, afterDestruction, afterThisUse, named, namedPass, delayed, fold, selectionLimit, target, nearTarget, selected, fromMoment, optionSelections, pair, independent, designatedSpends, direct } = bindings;
  // A Stratagem's RESTRICTIONS apply to its use as a whole, so they belong to the first part, not to the moment printed before them.
  const partOf = (index: number) => list[index]!.fragment === "RESTRICTIONS" ? 0 : partStarts.filter((part) => part.index < index).length;
  // Each effect's own duration wraps its node before the parts are built. Under a window, an effect that
  // lasts as long as the window is left bare (the window part carries it); a shorter one nests, a longer one is a sibling.
  const windowInside = new Map<number, boolean>();
  if (split) {
    for (const item of planned) {
      const bound = boundDuration.get(item.index);
      if (window === null) { if (bound !== undefined) item.node = durationPart(bound, item.node); continue; }
      // A later part has a moment of its own: its effects take their own duration as a part of theirs (the window is the first moment's).
      if (partOf(item.index) > 0 && bound !== undefined) { windowInside.set(item.index, false); item.node = durationPart(bound, item.node); continue; }
      const place = attempt(() => placeInWindow(bound, window));
      if (place === null) return { ok: false, signature, errors };
      windowInside.set(item.index, place !== "outside");
      if (place !== "same") item.node = durationPart(bound!, item.node);
    }
  }
  // A sentence after a for-each's happens once, after the loop, only when both rules agree: it opens with "Then"
  // and names no unit of the loop (compile-for-each-tail.ts), and it is an effect on the bearer's own unit or model.
  // A loop the before-form hit fold made (its leaf carries `hit`) prints no "for each", so an effect on the bearer's
  // unit or model in a later sentence happens once without a "Then".
  const thenTail = partStarts.length === 0 && selections.length === 0 ? forEachTail(list, places, planned, forEachLeaf, sourceText) : [];
  // A for-each loop repeats the effects of its own sentence. An effect on a fixed recipient in a later sentence
  // ("Then, your unit suffers 3D3 mortal wounds") is the loop's tail when thenTail also holds.
  const loopAt = forEachLeaf ? list.indexOf(forEachLeaf) : -1;
  const fixedRecipientTail = forEachLeaf && partStarts.length === 0
    ? planned.filter((item) => item.index > loopAt && rawOf[item.index]! > rawOf[loopAt]! && (item.node.target === "this-unit" || item.node.target === "this-model"))
    : [];
  const hitLoop = (forEachLeaf as CompileLeaf | null)?.parameters.hit !== undefined;
  const afterLoop = planned.filter((item) => fixedRecipientTail.includes(item) && (hitLoop || thenTail.includes(item)));
  // A banded effect after the loop has no DSL shape: it would resolve against the loop's roll or run once per unit.
  if (afterLoop.some((item) => item.gate.some(isRollMarker))) errors.push("A roll-result band on a later sentence's effect on the bearer's unit has no DSL shape after a for-each-unit loop.");
  if (errors.length > 0) return { ok: false, signature, errors };
  // "It can …. If it does, …": the permission and what it gates are one choice of the player (compile-connective-lower.ts).
  const connective = attempt(() => lowerConditionOf(conditionOf, {
    list, planned, partOf, rawOf, optional, optionalSentence, optionalSpend, designationOptional,
    partMoments: [triggerIndexes.filter((_, at) => !partStarts.some((part) => part.moments.includes(at))), ...partStarts.map((part) => part.moments.map((at) => triggerIndexes[at]!))],
    stratagem: list.some((leaf) => STRATAGEM_FAMILIES.has(leaf.family_id)), aura: auraLeaf !== null, splitWindow: split && window !== null,
    consumed: consumedByContainer, optionalTarget: (index) => optionalTargetGroup(list, index) !== null, held: new Set([...designatedSpends, ...afterLoop]),
  }));
  if (connective === null) return { ok: false, signature, errors };
  const offerSentences = [...frame.offerSentences];
  if (connective.optionalSentence !== null) {
    optional = true;
    optionalSentence = Math.max(optionalSentence, connective.optionalSentence);
    offerSentences.push(connective.optionalSentence);
  }
  // The selection's eligibility: each condition on the selected unit, read by the select that wraps it (below).
  const eligibility = eligibilityIndexes.length ? attempt(() => allOf(eligibilityIndexes.map((at) => condition(eligibilityLeaf(list[at]!))))) : null;
  // A condition the selection cannot say is a refusal, not an eligibility left off the selection.
  if (eligibilityIndexes.length && eligibility === null) return { ok: false, signature, errors };
  // "2-3: Select one other enemy unit …": a selection inside one result band selects on that outcome only (compile-band-selection.ts).
  const bandSelected = selections.length === 1 && selected.length === 0 && pair === null && independent === null && partStarts.length === 0 && forEachLeaf === null
    ? attempt(() => foldBandSelection(planned, selections[0]!, list, rolls, eligibility,
      // A designation inside a band lasts as long as the one duration printed after the roll ("on a 2+, until …").
      (body) => designation(options.name, selections[0]!, list, body, durations.length === 1 && rolls.every((roll) => list.indexOf(roll) < durationAt[0]!) ? durations[0] : undefined, eligibility, selectionLimit))) : null;
  if (errors.length > 0) return { ok: false, signature, errors };
  const pieceItems = (bandSelected ?? planned).filter((item) => !designatedSpends.includes(item) && !afterLoop.includes(item) && !direct.includes(item));
  const pieces = [0, ...partStarts.map((_, position) => position + 1)].map((part) => attempt(() => resolveRolls(
    pieceItems.filter((item) => partOf(item.index) === part),
    part === 0 ? global : [],
    // A conditional change's condition is compiled here, where its roll is resolved (compile-dice.ts).
    rolls.filter((leaf) => partOf(list.indexOf(leaf)) === part).map((leaf) => {
      const poolLeaf = leaf.parameters.pool_condition as CompileLeaf | undefined;
      if (poolLeaf !== undefined) return { ...leaf, parameters: { ...leaf.parameters, pool_condition: condition(poolLeaf) } };
      // Additional dice under a condition (compile-dice-variants.ts foldExtraDice).
      const extra = leaf.parameters.extra_dice as { count: number; leaf: CompileLeaf } | undefined;
      if (extra !== undefined) return { ...leaf, parameters: { ...leaf.parameters, extra_dice: { count: extra.count, condition: condition(extra.leaf) } } };
      const bonus = leaf.parameters.conditional_bonus as { value: number; leaf: CompileLeaf; following?: CompileLeaf } | undefined;
      if (bonus === undefined) return leaf;
      return { ...leaf, parameters: { ...leaf.parameters, conditional_bonus: { value: bonus.value, node: condition(bonusCondition(bonus, sourceText)) } } };
    }),
  )));
  if (pieces.some((piece) => !piece)) return { ok: false, signature, errors };
  // In a compound ability, a selection wraps only its own part's effects.
  const selectionPart = partStarts.length && selections.length === 1 ? partOf(list.indexOf(selections[0]!)) : null;
  // A count by battle size, battle round or markers caps the one selection's max_count.
  const maxCount: Node | undefined = battleSizeCount
    ? { incursion: battleSizeCount.parameters.incursion, "strike-force": battleSizeCount.parameters["strike-force"], onslaught: battleSizeCount.parameters.onslaught }
    : countOf ? (countOf.family_id === "count-by-markers" ? { count_of: "markers", marker: countOf.parameters.marker } : { count_of: "battle-round" }) : undefined;
  const countLeaf = battleSizeCount ?? countOf;
  if (selectionPart !== null && countLeaf && partOf(list.indexOf(countLeaf)) !== selectionPart) {
    return { ok: false, signature, errors: [...errors, "A selection count sits in a different part from the selection it limits."] };
  }
  if (selectionPart !== null && selectionPart > 0) {
    const own = pieces[selectionPart]!;
    // A designated selection takes its eligibility in designation() below, so the part's select takes it only otherwise.
    const designated = selected.length > 0;
    pieces[selectionPart] = [selectUnit(selections[0]!, own.length === 1 ? own[0]! : { type: "sequence", steps: own }, { selectionLimit, eligibility: designated ? null : eligibility, ...(maxCount ? { maxCount } : {}) })];
  }
  // "At the start of each player's Command phase, roll one D6 for each poisoned enemy unit": a loop in a later part repeats only that part.
  const forEachPart = forEachLeaf !== null && partStarts.length ? partOf(list.indexOf(forEachLeaf)) : 0;
  // A second loop in a later part leaves the record's own part its first loop.
  const recordLoop = forEachPart > 0 ? firstPartLoop(list, (leaf) => partOf(list.indexOf(leaf))) : null;
  if (forEachPart > 0) {
    const [own, caps] = splitUseCaps(pieces[forEachPart]!);
    const each = forEachLeaf!;
    const looped = own.length === 0 ? null : attempt(() => wrapForEachUnit(each, own.length === 1 ? own[0]! : { type: "sequence", steps: own }));
    if (looped === null) return { ok: false, signature, errors: own.length === 0 ? [...errors, "A for-each loop holds only a cap on the ability's own gains."] : errors };
    pieces[forEachPart] = [looped, ...caps];
  }
  let steps = pieces[0]!;
  // Under a window, the effects that last within it sit in one window part, which takes the moment as its trigger below.
  let windowHead: Node | null = null;
  if (window !== null) {
    const inside = pieceItems.filter((item) => partOf(item.index) === 0).map((item) => windowInside.get(item.index) === true);
    if (inside.length !== steps.length) { errors.push("A window's effects have no decided order yet."); return { ok: false, signature, errors }; }
    const within = steps.filter((_, at) => inside[at]);
    if (within.length === 0) { errors.push("A moment with a window has no effect inside the window."); return { ok: false, signature, errors }; }
    const head: Node = { type: "ability-part", duration: window, effect: within.length === 1 ? within[0]! : { type: "sequence", steps: within } };
    windowHead = head;
    const merged: Node[] = [];
    steps.forEach((step, at) => {
      if (!inside[at]) merged.push(step);
      else if (!merged.includes(head)) merged.push(head);
    });
    steps = merged;
  }
  let body: Node | null = steps.length === 1 ? steps[0]! : { type: "sequence", steps };
  // The first part before any wrap: a part list below keeps a wrapped first part whole (an aura's, a selection's).
  const unwrapped = body;
  // "X units have the following ability: … Each time …, it can use this ability. If it does, until the end of the phase: ■ A ■ B":
  // one printed duration in a later part, after only the grant of the ability, lasts that part, not the grant.
  // So does one after a first part that has a moment of its own ("At the start of the battle, select … add 1 to
  // the Attacks …. Each time the bearer is selected to fight, … If it does, while resolving those attacks, …").
  // So does one in a later part of an ability that is not a Stratagem ("The bearer has the Feel No Pain 5+ ability. At the
  // start of any turn, if …, until the end of the battle, it has …"): the standing first part has no end.
  const onlyGrantBefore = partStarts.length > 0 && list.every((leaf, at) => at >= partStarts[0]!.index || leaf.role !== "EFFECT" || leaf.family_id === "ability-record-grant");
  const firstPartTriggered = partStarts.length > 0 && triggerIndexes.some((index) => index < partStarts[0]!.index);
  const laterPartDuration = !split && (onlyGrantBefore || firstPartTriggered || !list.some((leaf) => STRATAGEM_FAMILIES.has(leaf.family_id))) && durations.length === 1 && durationAt.length === 1 && partOf(durationAt[0]!) > 0 ? partOf(durationAt[0]!) : 0;
  let scopeDuration = split || laterPartDuration ? "permanent" : (durations[0] ?? "permanent");
  // "Each time this unit is selected to shoot, until the end of the phase, …. Then, each time this unit ends a Normal move, …":
  // one printed duration before an effect of a triggered first part lasts that part, not a later part beside it with its own
  // moment in a later sentence. One printed only before the later moment ("If you do, until the end of the phase, each time …")
  // or over a sentence that holds it ("Until the end of the phase, your unit has Stealth and each time …") stays the scope.
  const firstPartDuration = !split && firstPartTriggered && durations.length === 1 && durationAt.length === 1 && partOf(durationAt[0]!) === 0
    && planned.some((item) => item.index > durationAt[0]! && partOf(item.index) === 0)
    && partStarts.every((part) => places[part.index]!.sentence > places[durationAt[0]!]!.sentence);
  // "If an enemy unit within 8\" of this unit is below Starting Strength": a gate on each unit an
  // aura or a for-each reaches holds per recipient, inside the wrap, not once around it.
  // "For each Observer unit …, select one enemy unit … to be marked as their Spotted unit. … Until the end of the phase, each
  // time a model … makes an attack that targets a Spotted unit, …": the steps of the sentences after the loop's run once,
  // after it, when they read neither the pass's unit nor the selected unit (compile-loop-tail.ts).
  const passTail = forEachLeaf !== null && selections.length === 1 && partStarts.length === 0 && window === null && body === unwrapped
    && selectionPerPass(list, forEachLeaf, selections, planned, (leaf) => partOf(list.indexOf(leaf)))
    ? loopTail(steps, pieceItems.filter((item) => partOf(item.index) === 0).map((item) => places[item.index]!.sentence), places[list.indexOf(forEachLeaf)]!.sentence) : [];
  if (passTail.length) {
    const lead = steps.slice(0, steps.length - passTail.length);
    body = lead.length === 1 ? lead[0]! : { type: "sequence", steps: lead };
  }
  if (auraLeaf || forEachLeaf) {
    const perUnit = global.filter((node) => JSON.stringify(node).includes(`"${AURA_RECIPIENT}"`));
    if (perUnit.length) {
      global.splice(0, global.length, ...global.filter((node) => !perUnit.includes(node)));
      body = gated(perUnit, body!);
    }
  }
  // A Stratagem's effect moment holds the selection printed before it, never the reverse: "Select one … unit. When it
  // declares a charge, …" selects at the WHEN moment, and the later moment is the selected unit's.
  const selectsBeforeMoment = [...nestedMoments].some((moment) => list.some((leaf, at) => at < moment && (leaf.family_id === "select-unit" || leaf.family_id === "for-each-unit-select")));
  // The whole ability's gates ("In your Shooting phase, after this unit has shot, … select one enemy unit") are the opening
  // moment's, decided when the selection is made, so they stay around the selection, not inside the later moment.
  if (nestedTriggers.length && selectsBeforeMoment) {
    body = { type: "ability-part", trigger: nestedTriggers.length === 1 ? nestedTriggers[0]! : nestedTriggers, effect: body! };
  }
  const pairCandidateEligibility = pairCandidates.length ? attempt(() => allOf(pairCandidates.map((at) => condition(list[at]!)))) : null;

  if ((selections.length === 1 || fromMoment) && selected.length > 0) {
    // "Ranged attacks that target that unit": an attack-type gate says which attacks against the
    // designated unit are changed, so it narrows the designation's effect, not the selection. The
    // attacker gate ("that disembarked from this TRANSPORT") narrows it the same way.
    const attackGates = global.filter((node) => node.type === "attack-is" || isAttackerGate(node));
    if (attackGates.length) global.splice(0, global.length, ...global.filter((node) => !attackGates.includes(node)));
    // An effect on the designated unit itself (bindings' `direct`) is the designation's own entry.
    const directOwn = direct.length ? attempt(() => directEntry(direct, rolls)) : null;
    if (direct.length && directOwn === null) return { ok: false, signature, errors };
    // "that targets that enemy unit" with no selection: the moment's unit is designated (fromMoment).
    body = attempt(() => designation(options.name, fromMoment ? MOMENT_UNIT : selections[0]!, list, gated(attackGates, body!), durations[0], eligibility, selectionLimit, false, directOwn));
    // The lifted spends come before the designation, so the designation's read of them is set when it is tested.
    if (body && designatedSpends.length) body = { type: "sequence", steps: [...designatedSpends.map((item) => gated(item.gate, item.node)), body] };
  }
  // A friendly unit and an enemy unit selected apart: the enemy is designated, the friendly unit takes the grant against it.
  else if (independent && body) {
    const attackGates = global.filter((node) => node.type === "attack-is" || isAttackerGate(node));
    if (attackGates.length) global.splice(0, global.length, ...global.filter((node) => !attackGates.includes(node)));
    // A condition on the selected unit belongs to the nearest select before it (the enemy unit's "visible to this model", say).
    const eligibilityOf = (selection: CompileLeaf) => {
      const own = eligibilityIndexes.filter((at) => list.slice(0, at).map((item) => item.family_id === "select-unit").lastIndexOf(true) === list.indexOf(selection));
      return own.length ? allOf(own.map((at) => condition(eligibilityLeaf(list[at]!)))) : null;
    };
    body = attempt(() => boundAttackDesignation(options.name, independent, list, gated(attackGates, body!), durations[0], { friendly: eligibilityOf(independent.friendly), enemy: eligibilityOf(independent.enemy) }));
  }
  // "Select one enemy unit to be this model's prey": a persistent designation makes that selection itself.
  // A designation's own select, possibly wrapped optional, is the body's, not a select around it.
  else if (selections.length === 1 && (body?.type === "persistent-designation" || (body?.type === "ability-part" && (body.effect as Node | undefined)?.type === "persistent-designation"))) {
    const designationNode = body!.type === "ability-part" ? body!.effect as Node : body!;
    const selection = designationNode.select as Node;
    if (selection.kind !== "unit") return { ok: false, signature, errors: [...errors, "A unit selection cannot establish an objective designation."] };
    const existing = selection.selector as Node;
    selection.selector = {
      ...(selectUnit(selections[0]!, body!, { eligibility, selectionLimit }).selector as Node),
      ...(existing.bind_as === undefined ? {} : { bind_as: existing.bind_as }),
    };
  }
  else if (optionSelections && body) {
    // Each option of the "Or:" choice makes its own selection, in printed order; the option's effects name that unit.
    body = attempt(() => selectInOptions(body!, selections, eligibilityIndexes.length > 0 || selected.length > 0 || selectionLimit !== null || maxCount !== undefined));
  }
  else if (named && body) {
    // Selections bound apart and named one by one: each nests in the one before it, with its own conditions.
    body = attempt(() => wrapNamedChain(list, named, body!, eligibilityIndexes, sourceText, (at) => condition(eligibilityLeaf(list[at]!))));
    // "For each X unit, you can select …": the choice is made in each pass, not once for the moment.
    if (body && namedPass && passOffer(list, forEachLeaf!, named)) {
      body = { type: "ability-part", optional: true, effect: body };
      optional = false;
    }
    if (body && namedPass) body = attempt(() => wrapForEachUnit(forEachLeaf!, body!));
  }
  else if (pair && body) {
    // A bound pair: the outer select takes the selection's eligibility, the inner one its candidate's (compile-pair-eligibility.ts).
    body = selectUnit(pair.outer, selectUnit(pair.inner, body, { eligibility: pairCandidateEligibility }), { eligibility });
  }
  else if (selections.length === 1 && (selectionPart === null || selectionPart === 0) && bandSelected === null) {
    // "Select one enemy model …, and roll one D6 for each enemy unit within 6\" of that model": the loop runs inside the selection.
    if (forEachLeaf !== null && forEachPart === 0 && loopInSelection(list, forEachLeaf, selections, planned, (leaf) => partOf(list.indexOf(leaf)))) {
      body = attempt(() => wrapForEachUnit(forEachLeaf!, body!));
      if (!body) return { ok: false, signature, errors };
    }
    // "Each time an attack targets your unit, subtract 1 …. In addition, you can select one other unit …": the effects
    // of the sentences before the selection's do not wait on it, so they stay outside the select.
    const selectionSentence = places[list.indexOf(selections[0]!)]?.sentence;
    const firstItems = pieceItems.filter((item) => partOf(item.index) === 0);
    const before = selectionSentence !== undefined && partStarts.length === 0 && window === null && body === unwrapped && body.type === "sequence" && steps.length === firstItems.length
      ? firstItems.map((item) => places[item.index]!.sentence < selectionSentence) : [];
    const leading = before.indexOf(false) > 0 && before.lastIndexOf(true) === before.indexOf(false) - 1 ? steps.slice(0, before.indexOf(false)) : [];
    const ahead = leading.some((step) => JSON.stringify(step).includes("\"selected-unit\"")) ? [] : leading;
    const reached = steps.slice(ahead.length);
    // A selection made in each pass of a loop over models measures its range from that pass's model.
    const perPass = forEachLeaf !== null && selectionPerPass(list, forEachLeaf, selections, planned, (leaf) => partOf(list.indexOf(leaf)));
    const selection = perPass && selections[0]!.parameters.distance === "within" && selections[0]!.parameters.within_origin === undefined && selections[0]!.parameters.within_of === undefined
      ? { ...selections[0]!, parameters: { ...selections[0]!.parameters, within_origin: AURA_RECIPIENT } } : selections[0]!;
    const select = selectUnit(selection, ahead.length === 0 ? body : reached.length === 1 ? reached[0]! : { type: "sequence", steps: reached }, {
      ...(maxCount ? { maxCount } : {}),
      eligibility,
      selectionLimit,
    });
    body = ahead.length ? { type: "sequence", steps: [...ahead, select] } : select;
    if (perPass) body = attempt(() => wrapForEachUnit(forEachLeaf!, body!));
    if (body && passTail.length) body = { type: "sequence", steps: [body, ...passTail] };
  }
  else if ((forEachLeaf && forEachPart === 0) || recordLoop) {
    const each = recordLoop ?? forEachLeaf!;
    // The steps of the sentences before the loop's run once, outside it (compile-band-loop.ts).
    const firstItems = pieceItems.filter((item) => partOf(item.index) === 0);
    const outside = !recordLoop && partStarts.length === 0 && window === null && body === unwrapped && body.type === "sequence" && steps.length === firstItems.length
      ? stepsBeforeLoop(steps, firstItems.map((item) => places[item.index]!.sentence), places[list.indexOf(each)]!.sentence) : 0;
    const whole: Node = outside === 0 ? body! : steps.length - outside === 1 ? steps[outside]! : { type: "sequence", steps: steps.slice(outside) };
    const [inLoop, caps] = splitUseCaps(whole.type === "sequence" ? whole.steps as Node[] : [whole]);
    if (inLoop.length === 0) return { ok: false, signature, errors: [...errors, "A for-each loop holds only a cap on the ability's own gains."] };
    const looped: Node = caps.length === 0 ? whole : inLoop.length === 1 ? inLoop[0]! : { type: "sequence", steps: inLoop };
    // "Roll one D6. On a 6, …; each unit within 6\" …": the loop runs in the band's outcome (compile-band-loop.ts).
    body = attempt(() => loopUnderBand(list, each, sourceText) ? wrapBandLoop(each, looped) : wrapForEachUnit(each, looped));
    if (body && caps.length) body = { type: "sequence", steps: [body, ...caps] };
    if (body && outside > 0) body = { type: "sequence", steps: [...steps.slice(0, outside), ...(body.type === "sequence" && caps.length ? body.steps as Node[] : [body])] };
    // "The maximum number of units that can be … depends on the battle size": the loop's cap on the units it affects.
    if (body && battleSizeCount && selections.length === 0) body = { ...body, max_affected: maxCount };
    if (body && afterLoop.length) body = { type: "sequence", steps: [body, ...afterLoop.map((item) => gated(item.gate, item.node))] };
  }
  if (!body) return { ok: false, signature, errors };
  // With later parts, the aura wraps the first part only when that part names its recipient (compile-aura-parts.ts).
  const auraFirst = auraLeaf !== null && (partStarts.length === 0 || namesUnboundRecipient(unwrapped));
  // "Your unit is blessed. … If …, while a friendly X unit is within 3\" of your unit, that unit is also blessed": an aura printed in a
  // later sentence reaches that sentence's effects only; the effects of the sentences before it stay outside the aura.
  const auraSentence = auraLeaf !== null ? places[list.indexOf(auraLeaf)]?.sentence : undefined;
  // An earlier sentence with an aura of its own is another aura, not effects outside this one.
  const earlierAura = auraSentence !== undefined && list.some((leaf, at) => leaf.family_id === "aura-range" && places[at]!.sentence < auraSentence);
  const firstItems = pieceItems.filter((item) => partOf(item.index) === 0);
  const before = auraSentence !== undefined && !earlierAura && partStarts.length === 0 && window === null && body === unwrapped && body.type === "sequence" && steps.length === firstItems.length
    ? firstItems.map((item) => places[item.index]!.sentence < auraSentence) : [];
  const outside = before.some(Boolean) && !before.every(Boolean) && before.indexOf(false) === before.lastIndexOf(true) + 1
    ? steps.filter((_, at) => before[at]) : [];
  if (outside.length) {
    const reached = steps.filter((_, at) => !before[at]);
    body = reached.length === 1 ? reached[0]! : { type: "sequence", steps: reached };
  }
  if (auraLeaf && auraFirst) { const aura: CompileLeaf = auraLeaf; body = attempt(() => aura.parameters.model_recipient !== undefined ? wrapModelAura(aura, body!, triggers) : wrapAura(aura, body!)); }
  if (body && outside.length) body = { type: "sequence", steps: [...outside, body] };
  if (leaderLeaf) { const leader = leaderLeaf; body = attempt(() => wrapLeaderTarget(leader, body!)); }
  if (!body) return { ok: false, signature, errors };
  // A refusal here returns at once: the errors list was already checked above, so a later attempt() error would be dropped.
  if (optionalSpend) {
    const wrapped = attempt(() => wrapOptionalSpends(body!, list, durations) as typeof body);
    if (wrapped === null) return { ok: false, signature, errors };
    body = wrapped;
  }
  if (rulesBundle) body = wrapRulesBundle(body);
  const stratagem = list.some((leaf) => STRATAGEM_FAMILIES.has(leaf.family_id));
  // "(Once per battle) … you can use this ability. If you do, … within 6\" of this unit …": the
  // player uses the ability, and the aura is what using it sets up. A "you can" with no trigger or
  // usage limit is a permission inside the aura ("you can re-roll …"), and the aura stays passive.
  const usedAura = auraLeaf !== null && optional && (triggers.length > 0 || bandTriggers.size > 0 || usages.length > 0);
  // An aura measured from a Stratagem target lowers to a unit-filter target (compile-wrappers.ts targetAura), not an aura.
  const targetAura = auraLeaf !== null && isTargetRef(auraLeaf.parameters.of);
  const behavior = auraLeaf && !usedAura && !targetAura ? "aura" : triggers.length || bandTriggers.size ? "reactive" : optional || stratagem ? "activated" : "passive";
  // A used or triggered ability with no printed duration lasts for its window's period. A passive
  // ability gated on a phase already holds only in that phase, and an aura only while in range.
  // A menu's options hold their own windows; only the leaves outside it say how long the menu's use lasts.
  // In a compound ability, a window printed in a later part's opening sentence, before its moment ("…. In your
  // Shooting phase, when this unit has shot, …"), is that part's own: it bounds only that part's effects.
  const windowPart = (index: number): number => {
    const part = partOf(index);
    const next = partStarts[part];
    if (next === undefined || list[index]!.fragment === "RESTRICTIONS") return part;
    const effectBetween = planned.some((item) => item.index > index && item.index < next.index);
    return !effectBetween && places[index]!.sentence === places[next.index]!.sentence ? part + 1 : part;
  };
  const windowLeaves = (part: number | null) => list.filter((_, index) => !consumedByContainer.has(index) && (part === null || windowPart(index) === part));
  const usedOrTriggered = durations.length === 0 && (behavior === "reactive" || behavior === "activated");
  // "In any phase, when …" with no duration: the effects last until the end of the phase the ability is used in.
  // A Stratagem used at the end of a phase ("End of your opponent's Fight phase") lasts until the end of that
  // phase too (core rule 01.02.02).
  const period = !usedOrTriggered ? null
    : hasLastingEffect(body) ? lifetimeOf(windowPeriod(windowLeaves(partStarts.length ? 0 : null), stratagem) ?? (options.anyPhaseWindow === true ? "phase" : null), partStarts.length ? pieces[0] : body)
      // A Stratagem whose WHEN moment holds nothing lasting but whose later moment does ("End of your opponent's
      // Charge phase … Before making the charge roll, …") lasts until the end of the WHEN's phase, a phase's end
      // included (core rule 01.02.02); otherwise the later moment would keep firing after the use.
      : stratagem && partStarts.length > 0 && !hasLastingEffect(pieces[0]) && pieces.slice(1).some(hasLastingEffect)
        ? windowPeriod(windowLeaves(0), true) : null;
  // A later part's own window gives it a lifetime when it holds a lasting effect and the record's window does not already bound it.
  const partPeriods = partStarts.map((_, position) => usedOrTriggered && period === null && hasLastingEffect(pieces[position + 1])
    ? lifetimeOf(windowPeriod(windowLeaves(position + 1)), pieces[position + 1]) : null);
  // "That X unit": the WHEN moment's unit must have the keywords the target names.
  const bound = targetParts.find((leaf) => leaf.family_id === "triggering-target");
  // Only the moments of the sentence that offers the use (or the WHEN clauses before it) are the player's choice.
  // A moment with a later moment between it and every offer after it ("… is set up, place a marker ….
  // In the Reinforcements step …, when you set up a unit …, you can …") is that earlier part's own, not
  // the offer's. A Stratagem's WHEN moment is always the use's.
  const offers = (index: number) => rawOf[index]! <= optionalSentence && (list[index]!.fragment === "WHEN"
    || offerSentences.some((offer) => offer >= rawOf[index]! && !triggerIndexes.some((other) => rawOf[other]! > rawOf[index]! && rawOf[other]! <= offer)));
  const offerMoments = triggerIndexes.some(offers);
  const moments = triggers.map((node, position) => {
    // When no moment is the offer's ("you can use this ability. If you do, when …"), no moment
    // decides the use, so the choice stays on them: a mandatory trigger would lose it.
    const decidesUse = optional && (!offerMoments || offers(triggerIndexes[position]!));
    const moment: Node = decidesUse ? { ...node, optional: true } : { ...node };
    // The keywords narrow whoever acted: a filter subject gains all_of; this unit gets a keyword condition.
    const unitIds = bound?.parameters.unit_ids as string[] | undefined;
    if (bound && ((bound.parameters.match === "all" && (bound.parameters.keywords as string[]).length) || unitIds)) {
      const keywords = bound.parameters.match === "all" ? bound.parameters.keywords as string[] : [];
      const withKeywords = (unit: Node) => {
        const narrowed = keywords.length ? { ...unit, all_of: [...new Set([...((unit.all_of as string[] | undefined) ?? []), ...keywords])] } : unit;
        return unitIds ? narrowUnitIds(narrowed, unitIds) : narrowed;
      };
      // When an enemy acts ("when an enemy unit targets a friendly X unit", "ends a move within 8\"
      // of a friendly X unit") the Stratagem's unit is never that enemy: it is the moment's
      // object, or else this unit, which the keywords gate.
      const enemyActs = moment.subject !== null && typeof moment.subject === "object" && (moment.subject as Node).owner === "enemy";
      // "When a friendly X unit is destroyed" (or "suffers a mortal wound") + "that X unit": the moment's object.
      if (filterObjectMoment(moment)) moment.object = withKeywords(moment.object as Node);
      else if (enemyActs) {
        if (moment.object !== null && typeof moment.object === "object" && (moment.object as Node).owner !== "enemy") moment.object = withKeywords(moment.object as Node);
        else if (nearTarget) {
          // The target is the friendly unit the moment's distance names, so the enemy mover needs no keyword gate.
        } else {
          const gate: Node = { type: "matches", parameters: { filter: withKeywords({}) } };
          const own = moment.condition as Node | undefined;
          moment.condition = own ? { operator: "and", operands: [own, gate] } : gate;
        }
      } else if (moment.subject !== null && typeof moment.subject === "object") moment.subject = withKeywords(moment.subject as Node);
      else {
        const gate: Node = { type: "matches", parameters: { ...(moment.subject ? { subject: moment.subject } : {}), filter: withKeywords({}) } };
        const own = moment.condition as Node | undefined;
        moment.condition = own ? { operator: "and", operands: [own, gate] } : gate;
      }
    }
    return moment;
  });
  moments.forEach((moment, position) => { if (list[triggerIndexes[position]!]!.fragment === "WHEN") moments[position] = gatedMoment(moment, usabilityNodes); });
  const asTrigger = (nodes: Node[]) => nodes.length === 0 ? null : nodes.length === 1 ? nodes[0]! : nodes;
  const leadingPositions = moments.map((_, position) => position).filter((position) => !delayed.dropped.has(position) && !partStarts.some((part) => part.moments.includes(position)));
  const leading = leadingPositions.map((position) => moments[position]!);
  let entryTrigger = asTrigger(leading);
  // The end of the phase in which a named model was destroyed: the destruction's part holds the phase end for that phase.
  for (const position of delayed.nested) body = { type: "ability-part", trigger: moments[position]!, effect: body, duration: "phase" };
  let foldedPhase = false;
  if (fold !== null && fold !== "refused") {
    // The attack moments end at the attack sequence; the other moments and the phase stay on the entry.
    // A delayed or dropped attack moment leaves nothing to end the effect, so the entry is refused.
    const attacks = leading.filter(isAttackMoment);
    if (attacks.length === 0) return { ok: false, signature, errors: ["Conflicting durations."] };
    body = { type: "ability-part", trigger: asTrigger(attacks), effect: body, duration: "attack-sequence" };
    entryTrigger = asTrigger(leading.filter((moment) => !isAttackMoment(moment)));
    foldedPhase = true;
  }
  // The window part is the moments' lifetime: its trigger is the leading moments, and the ability has no top-level trigger.
  if (windowHead) { windowHead.trigger = entryTrigger; entryTrigger = null; }
  if (partStarts.length) {
    // The first part fires on the ability's leading moment, if it has one; each later part on its own.
    // A first part wrapped above its steps (a selection, an aura) stays whole; an unwrapped one lists its steps.
    const first = auraFirst || body !== unwrapped ? [body!] : steps;
    const partSteps: Node[] = entryTrigger ? [{ type: "ability-part", trigger: entryTrigger, effect: body }] : first;
    const entryPart = entryTrigger ? partSteps[0]! : null;
    // "The first time the bearer's unit destroys an enemy unit": a usage limit right before a later
    // part's moment, after an earlier effect, limits only that part.
    const usageAt = usageIndexes.length === 1 && firstEffectIndex !== -1 && usageIndexes[0]! > firstEffectIndex ? usageIndexes[0]! : -1;
    const usagePart = usageAt === -1 ? -1 : partStarts.findIndex((part) => part.index > usageAt && !planned.some((item) => item.index > usageAt && item.index < part.index));
    // A moment under the use the first moment offers ("If you do: … When …") nests in the entry part for the phase.
    const under = entryTrigger ? new Set([...momentsUnderUse(list, triggerIndexes, partStarts, firstEffectIndex, sourceText, durations.length), ...afterDestruction]) : new Set<number>();
    under.delete(usagePart);
    // A moment while an objective carries the tag the entry put on it nests in the entry part for as long as the tag lasts.
    const whileMarked = entryTrigger ? momentsWhileMarked(list, partStarts, firstEffectIndex, sourceText) : new Set<number>();
    whileMarked.delete(usagePart);
    // "If it does, … At the end of the phase, …": a phase end after a part's own use nests in that part, for the phase.
    const afterOwnUse = momentsAfterOwnUse(list, triggerIndexes, partStarts, sourceText);
    // "Each time this unit uses this ability, at the end of the phase": the use is the offering part's own moment.
    for (const position of afterThisUse.keys()) afterOwnUse.add(position);
    // "After resolving those attacks", a Stratagem's "at the end of the phase": the end of what the earlier part began.
    const endingEarlier = entryTrigger ? momentsEndingEarlierPart(list, triggerIndexes, partStarts, sourceText) : new Set<number>();
    for (const position of endingEarlier) afterOwnUse.add(position);
    afterOwnUse.delete(usagePart);
    const partMoments = (part: { moments: number[] }, position: number) => part.moments.filter((at) => at !== afterThisUse.get(position)).map((at) => moments[at]!);
    const nestedSteps: Node[] = [];
    // "In addition, … if such an enemy unit is …, it must …": a later part about the aura's recipient holds for each unit in the aura.
    const rawEffects: Node[] = partStarts.map((_, position) => {
      const own = pieces[position + 1]!;
      return own.length === 1 ? own[0]! : { type: "sequence", steps: own };
    });
    // A record-wide gate that a later part contradicts (its own rounds, phase, player turn or the negated condition)
    // heads the first part only (compile-round-sections.ts).
    const sectioned = firstPartContradicted(global, partStarts.map((part, position) => ({ trigger: asTrigger(partMoments(part, position)), effect: rawEffects[position] })));
    if (sectioned.length) {
      const own = sectioned.filter((node, at) => sectioned.findIndex((other) => JSON.stringify(other) === JSON.stringify(node)) === at);
      if (entryPart !== null) partSteps[0] = { ...partSteps[0]!, effect: gated(own, partSteps[0]!.effect as Node) };
      // No entry moment: the first part is its own steps, which the gate heads together.
      else partSteps.splice(0, first.length, gated(own, first.length === 1 ? first[0]! : { type: "sequence", steps: first }));
      global.splice(0, global.length, ...global.filter((node) => !sectioned.includes(node)));
    }
    // "each time a friendly X unit within 9\" of the bearer fails a test, …": an aura no part's effect names the recipient of
    // describes a moment's unit, which a part's trigger cannot hold here, so its range would be dropped.
    if (auraLeaf && !auraFirst && !rawEffects.some(namesUnboundRecipient)) {
      return { ok: false, signature, errors: [...errors, "An aura in an ability with several moments reaches no effect's recipient; its range would be dropped."] };
    }
    const partEffects = partStarts.map((part, position) => attempt(() => auraPart(auraLeaf, rawEffects[position]!, partMoments(part, position))));
    if (partEffects.some((effect) => effect === null)) return { ok: false, signature, errors };
    partStarts.forEach((part, position) => {
      let node: Node = {
        type: "ability-part", trigger: asTrigger(partMoments(part, position)), effect: partEffects[position]!,
        ...(position === usagePart ? { usage: usages[0] } : {}),
        ...(connective.optionalParts.has(position + 1) ? { optional: true } : {}),
        ...(partPeriods[position] ? { duration: partPeriods[position] } : {}),
        ...(laterPartDuration === position + 1 ? { duration: durations[0] } : {}),
      };
      // "…, until the start of your next Movement phase, roll one D6 each time that unit ends a move": the lead-in's duration is the part's lifetime.
      const window = laterPartWindow(list, part.index, triggerIndexes[part.moments[0]!]!);
      if (window !== null && node.duration === undefined) node = withPartWindow(node, window);
      // "Each time that unit ends a move" after a selection in the entry part: the part nests in that selection.
      const subject = (node.trigger as Node | undefined)?.subject;
      const inSelection = subject === "selected-unit" && selectionPart === 0 && partSteps.length > 0 ? nestInSelection(partSteps[0]!, node) : null;
      if (inSelection !== null) partSteps[0] = inSelection;
      else if (whileMarked.has(position)) nestedSteps.push(node);
      else if (under.has(position)) nestedSteps.push({ ...node, duration: "phase" });
      else if (afterOwnUse.has(position) && partSteps.length > 0) {
        const owner = partSteps.at(-1)!;
        const inner = owner.effect as Node;
        // "Until the attacking unit has finished making its attacks, …. At the end of the phase, …": a lifetime shorter
        // than the phase is the earlier effects' own, so it bounds them alone and the ability lasts the phase the later moment ends.
        const bounded = endingEarlier.has(position) && WITHIN_PHASE.has(scopeDuration);
        const before = bounded ? [{ type: "ability-part", duration: scopeDuration, effect: inner }] : inner.type === "sequence" ? inner.steps as Node[] : [inner];
        if (bounded) scopeDuration = "phase";
        partSteps[partSteps.length - 1] = { ...owner, effect: { type: "sequence", steps: [...before, { ...node, duration: "phase" }] } };
      } else partSteps.push(node);
    });
    // No entry moment and no lead-in effects: the first moment's part is the first part, and a record-wide gate a later
    // part contradicts ("In your Shooting phase, … if unengaged, …. Or: At the end of your opponent's Fight phase, if
    // engaged, …") heads that part alone (compile-round-sections.ts).
    if (nestedSteps.length) {
      const entry = partSteps[0]!;
      const inner = entry.effect as Node;
      partSteps[0] = { ...entry, effect: { type: "sequence", steps: [...(inner.type === "sequence" ? inner.steps as Node[] : [inner]), ...nestedSteps] } };
    }
    if (firstPartDuration && entryPart !== null && partSteps.length > 1 && partSteps[0]!.trigger === entryPart.trigger && partSteps[0]!.duration === undefined) {
      partSteps[0] = { ...partSteps[0]!, duration: durations[0] };
      scopeDuration = "permanent";
    }
    if (usagePart !== -1) usages.splice(0);
    // A Stratagem's TARGET destruction ("one model from your army that was just destroyed") is the moment it is used:
    // when every later moment nests in that moment's part, the part is the whole record and its moment the record's trigger.
    const targetEntry = entryPart !== null && partSteps.length === 1 && partSteps[0]!.trigger === entryPart.trigger
      && Object.keys(partSteps[0]!).every((key) => key === "type" || key === "trigger" || key === "effect")
      && leadingPositions.length > 0 && leadingPositions.every((position) => list[triggerIndexes[position]!]!.fragment === "TARGET");
    body = targetEntry ? partSteps[0]!.effect as Node : partSteps.length === 1 ? partSteps[0]! : { type: "sequence", steps: partSteps };
    if (!targetEntry) entryTrigger = null;
  }
  let resolved: ReturnType<typeof resolveEntry>;
  try {
    // The mortal wounds and the regain of "that many" share one roll around them (compile-that-many.ts).
    const shared = wrapThatMany(body) as Node;
    refuseUnwrappedThatMany(shared);
    const effect = gated(global, foldConditionalTestModifiers(shared));
    const nestedNow = nestedTriggers.length > 0 && !selectsBeforeMoment;
    resolved = resolveEntry(nestedNow ? { type: "ability-part", trigger: asTrigger(nestedTriggers), effect } : effect, entryTrigger, target, severalTargets(list));
  } catch (error) {
    if (!(error instanceof CompileError)) throw error;
    return { ok: false, signature, errors: [error.message] };
  }
  const lifetime = foldedPhase ? "phase" : period ?? scopeDuration;
  const snapshot = battleStartSnapshot(resolved.effect, resolved.trigger, lifetime);
  return {
    ok: true,
    signature,
    ...(resolved.core ? { core: resolved.core } : {}),
    mechanics: {
      effect: snapshot.effect,
      scope: { duration: lifetime },
      // A choice with an event is an optional trigger; a choice without one is activated, as is a
      // stratagem (it has a phase window or a TARGET), which a player always chooses to use. An
      // aura-range leaf always reads as an aura, ahead of any of those.
      behavior,
      // An optional use of the whole ability, which no trigger times and which is not a
      // Stratagem (always the player's choice), renders as the player's choice.
      ...(optional && behavior === "activated" && !stratagem ? { optional: true as const } : {}),
      trigger: snapshot.trigger as typeof entryTrigger,
      ...(usages.length ? { usage: usages[0] } : {}),
    },
    checks: [...checks, ...armyCoreChecks(list)],
  };
}

/**
 * A selection's eligibility condition as the DSL reads it. "This unit" in a hit's eligibility is the
 * candidate being selected, so a hit-by-attacks names its unit as this-unit; the leaf is otherwise unchanged.
 */
/**
 * A cap on what one use of the ability gains ("You cannot gain more than 3 Pain tokens as a result of … caused by
 * this Stratagem") limits that use as a whole, so a for-each loop never repeats it: it follows the loop.
 */
function splitUseCaps(nodes: readonly Node[]): [Node[], Node[]] {
  return [nodes.filter((node) => node.type !== "resource-gain-cap"), nodes.filter((node) => node.type === "resource-gain-cap")];
}

/** Lifetimes that end within the phase they start in. */
const WITHIN_PHASE = new Set(["attack-sequence", "resolution", "after-resolving", "one-use", "until-this-unit-has-shot"]);

function eligibilityLeaf(leaf: CompileLeaf): CompileLeaf {
  return leaf.family_id === "hit-by-attacks" ? { ...leaf, parameters: { ...leaf.parameters, subject: "this-unit" } } : leaf;
}

/** A conditional change's condition leaf, with the unit-filter its distance measures to folded in. */
function bonusCondition(bonus: { leaf: CompileLeaf; following?: CompileLeaf }, sourceText: string | undefined): CompileLeaf {
  if (bonus.following === undefined) return bonus.leaf;
  const folded = foldUnitFilters([bonus.leaf, bonus.following], sourceText);
  if (folded.length !== 1) throw new CompileError("A conditional change's distance does not take the unit-filter after it.");
  return folded[0]!;
}

/**
 * "Select one X unit. That unit heals 2D6 wounds. Or: Select one destroyed X unit. …": the one choice
 * in the body, with each option wrapped in the selection printed in it. Refuses a choice whose
 * options do not match the selections one to one, and selections with conditions, limits or counts
 * of their own, which an option's select does not carry yet.
 */
function selectInOptions(body: Node, selections: readonly CompileLeaf[], qualified: boolean): Node {
  if (qualified) throw new CompileError("A selection inside an \"Or:\" option takes only its unit-filter; conditions, limits and counts on it are not carried.");
  const wrap = (node: Node): Node => {
    if (node.type === "choice") {
      const options = node.options as Node[];
      if (options.length !== selections.length) throw new CompileError("Each option of an \"Or:\" choice makes one selection; the options and selections do not match.");
      return { ...node, options: options.map((option, at) => selectUnit(selections[at]!, option, {})) };
    }
    if (node.type === "ability-part" || node.type === "conditional") return { ...node, effect: wrap(node.effect as Node) };
    throw new CompileError("The selections of an \"Or:\" choice need the choice to be the ability's effect.");
  };
  return wrap(body);
}
