import { describe, it, expect, beforeAll } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import { DEFAULT_DUMP_PATH, loadDump, MfmDump } from "../src/mfm/loader.js";
import { CORE_DIR } from "../src/mfm/repo-files.js";
import { nameToId, detachmentScopedId } from "../src/converters/id-generator.js";
import { buildStratCanon, runStratagems, deriveTrigger, namesEitherTurnPhase, type StratagemCanon } from "../src/mfm/stratagems.js";
import { seedStratagems } from "../src/mfm/seed-stratagems.js";
import { partialDump } from "./mfm-fixture.js";

/**
 * WS4 stratagem field reconcile. The canon derivation (dump row → first-class
 * player_turn/type/category) is unit-tested with synthetic fixtures; the
 * whole-repo reconcile is dump-guarded (the dump is gitignored, so CI without it
 * skips those). The load-bearing contract this pins: phases are NEVER written from
 * the buggy `stratagem_phase` index — authored phases win.
 */

/** Minimal synthetic dump: a detachment-scoped battle tactic, a core stratagem
 *  with a null category, and a detachment-scoped opponent-turn epic deed. */
function fixture(): MfmDump {
  return partialDump({
    data: {
      // A codex publication places the detachment's stratagems in its faction; the core one is Core Rules'.
      faction_keyword: [{ id: "fk-sm", parentFactionKeywordId: null, localisations: { en: { name: "Adeptus Astartes" } } }],
      publication: [
        { id: "codex", factionKeywordId: "fk-sm", isCombatPatrol: false, isLegends: false, isCoreRules: false, localisations: { en: { name: "Codex" } } },
        { id: "core", factionKeywordId: null, isCombatPatrol: false, isLegends: false, isCoreRules: true, localisations: { en: { name: "Core" } } },
      ],
      detachment: [
        { id: "d1", publicationId: "codex", localisations: { en: { name: "Bastion Task Force" } } },
      ],
      stratagem: [
        {
          id: "s1",
          key: "eitherPlayer",
          category: "battleTactic",
          cpCost: "1",
          detachmentId: "d1",
          localisations: { en: { name: "Codex Discipline", whenRules: "Your Shooting phase or the Fight phase." } },
        },
        {
          id: "s2",
          key: "yourTurn",
          category: null,
          cpCost: "1",
          detachmentId: null,
          publicationId: "core",
          localisations: { en: { name: "Insane Bravery", whenRules: "Battle-shock step of your Command phase." } },
        },
        {
          id: "s3",
          key: "opponentsTurn",
          category: "epicDeed",
          cpCost: "2",
          detachmentId: "d1",
          secondaryEffectAdditionalCPCost: 1,
          localisations: { en: { name: "Sudden Reprisal", whenRules: "Your opponent's Movement phase." } },
        },
      ],
    },
  });
}

describe("rules-text player_turn override", () => {
  it("follows the card's own WHEN where the dump key says either player", () => {
    const base = fixture();
    const dump = partialDump({
      data: {
        ...base.tables,
        stratagem: [{
          id: "55efd318-ef65-4419-b499-d9dadbd42886",
          key: "eitherPlayer",
          category: null,
          cpCost: "1",
          detachmentId: "d1",
          localisations: { en: { name: "Fabricated Safeguards", whenRules: "Your Movement phase." } },
        }],
      },
    } as never);
    const [canon] = [...buildStratCanon(dump).values()];
    expect(canon!.player_turn).toBe("your-turn");
  });
});

describe("stratagem canon derivation (synthetic)", () => {
  const canon = buildStratCanon(fixture());

  it("maps the first-class key to player_turn (eitherPlayer => either)", () => {
    const c = canon.get("codex-discipline-bastion-task-force-adeptus-astartes")!; // mfm:mirror keep — the synthetic dump's id
    expect(c.player_turn).toBe("either");
    expect(c.type).toBe("battle-tactic");
    expect(c.category).toBe("detachment");
    expect(c.cp_cost).toBe(1);
  });

  it("treats a null detachmentId as the core category and a null category as no type", () => {
    const c = canon.get("insane-bravery")!;
    expect(c.player_turn).toBe("your-turn");
    expect(c.category).toBe("core");
    expect(c.type).toBeNull();
  });

  it("maps opponentsTurn => opponent-turn and epicDeed => epic-deed", () => {
    const c = canon.get("sudden-reprisal-bastion-task-force-adeptus-astartes")!;
    expect(c.player_turn).toBe("opponent-turn");
    expect(c.type).toBe("epic-deed");
  });

  it("carries the secondary effect's extra CP, and null where the dump has none", () => {
    expect(canon.get("sudden-reprisal-bastion-task-force-adeptus-astartes")!.secondary_effect_extra_cp).toBe(1);
    expect(canon.get("insane-bravery")!.secondary_effect_extra_cp).toBeNull();
    const zero = partialDump({
      data: { ...fixture().tables, stratagem: [{ id: "s0", key: "yourTurn", category: null, cpCost: "1", detachmentId: "d1", secondaryEffectAdditionalCPCost: 0, localisations: { en: { name: "Fabricated Gambit" } } }] },
    } as never);
    expect([...buildStratCanon(zero).values()][0]!.secondary_effect_extra_cp).toBeNull();
  });

  it("derives review-only phases from whenRules prose (both phases of an 'or' idiom)", () => {
    const c = canon.get("codex-discipline-bastion-task-force-adeptus-astartes")!; // mfm:mirror keep — the synthetic dump's id
    expect(c.phases_review).toEqual(expect.arrayContaining(["shooting", "fight"]));
  });
});

