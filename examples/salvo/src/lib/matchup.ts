/**
 * One attacker against one target, from plain choices: the attacker's levers and loadout, the
 * target's defences, which weapon lines the models use, and each line's attributed crunch. The
 * calculator's output pane and the list-vs-list grid both read a pairing through here, so a grid
 * cell is the number the calculator shows for the same choices.
 */
import {
  isLegalLeverSelection,
  type AttributedStage,
  type Buff,
  type Dataset,
  type EngineContext,
  type StackableBuff,
  type Unit,
} from "@alpaca-software/40kdc-data";

import { bearerGroups, bodyguardOnlyDefences, leaderOwnDefences, type BearerGroup, type DefenderBuild } from "./defender.js";
import { killOdds, type AttachedLeader, type KillOdds, type LineResult } from "./line-results.js";
import {
  coveringLever,
  crunchLines,
  enabledLeverBuffs,
  grantedCopies,
  leaderTarget,
  memberLevers,
  memberMortalSources,
  memberUnits,
  memberWargear,
  mortalSourceLine,
  mortalSourceStages,
  synthTarget,
  targetDefences,
  targetFeelNoPain,
  unionLevers,
  type AttackerChoice,
  type LeverSelection,
  type MemberLevers,
  type MemberUnit,
  type MemberWargear,
} from "./output-model.js";
import { aggregateStages, targetWounds, withExactKills } from "./projection-model.js";
import type { ManualTarget } from "./store.svelte.js";
import { defaultWeaponCount, memberCounts, selectLines, weaponLines, type LineSelection, type WeaponLine } from "./weapon-lines.js";

export type AttackerSpec = AttackerChoice & {
  /** Each member's weapon counts, by member id; a member absent here carries its starting loadout. */
  counts?: Readonly<Record<string, ReadonlyMap<string, number>>>;
  /** Whether a lever is on; its `enabled` default when omitted. */
  isEnabled?: (lever: StackableBuff) => boolean;
  /** Manual modifiers on top of the levers. */
  manualBuffs?: readonly Buff[];
  /** Keys of the mortal-wound sources counted in the total. */
  mortalSourcesActive?: readonly string[];
};

export type DefenderSpec = {
  /** The dataset unit attacked; null for the manual stat block. */
  unitId: string | null;
  /** The stat block the attacks roll against: the unit's, with its size and Feel No Pain. */
  stats: ManualTarget;
  /** A CHARACTER leading the target. */
  leaderId: string | null;
  build: DefenderBuild;
};

export type Matchup = {
  context: EngineContext;
  perMember: MemberLevers[];
  levers: LeverSelection;
  /** Whether the enabled levers fit their allowances and providers; no line is crunched otherwise. */
  selectionValid: boolean;
  defensive: { buffs: Buff[]; error?: string };
  /** The target's defences: its build's, and the Feel No Pain on its stat block. */
  defences: Buff[];
  bearers: BearerGroup[];
  leader: Unit | null;
  /** The target the lines roll against: its stat block, with its leader's keywords when led. */
  lineTarget: Unit;
  attachedLeader: AttachedLeader | null;
  /** The target's models, its leader included. */
  targetModels: number;
  /** The Wounds characteristic on the target's stat block, before its rules change it. */
  targetW: number;
  members: MemberUnit[];
  counts: Map<string, number>[];
  wargear: MemberWargear[];
  lines: WeaponLine[];
  selection: { value: LineSelection | null; error?: string };
  lineResults: LineResult[];
  mortalLine: { damage: number; afterFnp: number };
  /** The selected unit's buffs, for the single-weapon projection and the debug snapshot. */
  allBuffs: Buff[];
  /** Models carrying a weapon: its granted copies for a granted weapon, else the carried count. */
  shownCount: (memberId: string, weaponId: string) => number;
};

