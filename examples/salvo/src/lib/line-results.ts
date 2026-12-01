/**
 * Each weapon line's attributed crunch: the models firing it, the buffs they attack with and the
 * leave-one-out attribution of every stage.
 */
import {
  DAMAGE_DEALT_MEASURES,
  allocateAttached,
  allocateSequence,
  type AllocationSequenceOutput,
  type AttachedAllocationOutput,
  attributeStages,
  crunchModel,
  loadoutHitModifier,
  profileApplicableBuffs,
  profileEngineInput,
  stageDistributions,
  type AttributedStage,
  type StageDistributions,
  type Buff,
  type Dataset,
  type EngineContext,
  type EngineInput,
  type Unit,
} from "@alpaca-software/40kdc-data";

import { aggregateStages, stageOf, targetWounds, withExactKills } from "./projection-model.js";
import { lineRows, type LineRow, type LineSelection, type WeaponLine } from "./weapon-lines.js";

/**
 * Models on one line whose wargear rules differ from the line's other models: `bearer` names the
 * wargear whose bearer-only rules reach them (empty for the models without any), and `rerollOne`
 * marks the group that spends the unit's re-roll-one permissions.
 */
export type LineGroup = { models: number; bearer: string[]; rerollOne?: true; attributed: AttributedStage[] };

/**
 * A line's crunch. `groups` is present when its models attack with different buffs; `attributed`
 * is then their sum, as the combined row sums lines.
 */
export type LineResult = WeaponLine & {
  models: number;
  attributed: AttributedStage[];
  groups?: LineGroup[];
  /** The engine inputs the line was crunched from, one per group, for the exact allocation. */
  inputs?: EngineInput[];
  error?: string;
};

/**
 * The buffs one row of models attacks with, as the damage matrix attributes the row: a bearer-only
 * wargear rule only for the models carrying that wargear, re-roll-one permissions only on the row
 * that spends them.
 */
function rowBuffs(buffs: readonly Buff[], row: LineRow): Buff[] {
  return profileApplicableBuffs(buffs, row).filter((buff) => buff.contribution.type !== "reroll-one" || row.rerollOne === true);
}

/** The wargear whose bearer-only rules are among `buffs`. */
function bearerWargear(buffs: readonly Buff[]): string[] {
  const ids = buffs.flatMap((buff) =>
    buff.source.kind === "ability" && buff.applicableWhen?.modelScoped === true && buff.source.wargearId !== undefined ? [buff.source.wargearId] : []);
  return [...new Set(ids)].sort();
}

/**
 * `rows` merged into the groups that attack with the same buffs, models without a bearer-only rule
 * first.
 */
function buffGroups(buffs: readonly Buff[], rows: readonly LineRow[]): { models: number; buffs: Buff[]; rerollOne?: true }[] {
  const groups = new Map<string, { models: number; buffs: Buff[]; rerollOne?: true }>();
  for (const row of rows) {
    const kept = rowBuffs(buffs, row);
    const rerollOne = row.rerollOne === true && kept.some((buff) => buff.contribution.type === "reroll-one");
    const key = `${kept.map((buff) => buffs.indexOf(buff)).join(",")}|${rerollOne}`;
    const group = groups.get(key);
    if (group) group.models += row.count;
    else groups.set(key, { models: row.count, buffs: kept, ...(rerollOne ? { rerollOne: true as const } : {}) });
  }
  return [...groups.values()].sort((a, b) =>
    bearerWargear(a.buffs).length - bearerWargear(b.buffs).length || Number(a.rerollOne ?? false) - Number(b.rerollOne ?? false));
}

/** What sets a group apart: the wargear its bearer-only rules come from, and its re-roll-one permissions. */
export function lineGroupLabel(ds: Dataset, group: Pick<LineGroup, "bearer" | "rerollOne">): string {
  const parts = [
    ...(group.bearer.length > 0 ? [`with ${group.bearer.map((id) => ds.wargear.get(id)?.name ?? id).join(", ")}`] : []),
    ...(group.rerollOne ? ["re-roll one"] : []),
  ];
  return parts.length > 0 ? parts.join(", ") : "others";
}

/**
 * A CHARACTER leading the target: its unit (see `leaderTarget`), the defensive rules it keeps on
 * its own model, which only its attacks take, and the target's defences it does not share (see
 * `bodyguardOnlyDefences`), which its attacks leave out.
 */
