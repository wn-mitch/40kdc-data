import { describe, it, expect } from "vitest";

import {
  abilities,
  Collection,
  Dataset,
  dataset,
  emptyRawData,
  enhancements,
  factions,
  normalizeName,
  units,
  weapons,
} from "../src/data/index.js";
import { RAW_DATA } from "../src/data/bundle.generated.js";
import { SHARE_REGISTRY } from "../src/share/registry.generated.js";
import { auraInches } from "../src/data/entities.js";

describe("terrain (embedded catalog + layout resolution)", () => {
  it("embeds the 11e template catalog and imported layouts", () => {
    // 19 canonical/KOTC templates plus Battlemaster REST API's 13 feature and
    // 44 composed area variants (minor count variance when BM adds layout
    // variety). Composed areas retain their source scenery as child features.
    expect(dataset.terrainTemplates.all.length).toBeGreaterThanOrEqual(70);
    const rawTemplateIds = RAW_DATA.terrainTemplates.map(
      (template) => template.id,
    );
    expect(new Set(rawTemplateIds).size).toBe(rawTemplateIds.length);
    const sampleComposite = dataset.terrainTemplates.all.find(
      (t) =>
        t.kind === "area" &&
        t.source === "battlemaster-11e" &&
        (t.features?.length ?? 0) > 0,
    );
    expect(sampleComposite?.features?.length).toBeGreaterThanOrEqual(1);
    expect(dataset.terrainTemplates.get("area-large")).toBeDefined();
    expect(
      dataset.terrainTemplates.get("kotc-ruin-inner")?.terrain_category,
    ).toBe("dense");
    expect(
      dataset.terrainTemplates.get("kotc-ruin-deployment")?.terrain_category,
    ).toBe("dense");
    expect(
      dataset.terrainTemplates.get("corner-ruin-balanced-left")?.upper_floor,
    ).toBeDefined();
    expect(dataset.terrainTemplates.get("gantry")?.ground_accessible).toBe(
      false,
    );
    expect(
      dataset.terrainTemplates.get("impassable-wall")?.ground_accessible,
    ).toBe(false);
    // removed in the catalog correction
    expect(dataset.terrainTemplates.get("wall-medium")).toBeUndefined();
    expect(dataset.terrainTemplates.get("scaffold")).toBeUndefined();
    // BM REST API feature templates carry wall polylines
    const wallTemplate = dataset.terrainTemplates.all.find(
      (t) =>
        t.kind === "feature" &&
        t.source === "battlemaster-11e" &&
        (t.walls?.length ?? 0) > 0,
    );
    expect(wallTemplate).toBeDefined();
    expect(wallTemplate!.walls![0]!.points.length).toBeGreaterThanOrEqual(2);
    // BM REST API area templates carry high-res outlines
    const outlineTemplate = dataset.terrainTemplates.all.find(
      (t) =>
        t.kind === "area" &&
        t.source === "battlemaster-11e" &&
        (t.outline?.length ?? 0) > 0,
    );
    expect(outlineTemplate).toBeDefined();
    expect(outlineTemplate!.outline!.length).toBeGreaterThanOrEqual(100);
    // Layouts exist with the REST API id scheme
    expect(dataset.terrainLayouts.get("bm-take-vs-take-01")).toBeDefined();
    // The KOTC colosseum is a first-class dataset layout on a 36×36 board.
    const colosseum = dataset.terrainLayouts.get("kotc-colosseum");
    expect(colosseum?.board).toEqual({ width: 36, height: 36 });
    // removed: non-grid layouts (reference migrations + standalone) with no mission_matchup_id
    expect(dataset.terrainLayouts.get("gw-11e-crucible")).toBeUndefined();
    expect(dataset.terrainLayouts.get("gw-11e-hammer-anvil")).toBeUndefined();
    expect(dataset.terrainLayouts.get("sweeping-engagement-1")).toBeUndefined();
  });

  it("exposes the new layout classification fields", () => {
    expect(
      dataset.terrainLayouts.get("bm-take-vs-take-01")!.deployment_pattern_id,
    ).toBe("tipping-point");
    const sd = dataset.terrainLayouts.get("bm-take-vs-purge-02")!;
    expect(sd.deployment_pattern_id).toBe("search-and-destroy");
    expect(sd.mission_matchup_id).toBe("take-and-hold-vs-purge-the-foe");
    expect(sd.variant).toBe(2);
    for (const layout of dataset.terrainLayouts.all.filter(
      (candidate) => candidate.source === "battlemaster-11e",
    )) {
      const centerPieces = (layout.pieces ?? []).filter(
        (piece) => piece.objective_role === "center",
      );
      expect(centerPieces).toHaveLength(2);
      expect(centerPieces[0]!.link_group).toBe(centerPieces[1]!.link_group);
    }
  });

  it("places Take vs Recon objectives on their marked terrain areas", () => {
    const layout = dataset.terrainLayouts.get("bm-take-vs-recon-01")!;
    const markers = Object.fromEntries(
      (layout.pieces ?? [])
        .filter((piece) => piece.is_objective)
        .map((piece) => [
          piece.id,
          {
            role: piece.objective_role,
            position: piece.objective?.position,
          },
        ]),
    );

    expect(markers).toEqual({
      "area-02": { role: "center", position: { x: 29.9985, y: 21.0015 } },
      "area-03": { role: "home", position: { x: 51.4985, y: 12.7515 } },
      "area-06": { role: "center", position: { x: 30.0015, y: 22.9985 } },
      "area-07": { role: "home", position: { x: 8.5015, y: 31.2485 } },
      "area-11": { role: "expansion", position: { x: 16.5015, y: 9.7515 } },
      "area-12": { role: "expansion", position: { x: 43.4985, y: 34.2485 } },
    });
  });

  it("resolveTerrain produces on-board polygons (mirror of Rust resolve_terrain)", () => {
    const layout = dataset.terrainLayouts.get("bm-take-vs-take-01")!;
    const resolved = dataset.resolveTerrain(layout);
    expect(resolved.length).toBeGreaterThan(0);
    const resolvedIds = resolved
      .map((piece) => piece.id)
      .filter((id): id is string => id !== null);
    expect(new Set(resolvedIds).size).toBe(resolvedIds.length);
    for (const p of resolved) {
      expect(p.vertices.length).toBeGreaterThanOrEqual(3);
      for (const v of p.vertices) {
        expect(v.x).toBeGreaterThanOrEqual(-1);
        expect(v.x).toBeLessThanOrEqual(61);
        expect(v.y).toBeGreaterThanOrEqual(-1);
        expect(v.y).toBeLessThanOrEqual(45);
      }
    }
  });
});