export function matchupLines(ds: Dataset, attacker: AttackerSpec, defender: DefenderSpec, context: EngineContext): Matchup {
  const isEnabled = attacker.isEnabled ?? ((lever: StackableBuff) => lever.enabled);
  // Each member's levers, read as that member under its own context (as the damage matrix reads
  // them); the selection check reads their union.
  const perMember = memberLevers(ds, attacker, context);
  const levers = unionLevers(perMember);
  const selectionValid = isLegalLeverSelection(levers.buffs, levers.groups, new Set(levers.buffs.filter(isEnabled).map((lever) => lever.id)));

  const targetUnit = defender.unitId ? ds.units.getAny(defender.unitId) : undefined;
  const defensive = targetDefences(ds, defender.unitId, defender.build, context);
  // The target's models whose wargear's bearer-only rules the rest lack: allocation groups of their own.
  let bearers: BearerGroup[] = [];
  try {
    bearers = targetUnit ? bearerGroups(ds, targetUnit, defender.build, context) : [];
  } catch {
    bearers = [];
  }
  const defences = [...defensive.buffs, ...targetFeelNoPain(defender.stats)];

  const target = synthTarget(defender.stats);
  // A CHARACTER leading the target is one more model: for the exact volley to destroy, and for
  // Blast and Cleave, which count the whole attached unit.
  const leader = defender.unitId ? leaderTarget(ds, defender.leaderId, defender.stats) : null;
  const targetModels = defender.stats.modelCount + (leader ? 1 : 0);
  // An attached unit has every keyword of its models (05.02.01), so a line's rolls, and the loadout
  // scoring that picks the lines, read the leader's keywords too, as the exact kills do.
  const lineTarget: Unit = leader ? { ...target, keywords: leader.keywords } : target;

  const mortalSources = memberMortalSources(ds, attacker, { ...context, targetModelCount: targetModels });
  const mortalLine = mortalSourceLine(mortalSources.sources, new Set(attacker.mortalSourcesActive ?? []), defences, context);

  const manualBuffs = attacker.manualBuffs ?? [];
  /** The buffs one member attacks with: its enabled levers, the manual modifiers and the target's defences. */
  const buffsOf = (memberId: string): Buff[] => {
    const own = perMember.find((member) => member.memberId === memberId)?.levers.buffs ?? [];
    // A manual modifier an enabled lever already grants would count the same effect twice.
    const manual = manualBuffs.filter((buff) => !coveringLever(buff, own, isEnabled));
    return [...enabledLeverBuffs(own, isEnabled), ...manual, ...defences];
  };
  const contextOf = (memberId: string) => perMember.find((member) => member.memberId === memberId)?.context ?? context;
  const allBuffs = attacker.unitId ? buffsOf(attacker.unitId) : [...manualBuffs, ...defences];

  const members = memberUnits(ds, attacker.factionId, [attacker.unitId, ...attacker.attachedUnitIds], attacker.modelCounts);
  // Each member's equipment counts and what its wargear changes: the weapons it grants (a drone's
  // carbine) and the printed rules of wargear the loadout leaves out, as the matrix scores them.
  const counts = members.map(({ memberId, unit, loadout }) => {
    const given = attacker.counts?.[memberId];
    return given ? new Map(given) : memberCounts(loadout, unit.weapons.map((w) => w.id), (weaponId) => defaultWeaponCount(loadout, weaponId));
  });
  const wargear = members.map((member, index) =>
    memberWargear({ ds, factionId: attacker.factionId, member, counts: counts[index]!, buffs: buffsOf(member.memberId), context: contextOf(member.memberId) }));
  const wargearOf = (memberId: string) => {
    const index = members.findIndex((member) => member.memberId === memberId);
    return index < 0 ? undefined : { counts: counts[index]!, wargear: wargear[index]! };
  };

  // The combined unit declares all its attacks at once: one line per profile of every
  // phase-eligible weapon across its members and their granted weapons.
  const lines = weaponLines(
    members.map(({ memberId, unit }, index) => ({ memberId, name: unit.name, weapons: [...unit.weapons.map((w) => w.raw), ...wargear[index]!.granted] })),
    context.phase === "fight" ? "melee" : "ranged",
  );

  const shownCount = (memberId: string, weaponId: string): number => {
    const member = wargearOf(memberId);
    if (!member) return 0;
    if (member.wargear.granted.some((weapon) => weapon.id === weaponId)) return grantedCopies(member.wargear.grants, member.counts, weaponId);
    return member.counts.get(weaponId) ?? 0;
  };

  // A line's context counts the leader among the target's models.
  const lineContextOf = (memberId: string): EngineContext => (leader ? { ...contextOf(memberId), targetModelCount: targetModels } : contextOf(memberId));
  // The leader's personal defences (a -1 Damage, an invulnerable save of its own) only its group takes.
  let leaderBuffs: Buff[] = [];
  const ownLeader = leader && defender.leaderId ? ds.units.getAny(defender.leaderId) : undefined;
  if (targetUnit && ownLeader) {
    try {
      const { detachmentId, leaderEnhancementId, leverOverrides } = defender.build;
      leaderBuffs = leaderOwnDefences(ds, targetUnit, ownLeader, { detachmentId, stratagemIds: [], enhancementId: null, leaderEnhancementId, leverOverrides }, context);
    } catch {
      leaderBuffs = [];
    }
  }
  // The Bodyguard's rules for its own wargear's bearers, which the leader's group leaves out.
  const bodyguardOnly = leader && targetUnit ? bodyguardOnlyDefences(ds, targetUnit, defensive.buffs) : [];
  const attachedLeader = leader ? { unit: leader, buffs: leaderBuffs, bodyguardOnly } : null;

  // Which lines the models actually use, and with how many models: the package's loadout scoring
  // (Pistols or other ranged weapons per model, one ordinary melee weapon per model).
  let selection: Matchup["selection"] = { value: null };
  if (selectionValid) {
    try {
      selection = {
        value: selectLines({
          ds,
          members: members.map(({ memberId, loadout }, index) => ({
            memberId,
            loadout,
            counts: counts[index]!,
            grants: wargear[index]!.grants,
            buffs: wargear[index]!.buffs,
            context: lineContextOf(memberId),
          })),
          target: { unit: lineTarget, modelCount: defender.stats.modelCount },
          buffs: allBuffs,
          context,
        }),
      };
    } catch (err) {
      selection = { value: null, error: (err as Error).message };
    }
  }

  // Every line crunched with its member's buff stack and the models firing it.
  const lineResults = selectionValid
    ? crunchLines({
        ds,
        lines,
        members,
        selection: selection.value,
        carried: (line) => shownCount(line.ownerMemberId, line.weaponId),
        target: { unit: lineTarget, modelCount: defender.stats.modelCount },
        leader: attachedLeader,
        bearers,
        buffsOf: (memberId) => wargearOf(memberId)?.wargear.buffs ?? buffsOf(memberId),
        contextOf: lineContextOf,
      })
    : [];

  return {
    context, perMember, levers, selectionValid, defensive, defences, bearers, leader, lineTarget, attachedLeader, targetModels, targetW: defender.stats.W,
    members, counts, wargear, lines, selection, lineResults, mortalLine, allBuffs, shownCount,
  };
}