describe("namesEitherTurnPhase", () => {
  it("finds a phase named with no owner, which is used in either player's turn", () => {
    expect(namesEitherTurnPhase("Your opponent’s Shooting phase or the <b>Fight</b> phase, just after an enemy unit has selected its targets.")).toBe(true);
    expect(namesEitherTurnPhase("Start of the Command phase.")).toBe(true);
    expect(namesEitherTurnPhase("Your Shooting phase or your Fight phase.")).toBe(false);
    expect(namesEitherTurnPhase("Your opponent’s Movement phase, at the end of the Reinforcements step.")).toBe(false);
    expect(namesEitherTurnPhase(null)).toBe(false);
    // The prose fallback agrees: an unlabeled phase beside an owned one is either player's.
    expect(deriveTrigger("Your opponent’s Shooting phase or the Fight phase.").player_turn).toBe("either");
    expect(deriveTrigger("Your opponent’s Shooting phase.").player_turn).toBe("opponent-turn");
  });
});

describe("deriveTrigger (phases review)", () => {
  it("returns null phases when prose is absent", () => {
    expect(deriveTrigger(null).phases).toBeNull();
  });
  it("collects every named phase in the prose", () => {
    expect(deriveTrigger("Your Movement phase or Charge phase.").phases).toEqual(
      expect.arrayContaining(["movement", "charge"]),
    );
  });
  it("reads phase names that share one 'phase' as a list, and ignores a move named after a phase", () => {
    expect(deriveTrigger("Your Movement or your Charge phase, when a unit is selected to make a charge move.").phases)
      .toEqual(["movement", "charge"]);
    expect(deriveTrigger("Start of your Movement or Charge phase.").phases).toEqual(["movement", "charge"]);
    expect(deriveTrigger("Your Movement/Charge phase, when a unit is selected to move or declares a charge.").phases)
      .toEqual(["movement", "charge"]);
    expect(deriveTrigger("Your opponent’s Shooting phase or the Fight phase, just after a unit has selected its targets.").phases)
      .toEqual(["shooting", "fight"]);
  });
  it("reads 'any phase' as every phase and takes out an excluded one", () => {
    expect(deriveTrigger("Start of any phase (excluding the Command phase).").phases)
      .toEqual(["movement", "shooting", "charge", "fight"]);
    expect(deriveTrigger("End of your Command phase.").phases).toEqual(["command"]);
  });
});

describe.skipIf(!fs.existsSync(DEFAULT_DUMP_PATH))("stratagem reconcile over the real dump", () => {
  // Load the dump lazily in beforeAll — never in the describe body, which Vitest
  // executes at collection time regardless of skipIf, before the guard applies.
  let dump: MfmDump;
  let canon: Map<string, StratagemCanon>;
  beforeAll(() => {
    dump = loadDump();
    canon = buildStratCanon(dump);
  });

  it("derives player_turn/type/category for a known detachment stratagem", () => {
    const c = canon.get("frenzied-resilience-berzerker-warband-world-eaters")!;
    expect(c.player_turn).toBe("either");
    expect(c.type).toBe("battle-tactic");
    expect(c.category).toBe("detachment");
  });

  it("never overwrites authored phases from the buggy stratagem_phase index", () => {
    // Insane Bravery is a core (detachment-less) Command-phase battle-shock
    // stratagem in the root store; stratagem_phase wrongly tags it chargePhase.
    // The reconcile must leave authored phases intact.
    const file = path.join(CORE_DIR, "stratagems.json");
    const rec = JSON.parse(fs.readFileSync(file, "utf8")).find(
      (s: { id: string }) => s.id === "insane-bravery",
    ) as { phases: string[] };
    expect(rec.phases).toEqual(["command"]);
  });

  it("reflects the applied dump player_turn in the data (idempotent end-state)", () => {
    const file = path.join(CORE_DIR, "adeptus-astartes", "stratagems.json");
    const rec = JSON.parse(fs.readFileSync(file, "utf8")).find(
      (s: { id: string }) => s.id === "armour-of-contempt-assault-brethren-adeptus-astartes",
    ) as { player_turn: string };
    expect(rec.player_turn).toBe("either");
  });

  it("stores the secondary effect's extra CP on exactly the stratagems the dump charges for it", () => {
    const charged = [...canon].filter(([, c]) => c.secondary_effect_extra_cp != null).map(([id]) => id).sort();
    const stored: string[] = [];
    for (const file of [path.join(CORE_DIR, "stratagems.json"), ...fs.readdirSync(CORE_DIR).map((d) => path.join(CORE_DIR, d, "stratagems.json"))]) {
      if (!fs.existsSync(file)) continue;
      for (const s of JSON.parse(fs.readFileSync(file, "utf8")) as { id: string; secondary_effect_extra_cp?: number }[]) {
        if (s.secondary_effect_extra_cp != null) {
          expect(s.secondary_effect_extra_cp).toBe(canon.get(s.id)?.secondary_effect_extra_cp);
          stored.push(s.id);
        }
      }
    }
    expect(charged.length).toBeGreaterThan(0);
    expect(stored.sort()).toEqual(charged);
  });

  it("never writes a type that conflicts with an authored one (fill-only contract)", () => {
    const report = runStratagems(dump, false);
    const conflicts = report.dirs.reduce((a, d) => a + d.typeConflict.length, 0);
    expect(conflicts).toBe(0);
  });

  it("only stages stratagems.json files", () => {
    const report = runStratagems(dump, false);
    for (const s of report.staged) expect(s.path).toMatch(/stratagems\.json$/);
  });
});