describe("mission cards (embedded primary and secondary rules)", () => {
  it("resolves a mission to its same-id primary scoring card", () => {
    expect(dataset.missionCards.all).toHaveLength(43);
    expect(
      dataset.missionCards.all.filter((card) => card.card_type === "primary"),
    ).toHaveLength(25);
    expect(
      dataset.missionCards.all.filter((card) => card.card_type === "secondary"),
    ).toHaveLength(18);

    const mission = dataset.missions.get("determined-acquisition");
    expect(mission).toBeDefined();
    const card = dataset.missionCards.get(mission!.id);
    expect(card?.id).toBe(mission!.id);
    expect(card?.card_type).toBe("primary");
    expect(card?.awards?.length).toBeGreaterThan(0);
  });
});

describe("normalizeName", () => {
  it("strips diacritics via NFD", () => {
    expect(normalizeName("Khârn the Betrayer")).toBe("kharn the betrayer");
    expect(normalizeName("Brôkhyr")).toBe("brokhyr");
    expect(normalizeName("Ûthar")).toBe("uthar");
  });

  it("removes apostrophe and quote variants", () => {
    expect(normalizeName("Be’lakor")).toBe("belakor");
    expect(normalizeName("Kor’sarro Khan")).toBe("korsarro khan");
    expect(normalizeName("Aetaos'rau'keres")).toBe("aetaosraukeres");
  });

  it("collapses whitespace and hyphens, then trims", () => {
    expect(normalizeName("Brôkhyr Iron-master")).toBe("brokhyr iron master");
    expect(normalizeName("  the   betrayer  ")).toBe("the betrayer");
  });

  it("is idempotent on already-normalized input", () => {
    expect(normalizeName(normalizeName("Khârn the Betrayer"))).toBe(
      "kharn the betrayer",
    );
  });
});

