import * as fs from "node:fs";
import * as path from "node:path";
import { describe, expect, it } from "vitest";
import { DEFAULT_DUMP_PATH, loadDump, MfmDump } from "../src/mfm/loader.js";
import { CORE_DIR } from "../src/mfm/repo-files.js";
import { deriveWargear, limitedSetBudgets, runCompositionNames } from "../src/mfm/wargear.js";
import { partialDump } from "./mfm-fixture.js";
import { applyModelFlags } from "../src/mfm/model-flags.js";

/**
 * A Legionaries-shaped dump: the champion and the troopers can each swap their
 * bolter for a heavy blade, and a trooper-scoped limited set caps the troopers'
 * heavy blades at one per unit (`modelCount = 0`). Because the champion may also
 * take the blade, no unit budget can carry the cap; the trooper option must.
 */
function flatCapDump(flatLimit: number, limitedMini = "m-troop", troopSword = true): MfmDump {
  const wi = (id: string, name: string) => ({ id, wargearType: "weapon", localisations: { en: { name } } });
  const choice = (setId: string, choiceId: string, itemId: string) => ({
    choice: { id: choiceId, loadoutChoiceSetId: setId },
    item: { id: `${choiceId}-item`, count: 1, wargearItemId: itemId, loadoutChoiceId: choiceId },
  });
  const choices = [
    choice("lcs-champ", "c-bolter", "wi-bolter"),
    choice("lcs-champ", "c-blade", "wi-blade"),
    choice("lcs-troop", "t-bolter", "wi-bolter"),
    ...(troopSword ? [choice("lcs-troop", "t-sword", "wi-sword")] : []),
    choice("lcs-troop", "t-blade", "wi-blade"),
  ];
  const baseOption = (id: string, group: string, inputType: string, defaultValue: number) => ({
    id, wargearItemId: "wi-bolter", wargearOptionGroupId: group, inputType, defaultValue, points: 0, displayOrder: 1,
  });
  return partialDump({
    data: {
      miniature: [
        { id: "m-champ", displayOrder: 0, localisations: { en: { name: "Champion" } } },
        { id: "m-troop", displayOrder: 1, localisations: { en: { name: "Trooper" } } },
      ],
      unit_composition: [{ id: "uc", datasheetId: "ds", isDefault: true, displayOrder: 1, points: 100, referenceGroupingKeywordId: null }],
      unit_composition_miniature: [
        { id: "ucm-c", min: 1, max: 1, unitCompositionId: "uc", miniatureId: "m-champ" },
        { id: "ucm-t", min: 4, max: 9, unitCompositionId: "uc", miniatureId: "m-troop" },
      ],
      wargear_item: [wi("wi-bolter", "Bolter"), wi("wi-sword", "Sword"), wi("wi-blade", "Heavy blade")],
      wargear_option_group: [
        { id: "g-c", displayOrder: 1, datasheetId: "ds", miniatureId: "m-champ", isStaticWargear: false },
        { id: "g-t", displayOrder: 2, datasheetId: "ds", miniatureId: "m-troop", isStaticWargear: false },
      ],
      wargear_option: [baseOption("wo-c", "g-c", "checkbox", 1), baseOption("wo-t", "g-t", "stepper", 4)],
      loadout_choice_set: [
        { id: "lcs-champ", limit: 1, allowDuplicates: false, datasheetId: "ds", miniatureId: "m-champ", alternate: false },
        { id: "lcs-troop", limit: 1, allowDuplicates: false, datasheetId: "ds", miniatureId: "m-troop", alternate: false },
      ],
      loadout_choice: choices.map((c) => c.choice),
      loadout_choice_wargear_item: choices.map((c) => c.item),
      limited_wargear_choice_set: [{ id: "lim-blade", mandatory: false, datasheetId: "ds", miniatureId: limitedMini }],
      limited_wargear_choice: [{ id: "lwc-blade", limitedWargearChoiceSetId: "lim-blade" }],
      limited_wargear_choice_wargear_item: [{ id: "li-blade", count: 1, wargearItemId: "wi-blade", limitedWargearChoiceId: "lwc-blade" }],
      wargear_limit: [{ id: "wl-blade", modelCount: 0, choiceLimit: flatLimit, duplicateLimit: null, limitedWargearChoiceSetId: "lim-blade" }],
    },
  });
}

const VALID = new Set(["bolter", "sword", "heavy-blade"]);
const resolve = (name: string) => {
  const id = name.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  return VALID.has(id) ? id : null;
};