describe.skipIf(!fs.existsSync(DEFAULT_DUMP_PATH))("seedStratagems over the real dump", () => {
  // Load the dump lazily in beforeAll — never in the describe body, which Vitest
  // executes at collection time regardless of skipIf, before the guard applies.
  let dump: MfmDump;
  let report: ReturnType<typeof seedStratagems>;
  beforeAll(() => {
    dump = loadDump();
    report = seedStratagems(dump);
  });

  it("is idempotent — the competitive set is already seeded (0 new)", () => {
    expect(report.seeded.length).toBe(0);
    for (const s of report.staged) expect(s.path).toMatch(/stratagems\.json$/);
  });

  it("is idempotent after the complete sync includes Combat Patrol records", () => {
    expect(report.heldBackCombatPatrol).toEqual([]);
    expect(seedStratagems(dump, { includeCombatPatrol: true }).seeded).toEqual([]);
  });

  it("seeds a reprinted detachment's new stratagems despite its stale roster and gap list", () => {
    // Gladius was reissued in 963 with new stratagems; neither the old repo roster nor the gap
    // list recorded from an earlier pass may keep them out once the detachment links the dump.
    const aa = JSON.parse(fs.readFileSync(path.join(CORE_DIR, "adeptus-astartes", "stratagems.json"), "utf8")) as { id: string }[];
    expect(aa.map((s) => s.id)).toContain("a-worthy-death-gladius-task-force-adeptus-astartes");
  });

  it("does not re-seed the seeded 'Ardmob Combat Patrol stratagems", () => {
    // 'Ardmob was the last accepted stratagem gap; its stratagems are repo records now, so nothing
    // is held outside a roster and nothing is seeded again.
    const orks = JSON.parse(fs.readFileSync(path.join(CORE_DIR, "orks", "stratagems.json"), "utf8")) as { id: string }[];
    expect(orks.map((s) => s.id)).toEqual(expect.arrayContaining(["get-stuck-in-ardmob-orks", "krump-em-ardmob-orks", "medi-squigs-ardmob-orks"]));
    // Combat Patrol: Assault Brood (added in data_version 1008) is not yet seeded, so its 3 CP stratagems sit outside the roster.
    expect(report.skippedOutsideRoster.every((id) => id.includes("assault-brood"))).toBe(true);
    expect(seedStratagems(dump, { includeCombatPatrol: true }).seeded.map((s) => s.id)).not.toContain("krump-em-ardmob-orks");
  });
  it("never seeds a duplicate of a core stratagem (the mirrored core id is the repo's id)", () => {
    // The dump's one-word "Counteroffensive" is the repo's core `counteroffensive`
    // (D11: the dump's spelling), so it is neither seeded again nor held as coreless.
    expect(report.seeded.map((s) => s.id)).not.toContain("counteroffensive");
    expect(report.skippedCoreless).toEqual([]);
    const core = JSON.parse(fs.readFileSync(path.join(CORE_DIR, "stratagems.json"), "utf8")) as { id: string }[];
    expect(core.map((s) => s.id)).toContain("counteroffensive");
  });

  it("persists legal provisional skeletons from the completed sync", () => {
    const file = path.join(CORE_DIR, "adepta-sororitas", "stratagems.json");
    const records = JSON.parse(fs.readFileSync(file, "utf8")) as {
      category: string;
      phases: string[];
      timing: string;
      player_turn: string;
      game_version: { dataslate: string };
    }[];
    const rec = records.find((record) => record.game_version.dataslate === "pre-launch-provisional");
    expect(rec).toBeDefined();
    expect(rec!.category).toBe("detachment");
    expect(rec!.phases.length).toBeGreaterThan(0);
    expect(rec!.timing).toBe("once-per-phase");
    expect(["your-turn", "opponent-turn", "either"]).toContain(rec!.player_turn);
  });
});