describe("Collection.find / findAll", () => {
  it("matches by exact id", () => {
    expect(units.find("kharn-the-betrayer")?.id).toBe("kharn-the-betrayer");
  });

  it("matches by exact normalized name", () => {
    expect(units.find("Khârn the Betrayer")?.id).toBe("kharn-the-betrayer");
  });

  it("falls back to a normalized-name substring", () => {
    expect(units.find("Betrayer")?.id).toBe("kharn-the-betrayer");
  });

  it("returns undefined on a miss", () => {
    expect(units.find("definitely-not-a-real-unit")).toBeUndefined();
    expect(units.find("")).toBeUndefined();
  });

  it("findAll surfaces every match for a shared name", () => {
    const all = units.findAll("Ministorum Priest");
    expect(all.length).toBe(3);
    expect(new Set(all.map((u) => u.faction?.id))).toEqual(
      new Set([
        "adepta-sororitas",
        "agents-of-the-imperium",
        "astra-militarum",
      ]),
    );
  });

  it("byFaction disambiguates a unit shared across factions", () => {
    for (const f of [
      "adepta-sororitas",
      "agents-of-the-imperium",
      "astra-militarum",
    ]) {
      expect(units.byFaction(f).some((u) => u.id === "ministorum-priest")).toBe(
        true,
      );
    }
  });

  it("getInFaction returns the requested faction's copy of a shared chassis", () => {
    // `chaos-land-raider` exists under several Chaos factions; faction-blind
    // `get` returns whichever was registered first, so a consumer that knows
    // the faction must scope by it. (Regression guard for the World Eaters
    // "pick a unit" collision.)
    for (const f of ["chaos-space-marines", "death-guard", "world-eaters"]) {
      const u = units.getInFaction("chaos-land-raider", f);
      expect(u, `chaos-land-raider in ${f}`).toBeDefined();
      expect(u!.id).toBe("chaos-land-raider");
      expect(u!.raw.faction_id).toBe(f);
    }
  });

  it("get() throws for a shared weapon id resolved without a faction (dev guard)", () => {
    // lascannon exists under many factions with divergent stats; a
    // faction-less get() would silently crunch the wrong faction's profile.
    expect(() => weapons.get("lascannon")).toThrow(/Ambiguous weapon lookup/);
    expect(weapons.getAny("lascannon")).toBeDefined();
  });

  it("get() of an ability is exact: ids are unique, and an old bare faction id resolves to nothing", () => {
    expect(abilities.get("idol-of-blessed-blood-khorne-lord-of-skulls-world-eaters")?.raw.faction_id).toBe("world-eaters");
    // The pre-mirror bare ids carry no alias (D6): a stale reference misses rather than guessing a faction.
    expect(abilities.get("idol-of-blessed-blood")).toBeUndefined();
    expect(abilities.get("berzerker-frenzy")).toBeUndefined(); // mfm:mirror keep — the stale bare id
    expect(abilities.get("berzerker-frenzy-world-eaters")).toBeDefined();
    expect(abilities.get("deadly-demise-d3")).toBeUndefined();
  });

  it("getInFaction returns undefined when the id is absent from the faction", () => {
    expect(
      units.getInFaction("chaos-land-raider", "adepta-sororitas"),
    ).toBeUndefined();
  });

  it("get() throws for a shared chassis id resolved without a faction (dev guard)", () => {
    // The tripwire that turns the original silent mis-lookup into a loud error:
    // a faction-blind get() of an id under several factions would return the
    // first-registered copy (wrong keywords/points). vitest runs outside
    // production, so it throws.
    expect(() => units.get("chaos-land-raider")).toThrow(
      /Ambiguous unit lookup/,
    );
    // getAny is the explicit opt-out for genuinely faction-unknown callers
    // (roster import, the conformance runner) — first-wins, never throws.
    expect(units.getAny("chaos-land-raider")).toBeDefined();
    // The scoped accessor is unaffected.
    expect(
      units.getInFaction("chaos-land-raider", "world-eaters")?.raw.faction_id,
    ).toBe("world-eaters");
  });
});

describe("Collection.byExternalRef", () => {
  it("returns every record for a many-to-many external identity", () => {
    type Item = {
      id: string;
      external_refs: { namespace: string; id: string }[];
    };
    const collection = new Collection<Item, Item>({
      items: [
        {
          id: "first",
          external_refs: [
            { namespace: "source", id: "shared" },
            { namespace: "source", id: "alternate" },
          ],
        },
        {
          id: "second",
          external_refs: [{ namespace: "source", id: "shared" }],
        },
      ],
      idOf: (item) => item.id,
      externalRefsOf: (item) => item.external_refs,
      wrap: (item) => item,
    });

    expect(
      collection.byExternalRef("source", "shared").map((item) => item.id),
    ).toEqual(["first", "second"]);
    expect(
      collection.byExternalRef("source", "alternate").map((item) => item.id),
    ).toEqual(["first"]);
    expect(collection.byExternalRef("source", "missing")).toEqual([]);
  });
});

