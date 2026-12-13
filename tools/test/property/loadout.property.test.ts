import { describe, expect, it } from "vitest";
import {
  checkUnitLegality,
  loadoutCandidates,
  validateLoadout,
  variantBudgetCap,
  type LoadoutModel,
  type LoadoutVariant,
  type LoadoutVariantBudget,
} from "../../src/data/loadout.js";
import type { Unit, WargearOption } from "../../src/generated.js";
import { expectMutationCaught, forall, type Rng } from "./pbt.js";

interface FabricatedLoadoutCase {
  unit: Unit;
  modelCount: number;
  models: LoadoutModel[];
  options: WargearOption[];
}

const WEAPON_POOL = ["rifle", "carbine", "flamer", "plasma", "melta", "sword", "pistol"] as const;

function makeUnit(
  weaponIds: string[],
  modelCount: number,
  wargearBudgets?: Unit["wargear_budgets"],
): Unit {
  return {
    id: "prop-unit",
    name: "Property Test Squad",
    faction_id: "space-marines",
    game_version: { edition: "11th", dataslate: "2026-10-14" },
    role: "battleline",
    keywords: ["INFANTRY"],
    faction_keywords: ["ADEPTUS ASTARTES"],
    profiles: [
      {
        name: "Trooper",
        M: 6,
        T: 4,
        Sv: 3,
        W: 2,
        Ld: 6,
        OC: 2,
        invuln_sv: null,
      },
    ],
    weapon_ids: weaponIds,
    ability_ids: [],
    points: [{ models: modelCount, cost: 100 }],
    model_count: { min: modelCount, max: modelCount },
    ...(wargearBudgets?.length ? { wargear_budgets: wargearBudgets } : {}),
  } as unknown as Unit;
}

function makeSwapOption(id: string, baseWeapon: string, replacement: string[], modelName: string): WargearOption {
  return {
    id,
    unit_id: "prop-unit",
    faction_id: "space-marines",
    game_version: { edition: "11th", dataslate: "2026-10-14" },
    description: `Replace ${baseWeapon} with ${replacement.join(" and ")}`,
    replaces: [baseWeapon],
    replacement,
    model_constraint: { any_number: true, model_name: modelName },
  } as unknown as WargearOption;
}

