import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { Dataset } from "../src/data/index.js";
import { wargearPoints } from "../src/data/pricing.js";

type BestLoadouts = Record<string, Record<string, Record<string, Record<string, number>>>>;

const loadouts = (JSON.parse(readFileSync(new URL("../../examples/_shared/best-loadouts.json", import.meta.url), "utf8")) as { loadouts: BestLoadouts }).loadouts;

describe("the cached best loadouts List Builder and Salvo start units with", () => {
  const ds = Dataset.embedded();
  const entries = Object.entries(loadouts).flatMap(([factionId, units]) => Object.entries(units).flatMap(([unitId, sizes]) =>
    Object.entries(sizes).map(([models, counts]) => ({ factionId, unitId, models: Number(models), counts: new Map(Object.entries(counts)) }))));

  it("are legal and cost no more than the out-of-the-box loadout", () => {
    expect(entries.length).toBeGreaterThan(0);
    const wrong = entries.flatMap(({ factionId, unitId, models, counts }) => {
      const unit = ds.units.getInFaction(unitId, factionId)?.raw;
      if (!unit) return [`${factionId}/${unitId}: no such unit`];
      const rules = ds.loadoutOf(unit);
      const base = rules.base(models) ?? new Map<string, number>();
      const issues = rules.check(models, counts);
      if (issues.length > 0) return [`${factionId}/${unitId}@${models}: illegal`];
      const extra = wargearPoints(unit, counts) - wargearPoints(unit, base);
      return extra > 0 ? [`${factionId}/${unitId}@${models}: +${extra} pts`] : [];
    });
    expect(wrong).toEqual([]);
  });
});