describe("Collection id-alias resolution (renamed ids)", () => {
  // The share-registry alias map (old id → current id) is wired into the
  // enhancements collection, so a persisted roster/share reference to a
  // since-renamed enhancement id still resolves to the current record.
  it("resolves a renamed enhancement id via get/getAny/has, and adds no alias for the mirror's renames", () => {
    // Every alias whose target still exists resolves; the mirror's renames (D6) add none.
    const live = Object.entries(SHARE_REGISTRY.aliases).find(([, to]) => enhancements.all.some((e) => e.id === to));
    if (live) {
      const [renamed, current] = live;
      expect(enhancements.get(renamed)?.id).toBe(current);
      expect(enhancements.getAny(renamed)?.id).toBe(current);
      expect(enhancements.has(renamed)).toBe(true);
    }
    expect(enhancements.get("a-chink-in-their-armour-host-of-ascension")).toBeUndefined(); // mfm:mirror keep — the stale id
  });

  it("returns the record unchanged for a current (non-aliased) id", () => {
    const id = "a-chink-in-their-armour-host-of-ascension-genestealer-cults";
    expect(enhancements.get(id)?.id).toBe(id);
  });

  it("a bogus id still misses", () => {
    expect(enhancements.get("not-a-real-enhancement-xyz")).toBeUndefined();
    expect(enhancements.has("not-a-real-enhancement-xyz")).toBe(false);
  });

  it("consults idAliases only on a byId miss (canonical id always wins)", () => {
    // A synthetic collection: the alias must never shadow a live canonical id.
    const coll = new Collection<
      { id: string; name: string },
      { id: string; name: string }
    >({
      items: [
        { id: "new-x", name: "New X" },
        { id: "old-x", name: "Old X (still live)" },
      ],
      idOf: (i) => i.id,
      nameOf: (i) => i.name,
      idAliases: { "old-x": "new-x" },
      wrap: (i) => i,
    });
    // "old-x" is a live id → returns itself, NOT the aliased "new-x".
    expect(coll.get("old-x")?.name).toBe("Old X (still live)");
    // A dangling old id (no live record) resolves through the alias.
    const coll2 = new Collection<{ id: string }, { id: string }>({
      items: [{ id: "new-y" }],
      idOf: (i) => i.id,
      idAliases: { "old-y": "new-y" },
      wrap: (i) => i,
    });
    expect(coll2.get("old-y")?.id).toBe("new-y");
    expect(coll2.find("old-y")?.id).toBe("new-y");
    expect(coll2.get("nope")).toBeUndefined();
  });
});

describe("internationalization (diacritic- and punctuation-insensitive lookup)", () => {
  // [ascii query, exact-as-printed query, expected id]
  const cases: [string, string, string][] = [
    ["Kharn the Betrayer", "Khârn the Betrayer", "kharn-the-betrayer"],
    ["Belakor", "Be’lakor", "belakor"],
    ["Korsarro Khan", "Kor’sarro Khan", "korsarro-khan"],
    ["Brokhyr Iron-master", "Brôkhyr Iron-master", "brokhyr-iron-master"],
    ["Uthar the Destined", "Ûthar the Destined", "uthar-the-destined"],
  ];

  for (const [ascii, exact, id] of cases) {
    it(`resolves "${ascii}" and "${exact}" → ${id}`, () => {
      expect(units.find(ascii)?.id).toBe(id);
      expect(units.find(exact)?.id).toBe(id);
    });
  }

  it("is case-insensitive", () => {
    expect(units.find("KHÂRN THE BETRAYER")?.id).toBe("kharn-the-betrayer");
    expect(units.find("be'LAKOR")?.id).toBe("belakor");
  });

  it("does not over-collapse genuinely distinct names", () => {
    expect(normalizeName("Khârn")).not.toBe(normalizeName("Kâhl"));
    // an exact unique name must not pull in unrelated entities
    expect(units.findAll("Khârn the Betrayer").map((u) => u.id)).toEqual([
      "kharn-the-betrayer",
    ]);
  });
});

