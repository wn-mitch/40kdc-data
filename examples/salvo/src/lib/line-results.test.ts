import { describe, expect, it } from "vitest";
import {
  DAMAGE_DEALT,
  allocateSequence,
  attributeSelectedProfile,
  Dataset,
  profileApplicableBuffs,
  unitLoadoutDamage,
  validateCandidateLoadout,
  type Buff,
  type EngineContext,
} from "@alpaca-software/40kdc-data";

import { atLeast, crunchLines, killOdds, stageSpread, type AttachedLeader } from "./line-results.js";
import { enabledLeverBuffs, leaderTarget, memberLevers, memberUnits, memberWargear } from "./output-model.js";
import { stageOf } from "./projection-model.js";
import { defaultWeaponCount, lineId, lineRows, memberCounts, selectLines, weaponLines } from "./weapon-lines.js";

const ds = Dataset.embedded();
const target = { unit: ds.units.getAny("intercessor-squad")!.raw, modelCount: 5 };

/**
 * Five Nobz, one swapping its kustom shoota for Paired Krumpas: a wargear rule whose re-rolls the
 * dataset scopes to its bearer model, on a melee weapon (the kustom krumpa) every Nob carries.
 */
const MIXED = new Map([["kustom-krumpa", 5], ["kustom-shoota-nobz", 4], ["paired-krumpas", 1]]);

/**
 * Salvo's output pane, from the attacker's default levers (plus `extra` buffs) to its line results,
 * for one unit with `counts` (its default loadout when omitted).
 */
function salvoUnit(unitId: string, factionId: string, phase: EngineContext["phase"], counts?: ReadonlyMap<string, number>, extra: Buff[] = [], leader: AttachedLeader | null = null) {
  const attacker = { unitId, factionId, detachmentId: null, attachedUnitIds: [], supportUnitIds: [] };
  const [levers] = memberLevers(ds, attacker, { phase });
  const [member] = memberUnits(ds, factionId, [unitId]);
  counts ??= memberCounts(member!.loadout, member!.unit.weapons.map((weapon) => weapon.id), (weaponId) => defaultWeaponCount(member!.loadout, weaponId));
  const modelCount = member!.loadout.modelCount;
  const buffs = [...enabledLeverBuffs(levers!.levers.buffs, (lever) => lever.enabled), ...extra];
  const wargear = memberWargear({ ds, factionId, member: member!, counts, buffs, context: levers!.context });
  const selection = selectLines({
    ds,
    members: [{ memberId: unitId, loadout: member!.loadout, counts, grants: wargear.grants, buffs: wargear.buffs, context: levers!.context }],
    target,
    buffs,
    context: levers!.context,
  });
  const lines = weaponLines(
    [{ memberId: unitId, name: member!.unit.name, weapons: [...member!.unit.weapons.map((weapon) => weapon.raw), ...wargear.granted] }],
    phase === "fight" ? "melee" : "ranged",
  );
  const results = crunchLines({
    ds,
    lines,
    members: [member!],
    selection,
    carried: (line) => counts!.get(line.weaponId) ?? 0,
    target,
    leader,
    buffsOf: () => wargear.buffs,
    contextOf: () => levers!.context,
  });
  // The damage matrix's scoring of the same loadout, with its per-row buffs for attribution.
  const legality = validateCandidateLoadout({ unit: member!.unit.raw, modelCount, counts, loadout: member!.loadout.rules });
  const shared = unitLoadoutDamage({
    dataset: ds,
    unit: member!.unit.raw,
    modelCount,
    counts,
    target,
    buffs: wargear.buffs,
    context: levers!.context,
    groups: legality.groups,
    grants: wargear.grants,
  });
  const matrixBuffs = (row: (typeof shared.selected)[number]): Buff[] =>
    profileApplicableBuffs(wargear.buffs, row).filter((buff) => buff.contribution.type !== "reroll-one" || row.rerollOne === true);
  return { selection, results, shared, matrixBuffs, member: member!, context: levers!.context, buffs: wargear.buffs };
}

const salvoNobz = (phase: EngineContext["phase"], counts: ReadonlyMap<string, number>) => salvoUnit("nobz", "orks", phase, counts);

const dealt = (attributed: Parameters<typeof stageOf>[0]) => stageOf(attributed, DAMAGE_DEALT)!;