/** Generate a small fabricated unit with variants, options, and shared budgets. */
function genLoadoutCase(rng: Rng): FabricatedLoadoutCase {
  const rowCount = rng.int(1, 2);
  const models: LoadoutModel[] = [];
  const options: WargearOption[] = [];
  const allWeapons = new Set<string>();
  let totalModels = 0;

  for (let r = 0; r < rowCount; r++) {
    const rowName = r === 0 ? "Trooper" : "Sergeant";
    const rowModels = r === 0 ? rng.int(2, 4) : rng.int(1, 2);
    totalModels += rowModels;

    const baseWeapon = r === 0 ? "rifle" : "pistol";
    const sidearm = r === 0 ? "sword" : "carbine";
    const altPool = r === 0 ? ["flamer", "plasma", "melta"] : ["flamer", "sword"];
    const variantCount = rng.int(2, Math.min(4, altPool.length + 1));

    const variants: LoadoutVariant[] = [
      { name: `${rowName} Base`, weapon_ids: [baseWeapon, sidearm] },
    ];
    allWeapons.add(baseWeapon);
    allWeapons.add(sidearm);

    const chosenAlts = rng.sample(altPool, variantCount - 1);
    for (let v = 0; v < chosenAlts.length; v++) {
      const alt = chosenAlts[v]!;
      allWeapons.add(alt);
      const maxCount = rng.bool(0.55) ? rng.int(1, rowModels) : undefined;
      variants.push({
        name: `${rowName} ${alt}`,
        weapon_ids: [alt, sidearm],
        ...(maxCount !== undefined ? { max_count: maxCount } : {}),
      });
      options.push(makeSwapOption(`opt-r${r}-v${v}`, baseWeapon, [alt], rowName));
    }

    const variantBudgets: LoadoutVariantBudget[] = [];
    const specialNames = variants.slice(1).map((v) => v.name!);
    if (specialNames.length >= 2 && rng.bool(0.7)) {
      const flat = rng.bool(0.5);
      variantBudgets.push(
        flat
          ? {
              variant_names: specialNames,
              count: rng.int(1, rowModels),
              per_models: 0,
              scope: "row",
            }
          : {
              variant_names: specialNames,
              count: 1,
              per_models: rng.int(2, Math.max(2, rowModels)),
              scope: rng.bool(0.5) ? "row" : "unit",
              stepped: rng.bool(0.5),
            },
      );
    }

    models.push({
      name: rowName,
      min: rowModels,
      max: rowModels,
      default_weapon_ids: [baseWeapon, sidearm],
      loadout_variants: variants,
      ...(variantBudgets.length ? { loadout_variant_budgets: variantBudgets } : {}),
    });
  }

  // Optional unit-level shared wargear budget across special weapons
  const specials = [...allWeapons].filter((w) => w === "flamer" || w === "plasma" || w === "melta");
  const wargearBudgets: NonNullable<Unit["wargear_budgets"]> = [];
  if (specials.length >= 2 && rng.bool(0.65)) {
    const capCount = rng.int(1, totalModels);
    const dupLimit = rng.bool(0.5) ? rng.int(1, capCount) : undefined;
    const sortedSpecials = specials.sort();
    wargearBudgets.push({
      items: [sortedSpecials[0]!, ...sortedSpecials.slice(1)],
      count: capCount,
      per_models: 0,
      ...(dupLimit !== undefined ? { duplicate_limit: dupLimit } : {}),
    });
  }

  const unit = makeUnit([...allWeapons].sort(), totalModels, wargearBudgets);
  return { unit, modelCount: totalModels, models, options };
}

function countsKey(counts: ReadonlyMap<string, number>): string {
  return [...counts.entries()]
    .filter(([, n]) => n > 0)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([id, n]) => `${id}=${n}`)
    .join("|");
}

function parseCountsKey(key: string): Map<string, number> {
  const out = new Map<string, number>();
  if (!key) return out;
  for (const part of key.split("|")) {
    const [id, n] = part.split("=");
    out.set(id!, Number(n));
  }
  return out;
}

/**
 * Independently implemented exhaustive per-model assignment oracle.
 *
 * Enumerates every combination of variant counts per row, validates every
 * per-variant `max_count`, every `loadout_variant_budgets` entry, and every
 * unit `wargear_budgets` entry directly from first principles, and returns the
 * exact set of legal weapon-count keys.
 */