describe("Kharn proof (the headline one-liner)", () => {
  const kharn = units.find("Kharn");

  it("resolves and links faction / weapons / abilities", () => {
    expect(kharn).toBeDefined();
    expect(kharn!.faction?.id).toBe("world-eaters");
    expect(kharn!.weapons.length).toBe(2);
    expect(kharn!.abilities.map((a) => a.id).sort()).toEqual([
      "berzerker-frenzy-world-eaters",
      // The army rule Kharn's datasheet prints.
      "blessings-of-khorne-world-eaters",
      "leader",
      "legendary-killer-world-eaters",
      "the-betrayer-world-eaters",
    ]);
  });

  it("filters abilities by phase", () => {
    const shooting = kharn!.abilities.filter((a) =>
      a.phases.includes("shooting"),
    );
    expect(shooting.map((a) => a.id)).toEqual(["berzerker-frenzy-world-eaters"]);
  });
});

describe("AbilityView.phases (joined via phase-mappings)", () => {
  it("unions phases across a mapping", () => {
    // Every faction dir maps the one core Deadly Demise record; the phases union.
    expect(abilities.get("deadly-demise")?.phases.sort()).toEqual([
      "fight",
      "shooting",
    ]);
  });

  it("is empty for an ability with no phase-mapping", () => {
    expect(abilities.getAny("leader")?.phases).toEqual([]);
  });
});

describe("AbilityView reusable rules bundles", () => {
  it("expands an entity-backed grant before translating buffs", () => {
    const ds = new Dataset({
      ...emptyRawData(),
      abilities: [
        {
          ability_id: "shared-rules",
          name: "Shared Rules",
          authored_by: "40kdc-community",
          faction_id: "orks",
          game_version: { edition: "11th", dataslate: "test" },
          effect: {
            type: "rules-bundle",
            steps: [
              {
                type: "re-roll",
                target: "this-unit",
                modifier: { roll: "hit", subset: "ones" },
              },
              {
                type: "re-roll",
                target: "this-unit",
                modifier: { roll: "wound", subset: "ones" },
              },
            ],
          },
          scope: { duration: "permanent" },
        } as never,
        {
          ability_id: "bundle-grant",
          name: "Bundle Grant",
          authored_by: "40kdc-community",
          faction_id: "orks",
          game_version: { edition: "11th", dataslate: "test" },
          effect: {
            type: "ability-grant",
            target: "this-unit",
            modifier: { ability: "shared-rules", rules_bundle: true },
          },
          scope: { duration: "permanent" },
        } as never,
        {
          ability_id: "model-bundle-grant",
          name: "Model Bundle Grant",
          authored_by: "40kdc-community",
          faction_id: "orks",
          game_version: { edition: "11th", dataslate: "test" },
          effect: {
            type: "ability-grant",
            target: "this-model",
            modifier: { ability: "shared-rules", rules_bundle: true },
          },
        } as never,
        {
          ability_id: "cycle-a",
          name: "Cycle A",
          authored_by: "40kdc-community",
          faction_id: "orks",
          game_version: { edition: "11th", dataslate: "test" },
          effect: {
            type: "rules-bundle",
            steps: [
              {
                type: "ability-grant",
                target: "this-unit",
                modifier: { ability: "cycle-b", rules_bundle: true },
              },
            ],
          },
          scope: { duration: "permanent" },
        } as never,
        {
          ability_id: "cycle-b",
          name: "Cycle B",
          authored_by: "40kdc-community",
          faction_id: "orks",
          game_version: { edition: "11th", dataslate: "test" },
          effect: {
            type: "rules-bundle",
            steps: [
              {
                type: "ability-grant",
                target: "this-unit",
                modifier: { ability: "cycle-a", rules_bundle: true },
              },
            ],
          },
        } as never,
      ],
    });

    const result = ds.abilities
      .getInFaction("bundle-grant", "orks")!
      .describeBuffs(
        { kind: "ability", abilityId: "bundle-grant", abilityKind: "unit" },
        { phase: "shooting" },
      );

    expect(result.applied.map((buff) => buff.contribution)).toEqual([
      { type: "reroll", roll: "hit", subset: "ones" },
      { type: "reroll", roll: "wound", subset: "ones" },
    ]);
    expect(result.unsupported).toEqual([]);

    const modelGrant = ds.abilities.get("model-bundle-grant")!.describeBuffs(
      { kind: "ability", abilityId: "model-bundle-grant", abilityKind: "attached" },
      { phase: "shooting" },
    );
    expect(modelGrant.applied).toEqual([]);
    expect(modelGrant.activatable).toEqual([]);
    expect(modelGrant.unsupported.length).toBeGreaterThan(0);

    const cyclic = ds.abilities
      .getInFaction("cycle-a", "orks")!
      .describeBuffs(
        { kind: "ability", abilityId: "cycle-a", abilityKind: "unit" },
        { phase: "shooting" },
      );
    expect(cyclic.applied).toEqual([]);
    expect(cyclic.unsupported.map(({ reason }) => reason)).toEqual([
      'effect type "ability-grant" is not modelled by the buff layer',
    ]);
  });
});