/** Whether a ranged line cannot reach a target at the context's distance; a melee line or an unset distance always can. */
export function outOfRange(line: Pick<WeaponLine, "weaponRaw" | "profileIndex">, context: EngineContext): boolean {
  const range = line.weaponRaw.profiles[line.profileIndex]?.range;
  return typeof range === "number" && context.distanceInches !== undefined && range < context.distanceInches;
}

/** Whether a line is in the total by default: the loadout scoring uses it and it reaches the target. */
export function usedLine(matchup: Pick<Matchup, "selection" | "context">, line: WeaponLine): boolean {
  return (matchup.selection.value?.firing.has(line.id) ?? false) && !outOfRange(line, matchup.context);
}

/**
 * The combined result of the `included` lines and the counted mortal wounds. Its damage dealt and
 * kills are the exact volley's when the allocation takes every source: it leaves out mortal wounds
 * from outside the attacks.
 */
export function matchupTotal(
  ds: Dataset,
  matchup: Matchup,
  included: (line: LineResult) => boolean,
): { lines: LineResult[]; aggregate: AttributedStage[]; odds: KillOdds | { error: string } | null } {
  const lines = matchup.lineResults.filter((line) => included(line) && !line.error);
  // The combined lines as one exact distribution of kills.
  const odds = killOdds(ds, lines, matchup.attachedLeader, matchup.bearers);
  const { mortalLine } = matchup;
  const stages = aggregateStages(
    [...lines, ...(mortalLine.damage > 0 ? [{ attributed: mortalSourceStages(mortalLine) }] : [])],
    targetWounds(matchup.targetW, matchup.defences, matchup.context),
    matchup.targetModels,
  );
  const aggregate = odds && !("error" in odds) && mortalLine.damage === 0
    ? withExactKills(stages, { damageDealt: odds.expectedDealt, modelsKilled: odds.expectedKilled })
    : stages;
  return { lines, aggregate, odds };
}
