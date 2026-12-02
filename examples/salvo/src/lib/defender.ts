/**
 * The defending side's build choices — its detachment, the Stratagems it uses on the target, the
 * target's Enhancement and which of its optional abilities it uses — and the attacker's nearby
 * support units. The defensive buffs are read under target perspective with the same eligibility
 * walk the attacker's levers use.
 */
import {
  baseWargear,
  bearerOnlyRules,
  canTakeEnhancement,
  equippedBuffs,
  isLegalLeverSelection,
  reachesOtherUnits,
  targetEquippedBuffs,
  type Buff,
  type BuffSource,
  type Dataset,
  type Detachment,
  type AbilityNeed,
  type EngineContext,
  type Enhancement,
  type Phase,
  type Roster,
  type RosterUnit,
  type StackableBuff,
  type StackableBuffGroup,
  type UnitView,
} from "@alpaca-software/40kdc-data";

export type DefenderBuild = {
  detachmentId: string | null;
  stratagemIds: readonly string[];
  enhancementId: string | null;
  /** The target's wargear by id, with how many models carry each; its out-of-the-box loadout's when null. */
  wargear?: Readonly<Record<string, number>> | null;
  /** The target's models, every one of which must carry an item for its bearer-only rules to apply; its minimum when omitted. */
  modelCount?: number;
  /**
   * The defender's on/off choices for {@link defenderLevers}, by lever id; a lever without one
   * takes its `enabled` default. An id no longer offered is ignored.
   */
  leverOverrides?: Readonly<Record<string, boolean>>;
  /**
   * CHARACTER units leading the target, by id: their rules that reach their unit join its
   * defences, and those on their own model stay off it (rule 19.04).
   */
  attachedUnitIds?: readonly string[];
  /** The Enhancement of the first of `attachedUnitIds`, the CHARACTER leading the target. */
  leaderEnhancementId?: string | null;
  /**
   * Keywords the army list gives the target beyond its datasheet's (a War Dog a Houndpack Lance
   * list selects to gain CHARACTER): they count for which Enhancements it can take.
   */
  keywordOverrides?: readonly string[];
};

/** The defender's optional abilities as toggleable levers, with the pools that cap them. */
export type DefenderLevers = { buffs: StackableBuff[]; groups: StackableBuffGroup[] };

const targetModels = (unit: UnitView, build: DefenderBuild): number => build.modelCount ?? unit.raw.model_count?.min ?? 1;

/** The wargear the target's out-of-the-box loadout carries at `models` models, its minimum when omitted. */
export function defaultTargetWargear(ds: Dataset, unit: UnitView, models: number = unit.raw.model_count?.min ?? 1): Record<string, number> {
  return baseWargear(ds, unit.raw, models);
}

/**
 * The defender build an imported list declares for one of its units: the list's detachment that
 * offers the unit's Enhancement (or `leaderEnhancementId`, its leader's), else its first of the unit's faction, else its first; the unit's
 * Enhancement, and the wargear records it lists, with
 * its out-of-the-box loadout (null) when it lists none.
 */
export function rosterDefenderBuild(ds: Dataset, roster: Roster, entry: RosterUnit, unit: UnitView, leaderEnhancementId: string | null = null): { detachmentId: string | null; enhancementId: string | null; wargear: Record<string, number> | null; keywordOverrides: string[] } {
  const detachments = roster.detachments.flatMap((detachment) => (detachment.ref.id ? [detachment.ref.id] : []));
  // An 11e list fields several detachments: the unit's Enhancement says which one it is from, else
  // the Enhancement of the CHARACTER leading it.
  const ownId = entry.enhancement?.id ?? leaderEnhancementId;
  const enhancement = ownId ? ds.enhancements.get(ownId) : undefined;
  const wargear = Object.fromEntries(entry.wargear.flatMap((item) => (item.ref.id && ds.wargear.has(item.ref.id) ? [[item.ref.id, item.count]] : [])));
  return {
    detachmentId: (enhancement && detachments.find((id) => id === enhancement.detachment_id))
      ?? detachments.find((id) => ds.detachments.getInFaction(id, unit.factionId)) ?? detachments[0] ?? null,
    enhancementId: entry.enhancement?.id ?? null,
    wargear: Object.keys(wargear).length > 0 ? wargear : null,
    keywordOverrides: [...(entry.keyword_overrides ?? [])],
  };
}

