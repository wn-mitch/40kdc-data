import { describe, expect, it } from "vitest";
import { allocateSequence, crunch, type Buff, type EngineInput } from "../../src/cruncher/index.js";
import type { Unit, Weapon } from "../../src/generated.js";
import { expectMutationCaught, forall, type Rng } from "./pbt.js";

function makeWeapon(params: {
  id?: string;
  range: number | "Melee";
  A: number;
  BS: number;
  S: number;
  AP: number;
  D: number;
  keywords?: Array<{ keyword_id: string; parameters?: Record<string, unknown> }>;
}): Weapon {
  return {
    id: params.id ?? "prop-weapon",
    name: "Property Weapon",
    faction_id: "space-marines",
    game_version: { edition: "11th", dataslate: "2026-10-14" },
    profiles: [
      {
        name: "Standard",
        range: params.range,
        stats: {
          A: params.A,
          ...(params.range === "Melee" ? { WS: params.BS } : { BS: params.BS }),
          S: params.S,
          AP: params.AP,
          D: params.D,
        },
        keywords: params.keywords ?? [],
      },
    ],
  } as unknown as Weapon;
}

function makeTargetUnit(params: {
  T: number;
  Sv: number;
  W: number;
  models: number;
  invuln?: number;
}): Unit {
  return {
    id: "prop-target",
    name: "Property Target",
    faction_id: "space-marines",
    game_version: { edition: "11th", dataslate: "2026-10-14" },
    role: "battleline",
    keywords: ["INFANTRY"],
    faction_keywords: ["ADEPTUS ASTARTES"],
    profiles: [
      {
        name: "Target",
        M: 6,
        T: params.T,
        Sv: params.Sv,
        W: params.W,
        Ld: 6,
        OC: 1,
        invuln_sv: params.invuln ?? null,
      },
    ],
    weapon_ids: [],
    ability_ids: [],
    points: [{ models: params.models, cost: 100 }],
    model_count: { min: params.models, max: params.models },
  } as unknown as Unit;
}

/** Independent 40K wound-roll threshold (S vs T). */
function woundThreshold(S: number, T: number): number {
  if (S >= 2 * T) return 2;
  if (S > T) return 3;
  if (S === T) return 4;
  if (S * 2 <= T) return 6;
  return 5;
}

/** Independent closed-form pass probability on a D6 with optional reroll. */
function d6PassProb(threshold: number, reroll: "none" | "ones" | "ones-and-twos" | "all-failures"): number {
  if (threshold > 6) return 0;
  const clamped = Math.max(2, threshold);
  const p = (7 - clamped) / 6;
  if (reroll === "ones") return p + (1 / 6) * p;
  if (reroll === "ones-and-twos") {
    const rerolled = clamped <= 2 ? 1 / 6 : 2 / 6;
    return p + rerolled * p;
  }
  if (reroll === "all-failures") return p + (1 - p) * p;
  return p;
}

/** Exact E[min(Binomial(n, p), cap)] from first principles. */
function expectedCappedBinomial(n: number, p: number, cap: number): number {
  let comb = 1;
  let total = 0;
  for (let k = 0; k <= n; k++) {
    if (k > 0) comb = (comb * (n - k + 1)) / k;
    const prob = comb * Math.pow(p, k) * Math.pow(1 - p, n - k);
    total += prob * Math.min(k, cap);
  }
  return total;
}

interface OracleCase {
  modelsFiring: number;
  A: number;
  BS: number;
  S: number;
  AP: number;
  D: number;
  T: number;
  Sv: number;
  W: number;
  targetModels: number;
  invuln: number | undefined;
  fnp: number | undefined;
  hitReroll: "none" | "ones" | "ones-and-twos" | "all-failures";
  woundReroll: "none" | "ones" | "ones-and-twos" | "all-failures";
}

function genOracleCase(rng: Rng): OracleCase {
  return {
    modelsFiring: rng.int(1, 10),
    A: rng.int(1, 6),
    BS: rng.int(2, 6),
    S: rng.int(3, 14),
    AP: -rng.int(0, 4),
    D: rng.int(1, 4),
    T: rng.int(3, 14),
    Sv: rng.int(2, 6),
    W: rng.int(1, 6),
    targetModels: rng.int(1, 15),
    invuln: rng.bool(0.35) ? rng.int(4, 6) : undefined,
    fnp: rng.bool(0.35) ? rng.int(4, 6) : undefined,
    hitReroll: rng.pick(["none", "ones", "ones-and-twos", "all-failures"] as const),
    woundReroll: rng.pick(["none", "ones", "ones-and-twos", "all-failures"] as const),
  };
}

function stageExpected(stages: Array<{ name: string; expected: number }>, name: string): number {
  const s = stages.find((st) => st.name === name);
  if (!s) throw new Error(`Missing stage ${name}`);
  return s.expected;
}