describe("mini-scoped flat wargear caps", () => {
  it("caps the trooper's limited swap without capping the any-number swap in the same menu", () => {
    const troop = deriveWargear(flatCapDump(1), "ds", resolve).options
      .filter((option) => option.model_constraint?.model_name === "Trooper");
    expect(troop).toHaveLength(2);
    expect(troop).toEqual(expect.arrayContaining([
      { model_constraint: { model_name: "Trooper", any_number: true }, replaces: ["bolter"], replacement: ["sword"] },
      { model_constraint: { model_name: "Trooper", max_count: 1 }, replaces: ["bolter"], replacement: ["heavy-blade"] },
    ]));
  });

  it("reads the cap from the dump rather than defaulting to one", () => {
    const blade = deriveWargear(flatCapDump(2), "ds", resolve).options
      .find((option) => option.model_constraint?.model_name === "Trooper" && option.replacement?.[0] === "heavy-blade");
    expect(blade?.model_constraint).toEqual({ model_name: "Trooper", max_count: 2 });
  });

  it("binds a mini-scoped flat cap only on that miniature's swap", () => {
    // The champion-only allowance must not cap the troopers' blade swap: the
    // flat cap is per-miniature, and the trooper row has no limited set.
    const options = deriveWargear(flatCapDump(1, "m-champ", false), "ds", resolve).options;
    const blade = (model: string) =>
      options.find((o) => o.model_constraint?.model_name === model && o.replacement?.[0] === "heavy-blade");
    expect(blade("Champion")?.model_constraint).toEqual({ model_name: "Champion", max_count: 1 });
    expect(blade("Trooper")?.model_constraint).toEqual({ model_name: "Trooper", any_number: true });
  });

  it("emits no unit budget for a weapon another miniature may also take", () => {
    const options = deriveWargear(flatCapDump(1), "ds", resolve).options.map((option) => ({
      id: "x", unit_id: "u", faction_id: "f", game_version: { edition: "11th", dataslate: "launch" }, ...option,
    }));
    expect(limitedSetBudgets(flatCapDump(1), "ds", resolve, options as never)).toEqual([]);
  });
});

/**
 * A Broadside-shaped dump: the default size is the leader miniature alone (the wingman listed at
 * 0/0), larger sizes add wingmen, and each miniature has its own menu of up to two drones. With
 * `wingmanSizes` false the datasheet only ever fields the leader.
 */
function tieredDump(wingmanSizes = true): MfmDump {
  const wi = (id: string, name: string) => ({ id, wargearType: "wargear", localisations: { en: { name } } });
  const choice = (setId: string, choiceId: string, itemId: string) => ({
    choice: { id: choiceId, loadoutChoiceSetId: setId },
    item: { id: `${choiceId}-item`, count: 1, wargearItemId: itemId, loadoutChoiceId: choiceId },
  });
  const choices = [
    choice("lcs-lead", "l-gun", "wi-gun"),
    choice("lcs-lead", "l-shield", "wi-shield"),
    choice("lcs-wing", "w-gun", "wi-gun"),
    choice("lcs-wing", "w-shield", "wi-shield"),
  ];
  type Size = { id: string; isDefault: boolean; displayOrder: number; rows: [miniatureId: string, count: number][] };
  const sizes: Size[] = [
    { id: "uc-1", isDefault: true, displayOrder: 1, rows: [["m-lead", 1], ["m-wing", 0]] },
    ...(wingmanSizes ? [{ id: "uc-3", isDefault: false, displayOrder: 2, rows: [["m-lead", 1], ["m-wing", 2]] } satisfies Size] : []),
  ];
  return partialDump({
    data: {
      miniature: [
        { id: "m-lead", displayOrder: 0, localisations: { en: { name: "Leader" } } },
        { id: "m-wing", displayOrder: 1, localisations: { en: { name: "Wingman" } } },
      ],
      unit_composition: sizes.map(({ id, isDefault, displayOrder }) => ({ id, datasheetId: "ds", isDefault, displayOrder, points: 100, referenceGroupingKeywordId: null })),
      unit_composition_miniature: sizes.flatMap(({ id, rows }) => rows.map(([miniatureId, count]) => ({
        id: `${id}-${miniatureId}`, min: count, max: count, unitCompositionId: id, miniatureId,
      }))),
      wargear_item: [wi("wi-gun", "Gun pod"), wi("wi-shield", "Shield pod")],
      wargear_option_group: [],
      wargear_option: [],
      loadout_choice_set: [
        { id: "lcs-lead", limit: 2, allowDuplicates: true, datasheetId: "ds", miniatureId: "m-lead", alternate: false },
        { id: "lcs-wing", limit: 2, allowDuplicates: true, datasheetId: "ds", miniatureId: "m-wing", alternate: false },
      ],
      loadout_choice: choices.map((c) => c.choice),
      loadout_choice_wargear_item: choices.map((c) => c.item),
      limited_wargear_choice_set: [],
      limited_wargear_choice: [],
      limited_wargear_choice_wargear_item: [],
      wargear_limit: [],
    },
  });
}

const TIER_VALID = new Set(["gun-pod", "shield-pod"]);
const tierResolve = (name: string) => {
  const id = name.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  return TIER_VALID.has(id) ? id : null;
};

