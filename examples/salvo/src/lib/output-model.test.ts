import { describe, expect, it } from "vitest";
import { Dataset, type EngineContext } from "@alpaca-software/40kdc-data";

import { coveringLever, crunchLine, enabledLeverBuffs, leverRows, memberLevers, memberMortalSources, memberUnits, mortalSourceBlocked, mortalSourceKey, mortalSourceLine, synthTarget, targetDefences } from "./output-model.js";
import { DEFAULT_TARGET, MANUAL_BUFF_TOGGLES } from "./store.svelte.js";
import { weaponLines } from "./weapon-lines.js";
import { RAW_DATA } from "../../../../tools/dist/data/bundle.generated.js";

const ds = Dataset.embedded();
const shooting: EngineContext = { phase: "shooting" };
const noBuild = { detachmentId: null, stratagemIds: [], enhancementId: null };

describe("output pane derivations", () => {
  it("resolves a shared chassis to the selected faction's copy and skips unknown members", () => {
    const [member, ...rest] = memberUnits(ds, "chaos-space-marines", ["chaos-land-raider", null, "no-such-unit"]);
    expect(rest).toEqual([]);
    expect(member!.unit.raw.faction_id).toBe("chaos-space-marines");
    expect(member!.loadout.unit).toBe(member!.unit.raw);
  });

  it("reports an unknown target unit instead of dropping its defences silently", () => {
    expect(targetDefences(ds, null, noBuild, shooting)).toEqual({ buffs: [] });
    expect(targetDefences(ds, "no-such-unit", noBuild, shooting).error).toContain("no-such-unit");
  });

  it("never shares weapon-keyword levers across lines", () => {
    const unit = ds.units.getInFaction("broadside-battlesuits", "tau-empire")!;
    const levers = ds.stackableBuffsFor({
      unitId: unit.id,
      factionId: "tau-empire",
      weaponProfiles: unit.weapons.flatMap((w) => w.raw.profiles.map((_, profileIndex) => ({ weaponId: w.id, profileIndex }))),
    }, shooting).buffs;
    expect(levers.some((lever) => lever.source.kind === "weapon-keyword")).toBe(true);
    const all = enabledLeverBuffs(levers, () => true);
    expect(all.length).toBeGreaterThan(0);
    expect(all.some((buff) => buff.source.kind === "weapon-keyword")).toBe(false);
    expect(enabledLeverBuffs(levers, () => false)).toEqual([]);
  });

  it("applies the owner's Big Guns Never Tire penalty to an engaged vehicle's line", () => {
    const [defiler] = memberUnits(ds, "chaos-space-marines", ["defiler"]);
    const line = weaponLines([{ memberId: "defiler", name: "Defiler", weapons: defiler!.unit.weapons.map((w) => w.raw) }], "ranged")
      .find((candidate) => !candidate.weaponRaw.profiles[candidate.profileIndex]!.keywords?.some((k) => k.keyword_id === "pistol"))!;
    const engaged: EngineContext = { phase: "shooting", attackerStates: ["engaged"] };
    const target = { unit: synthTarget(DEFAULT_TARGET), modelCount: DEFAULT_TARGET.modelCount };
    const hits = (owner: typeof defiler.unit.raw | undefined) =>
      crunchLine({ ds, line, owner, models: 1, target, buffs: [], context: engaged }).attributed.find((s) => s.name === "hits")!.expected;
    expect(hits(defiler!.unit.raw)).toBeLessThan(hits(undefined));
    expect(crunchLine({ ds, line, owner: defiler!.unit.raw, models: 0, target, buffs: [], context: engaged }).error).toBe("no models carry this weapon");
  });
});