export type AttachedLeader = { unit: Unit; buffs: readonly Buff[]; bodyguardOnly?: readonly Buff[] };

/** Bodyguard models whose wargear's bearer-only rules (`buffs`) the rest of the unit lacks. */
export type TargetBearers = readonly { models: number; buffs: readonly Buff[] }[];

/**
 * Exact allocation of `inputs` in turn into the target, split into its allocation groups (05.04):
 * the Bodyguard models without bearer-only wargear rules, then one group for each item's
 * `bearers` with its rules, then with a `leader` its CHARACTER model, which takes attacks once
 * the Bodyguard is destroyed, or first from a line with [PRECISION]. The bearers come after the
 * rest of the Bodyguard, the order a defender declares to keep its wargear. Every group takes
 * each attack with the whole unit's keywords and model count, so an Anti or Hunter rule against
 * the CHARACTER's keywords applies to the whole unit and Blast counts every model.
 */
function allocateVolley(ds: Dataset, inputs: readonly EngineInput[], leader: AttachedLeader | null, bearers: TargetBearers = []): AllocationSequenceOutput | AttachedAllocationOutput {
  if (!leader && bearers.length === 0) return allocateSequence(inputs, ds);
  const bodyguardOnly = new Set(leader?.bodyguardOnly ?? []);
  const carrying = bearers.reduce((sum, group) => sum + group.models, 0);
  const groups = (input: EngineInput): EngineInput[] => {
    const models = input.target.modelCount ?? input.target.unit.model_count?.min ?? 1;
    const unit = leader ? { ...input.target.unit, keywords: leader.unit.keywords } : input.target.unit;
    const context = { ...input.context, targetModelCount: input.context.targetModelCount ?? models };
    const bodyguard = (modelCount: number, buffs: readonly Buff[]): EngineInput => ({ ...input, context, target: { ...input.target, unit, modelCount }, buffs: [...input.buffs, ...buffs] });
    return [
      ...(models > carrying ? [bodyguard(models - carrying, [])] : []),
      ...bearers.map((group) => bodyguard(group.models, group.buffs)),
      ...(leader ? [{ ...input, context, target: { unit: leader.unit, profileIndex: 0, modelCount: 1 }, buffs: [...input.buffs.filter((buff) => !bodyguardOnly.has(buff)), ...leader.buffs] }] : []),
    ];
  };
  const lines = inputs.map(groups);
  const bodyguardGroups = (lines[0]?.length ?? 1) - (leader ? 1 : 0);
  return allocateAttached(lines, [...Array.from({ length: bodyguardGroups }, () => ({ character: false })), ...(leader ? [{ character: true }] : [])], ds);
}

/**
 * A line's models killed from the exact allocation of its groups in turn, counting a leader the
 * target has: the expected-value stages count a damaged model as part of a kill. Its damage dealt
 * stays the expected value the loadout scoring ranks lines by. Kept as they are when the allocation
 * refuses the line (too many attacks, or a rule it does not model).
 */
function exactKills(ds: Dataset, stages: AttributedStage[], inputs: readonly EngineInput[], leader: AttachedLeader | null, bearers: TargetBearers = []): AttributedStage[] {
  try {
    return withExactKills(stages, { modelsKilled: allocateVolley(ds, inputs, leader, bearers).modelsDestroyed });
  } catch {
    return stages;
  }
}

/** Several groups' stages as one line's: their sum, with each group's engine detail kept. */
function sumGroups(ds: Dataset, groups: readonly LineGroup[], target: { unit: Unit; modelCount: number }, input: EngineInput | undefined): AttributedStage[] {
  const profileW = target.unit.profiles?.[0]?.W;
  const W = typeof profileW === "number" ? profileW : 0;
  return aggregateStages(groups, input ? targetWounds(W, input.buffs, input.context) : W, target.modelCount).map((stage) => stage.name === "models-killed"
    ? stage
    : {
      ...stage,
      detail: groups
        .map((group) => `${group.models} ${lineGroupLabel(ds, group)}: ${stageOf(group.attributed, stage.name)?.detail ?? ""}`)
        .join("; "),
    });
}

/**
 * One weapon line crunched with the models firing it, with the leave-one-out attribution of each
 * stage. The engine input is the one the loadout scoring used, including the owner's Big Guns
 * Never Tire Hit roll modifier. With `rows`, each row's models attack with the buffs that reach
 * them (see {@link rowBuffs}), and rows whose buffs differ are crunched apart as the line's
 * `groups`; without `rows`, every model attacks with all of `buffs`.
 */
