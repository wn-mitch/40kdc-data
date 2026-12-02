import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { Roster } from "@alpaca-software/40kdc-data";

import { ds } from "./store.svelte.js";
import { attackerSpec, defenderSpec, enhancementLeverId, gridCell, gridContext, gridsToCsv, listCounts, listUnits, type GridFlags } from "./list-grid.js";
import { matchupLines } from "./matchup.js";

const load = (name: string) => JSON.parse(readFileSync(new URL(`../../../../conformance/roster/${name}/expected.roster.json`, import.meta.url), "utf8")) as Roster;
const flags = (distance: number | null): GridFlags => ({ distance, withinHalfRange: false, attackerStationary: false, attackerCharged: false });

describe("listCounts", () => {
  const entryOf = (roster: Roster, id: string) => roster.units.find((unit) => unit.ref.id === id)!;
  const unitOf = (roster: Roster, id: string) => ds.units.getInFaction(id, roster.faction_id!)!.raw;

  it("adds the out-of-the-box wargear a list leaves out when that makes it legal", () => {
    const roster = load("cd-daemonic-incursion");
    const entry = entryOf(roster, "flesh-hounds");
    expect(entry.wargear.some((item) => item.ref.id === "burning-roar")).toBe(false);
    const result = listCounts(ds, entry, unitOf(roster, "flesh-hounds"), "Flesh Hounds");
    expect(result.counts?.["burning-roar"]).toBe(1);
    expect(result.note).toMatch(/added/);
  });

  it("falls back to the starting loadout when the list's wargear breaks the datasheet's rules", () => {
    const roster = load("custodes-canonical-passthrough");
    const entry = entryOf(roster, "prosecutor-squad");
    const result = listCounts(ds, entry, unitOf(roster, "prosecutor-squad"), "Prosecutor Squad");
    expect(result.counts).toBeUndefined();
    expect(result.note).toMatch(/starting loadout/);
  });
});

describe("listUnits", () => {
  it("fields an attached character with its Bodyguard as one unit, which it leads on defence", () => {
    const units = listUnits(ds, load("sm-leader-attached"));
    const led = units.find((unit) => unit.attachedUnitIds.includes("high-marshal-helbrecht"));
    expect(led?.unitId).toBe("assault-intercessor-squad");
    expect(led?.leaderId).toBe("high-marshal-helbrecht");
    expect(units.some((unit) => unit.unitId === "high-marshal-helbrecht")).toBe(false);
  });

  it("tells two units of one datasheet apart", () => {
    const labels = listUnits(ds, load("gw-chaos-knights")).map((unit) => unit.label);
    expect(labels).toContain("War Dog Brigand (1)");
    expect(labels).toContain("War Dog Brigand (2)");
  });
});

describe("gridCell", () => {
  it("marks a shooting cell unreachable once every ranged weapon is out of range", () => {
    const knights = listUnits(ds, load("gw-chaos-knights"));
    const marines = listUnits(ds, load("sm-leader-attached"));
    const brigand = knights.find((unit) => unit.unitId === "war-dog-brigand")!;
    const near = gridCell(ds, brigand, marines[0]!, gridContext("shooting", flags(12), brigand));
    const far = gridCell(ds, brigand, marines[0]!, gridContext("shooting", flags(200), brigand));
    expect(near.reachable).toBe(true);
    expect(near.dealt).toBeGreaterThan(0);
    expect(far.reachable).toBe(false);
    expect(far.dealt).toBe(0);
  });

  it("stops wounds dealt at the target's Wounds when its weapons add up to more", () => {
    const terminators = listUnits(ds, load("we-terminators")).find((unit) => unit.unitId === "chaos-terminators")!;
    const pathfinders = listUnits(ds, load("tau-flat-gw-dialect")).find((unit) => unit.unitId === "pathfinder-team")!;
    const cell = gridCell(ds, terminators, pathfinders, gridContext("fight", { ...flags(12), attackerCharged: true }, terminators));
    expect(cell.wounds).toBe(10);
    expect(cell.dealt).toBe(10);
  });
});

describe("list Enhancements", () => {
  const knights = () => listUnits(ds, load("gw-chaos-knights"));

  it("attacks with the Enhancement the list gives a member of the unit", () => {
    const sisters = listUnits(ds, load("sororitas-champions-wtc")).find((unit) => unit.attachedUnitIds.includes("imagifier"))!;
    const target = knights()[0]!;
    const context = gridContext("fight", flags(12), sisters);
    const matchup = matchupLines(ds, attackerSpec(sisters), defenderSpec(target), context);
    const lever = matchup.levers.buffs.find((item) => item.id === enhancementLeverId("triptych-of-judgement-champions-of-faith-adepta-sororitas", "imagifier"));
    expect(lever?.enabled).toBe(false);
    expect(attackerSpec(sisters).isEnabled!(lever!)).toBe(true);
    // The same Enhancement on the other character of the unit stays off.
    const other = matchup.levers.buffs.find((item) => item.id === enhancementLeverId("triptych-of-judgement-champions-of-faith-adepta-sororitas", "dialogus"))!;
    expect(attackerSpec(sisters).isEnabled!(other)).toBe(false);
  });

  it("counts a War Dog the list makes a CHARACTER as able to take a Houndpack Lance Enhancement, on attack and defence", () => {
    const karnivore = knights().find((unit) => unit.enhancements["war-dog-karnivore"])!;
    expect(karnivore.keywordOverrides["war-dog-karnivore"]).toContain("Character");
    const marines = listUnits(ds, load("sm-leader-attached"))[0]!;
    const context = gridContext("fight", flags(12), karnivore);
    expect(gridCell(ds, karnivore, marines, context).notes.some((note) => /Enhancement/.test(note))).toBe(false);
    // Final Howl Aura is offered to the marked War Dog only.
    const levers = matchupLines(ds, attackerSpec(karnivore), defenderSpec(marines), context).levers.buffs.map((lever) => lever.id);
    expect(levers).toContain(enhancementLeverId("final-howl-aura-houndpack-lance-chaos-knights", "war-dog-karnivore"));
    const unmarked = knights().find((unit) => unit.unitId === "war-dog-karnivore" && !unit.keywordOverrides["war-dog-karnivore"])!;
    const plain = matchupLines(ds, attackerSpec(unmarked), defenderSpec(marines), context).levers.buffs.map((lever) => lever.id);
    expect(plain.some((id) => id.startsWith("enhancement:"))).toBe(false);
  });
});

describe("gridsToCsv", () => {
  it("quotes a label that holds a comma", () => {
    const units = listUnits(ds, load("sm-leader-attached"));
    const unit = { ...units[0]!, label: "Squad, Alpha" };
    const csv = gridsToCsv([{ title: "A → B, fight", attackers: [unit], defenders: [unit], cells: [[{ killed: 1.5, dealt: 3, models: 6, wounds: 12, reachable: true, needs: 0, notes: [] }]] }], "killed");
    expect(csv).toBe('"A → B, fight"\nAttacker,"Squad, Alpha"\n"Squad, Alpha",1.50\n');
  });
});