/** Wargear records the target can carry: its out-of-the-box items and its options' replacements. */
export function targetWargearChoices(ds: Dataset, unit: UnitView): { id: string; name: string }[] {
  const ids = new Set(Object.keys(defaultTargetWargear(ds, unit)));
  for (const option of ds.wargearOptionsOf(unit.raw)) {
    for (const id of [...(option.replacement ?? []), ...(option.replacement_choice ?? []).flat()]) {
      if (ds.wargear.has(id)) ids.add(id);
    }
  }
  return [...ids].map((id) => ({ id, name: ds.wargear.get(id)?.name ?? id })).sort((a, b) => a.name.localeCompare(b.name));
}

export type StratagemChoice = { id: string; name: string; cpCost: number };

/** The faction's detachments, by name. */
export function defenderDetachments(ds: Dataset, factionId: string): Detachment[] {
  return ds.detachments.byFaction(factionId).slice().sort((a, b) => a.name.localeCompare(b.name));
}

/** Stratagems of the detachment the target unit can be chosen for in `phase`. */
export function defenderStratagems(ds: Dataset, unit: UnitView, detachmentId: string, phase: Phase): StratagemChoice[] {
  const out: StratagemChoice[] = [];
  for (const entry of ds.eligibleAbilities({ unitId: unit.id, factionId: unit.factionId, detachmentId }, phase)) {
    if (entry.source.kind !== "detachment-stratagem") continue;
    const stratagem = ds.stratagems.get(entry.source.stratagemId);
    out.push({ id: entry.source.stratagemId, name: stratagem?.name ?? entry.ability.name, cpCost: entry.source.cpCost });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

/** Enhancements of the detachment the target unit can take, counting the keywords its list gives it. */
export function defenderEnhancements(ds: Dataset, unit: UnitView, detachmentId: string, grantedKeywords: readonly string[] = []): Enhancement[] {
  const seen = new Set<string>();
  return [...ds.enhancements]
    .filter((enhancement) => {
      if (enhancement.detachment_id !== detachmentId || seen.has(enhancement.id)) return false;
      seen.add(enhancement.id);
      return canTakeEnhancement(ds, enhancement, unit, grantedKeywords);
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * The target's defensive buffs: its army, detachment and own abilities, the opted-in Stratagems,
 * its Enhancement and the optional abilities the build turns on, read with the target's wargear,
 * as the damage matrix reads them. Its printed rules for wargear it does not carry do not apply. A
 * choice that no longer fits the unit (another detachment, an ineligible bearer, a lever no longer
 * offered) contributes nothing. Throws when the turned-on levers exceed a pool's allowance.
 */
/**
 * The defensive rules a CHARACTER leading `unit` keeps on its own model (rule 19.04): those it and
 * its Enhancement (`build.leaderEnhancementId`) have alone that do not reach the attached unit, such
 * as a personal invulnerable save or -1 Damage, and those of its Enhancement's optional abilities
 * the build turns on (`build.leverOverrides`). They apply only to the leader's allocation group. Its
 * printed rules for wargear its out-of-the-box loadout leaves out, such as a storm shield it can
 * only take as an option, do not apply.
 */
export function leaderOwnDefences(ds: Dataset, unit: UnitView, leader: UnitView, build: DefenderBuild, context: EngineContext): Buff[] {
  const detachmentId = defenderDetachmentId(ds, unit, build);
  const unitWide = ds.defensiveBuffsFor({ unitId: unit.id, factionId: unit.factionId, detachmentId, attachedUnitIds: [leader.id] }, context);
  const bodyguardOnly = new Set(bodyguardOnlyDefences(ds, unit, unitWide));
  const shared = new Set(unitWide.filter((buff) => !bodyguardOnly.has(buff)).map((buff) => JSON.stringify(buff.contribution)));
  const led = { ...build, attachedUnitIds: [leader.id] };
  const leaderWargear = baseWargear(ds, leader.raw, 1);
  const levers = leaderEnhancementLevers(ds, unit, led, context).filter(({ lever }) => leverIsOn(lever, build.leverOverrides));
  for (const buff of [...leaderEnhancementBuffs(ds, unit, led, context, "attached"), ...levers.flatMap(({ lever }) => lever.buffs)]) {
    shared.add(JSON.stringify(buff.contribution));
  }
  return [
    // The leader's printed wargear rules apply only for the items its out-of-the-box loadout carries.
    ...equippedBuffs(leader.raw, new Map(Object.entries(leaderWargear)), ds.defensiveBuffsFor({ unitId: leader.id, factionId: leader.factionId, detachmentId }, { ...context, targetWargear: leaderWargear })),
    ...leaderEnhancementBuffs(ds, unit, led, context, "own"),
    ...levers.flatMap(({ own }) => own),
  ].filter((buff) => !shared.has(JSON.stringify(buff.contribution)));
}

/**
 * Those of the target's `buffs` that its CHARACTER leader does not share: the Bodyguard's printed
 * wargear rules that reach only their bearer, since the leader carries none of the Bodyguard's items.
 */
export function bodyguardOnlyDefences(ds: Dataset, unit: UnitView, buffs: readonly Buff[]): Buff[] {
  const rules = bearerOnlyRules(ds, unit.raw);
  return buffs.filter(({ source }) => source.kind === "ability" && rules.has(source.abilityId)
    && (source.abilityKind === "unit" || (source.abilityKind === "attached" && source.sourceUnitId === unit.id)));
}

/** Target models carrying one wargear item, and the bearer-only rules of it that reach them. */
export type BearerGroup = { wargearId: string; models: number; buffs: Buff[] };

/**
 * The target's models that carry an item with bearer-only rules (see `bearerOnlyRules`) while
 * others do not, one group for each item: {@link defenderBuffs} leaves those rules off the unit,
 * and the exact allocation gives them to these models as allocation groups of their own (05.04).
 * None when some model would carry two of the items, which the groups cannot tell apart.
 */
export function bearerGroups(ds: Dataset, unit: UnitView, build: DefenderBuild, baseContext: EngineContext): BearerGroup[] {
  const targetWargear = build.wargear ?? defaultTargetWargear(ds, unit, targetModels(unit, build));
  const counts = new Map(Object.entries(targetWargear));
  const models = targetModels(unit, build);
  const rules = bearerOnlyRules(ds, unit.raw);
  const byItem = new Map<string, Buff[]>();
  for (const buff of equippedBuffs(unit.raw, counts, buildBuffs(ds, unit, build, { ...baseContext, targetWargear }))) {
    const { source } = buff;
    if (source.kind !== "ability" || !(source.abilityKind === "unit" || (source.abilityKind === "attached" && source.sourceUnitId === unit.id))) continue;
    const wargearId = rules.get(source.abilityId);
    const carried = wargearId === undefined ? 0 : counts.get(wargearId) ?? 0;
    if (wargearId !== undefined && carried > 0 && carried < models) byItem.set(wargearId, [...(byItem.get(wargearId) ?? []), buff]);
  }
  const groups = [...byItem].sort(([left], [right]) => left.localeCompare(right))
    .map(([wargearId, buffs]) => ({ wargearId, models: counts.get(wargearId)!, buffs }));
  return groups.reduce((sum, group) => sum + group.models, 0) > models ? [] : groups;
}

export function defenderBuffs(ds: Dataset, unit: UnitView, build: DefenderBuild, baseContext: EngineContext): Buff[] {
  const targetWargear = build.wargear ?? defaultTargetWargear(ds, unit, targetModels(unit, build));
  const context: EngineContext = { ...baseContext, targetWargear };
  const always = targetEquippedBuffs(ds, unit.raw, new Map(Object.entries(targetWargear)), targetModels(unit, build), buildBuffs(ds, unit, build, context));
  const levers = defenderLevers(ds, unit, build, baseContext);
  const on = new Set(levers.buffs.filter((lever) => leverIsOn(lever, build.leverOverrides)).map((lever) => lever.id));
  if (on.size === 0) return always;
  if (!isLegalLeverSelection(levers.buffs, levers.groups, on)) {
    throw new Error("the defender's selected abilities exceed an allowance");
  }
  return [...always, ...levers.buffs.filter((lever) => on.has(lever.id)).flatMap((lever) => lever.buffs)];
}

/**
 * The target's optional abilities as levers: the activatable levers of the abilities
 * {@link defenderBuffs} walks (an optional ability, a usage-limited activation, a choice) and of
 * its Enhancement, read with the target's wargear. A lever behind an undecided condition appears
 * once that condition is answered true in the context's `conditionFacts`; a lever whose every
 * buff comes from wargear the target does not carry is left out. A lever of an opted-in Stratagem
 * is on by default, since opting in already declares its use; every other lever is off.
 */
export function defenderLevers(ds: Dataset, unit: UnitView, build: DefenderBuild, baseContext: EngineContext): DefenderLevers {
  const targetWargear = build.wargear ?? defaultTargetWargear(ds, unit, targetModels(unit, build));
  const context: EngineContext = { ...baseContext, targetWargear };
  const detachmentId = defenderDetachmentId(ds, unit, build);
  const { buffs, groups } = ds.defensiveLeversFor(
    { unitId: unit.id, factionId: unit.factionId, detachmentId, optedInStratagemIds: [...build.stratagemIds], attachedUnitIds: [...(build.attachedUnitIds ?? [])] },
    context,
  );
  const levers = [...buffs];
  const pools = [...groups];
  const enhancement = enhancementAbility(ds, unit, detachmentId, build.enhancementId, build.keywordOverrides);
  if (enhancement) {
    const source: BuffSource = { kind: "ability", abilityId: enhancement.id, abilityKind: "unit" };
    for (const act of enhancement.describeBuffs(source, enhancementContext(unit, context), "target").activatable) {
      if (act.capRaise || act.requiresOption || act.excludesOption || levers.some((lever) => lever.id === act.id)) continue;
      levers.push({
        id: act.id,
        label: `${enhancement.name} — ${act.label}`,
        buffs: act.buffs,
        enabled: false,
        source,
        ...(act.group ? { group: act.group.id } : {}),
        ...(act.groups?.length ? { groups: act.groups.map((group) => group.id) } : {}),
        ...(act.requires ? { requires: act.requires } : {}),
      });
      for (const group of [...(act.group ? [act.group] : []), ...(act.groups ?? [])]) {
        if (!pools.some((pool) => pool.id === group.id)) {
          pools.push({ id: group.id, abilityId: enhancement.id, label: enhancement.name, maxActivations: group.maxActivations });
        }
      }
    }
  }
  for (const { lever, pools: leaderPools } of leaderEnhancementLevers(ds, unit, build, context)) {
    levers.push(lever);
    for (const pool of leaderPools) if (!pools.some((other) => other.id === pool.id)) pools.push(pool);
  }
  const carried = new Map(Object.entries(targetWargear));
  const equipped = levers
    .map((lever) => ({ ...lever, buffs: targetEquippedBuffs(ds, unit.raw, carried, targetModels(unit, build), lever.buffs) }))
    .filter((lever, index) => lever.buffs.length > 0 || levers[index].buffs.length === 0);
  for (const lever of equipped) {
    if (lever.source.kind === "ability" && lever.source.abilityKind === "detachment-stratagem") lever.enabled = true;
  }
  return { buffs: equipped, groups: pools.filter((pool) => equipped.some((lever) => lever.group === pool.id || lever.groups?.includes(pool.id))) };
}

/** Whether a lever is on: the defender's choice in `overrides`, else the lever's default. */
export function leverIsOn(lever: StackableBuff, overrides: DefenderBuild["leverOverrides"]): boolean {
  return overrides?.[lever.id] ?? lever.enabled;
}

/**
 * The defending unit's undecided leaf conditions, for the abilities {@link defenderBuffs} walks.
 * The build's Enhancement is read the same way, as a target-perspective ability.
 */
export function defenderNeeds(ds: Dataset, unit: UnitView, build: DefenderBuild, baseContext: EngineContext): AbilityNeed[] {
  const context: EngineContext = { ...baseContext, targetWargear: build.wargear ?? defaultTargetWargear(ds, unit, targetModels(unit, build)) };
  const detachmentId = defenderDetachmentId(ds, unit, build);
  const needs = ds.defensiveNeedsFor(
    { unitId: unit.id, factionId: unit.factionId, detachmentId, optedInStratagemIds: [...build.stratagemIds], attachedUnitIds: [...(build.attachedUnitIds ?? [])] },
    context,
  );
  const ability = enhancementAbility(ds, unit, detachmentId, build.enhancementId, build.keywordOverrides);
  if (!ability) return needs;
  const { unsupported } = ability.describeBuffs({ kind: "ability", abilityId: ability.id, abilityKind: "unit" }, enhancementContext(unit, context), "target");
  return [...needs, ...unsupported.flatMap((item) => (item.needs ?? []).map((need) => ({ ...need, abilityId: ability.id, label: ability.name })))];
}

function buildBuffs(ds: Dataset, unit: UnitView, build: DefenderBuild, context: EngineContext): Buff[] {
  const detachmentId = defenderDetachmentId(ds, unit, build);
  const buffs = ds.defensiveBuffsFor(
    { unitId: unit.id, factionId: unit.factionId, detachmentId, optedInStratagemIds: [...build.stratagemIds], attachedUnitIds: [...(build.attachedUnitIds ?? [])] },
    context,
  );
  const ability = enhancementAbility(ds, unit, detachmentId, build.enhancementId, build.keywordOverrides);
  const leader = leaderEnhancementBuffs(ds, unit, build, context, "attached");
  if (!ability) return [...buffs, ...leader];
  const source: BuffSource = { kind: "ability", abilityId: ability.id, abilityKind: "unit" };
  return [...buffs, ...ability.getBuffs(source, enhancementContext(unit, context), "target"), ...leader];
}

/**
 * The buffs of the Enhancement the CHARACTER leading `unit` carries, when it can take it from the
 * build's detachment: read as an attached member's (`"attached"`), only its effects on the whole
 * unit, which rule 19.04 lets reach it; read as its own (`"own"`), every effect, its model's too.
 */
function leaderEnhancementBuffs(ds: Dataset, unit: UnitView, build: DefenderBuild, context: EngineContext, as: "attached" | "own"): Buff[] {
  const read = leaderEnhancementRead(ds, unit, build, context, as);
  return read ? read.ability.getBuffs(read.source, read.context, "target") : [];
}

/** The leader's Enhancement, with the source and context {@link leaderEnhancementBuffs} reads it under. */
function leaderEnhancementRead(ds: Dataset, unit: UnitView, build: DefenderBuild, context: EngineContext, as: "attached" | "own") {
  const leaderId = build.attachedUnitIds?.[0];
  if (!leaderId || !build.leaderEnhancementId) return undefined;
  const leader = ds.units.getInFaction(leaderId, unit.factionId) ?? ds.units.getAny(leaderId);
  if (!leader) return undefined;
  const ability = enhancementAbility(ds, leader, defenderDetachmentId(ds, unit, build), build.leaderEnhancementId);
  if (!ability) return undefined;
  const source: BuffSource = as === "attached"
    ? { kind: "ability", abilityId: ability.id, abilityKind: "attached", sourceUnitId: leader.id }
    : { kind: "ability", abilityId: ability.id, abilityKind: "unit" };
  return { leader, ability, source, context: enhancementContext(as === "attached" ? unit : leader, context) };
}

/** An id the leader's Enhancement levers take, apart from the unit's own levers of the same ability. */
const LEADER_LEVER = "leader:";

/**
 * The optional abilities of the leader's Enhancement as levers on the attached unit: each lever's
 * `buffs` are its effects on the whole unit, and `own` every effect it has, its bearer's too, which
 * {@link leaderOwnDefences} gives the leader's model.
 */
function leaderEnhancementLevers(ds: Dataset, unit: UnitView, build: DefenderBuild, context: EngineContext): Array<{ lever: StackableBuff; own: Buff[]; pools: StackableBuffGroup[] }> {
  const shared = leaderEnhancementRead(ds, unit, build, context, "attached");
  const own = leaderEnhancementRead(ds, unit, build, context, "own");
  if (!shared || !own) return [];
  const onUnit = shared.ability.describeBuffs(shared.source, shared.context, "target").activatable;
  return own.ability.describeBuffs(own.source, own.context, "target").activatable
    .filter((act) => !act.capRaise && !act.requiresOption && !act.excludesOption)
    .map((act) => {
      const groups = [...(act.group ? [act.group] : []), ...(act.groups ?? [])];
      return {
        lever: {
          id: LEADER_LEVER + act.id,
          label: `${own.leader.name}: ${own.ability.name} — ${act.label}`,
          buffs: onUnit.find((other) => other.id === act.id)?.buffs ?? [],
          enabled: false,
          source: shared.source,
          ...(act.group ? { group: LEADER_LEVER + act.group.id } : {}),
          ...(act.groups?.length ? { groups: act.groups.map((group) => LEADER_LEVER + group.id) } : {}),
          ...(act.requires ? { requires: act.requires } : {}),
        },
        own: act.buffs,
        pools: groups.map((group) => ({ id: LEADER_LEVER + group.id, abilityId: own.ability.id, label: `${own.leader.name}: ${own.ability.name}`, maxActivations: group.maxActivations })),
      };
    });
}

/** The build's detachment, when it is one of the unit's faction: another faction's rules never reach the unit. */
function defenderDetachmentId(ds: Dataset, unit: UnitView, build: DefenderBuild): string | undefined {
  return build.detachmentId && ds.detachments.getInFaction(build.detachmentId, unit.factionId) ? build.detachmentId : undefined;
}

/** The ability of the build's Enhancement, when the detachment offers it and the unit can take it. */
function enhancementAbility(ds: Dataset, unit: UnitView, detachmentId: string | undefined, enhancementId: string | null, grantedKeywords: readonly string[] = []) {
  if (!detachmentId || !enhancementId) return undefined;
  const enhancement = defenderEnhancements(ds, unit, detachmentId, grantedKeywords).find((item) => item.id === enhancementId);
  if (!enhancement?.ability_id) return undefined;
  return ds.abilities.getInFaction(enhancement.ability_id, unit.factionId) ?? ds.abilities.getAny(enhancement.ability_id);
}

/** The context an Enhancement on the target is read under: the target's id and keywords. */
function enhancementContext(unit: UnitView, context: EngineContext): EngineContext {
  const keywords = [...unit.keywords, ...unit.factionKeywords].map((keyword) => keyword.toLowerCase());
  return { ...context, targetUnitId: context.targetUnitId ?? unit.id, targetKeywords: context.targetKeywords ?? keywords };
}

/**
 * Units of the faction with an ability that can reach another unit, so they can support the
 * combined unit from nearby; the combined unit's own members are excluded.
 */
export function supportProviders(ds: Dataset, factionId: string, memberIds: readonly string[]): UnitView[] {
  const members = new Set(memberIds);
  const seen = new Set<string>();
  return ds.units.byFaction(factionId)
    .filter((unit) => {
      if (members.has(unit.id) || seen.has(unit.id)) return false;
      seen.add(unit.id);
      return unit.abilities.some((ability) => reachesOtherUnits(ability.raw.effect));
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** The chosen support units that are still providers for the combined unit. */
export function activeSupport(ds: Dataset, factionId: string | null, memberIds: readonly string[], chosen: readonly string[]): string[] {
  if (!factionId || chosen.length === 0) return [];
  const providers = new Set(supportProviders(ds, factionId, memberIds).map((unit) => unit.id));
  return chosen.filter((id) => providers.has(id));
}