describe("aura range ownership", () => {
  const aura = {
    type: "re-roll",
    target: { owner: "friendly", within: { range: { inches: 6 }, of: "this-unit" } },
    modifier: { roll: "hit", subset: "ones" },
  };

  it("does not lift a model-granted definition's aura onto the granting unit", () => {
    expect(auraInches({ type: "ability-grant", target: "this-model", modifier: { definition: { effect: aura } } }))
      .toBeUndefined();
    expect(auraInches({ type: "ability-grant", target: "model-in-this-unit", modifier: { definition: { effect: aura } } }))
      .toBeUndefined();
    expect(auraInches({ type: "ability-grant", target: { level: "model", member_of: "this-unit" }, modifier: { definition: { effect: aura } } }))
      .toBeUndefined();
    expect(auraInches({ type: "ability-grant", target: "this-unit", modifier: { definition: { effect: aura } } }))
      .toBe(6);
  });

  it("resolves per-battle-round ranges without guessing an unknown round", () => {
    const tiered = { ...aura, target: { owner: "friendly", within: { range: { per_battle_round: [{ inches: 3 }, { inches: 6 }] } } } };
    expect(auraInches(tiered)).toBeUndefined();
    expect(auraInches(tiered, 1)).toBe(3);
    expect(auraInches(tiered, 2)).toBe(6);
    expect(auraInches(tiered, 5)).toBe(6);
    expect(auraInches(tiered, 0)).toBeUndefined();
  });
});

describe("reverse links", () => {
  it("AbilityView.units lists units that have the ability", () => {
    expect(abilities.get("berzerker-frenzy-world-eaters")?.units.map((u) => u.id)).toContain(
      "kharn-the-betrayer",
    );
  });

  it("WeaponView.units lists carriers", () => {
    const kharn = units.find("Kharn")!;
    const weapon = kharn.weapons[0];
    expect(weapon.units.some((u) => u.id === "kharn-the-betrayer")).toBe(true);
  });

  it("FactionView links units / weapons", () => {
    const we = factions.find("World Eaters")!;
    expect(we.units.length).toBeGreaterThan(0);
    expect(we.weapons.length).toBeGreaterThan(0);
  });
});

describe("unit-scoped weapon profiles", () => {
  it("links Vanguard Veterans to their distinct master-crafted power weapon", () => {
    const id =
      "master-crafted-power-weapon-vanguard-veteran-squad-with-jump-packs";
    const unit = units.getInFaction(
      "vanguard-veteran-squad-with-jump-packs",
      "adeptus-astartes",
    );

    expect(unit).toBeDefined();
    expect(unit!.raw.weapon_ids).toContain(id);
    expect(unit!.raw.weapon_ids).not.toContain("master-crafted-power-weapon");
    // Each Vanguard Veteran carries it by default; the sergeant's options swap his relic blade.
    const veteran = dataset.unitCompositions
      .find((entry) => entry.unit_id === "vanguard-veteran-squad-with-jump-packs")
      ?.models.find((model) => model.name === "Vanguard Veteran");
    expect(veteran?.default_weapon_ids).toContain(id);

    const scoped = unit!.weapons.find((weapon) => weapon.id === id);
    expect(scoped?.profiles).toHaveLength(1);
    expect(scoped?.profiles[0]).toMatchObject({
      stats: { A: 3, S: 5, AP: -2, D: 2, WS: 3 },
      keywords: [],
    });

    // The shared id keeps a different line (the Ancient in Terminator Armour's).
    const shared = weapons.getInFaction("master-crafted-power-weapon", "adeptus-astartes")?.profiles[0];
    expect(shared).toMatchObject({ stats: { A: 5, WS: 3 } });
    expect(shared?.stats).not.toEqual(scoped?.profiles[0].stats);
  });
});