export function crunchLine(input: {
  ds: Dataset;
  line: WeaponLine;
  owner: Unit | undefined;
  models: number;
  target: { unit: Unit; modelCount: number };
  /** A CHARACTER leading the target, which the line's exact kills count. */
  leader?: AttachedLeader | null;
  /** The target's bearers of bearer-only wargear rules, which the line's exact kills allocate apart. */
  bearers?: TargetBearers;
  buffs: readonly Buff[];
  context: EngineContext;
  rows?: readonly LineRow[];
}): LineResult {
  const { ds, line, owner, models, context } = input;
  if (models <= 0) return { ...line, models, attributed: [], error: "no models carry this weapon" };
  const inputs: EngineInput[] = [];
  const crunchModels = (modelsFiring: number, buffs: readonly Buff[]) => {
    const profile = line.weaponRaw.profiles[line.profileIndex];
    const engineInput = profileEngineInput({
      weapon: line.weaponRaw,
      profileIndex: line.profileIndex,
      target: input.target,
      modelsFiring,
      buffs: [...buffs],
      context,
      hitModifier: owner && profile ? loadoutHitModifier(owner, profile, context) : 0,
    });
    inputs.push(engineInput);
    return attributeStages(engineInput, ds, { measures: DAMAGE_DEALT_MEASURES });
  };
  try {
    const groups = input.rows ? buffGroups(input.buffs, input.rows) : [{ models, buffs: [...input.buffs] }];
    if (groups.length === 1) {
      const attributed = crunchModels(models, groups[0]!.buffs);
      return { ...line, models, attributed: exactKills(ds, attributed, inputs, input.leader ?? null, input.bearers), inputs };
    }
    const crunched: LineGroup[] = groups.map((group) => ({
      models: group.models,
      bearer: bearerWargear(group.buffs),
      ...(group.rerollOne ? { rerollOne: group.rerollOne } : {}),
      attributed: crunchModels(group.models, group.buffs),
    }));
    return { ...line, models, attributed: exactKills(ds, sumGroups(ds, crunched, input.target, inputs[0]), inputs, input.leader ?? null, input.bearers), groups: crunched, inputs };
  } catch (err) {
    return { ...line, models, attributed: [], error: (err as Error).message };
  }
}

/**
 * Every line crunched as the output pane shows it: a used line with the models the loadout scoring
 * fires it with, an unused one with every model carrying it, each split into the rows of
 * {@link lineRows}.
 */
export function crunchLines(input: {
  ds: Dataset;
  lines: readonly WeaponLine[];
  members: readonly { memberId: string; unit: { raw: Unit } }[];
  selection: LineSelection | null;
  carried: (line: WeaponLine) => number;
  target: { unit: Unit; modelCount: number };
  /** A CHARACTER leading the target, which each line's exact kills count. */
  leader?: AttachedLeader | null;
  /** The target's bearers of bearer-only wargear rules (see {@link crunchLine}). */
  bearers?: TargetBearers;
  buffsOf: (memberId: string) => readonly Buff[];
  contextOf: (memberId: string) => EngineContext;
}): LineResult[] {
  return input.lines.map((line) => {
    const models = input.selection?.firing.get(line.id) ?? input.carried(line);
    return crunchLine({
      ds: input.ds,
      line,
      owner: input.members.find((member) => member.memberId === line.ownerMemberId)?.unit.raw,
      models,
      target: input.target,
      leader: input.leader ?? null,
      ...(input.bearers ? { bearers: input.bearers } : {}),
      buffs: input.buffsOf(line.ownerMemberId),
      context: input.contextOf(line.ownerMemberId),
      rows: lineRows(input.selection, line, models),
    });
  });
}

/** The exact spread of one combined volley: models destroyed and wounds dealt, each by count. */
export type KillOdds = {
  /** Probability of exactly each number of models destroyed, from 0 to the unit's size. */
  modelsDestroyed: number[];
  /** Probability of exactly each number of wounds dealt, from 0 to the unit's total. */
  woundsDealt: number[];
  /** Expected models destroyed, which counts damage lost past a model's last wound. */
  expectedKilled: number;
  /** Expected wounds dealt. */
  expectedDealt: number;
  /** With a CHARACTER leading the target, the chance the volley destroys it. */
  leaderKilled?: number;
};