describe("mortal wounds outside the attack", () => {
  const manual = (contribution: import("@alpaca-software/40kdc-data").Buff["contribution"]) => ({ source: { kind: "manual" as const, label: "t" }, contribution });
  const source = (key: string, expected: number) => ({ key, id: key, moment: null, expected, needs: [], abilityId: key, label: key });

  it("totals only the ticked sources and applies the better Feel No Pain to them", () => {
    const sources = [source("a", 2), source("b", 3)];
    const fnp = [manual({ type: "feel-no-pain", threshold: 5 }), manual({ type: "feel-no-pain", threshold: 4, scope: "mortal" })];
    const line = mortalSourceLine(sources, new Set(["b"]), fnp, shooting);
    expect(line.damage).toBe(3);
    // One Feel No Pain roll per wound: the 4+ against mortal wounds (3/6 survive) beats the 5+.
    expect(line.afterFnp).toBeCloseTo(3 * (3 / 6), 12);
    expect(mortalSourceLine(sources, new Set(), fnp, shooting)).toEqual({ damage: 0, afterFnp: 0 });
  });

  it("counts one option of a choose-one and blocks its sibling", () => {
    const pick = (key: string, expected: number) => ({ ...source(key, expected), choices: [{ group: "c?choice", option: key, max: 1 }] });
    const sources = [pick("c?0", 1), pick("c?1", 2)];
    expect(mortalSourceLine(sources, new Set(["c?0", "c?1"]), [], shooting).damage).toBe(1);
    expect(mortalSourceLine(sources, new Set(["c?1", "c?0"]), [], shooting).damage).toBe(2);
    expect(mortalSourceBlocked(sources[1]!, sources, new Set(["c?0"]))).toBe(true);
    expect(mortalSourceBlocked(sources[1]!, sources, new Set())).toBe(false);
  });

  it("reads a unit's charge mortal wounds with the unit's model count and keys them by moment", () => {
    const unit = ds.units.all.find((entry) => entry.raw.ability_ids?.some((ref) => (typeof ref === "string" ? ref : ref.id) === "krushin-impetus-orks"));
    expect(unit).toBeDefined();
    const { sources, error } = memberMortalSources(ds, { unitId: unit!.id, factionId: unit!.raw.faction_id, detachmentIds: [], attachedUnitIds: [], supportUnitIds: [] }, shooting);
    expect(error).toBeUndefined();
    const krushin = sources.find((entry) => entry.abilityId === "krushin-impetus-orks");
    expect(krushin?.key).toBe(mortalSourceKey(krushin!));
    expect(krushin?.moment).toBe("move-ended:charge");
    // One die per model: the expectation grows with the unit's default model count.
    const more = memberMortalSources(ds, { unitId: unit!.id, factionId: unit!.raw.faction_id, detachmentIds: [], attachedUnitIds: [], supportUnitIds: [] }, { ...shooting, attackerModelCount: 100 });
    expect(more.sources.find((entry) => entry.abilityId === "krushin-impetus-orks")!.expected).toBeGreaterThan(krushin!.expected);
    expect(more.unverified).not.toContain(krushin!.label);
  });

  it("names a pre-launch record's mortal wounds without offering them as a toggle", () => {
    // Krushin' Impetus marked as still carrying its pre-launch DSL.
    const fixture = new Dataset({
      ...RAW_DATA,
      abilities: RAW_DATA.abilities.map((ability) => ability.ability_id === "krushin-impetus-orks"
        ? { ...ability, game_version: { edition: "11th", dataslate: "pre-launch-provisional" } }
        : ability) as never,
    });
    const unit = fixture.units.all.find((entry) => entry.raw.ability_ids?.some((ref) => (typeof ref === "string" ? ref : ref.id) === "krushin-impetus-orks"))!;
    const { sources, unverified, error } = memberMortalSources(fixture, { unitId: unit.id, factionId: unit.raw.faction_id, detachmentIds: [], attachedUnitIds: [], supportUnitIds: [] }, shooting);
    expect(error).toBeUndefined();
    expect(sources.some((entry) => entry.abilityId === "krushin-impetus-orks")).toBe(false);
    expect(unverified).toContain(fixture.abilities.getInFaction("krushin-impetus-orks", "orks")!.name);
  });
});