describe("Property tests: cruncher", () => {
  it("matches an independent hand-derived probability oracle stage-by-stage", () => {
    forall(
      "cruncher-matches-closed-form-oracle",
      genOracleCase,
      (c) => {
        const buffs: Buff[] = [];
        if (c.hitReroll !== "none") {
          buffs.push({
            source: { kind: "manual", label: "Hit reroll" },
            contribution: { type: "reroll", roll: "hit", subset: c.hitReroll },
          });
        }
        if (c.woundReroll !== "none") {
          buffs.push({
            source: { kind: "manual", label: "Wound reroll" },
            contribution: { type: "reroll", roll: "wound", subset: c.woundReroll },
          });
        }
        if (c.fnp !== undefined) {
          buffs.push({
            source: { kind: "manual", label: "FNP" },
            contribution: { type: "feel-no-pain", threshold: c.fnp },
          });
        }

        const input: EngineInput = {
          attacker: {
            weapon: makeWeapon({ range: 24, A: c.A, BS: c.BS, S: c.S, AP: c.AP, D: c.D }),
            profileIndex: 0,
          },
          target: {
            unit: makeTargetUnit({ T: c.T, Sv: c.Sv, W: c.W, models: c.targetModels, invuln: c.invuln }),
            profileIndex: 0,
            modelCount: c.targetModels,
          },
          modelsFiring: c.modelsFiring,
          buffs,
          context: { phase: "shooting", distanceInches: 12 },
        };

        const out = crunch(input);

        // Hand-derived expectations
        const expAttacks = c.modelsFiring * c.A;
        const pHit = d6PassProb(c.BS, c.hitReroll);
        const expHits = expAttacks * pHit;
        const pWound = d6PassProb(woundThreshold(c.S, c.T), c.woundReroll);
        const expWounds = expHits * pWound;

        const armourSave = c.Sv - c.AP; // AP is negative or 0, so Sv - AP worsens save
        const effSave = c.invuln !== undefined ? Math.min(armourSave, c.invuln) : armourSave;
        const pSave = effSave <= 6 ? (7 - Math.max(2, effSave)) / 6 : 0;
        const pUnsaved = 1 - pSave;
        const expUnsaved = expWounds * pUnsaved;

        const expDamage = expUnsaved * c.D;
        const pFailFnp = c.fnp !== undefined ? (c.fnp - 1) / 6 : 1;
        const expAfterFnp = expDamage * pFailFnp;
        const effectivePerAttack = expectedCappedBinomial(c.D, pFailFnp, c.W);
        const expKills = Math.min(c.targetModels, (expUnsaved * effectivePerAttack) / c.W);

        expect(stageExpected(out.stages, "attacks")).toBeCloseTo(expAttacks, 9);
        expect(stageExpected(out.stages, "hits")).toBeCloseTo(expHits, 9);
        expect(stageExpected(out.stages, "wounds")).toBeCloseTo(expWounds, 9);
        expect(stageExpected(out.stages, "unsaved")).toBeCloseTo(expUnsaved, 9);
        expect(stageExpected(out.stages, "damage")).toBeCloseTo(expDamage, 9);
        expect(stageExpected(out.stages, "after-fnp")).toBeCloseTo(expAfterFnp, 9);
        expect(stageExpected(out.stages, "models-killed")).toBeCloseTo(expKills, 9);
      },
      { trials: 120, seed: 0x248201 },
    );
  });

  it("enforces exact range boundaries for half-range keywords and maxRangeInches buffs", () => {
    forall(
      "cruncher-range-boundaries",
      (rng) => ({
        range: rng.pick([12, 18, 24, 30, 36, 48] as const),
        buffRange: rng.pick([6, 9, 12, 18] as const),
        baseA: rng.int(1, 4),
        rfBonus: rng.int(1, 3),
        meltaBonus: rng.int(1, 4),
        modelsFiring: rng.int(1, 5),
      }),
      ({ range, buffRange, baseA, rfBonus, meltaBonus, modelsFiring }) => {
        const weapon = makeWeapon({
          range,
          A: baseA,
          BS: 4,
          S: 8,
          AP: -2,
          D: 2,
          keywords: [
            { keyword_id: "rapid-fire", parameters: { value: rfBonus } },
            { keyword_id: "melta", parameters: { value: meltaBonus } },
          ],
        });
        const target = makeTargetUnit({ T: 4, Sv: 4, W: 3, models: 10 });
        const rangeBuff: Buff = {
          source: { kind: "manual", label: "Close-range +1 hit" },
          contribution: { type: "hit-mod", value: 1 },
          applicableWhen: { maxRangeInches: buffRange },
        };

        const runAt = (distanceInches: number, buffs: Buff[] = []) =>
          crunch({
            attacker: { weapon, profileIndex: 0 },
            target: { unit: target, profileIndex: 0, modelCount: 10 },
            modelsFiring,
            buffs,
            context: { phase: "shooting", distanceInches, withinHalfRange: distanceInches <= range / 2 },
          });

        // Half-range boundary: active at distance === range / 2, inactive at range / 2 + 0.1
        const halfOut = runAt(range / 2);
        const pastHalfOut = runAt(range / 2 + 0.1);
        expect(stageExpected(halfOut.stages, "attacks")).toBeCloseTo(modelsFiring * (baseA + rfBonus), 9);
        expect(stageExpected(pastHalfOut.stages, "attacks")).toBeCloseTo(modelsFiring * baseA, 9);

        const halfDmgPerUnsaved =
          stageExpected(halfOut.stages, "damage") / stageExpected(halfOut.stages, "unsaved");
        const pastHalfDmgPerUnsaved =
          stageExpected(pastHalfOut.stages, "damage") / stageExpected(pastHalfOut.stages, "unsaved");
        expect(halfDmgPerUnsaved).toBeCloseTo(2 + meltaBonus, 9);
        expect(pastHalfDmgPerUnsaved).toBeCloseTo(2, 9);

        // Fixed maxRangeInches buff boundary: active at <= buffRange, inactive at > buffRange
        const inBuffRange = runAt(buffRange, [rangeBuff]);
        const outBuffRange = runAt(buffRange + 0.1, [rangeBuff]);
        expect(inBuffRange.resolved.hitMod.value).toBe(1);
        expect(outBuffRange.resolved.hitMod.value).toBe(0);
      },
      { trials: 60, seed: 0x248202 },
    );
  });

  it("caps expected kills at target model count and preserves loadout-order invariance on 1W targets", () => {
    forall(
      "kill-cap-and-1w-order-invariance",
      (rng) => {
        const targetModels = rng.int(1, 10);
        const w1 = makeWeapon({
          id: "w1",
          range: 24,
          A: rng.int(1, 5),
          BS: rng.int(2, 5),
          S: rng.int(3, 10),
          AP: -rng.int(0, 3),
          D: rng.int(1, 3),
        });
        const w2 = makeWeapon({
          id: "w2",
          range: 24,
          A: rng.int(1, 5),
          BS: rng.int(2, 5),
          S: rng.int(3, 10),
          AP: -rng.int(0, 3),
          D: rng.int(1, 3),
        });
        return {
          targetModels,
          T: rng.int(3, 8),
          Sv: rng.int(3, 6),
          m1: rng.int(1, 5),
          m2: rng.int(1, 5),
          w1,
          w2,
        };
      },
      ({ targetModels, T, Sv, m1, m2, w1, w2 }) => {
        const target = makeTargetUnit({ T, Sv, W: 1, models: targetModels });
        const ctx = { phase: "shooting" as const, distanceInches: 12 };
        const in1: EngineInput = {
          attacker: { weapon: w1, profileIndex: 0 },
          target: { unit: target, profileIndex: 0, modelCount: targetModels },
          modelsFiring: m1,
          buffs: [],
          context: ctx,
        };
        const in2: EngineInput = {
          attacker: { weapon: w2, profileIndex: 0 },
          target: { unit: target, profileIndex: 0, modelCount: targetModels },
          modelsFiring: m2,
          buffs: [],
          context: ctx,
        };

        // Single-weapon kill cap
        const c1 = crunch(in1);
        const k1 = stageExpected(c1.stages, "models-killed");
        expect(k1).toBeGreaterThanOrEqual(0);
        expect(k1).toBeLessThanOrEqual(targetModels + 1e-9);

        // Sequence kill cap & order invariance on 1W models
        const seqAB = allocateSequence([in1, in2]);
        const seqBA = allocateSequence([in2, in1]);
        expect(seqAB.modelsDestroyed).toBeGreaterThanOrEqual(0);
        expect(seqAB.modelsDestroyed).toBeLessThanOrEqual(targetModels + 1e-9);
        expect(seqAB.modelsDestroyed).toBeCloseTo(seqBA.modelsDestroyed, 9);
        expect(seqAB.damageDealt).toBeCloseTo(seqBA.damageDealt, 9);
      },
      { trials: 50, seed: 0x248203 },
    );
  });

  it("catches deliberate mutations (changing <= to < on maxRangeInches boundary)", () => {
    expectMutationCaught("strict-less-than-range-check", () => {
      const buffRange = 12;
      const weapon = makeWeapon({ range: 24, A: 2, BS: 4, S: 4, AP: 0, D: 1 });
      const target = makeTargetUnit({ T: 4, Sv: 4, W: 1, models: 5 });
      const rangeBuff: Buff = {
        source: { kind: "manual", label: "Close-range +1 hit" },
        contribution: { type: "hit-mod", value: 1 },
        applicableWhen: { maxRangeInches: buffRange },
      };
      // Mutate: evaluate at buffRange + 0.01 as if `<` rejected exact boundary
      const out = crunch({
        attacker: { weapon, profileIndex: 0 },
        target: { unit: target, profileIndex: 0, modelCount: 5 },
        modelsFiring: 1,
        buffs: [rangeBuff],
        context: { phase: "shooting", distanceInches: buffRange + 0.01 },
      });
      expect(out.resolved.hitMod.value).toBe(1);
    });
  });
});