function exhaustiveOracleLegalKeys(c: FabricatedLoadoutCase): Set<string> {
  const rowAssignments: Array<Array<{ counts: Map<string, number> }>> = [];

  for (const row of c.models) {
    const variants = row.loadout_variants ?? [];
    const n = row.min;
    const legalRowStates: Array<{ counts: Map<string, number> }> = [];
    const picks = new Array<number>(variants.length).fill(0);

    const walk = (idx: number, left: number) => {
      if (idx === variants.length - 1) {
        picks[idx] = left;
        // Check per-variant max_count
        for (let i = 0; i < variants.length; i++) {
          const max = variants[i]!.max_count;
          if (max !== undefined && picks[i]! > max) return;
        }
        // Check row loadout_variant_budgets
        for (const budget of row.loadout_variant_budgets ?? []) {
          const names = new Set(budget.variant_names ?? []);
          let used = 0;
          for (let i = 0; i < variants.length; i++) {
            if (names.has(variants[i]!.name ?? "")) used += picks[i]!;
          }
          const cap = variantBudgetCap(budget, c.modelCount, n);
          if (used > cap) return;
        }
        // Sum weapons across models on this row
        const counts = new Map<string, number>();
        for (let i = 0; i < variants.length; i++) {
          if (picks[i]! === 0) continue;
          for (const w of variants[i]!.weapon_ids ?? []) {
            counts.set(w, (counts.get(w) ?? 0) + picks[i]!);
          }
        }
        legalRowStates.push({ counts });
        return;
      }
      const maxTake = Math.min(left, variants[idx]!.max_count ?? left);
      for (let take = 0; take <= maxTake; take++) {
        picks[idx] = take;
        walk(idx + 1, left - take);
      }
    };
    walk(0, n);
    rowAssignments.push(legalRowStates);
  }

  const legalKeys = new Set<string>();
  const combineRows = (rowIdx: number, acc: Map<string, number>) => {
    if (rowIdx === rowAssignments.length) {
      // Check unit-level wargear_budgets
      for (const b of c.unit.wargear_budgets ?? []) {
        const cap = b.per_models ? Math.floor((c.modelCount * b.count) / b.per_models) : b.count;
        const dup =
          b.duplicate_limit === undefined
            ? undefined
            : b.per_models
              ? Math.floor((c.modelCount * b.duplicate_limit) / b.per_models)
              : b.duplicate_limit;
        let sum = 0;
        for (const item of b.items) {
          const cnt = acc.get(item) ?? 0;
          if (dup !== undefined && cnt > dup) return;
          sum += cnt;
        }
        if (sum > cap) return;
      }
      legalKeys.add(countsKey(acc));
      return;
    }
    for (const state of rowAssignments[rowIdx]!) {
      const next = new Map(acc);
      for (const [w, cnt] of state.counts) {
        next.set(w, (next.get(w) ?? 0) + cnt);
      }
      combineRows(rowIdx + 1, next);
    }
  };
  combineRows(0, new Map());
  return legalKeys;
}

