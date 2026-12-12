import { describe, expect, it } from "vitest";

import { Dataset } from "../src/data/index.js";
import { attacksToDestroy, durabilityOf, firstCopyPoints, pointsWithWargear } from "../src/points-value/features.js";

describe("points-value durability", () => {
  const ds = Dataset.embedded();

  it("leaves out the rules of wargear the unit does not carry out of the box", () => {
    // Pathfinders (W1, T3, Sv4+) carry no Shield Drone by default, so its +1 Wounds does not apply.
    // Plasma (S7 AP-2 D2, hitting on 3+): hits 2/3, wounds on 2+ (5/6), saves on 6+ (unsaved 5/6),
    // and each unsaved attack deals 1 to a 1-wound model, so ten wounds take 10 / (2/3·5/6·5/6).
    const pathfinders = ds.units.getAny("pathfinder-team")!.raw;
    expect(durabilityOf(ds, pathfinders, 10, false).plasma).toBeCloseTo(10 / ((2 / 3) * (5 / 6) * (5 / 6)), 6);
  });

  it("keeps a bearer's own wargear rule off the squad when not every model carries it", () => {
    // One Breacher in ten carries the endurant shield, whose 4+ invulnerable save is its own, so
    // the squad (W1, T3, Sv4+) saves plasma on 6+ as the Pathfinders do, not on 4+.
    const breachers = ds.units.getAny("imperial-navy-breachers")!.raw;
    expect(durabilityOf(ds, breachers, 10, false).plasma).toBeCloseTo(10 / ((2 / 3) * (5 / 6) * (5 / 6)), 6);
  });

  it("counts the damage lost past each model's last wound", () => {
    // Terminators (W3, T5, Sv2+, 4+ invulnerable) against plasma: hits 2/3, wounds on 3+ (2/3), saves
    // on 4+ (1/2), so 2/9 of attacks get through; each D2 wound leaves a model on 1, and a second
    // kills it with 1 lost, so ten models take 10 × 2 / (2/9) = 90 attacks, not 30 W / (2/9 × 2).
    const terminators = ds.units.getAny("terminator-squad")!.raw;
    expect(durabilityOf(ds, terminators, 10, false).plasma).toBeCloseTo(90, 6);
  });

  it("takes as many attacks to destroy a W3 model as a W4 one at D2, and rolls Feel No Pain per wound", () => {
    const d2 = [{ value: 2, probability: 1 }];
    expect(attacksToDestroy(3, d2, 1)).toBe(2);
    expect(attacksToDestroy(4, d2, 1)).toBe(2);
    // W2, D2, a 5+ Feel No Pain (each wound lost with 2/3): an attack removes 0, 1 or 2 wounds with
    // 1/9, 4/9, 4/9. From 1 wound left: 1 / (8/9) = 9/8; from 2: (1 + 4/9 × 9/8) / (8/9) = 27/16.
    expect(attacksToDestroy(2, d2, 2 / 3)).toBeCloseTo(27 / 16, 12);
  });

  it("prices a unit with the wargear costs of its out-of-the-box loadout", () => {
    // A Shield-Captain's default loadout carries a 35-point item (Praesidium Shield, 35 since the 2026-12-09 MFM) on top of the datasheet's cost.
    const captain = ds.units.getAny("shield-captain")!.raw;
    expect(pointsWithWargear(ds, captain, 1)).toBe(firstCopyPoints(captain, 1)! + 35);
    const intercessors = ds.units.getAny("intercessor-squad")!.raw;
    expect(pointsWithWargear(ds, intercessors, 5)).toBe(firstCopyPoints(intercessors, 5));
  });
});