describe("Tyranid datasheet links", () => {
  it("keeps Tyranid leaders' bodyguards distinct", () => {
    expect(
      dataset.bodyguardsAttachableFrom("old-one-eye", "tyranids").map((unit) => unit.name),
    ).toEqual(["Carnifexes"]);
    expect(
      dataset.bodyguardsAttachableFrom("hyperadapted-raveners", "tyranids").map((unit) => unit.name),
    ).toEqual(["Raveners"]);
  });

  it("exposes the Screamer-Killer's named melee weapon", () => {
    expect(
      dataset.units.getInFaction("screamer-killer", "tyranids")?.weapons
        .filter((weapon) => weapon.raw.type === "melee")
        .map((weapon) => weapon.name),
    ).toEqual(["Screamer-Killer talons"]);
  });
});

describe("leadersAttachableTo", () => {
  it("lists leaders whose attachment data covers the body unit, sorted by name", () => {
    const leaders = dataset.leadersAttachableTo("battle-sisters-squad");
    expect(leaders.map((l) => l.id)).toContain("palatine");
    const names = leaders.map((l) => l.name);
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)));
  });

  it("returns an empty array for a leader unit (nothing attaches to it)", () => {
    expect(dataset.leadersAttachableTo("palatine")).toEqual([]);
  });

  it("returns an empty array for an unknown unit id", () => {
    expect(dataset.leadersAttachableTo("no-such-unit")).toEqual([]);
  });

  it("lists each leader once for every unit, though a shared leader has one record per faction", () => {
    const duplicated: string[] = [];
    for (const unit of dataset.units) {
      const ids = dataset.leadersAttachableTo(unit.id).map((l) => l.id);
      const repeated = ids.filter((id, i) => ids.indexOf(id) !== i);
      if (repeated.length) duplicated.push(`${unit.id}: ${[...new Set(repeated)].join(", ")}`);
    }
    expect(duplicated).toEqual([]);
  });
});

describe("bodyguardsAttachableFrom", () => {
  it("lists the body units a leader can join, sorted by name", () => {
    const bodies = dataset.bodyguardsAttachableFrom("palatine");
    expect(bodies.map((b) => b.id)).toContain("battle-sisters-squad");
    const names = bodies.map((b) => b.name);
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)));
  });

  it("is the inverse of leadersAttachableTo", () => {
    // palatine → battle-sisters-squad, and battle-sisters-squad → palatine.
    expect(
      dataset.bodyguardsAttachableFrom("palatine").map((b) => b.id),
    ).toContain("battle-sisters-squad");
    expect(
      dataset.leadersAttachableTo("battle-sisters-squad").map((l) => l.id),
    ).toContain("palatine");
  });

  it("returns an empty array for a non-leader unit", () => {
    expect(dataset.bodyguardsAttachableFrom("battle-sisters-squad")).toEqual(
      [],
    );
  });

  it("returns an empty array for an unknown unit id", () => {
    expect(dataset.bodyguardsAttachableFrom("no-such-unit")).toEqual([]);
  });
});

describe("edge cases", () => {
  it("a Space Marine successor faction resolves without throwing (units may be inherited)", () => {
    const ultra = factions.get("ultramarines");
    expect(ultra).toBeDefined();
    expect(() => ultra!.units).not.toThrow();
  });

  it("skips dangling link ids rather than throwing", () => {
    const ds = new Dataset({
      ...emptyRawData(),
      units: [
        {
          id: "ghost",
          name: "Ghost",
          faction_id: "nowhere",
          profiles: [{ M: 1, T: 1, W: 1, Sv: 1, Ld: 1, OC: 1 } as never],
          weapon_ids: ["missing-weapon"],
          ability_ids: ["missing-ability"],
          game_version: { edition: "11th", dataslate: "test" },
        } as never,
      ],
    });
    const ghost = ds.units.get("ghost")!;
    expect(ghost.weapons).toEqual([]);
    expect(ghost.abilities).toEqual([]);
    expect(ghost.faction).toBeUndefined();
  });
});