/**
 * The combined volley of `lines` as an exact distribution: every group of every line fires in the
 * order given, each into what the earlier ones left, so damage carried over to a damaged model and
 * damage lost to overkill both count. `error` explains a volley the exact allocation refuses
 * (too many attacks, or a rule it does not model).
 *
 * With a `leader` or `bearers`, the target is split into its allocation groups (see
 * {@link allocateVolley}), and the distributions count the CHARACTER as one model more.
 */
export function killOdds(ds: Dataset, lines: readonly LineResult[], leader: AttachedLeader | null = null, bearers: TargetBearers = []): KillOdds | { error: string } | null {
  const inputs = lines.flatMap((line) => line.inputs ?? []);
  if (inputs.length === 0) return null;
  try {
    const out = allocateVolley(ds, inputs, leader, bearers);
    return {
      modelsDestroyed: out.modelsDestroyedDistribution,
      woundsDealt: out.woundsDealtDistribution,
      expectedKilled: out.modelsDestroyed,
      expectedDealt: out.damageDealt,
      ...(leader && "groups" in out ? { leaderKilled: out.groups[out.groups.length - 1]!.modelsDestroyedDistribution[1] ?? 0 } : {}),
    };
  } catch (err) {
    return { error: (err as Error).message };
  }
}

/** One stage's exact spread: the probability of each count, index = count, and its mean. */
export type StageSpread = { distribution: number[]; mean: number } | { error: string };

const STAGES: ReadonlyArray<keyof StageDistributions> = ["attacks", "hits", "wounds", "unsaved", "damage", "after-fnp"];

/**
 * The exact spread of one stage over `lines`, whose attacks are independent. Attacks through damage
 * after Feel No Pain come from each group's attack model; damage dealt and models killed from the
 * exact allocation of the lines in turn, as {@link killOdds} counts them. `expected` is the value
 * the table shows: a spread whose mean differs from it would describe another number, so it is
 * refused rather than shown (the projection prices something the exact model does not).
 */
export function stageSpread(
  ds: Dataset,
  lines: readonly LineResult[],
  stage: AttributedStage["name"],
  expected: number | undefined,
  leader: AttachedLeader | null = null,
  bearers: TargetBearers = [],
): StageSpread {
  const inputs = lines.flatMap((line) => line.inputs ?? []);
  if (inputs.length === 0) return { error: "no attacks to spread" };
  const meanOf = (distribution: readonly number[]) => distribution.reduce((sum, p, k) => sum + p * k, 0);
  try {
    if (stage === "damage-dealt" || stage === "models-killed") {
      const out = allocateVolley(ds, inputs, leader, bearers);
      const distribution = stage === "models-killed" ? out.modelsDestroyedDistribution : out.woundsDealtDistribution;
      return { distribution, mean: meanOf(distribution) };
    }
    if (!STAGES.includes(stage as keyof StageDistributions)) return { error: `no spread for ${stage}` };
    let distribution = [1];
    for (const input of inputs) {
      const one = stageDistributions(crunchModel(input, ds).model)[stage as keyof StageDistributions];
      const next = new Array<number>(distribution.length + one.length - 1).fill(0);
      distribution.forEach((p, i) => { if (p !== 0) one.forEach((q, j) => { next[i + j]! += p * q; }); });
      distribution = next;
    }
    const mean = meanOf(distribution);
    if (expected !== undefined && Math.abs(mean - expected) > 1e-6 * Math.max(1, Math.abs(expected))) {
      return { error: "the projection prices something the exact spread does not model" };
    }
    return { distribution, mean };
  } catch (err) {
    return { error: (err as Error).message };
  }
}

/** A probability as a whole percentage; float sums leave certain and impossible outcomes a hair off. */
export function fmtChance(p: number): string {
  if (p <= 1e-9) return "0%";
  if (p >= 1 - 1e-9) return "100%";
  const v = p * 100;
  if (v < 1) return "<1%";
  if (v > 99) return ">99%";
  return `${Math.round(v)}%`;
}

/** The chance of destroying at least each number of models, from 1 up: `atLeast[k - 1]` is P(≥ k). */
export function atLeast(distribution: readonly number[]): number[] {
  const out: number[] = [];
  let tail = 0;
  for (let k = distribution.length - 1; k >= 1; k -= 1) {
    tail += distribution[k] ?? 0;
    out[k - 1] = Math.min(1, tail);
  }
  return out;
}