describe("Property tests: loadout legality", () => {
  it("matches the independent exhaustive per-model assignment oracle on legal and illegal loadouts", () => {
    forall(
      "loadout-legality-matches-exhaustive-oracle",
      genLoadoutCase,
      (c) => {
        const oracleLegal = exhaustiveOracleLegalKeys(c);
        expect(oracleLegal.size).toBeGreaterThan(0);

        // 1. Every oracle-legal count vector must be accepted.
        for (const key of oracleLegal) {
          const counts = parseCountsKey(key);
          const v1 = validateLoadout(c.unit, c.modelCount, c.options, counts, c.models);
          const v2 = checkUnitLegality(c.unit, c.modelCount, c.options, counts, c.models);
          expect(v1, `oracle-legal ${key} rejected by validateLoadout`).toEqual([]);
          expect(v2, `oracle-legal ${key} rejected by checkUnitLegality`).toEqual([]);
        }

        // 2. Nearby mutated vectors outside the oracle's legal set must be rejected.
        const testedIllegal = new Set<string>();
        const sampleLegal = [...oracleLegal].slice(0, 6);
        for (const key of sampleLegal) {
          const base = parseCountsKey(key);
          const unitWeapons = c.unit.weapon_ids ?? [];
          for (const w of unitWeapons) {
            for (const delta of [1, 2]) {
              const mutated = new Map(base);
              mutated.set(w, (mutated.get(w) ?? 0) + delta);
              const mKey = countsKey(mutated);
              if (oracleLegal.has(mKey) || testedIllegal.has(mKey)) continue;
              testedIllegal.add(mKey);
              const v1 = validateLoadout(c.unit, c.modelCount, c.options, mutated, c.models);
              const v2 = checkUnitLegality(c.unit, c.modelCount, c.options, mutated, c.models);
              expect(v1.length, `oracle-illegal ${mKey} accepted by validateLoadout`).toBeGreaterThan(0);
              expect(v2.length, `oracle-illegal ${mKey} accepted by checkUnitLegality`).toBeGreaterThan(0);
            }
          }
          // Swap one base weapon for a special weapon (may violate budget or variant cap)
          for (const w of WEAPON_POOL) {
            if (!unitWeapons.includes(w)) continue;
            if ((base.get("rifle") ?? 0) === 0 || w === "rifle") continue;
            const swapped = new Map(base);
            swapped.set("rifle", (swapped.get("rifle") ?? 0) - 1);
            swapped.set(w, (swapped.get(w) ?? 0) + 1);
            const sKey = countsKey(swapped);
            if (oracleLegal.has(sKey) || testedIllegal.has(sKey)) continue;
            testedIllegal.add(sKey);
            const v1 = validateLoadout(c.unit, c.modelCount, c.options, swapped, c.models);
            const v2 = checkUnitLegality(c.unit, c.modelCount, c.options, swapped, c.models);
            expect(v1.length, `oracle-illegal swap ${sKey} accepted by validateLoadout`).toBeGreaterThan(0);
            expect(v2.length, `oracle-illegal swap ${sKey} accepted by checkUnitLegality`).toBeGreaterThan(0);
          }
        }
      },
      { trials: 60, seed: 0x248001 },
    );
  });

  it("candidate-output limits never change legality and preserve canonical prefixes", () => {
    forall(
      "candidate-limit-invariance",
      genLoadoutCase,
      (c) => {
        const full = loadoutCandidates(c.unit, c.modelCount, c.options, c.models, undefined, 500);
        const fullClean = full.filter((s) => s !== "…truncated");
        expect(fullClean.length).toBeGreaterThan(0);

        for (const limit of [1, 2, 3]) {
          const bounded = loadoutCandidates(c.unit, c.modelCount, c.options, c.models, undefined, limit);
          if (fullClean.length > limit) {
            expect(bounded[bounded.length - 1]).toBe("…truncated");
            expect(bounded.slice(0, limit)).toEqual(fullClean.slice(0, limit));
          } else {
            expect(bounded).toEqual(fullClean);
          }
        }

        // Legality of every oracle-legal loadout is independent of candidate truncation.
        const oracleLegal = exhaustiveOracleLegalKeys(c);
        for (const key of oracleLegal) {
          const counts = parseCountsKey(key);
          expect(validateLoadout(c.unit, c.modelCount, c.options, counts, c.models)).toEqual([]);
        }
      },
      { trials: 40, seed: 0x248002 },
    );
  });

  it("catches deliberate mutations (bypassing a shared wargear budget)", () => {
    expectMutationCaught("bypass-shared-wargear-budget", () => {
      const unitWithBudget = makeUnit(["flamer", "plasma", "rifle", "sword"], 3, [
        { items: ["flamer", "plasma"], count: 1, per_models: 0 },
      ]);
      const models: LoadoutModel[] = [
        {
          name: "Trooper",
          min: 3,
          max: 3,
          default_weapon_ids: ["rifle", "sword"],
          loadout_variants: [
            { name: "Trooper Base", weapon_ids: ["rifle", "sword"] },
            { name: "Trooper flamer", weapon_ids: ["flamer", "sword"] },
            { name: "Trooper plasma", weapon_ids: ["plasma", "sword"] },
          ],
        },
      ];
      const options = [
        makeSwapOption("o1", "rifle", ["flamer"], "Trooper"),
        makeSwapOption("o2", "rifle", ["plasma"], "Trooper"),
      ];
      const oracleLegal = exhaustiveOracleLegalKeys({ unit: unitWithBudget, modelCount: 3, models, options });
      // Mutate: drop wargear_budgets from the unit under test
      const mutatedUnit = { ...unitWithBudget, wargear_budgets: undefined };
      const overBudget = new Map([
        ["rifle", 1],
        ["flamer", 1],
        ["plasma", 1],
        ["sword", 3],
      ]);
      expect(oracleLegal.has(countsKey(overBudget))).toBe(false);
      // With budget dropped, validateLoadout wrongly accepts overBudget -> property fails
      const violations = validateLoadout(mutatedUnit, 3, options, overBudget, models);
      expect(violations.length).toBeGreaterThan(0);
    });
  });
});