describe("collection integrity", () => {
  it("exposes the embedded data", () => {
    expect(units.size).toBeGreaterThan(900);
    expect(factions.size).toBe(36);
    expect(weapons.size).toBeGreaterThan(0);
    expect(abilities.size).toBeGreaterThan(0);
  });

  it("links every declared Tyranids faction rule to a faction ability", () => {
    const tyranids = factions.get("tyranids");
    // In the order the dump prints them.
    expect(tyranids?.raw.faction_rule_ids).toEqual([
      "synapse-tyranids",
      "shadow-in-the-warp-tyranids",
      "strategic-commander-tyranids",
    ]);

    for (const ruleId of tyranids!.raw.faction_rule_ids) {
      expect(abilities.get(ruleId)?.raw.ability_type).toBe(
        "faction",
      );
    }
  });

  it("keeps every ability record: ids are unique across factions, and every faction record names its faction", () => {
    const ids = abilities.all.map((a) => a.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.length).toBe(RAW_DATA.abilities.length);
    for (const a of abilities.all) {
      if (a.raw.faction_id) expect(a.id === a.raw.faction_id || a.id.endsWith(`-${a.raw.faction_id}`), a.id).toBe(true);
    }
  });

  it("folds shared _core abilities into the collection", () => {
    expect(abilities.get("benefit-of-cover")).toBeDefined();
  });

  it("gives each faction's copy of a shared datasheet only what its own datasheet prints", () => {
    // The World Eaters Lord of Skulls prints the Idol of Blessed Blood; the CSM one does not
    // (its old copy of the Idol was contamination from the other datasheet).
    const we = units.getInFaction("khorne-lord-of-skulls", "world-eaters")!;
    const csm = units.getInFaction("khorne-lord-of-skulls", "chaos-space-marines")!;
    expect(we.abilities.map((a) => a.id)).toContain("idol-of-blessed-blood-khorne-lord-of-skulls-world-eaters");
    expect(csm.abilities.some((a) => a.id.startsWith("idol-of-blessed-blood"))).toBe(false);
    // Both print Deadly Demise at the same rating, read from the unit.
    expect(we.ratingOf("deadly-demise")).toBe("D6+2");
    expect(csm.ratingOf("deadly-demise")).toBe("D6+2");
  });

  it("falls back to the faction-less _core pool for ids outside the unit's faction", () => {
    const ability = {
      name: "Benefit of Cover",
      ability_id: "benefit-of-cover",
    };
    const ds = new Dataset({
      ...emptyRawData(),
      units: [
        {
          id: "scout",
          name: "Scout",
          faction_id: "test-faction",
          profiles: [{ M: 6, T: 3, W: 1, Sv: 4, Ld: 7, OC: 1 } as never],
          ability_ids: ["benefit-of-cover"],
          game_version: { edition: "11th", dataslate: "test" },
        } as never,
      ],
      // A _core-pool record carries no faction_id — getInFaction misses it,
      // the getAny fallback finds it.
      abilities: [ability as never],
    });
    const scout = ds.units.get("scout")!;
    expect(scout.abilities.map((a) => a.id)).toEqual(["benefit-of-cover"]);
  });

  it("is iterable", () => {
    const collected = [...factions];
    expect(collected.length).toBe(factions.size);
  });

  it("retains every faction's ability copy (no within-faction duplicates to collapse)", () => {
    // Cross-faction copies are kept by the (faction_id, id) dedupe key, and
    // integrity forbids within-faction duplicate ids — so the collection is
    // the raw bundle, record for record.
    expect(abilities.size).toBe(RAW_DATA.abilities.length);
  });
});

describe("AbilityView verification helpers", () => {
  it("reports isVerified, isProvisional, and isStub consistently across the embedded dataset", () => {
    const all = dataset.abilities.all;
    expect(all.length).toBeGreaterThan(0);

    let verifiedCount = 0;
    let provisionalCount = 0;
    let stubCount = 0;
    for (const a of all) {
      const ds = a.raw.game_version?.dataslate;
      expect(a.isStub).toBe(a.raw.stub === true);
      expect(a.isProvisional).toBe(!ds || ds === "pre-launch-provisional");
      expect(a.isVerified).toBe(!a.isStub && !a.isProvisional);
      if (a.isVerified) verifiedCount++;
      if (a.isProvisional) provisionalCount++;
      if (a.isStub) stubCount++;
    }
    expect(verifiedCount).toBeGreaterThan(0);
    expect(provisionalCount).toBeGreaterThan(0);
    expect(stubCount).toBeGreaterThan(0);
  });
});

function emptyRaw() {
  return {
    units: [],
    weapons: [],
    weaponKeywords: [],
    factions: [],
    abilities: [],
    phaseMappings: [],
    detachments: [],
    stratagems: [],
    enhancements: [],
    leaderAttachments: [],
    unitCompositions: [],
    wargearOptions: [],
    gameVersions: [],
    missions: [],
    missionMatchups: [],
    missionCards: [],
    deploymentPatterns: [],
    forceDispositions: [],
    resourcePools: [],
    interactionFlags: [],
  };
}