describe("the combined unit's ability rows", () => {
  const berzerkers = { unitId: "khorne-berzerkers", factionId: "world-eaters", detachmentIds: ["berzerker-warband"], attachedUnitIds: ["kharn-the-betrayer"], supportUnitIds: [] };
  const perMember = memberLevers(ds, berzerkers, { phase: "fight", attackerCharged: true });
  const rows = leverRows(perMember);
  const row = (abilityId: string) => rows.filter((r) => r.lever.source.kind === "ability" && r.lever.source.abilityId === abilityId);

  it("lists an ability every member reads once, switching each member's copy", () => {
    // Each row shows the selected unit's view: its own rule, or the leader's rule attached to it.
    for (const [abilityId, kind] of [["legendary-killer-world-eaters", "attached"], ["murderous-charge-world-eaters", "unit"]] as const) {
      const [only, ...rest] = row(abilityId);
      expect(rest, abilityId).toEqual([]);
      expect([...only!.ids].sort(), abilityId).toEqual([`attached:${abilityId}`, `unit:${abilityId}`]);
      expect(only!.lever.source, abilityId).toMatchObject({ abilityKind: kind });
    }
  });

  it("keeps one row per blessing and every member's levers reachable", () => {
    expect(row("blessings-of-khorne-world-eaters").length).toBeGreaterThanOrEqual(3);
    const ids = new Set(rows.flatMap((r) => r.ids));
    for (const { levers } of perMember) for (const lever of levers.buffs) expect(ids.has(lever.id), lever.id).toBe(true);
  });

  it("marks a manual toggle covered while an enabled lever grants the same effect", () => {
    const levers = perMember[0]!.levers.buffs;
    const lethal = MANUAL_BUFF_TOGGLES.find((t) => t.id === "lethal-hits")!.build();
    const warpBlades = (lever: { id: string }) => lever.id === "blessings-of-khorne-world-eaters#Warp Blades";
    expect(levers.some(warpBlades)).toBe(true);
    expect(coveringLever(lethal, levers, () => false)).toBeUndefined();
    expect(coveringLever(lethal, levers, warpBlades)?.id).toBe("blessings-of-khorne-world-eaters#Warp Blades");
    // Sustained Hits is a different keyword: Warp Blades does not cover it.
    const sustained = MANUAL_BUFF_TOGGLES.find((t) => t.id === "sustained-hits")!.build();
    expect(coveringLever(sustained, levers, warpBlades)).toBeUndefined();
  });
});

describe("an army of several detachments", () => {
  const allarus = { unitId: "allarus-custodians", factionId: "adeptus-custodes", attachedUnitIds: [], supportUnitIds: [] };
  const fight: EngineContext = { phase: "fight", attackerCharged: true, targetKeywords: ["monster"] };
  const levers = (detachmentIds: string[]) => memberLevers(ds, { ...allarus, detachmentIds }, fight)[0]!.levers.buffs.map((lever) => lever.id);

  it("offers every detachment's rules once, beside the army rule each reads", () => {
    const both = levers(["emperors-chosen", "shadowkeepers"]);
    // Each detachment's own rule reaches the unit; one alone offers only its own.
    expect(both).toContain("magna-imperator-adeptus-custodes@selected:attack");
    expect(both).toContain("grim-responsibility-shadowkeepers-adeptus-custodes@selected:fight");
    expect(levers(["emperors-chosen"])).not.toContain("grim-responsibility-shadowkeepers-adeptus-custodes@selected:fight");
    // The army rule both passes read is one lever, not one per detachment.
    expect(both.filter((id) => id.startsWith("martial-katah-adeptus-custodes#"))).toEqual(["martial-katah-adeptus-custodes#rendax"]);
  });
});