describe("model-scoped wargear rules on a shared weapon line", () => {
  it("re-rolls only the Paired Krumpas bearer's krumpa attacks, as the loadout scoring does", () => {
    const { selection, results, shared, buffs } = salvoNobz("fight", MIXED);
    expect(buffs.some((buff) => buff.applicableWhen?.modelScoped === true && buff.source.kind === "ability" && buff.source.wargearId === "paired-krumpas")).toBe(true);
    const used = results.filter((result) => selection.firing.has(result.id) && !result.error);
    const total = used.reduce((sum, result) => sum + dealt(result.attributed).expected, 0);
    expect(total).toBeCloseTo(shared.total, 9);
    expect(total).toBeCloseTo(selection.total, 9);
  });

  it("splits the krumpa line into its bearer and non-bearer groups, each attributed as the matrix attributes it", () => {
    const { results, shared, matrixBuffs, member, context } = salvoNobz("fight", MIXED);
    const krumpa = results.find((result) => result.id === lineId("nobz", "kustom-krumpa", 0))!;
    expect(krumpa.models).toBe(5);
    expect(krumpa.groups?.map((group) => [group.models, group.bearer])).toEqual([[4, []], [1, ["paired-krumpas"]]]);

    for (const group of krumpa.groups!) {
      const row = shared.selected.find((candidate) => candidate.weaponId === "kustom-krumpa" && candidate.count === group.models)!;
      const matrix = attributeSelectedProfile({ dataset: ds, unit: member.unit.raw, selected: row, target, buffs: matrixBuffs(row), context })!;
      const salvo = dealt(group.attributed);
      expect(salvo.expected).toBeCloseTo(row.damage, 9);
      expect(salvo.baseline).toBeCloseTo(matrix.baseline, 9);
      expect(salvo.lifts.map((lift) => [lift.source, lift.delta])).toEqual(matrix.lifts.map((lift) => [lift.source, lift.delta]));
    }
    // The line's own stages are its groups' sum, so the bearer's re-roll lift is all the line shows.
    const line = dealt(krumpa.attributed);
    expect(line.expected).toBeCloseTo(krumpa.groups!.reduce((sum, group) => sum + dealt(group.attributed).expected, 0), 9);
    expect(line.lifts.map((lift) => lift.delta)).toEqual(dealt(krumpa.groups![1]!.attributed).lifts.map((lift) => lift.delta));
  });

  it("splits an unused line's carriers by the model groups that carry it", () => {
    const { selection, results, member, buffs, context } = salvoNobz("fight", MIXED);
    const used = results.find((result) => result.id === lineId("nobz", "kustom-krumpa", 0))!;
    // The same loadout with the krumpa line left unused, as when the scoring prefers another weapon.
    const unused = { ...selection, firing: new Map(), rows: new Map() };
    const rows = lineRows(unused, used, 5);
    expect(rows.map((row) => [row.count, row.modelWargear?.includes("paired-krumpas") ?? false])).toEqual([[4, false], [1, true]]);
    const [shown] = crunchLines({
      ds,
      lines: [used],
      members: [member],
      selection: unused,
      carried: () => 5,
      target,
      buffsOf: () => buffs,
      contextOf: () => context,
    });
    expect(shown!.groups?.map((group) => [group.models, group.bearer])).toEqual([[4, []], [1, ["paired-krumpas"]]]);
    expect(dealt(shown!.attributed).expected).toBeCloseTo(dealt(used.attributed).expected, 9);

    // Carriers the groups do not account for cannot be told apart, so no bearer-only rule reaches them.
    expect(lineRows(unused, used, 3)).toEqual([{ count: 3, rerollOne: true }]);
  });

  it("keeps one group when no model carries the wargear", () => {
    const counts = new Map([["kustom-krumpa", 5], ["kustom-shoota-nobz", 5]]);
    const { results, shared } = salvoNobz("fight", counts);
    const krumpa = results.find((result) => result.id === lineId("nobz", "kustom-krumpa", 0))!;
    expect(krumpa.groups).toBeUndefined();
    expect(dealt(krumpa.attributed).expected).toBeCloseTo(shared.total, 9);
  });
});

describe("re-roll-one permissions across a unit's lines", () => {
  it("spend the permission once, on the row the loadout scoring gives it", () => {
    const rerollOne: Buff = { source: { kind: "manual", label: "re-roll one Hit roll" }, contribution: { type: "reroll-one", roll: "hit" } };
    const { selection, results, shared } = salvoUnit("defiler", "chaos-space-marines", "shooting", undefined, [rerollOne]);
    const used = results.filter((result) => selection.firing.has(result.id) && !result.error);
    expect(used.length).toBeGreaterThan(1);
    expect(shared.selected.filter((row) => row.rerollOne)).toHaveLength(1);
    expect(used.reduce((sum, result) => sum + dealt(result.attributed).expected, 0)).toBeCloseTo(shared.total, 9);
  });
});