describe("per-miniature menus across composition sizes", () => {
  it("scopes each miniature's menu to it when only a larger size fields both", () => {
    // Unscoped, both menus would apply to every model: four drones each instead of two.
    const scopes = deriveWargear(tieredDump(), "ds", tierResolve).options.map((option) => option.model_constraint);
    expect(scopes).toHaveLength(2);
    expect(scopes).toEqual(expect.arrayContaining([
      expect.objectContaining({ model_name: "Leader", max_count: 2 }),
      expect.objectContaining({ model_name: "Wingman", max_count: 2 }),
    ]));
  });

  it("leaves a single-miniature datasheet's menu unscoped", () => {
    const scopes = deriveWargear(tieredDump(false), "ds", tierResolve).options.map((option) => option.model_constraint);
    expect(scopes.every((scope) => scope?.model_name === undefined)).toBe(true);
  });
});

/** composition-names projects miniature.excludedFromEnhancements onto composition model rows. */
describe.skipIf(!fs.existsSync(DEFAULT_DUMP_PATH))("per-model Enhancement exclusion over the real dump", () => {
  it("flags exactly the models the dump marks excludedFromEnhancements, and a re-run changes nothing", () => {
    const flagged = fs
      .readdirSync(CORE_DIR)
      .flatMap((dir) => {
        const p = path.join(CORE_DIR, dir, "unit-compositions.json");
        if (!fs.existsSync(p)) return [];
        const comps = JSON.parse(fs.readFileSync(p, "utf8")) as { unit_id: string; models: { name: string; excluded_from_enhancements?: boolean }[] }[];
        return comps.flatMap((c) => c.models.filter((m) => m.excluded_from_enhancements).map((m) => `${c.unit_id}/${m.name}`));
      })
      .sort();
    expect(flagged).toEqual([
      "acastus-knight-asterius/Acastus Knight Asterius",
      "acastus-knight-porphyrion/Acastus Knight Porphyrion",
      "chaos-acastus-knight-asterius/Chaos Acastus Knight Asterius",
      "chaos-acastus-knight-porphyrion/Chaos Acastus Knight Porphyrion",
      "damned-legionnaires/Legionnaire",
      "damned-legionnaires/Legionnaire Sergeant",
      "exalted-flamer/Exalted Flamer",
      "ogryn-bodyguard/Ogryn Bodyguard",
      "sir-hekhtur/Sir Hekhtur",
      "transcendent-ctan/Transcendent C’tan",
    ]);
    expect(runCompositionNames(loadDump()).staged).toEqual([]);
  });
});

/** composition-names projects the miniature Warlord flags onto composition model rows. */
describe.skipIf(!fs.existsSync(DEFAULT_DUMP_PATH))("per-model Warlord flags over the real dump", () => {
  const rowsWith = (field: string): string[] =>
    fs
      .readdirSync(CORE_DIR)
      .flatMap((dir) => {
        const p = path.join(CORE_DIR, dir, "unit-compositions.json");
        if (!fs.existsSync(p)) return [];
        const comps = JSON.parse(fs.readFileSync(p, "utf8")) as { models: Record<string, unknown>[] }[];
        return comps.flatMap((c) => c.models.filter((m) => m[field] === true).map((m) => String(m.name)));
      })
      .sort();
  const dumpNames = (dump: MfmDump, key: string): string[] =>
    dump
      .table("miniature")
      .filter((m) => (m as unknown as Record<string, unknown>)[key] === true)
      .map((m) => dump.enName(m) ?? "")
      .sort();

  it("flags every miniature the dump marks, on the model row of the same name", () => {
    const dump = loadDump();
    const cannot = rowsWith("cannot_be_warlord");
    const supreme = rowsWith("is_supreme_commander");
    expect(cannot).toEqual(dumpNames(dump, "cannotBeWarlord"));
    expect(supreme).toEqual(dumpNames(dump, "isSupremeCommander"));
    expect(cannot.length).toBe(28);
    expect(supreme).toContain("Szarekh");
    // Only Titan datasheets carry canBeNonCharacterWarlord.
    const nonCharacter = rowsWith("can_be_non_character_warlord");
    expect(nonCharacter).toEqual(dumpNames(dump, "canBeNonCharacterWarlord"));
    expect(nonCharacter).toContain("Chaos Warlord Titan");
    expect(runCompositionNames(dump).staged).toEqual([]);
  });
});

describe("applyModelFlags", () => {
  it("sets a flagged row, clears a row the dump no longer flags, and reports change", () => {
    const flagged = new Map([["cannot_be_warlord", new Set(["A"])]]) as Parameters<typeof applyModelFlags>[1];
    const a: Record<string, unknown> & { name: string } = { name: "A" };
    const b: Record<string, unknown> & { name: string } = { name: "B", cannot_be_warlord: true, is_supreme_commander: true };
    expect(applyModelFlags(a, flagged)).toBe(true);
    expect(applyModelFlags(b, flagged)).toBe(true);
    expect(a).toEqual({ name: "A", cannot_be_warlord: true });
    expect(b).toEqual({ name: "B" });
    expect(applyModelFlags(a, flagged)).toBe(false);
  });
});