describe("a line's kills", () => {
  it("are the exact allocation's, not damage dealt over Wounds", () => {
    // Intercessors have 2 Wounds: one damage on a model is half of the linear estimate's kill.
    const { selection, results } = salvoNobz("fight", MIXED);
    const used = results.filter((result) => selection.firing.has(result.id) && !result.error);
    expect(used.length).toBeGreaterThan(0);
    for (const result of used) {
      const killed = stageOf(result.attributed, "models-killed")!;
      expect(killed.expected).toBeCloseTo(allocateSequence(result.inputs!, ds).modelsDestroyed, 12);
      expect(killed.expected).toBeLessThan(Math.min(target.modelCount, dealt(result.attributed).expected / 2));
    }
  });
});

describe("kill odds of the combined volley", () => {
  it("chains every included group into one exact distribution", () => {
    const { selection, results } = salvoNobz("fight", MIXED);
    const used = results.filter((result) => selection.firing.has(result.id) && !result.error);
    const odds = killOdds(ds, used);
    if (odds === null || "error" in odds) throw new Error(`no odds: ${JSON.stringify(odds)}`);
    expect(odds.modelsDestroyed).toHaveLength(target.modelCount + 1);
    expect(odds.modelsDestroyed.reduce((sum, p) => sum + p, 0)).toBeCloseTo(1, 9);
    expect(odds.woundsDealt.reduce((sum, p) => sum + p, 0)).toBeCloseTo(1, 9);
    expect(odds.modelsDestroyed.reduce((sum, p, k) => sum + p * k, 0)).toBeCloseTo(odds.expectedKilled, 9);
    // Exact wounds dealt sit at or under the expected-value total, which never loses overkill.
    const meanWounds = odds.woundsDealt.reduce((sum, p, w) => sum + p * w, 0);
    const expected = used.reduce((sum, result) => sum + dealt(result.attributed).expected, 0);
    expect(meanWounds).toBeLessThanOrEqual(expected + 1e-9);
    // P(at least k) falls as k rises and starts at the chance of any kill.
    const tail = atLeast(odds.modelsDestroyed);
    expect(tail[0]).toBeCloseTo(1 - odds.modelsDestroyed[0]!, 9);
    tail.forEach((p, i) => { if (i > 0) expect(p).toBeLessThanOrEqual(tail[i - 1]! + 1e-12); });
  });

  it("allocates to a wargear's bearers after the rest of the squad, with their own rules", () => {
    const { selection, results } = salvoNobz("fight", MIXED);
    const used = results.filter((result) => selection.firing.has(result.id) && !result.error);
    const tail = (bearers: { models: number; buffs: Buff[] }[]) => {
      const odds = killOdds(ds, used, null, bearers);
      if (odds === null || "error" in odds) throw new Error(`no odds: ${JSON.stringify(odds)}`);
      expect(odds.modelsDestroyed).toHaveLength(target.modelCount + 1);
      return atLeast(odds.modelsDestroyed);
    };
    const whole = tail([]);
    // A bearer with nothing of its own is one more Intercessor: the groups change nothing.
    tail([{ models: 1, buffs: [] }]).forEach((p, k) => expect(p).toBeCloseTo(whole[k]!, 9));
    // One Intercessor with a 2+ invulnerable save, allocated last: the first four kills land on the
    // other four exactly as before, and only the fifth is harder.
    const invuln: Buff = { source: { kind: "manual", label: "Bearer" }, contribution: { type: "invulnerable-save", threshold: 2 } };
    const split = tail([{ models: 1, buffs: [invuln] }]);
    for (let k = 0; k < target.modelCount - 1; k += 1) expect(split[k]).toBeCloseTo(whole[k]!, 9);
    expect(split[target.modelCount - 1]!).toBeLessThan(whole[target.modelCount - 1]! - 0.01);
  });

  it("reports nothing to allocate when no line fires", () => {
    expect(killOdds(ds, [])).toBeNull();
  });

  it("reaches a leading CHARACTER after its Bodyguard, or first with [PRECISION]", () => {
    const bodyguard = { T: 5, Sv: 3, invuln: null, W: 2, modelCount: target.modelCount, fnp: null, keywords: ["Infantry", "Imperium"] };
    const captainUnit = leaderTarget(ds, "captain", bodyguard);
    expect(captainUnit?.profiles[0]).toMatchObject({ T: 5, W: 5, Sv: 3, invuln_sv: 4 });
    const captain = { unit: captainUnit!, buffs: [] };
    const odds = (lines: ReturnType<typeof salvoNobz>) => {
      const out = killOdds(ds, lines.results.filter((result) => lines.selection.firing.has(result.id) && !result.error), captain);
      if (out === null || "error" in out || out.leaderKilled === undefined) throw new Error(`no odds: ${JSON.stringify(out)}`);
      expect(out.modelsDestroyed).toHaveLength(target.modelCount + 2);
      expect(out.modelsDestroyed.reduce((sum, p) => sum + p, 0)).toBeCloseTo(1, 9);
      return { leader: out.leaderKilled, bodyguardWiped: atLeast(out.modelsDestroyed)[target.modelCount - 1]! };
    };
    // Without [PRECISION] the captain dies only in the outcomes that destroy all five Bodyguard first.
    const nobz = odds(salvoNobz("fight", MIXED));
    expect(nobz.leader).toBeLessThanOrEqual(nobz.bodyguardWiped + 1e-12);
    // Three Eliminators' bolt sniper rifles have [PRECISION]: the captain takes their wounds first.
    const loadout = new Map([["bolt-sniper-rifle-eliminator-squad", 3], ["bolt-pistol-eliminator-squad", 3]]);
    const snipers = odds(salvoUnit("eliminator-squad", "adeptus-astartes", "shooting", loadout));
    expect(snipers.leader).toBeGreaterThan(0.05);
    expect(snipers.leader).toBeGreaterThan(snipers.bodyguardWiped);
    // A line's own kills count the leader too: alone, the sniper line's Kill is its volley's.
    const led = salvoUnit("eliminator-squad", "adeptus-astartes", "shooting", loadout, [], captain);
    const line = led.results.find((result) => result.weaponId === "bolt-sniper-rifle-eliminator-squad")!;
    const alone = killOdds(ds, [line], captain);
    if (alone === null || "error" in alone) throw new Error(`no odds: ${JSON.stringify(alone)}`);
    expect(stageOf(line.attributed, "models-killed")!.expected).toBeCloseTo(alone.expectedKilled, 9);
    const unled = salvoUnit("eliminator-squad", "adeptus-astartes", "shooting", loadout).results.find((result) => result.weaponId === line.weaponId)!;
    expect(stageOf(unled.attributed, "models-killed")!.expected).not.toBeCloseTo(alone.expectedKilled, 3);
  });
});

describe("stage spreads", () => {
  it("spreads each stage exactly around the value the table shows", () => {
    const { results } = salvoUnit("intercessor-squad", "adeptus-astartes", "shooting");
    const line = results.find((result) => result.weaponId === "bolt-rifle-intercessor-squad" && !result.error && result.models > 0)!;
    const attacks = stageOf(line.attributed, "attacks")!.expected;
    const hits = stageOf(line.attributed, "hits")!.expected;
    // A fixed Attacks weapon without Sustained Hits: hits are binomial in the attacks.
    const spread = stageSpread(ds, [line], "hits", hits);
    if ("error" in spread) throw new Error(spread.error);
    const p = hits / attacks;
    const choose = (n: number, k: number): number => (k === 0 ? 1 : (choose(n, k - 1) * (n - k + 1)) / k);
    spread.distribution.forEach((q, k) => expect(q).toBeCloseTo(choose(attacks, k) * p ** k * (1 - p) ** (attacks - k), 12));
    for (const stage of ["attacks", "wounds", "unsaved", "damage", "after-fnp"] as const) {
      const out = stageSpread(ds, [line], stage, stageOf(line.attributed, stage)!.expected);
      if ("error" in out) throw new Error(`${stage}: ${out.error}`);
      expect(out.distribution.reduce((sum, q) => sum + q, 0)).toBeCloseTo(1, 12);
    }
    // A spread whose mean is not the table's value is refused, not shown.
    expect(stageSpread(ds, [line], "hits", hits + 1)).toHaveProperty("error");
    // Damage dealt and kills are the exact allocation's.
    const killed = stageSpread(ds, [line], "models-killed", undefined);
    if ("error" in killed) throw new Error(killed.error);
    expect(killed.mean).toBeCloseTo(allocateSequence(line.inputs!, ds).modelsDestroyed, 12);
  });
});
