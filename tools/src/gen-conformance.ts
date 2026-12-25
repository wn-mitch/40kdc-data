/**
 * Generate the cross-implementation conformance corpus under repo-root
 * `conformance/`. The TypeScript package is the reference implementation, so
 * the goldens it emits are what the Rust crate must reproduce byte-for-byte
 * (structurally). Run via `npm run gen:conformance`; CI regenerates and asserts
 * `git diff --exit-code conformance/` is clean.
 *
 * Outputs:
 * - `conformance/normalize.json` — `[{ input, expected }]` for normalizeName.
 * - `conformance/roster/<case>/expected.roster.json` — the resolved Roster.
 * - `conformance/roster/<case>/expected.<fmt>.{txt,json}` — every export
 *   target's golden output. The TS exporter is the oracle; the Rust mirror
 *   asserts byte-equal output for the same Roster.
 * - `conformance/roster/<case>/input.newrecruit-{wtc-compact,wtc-full,simple}.txt`
 *   — text inputs derived from the seed by the exporter, so a re-import
 *   regression in either implementation surfaces immediately.
 * - Canonical recipient-snapshot rows in `abilities-resolver/*from-dsl.json`,
 *   preserving the other seeded rows, and `cruncher/canonical-weapon-scope-*.json`.
 *
 * Seeding: each `<case>/` carries one canonical input — either the legacy
 * `input.json` (ListForge) or `input.newrecruit-json.json` (NewRecruit). Other
 * inputs are derived.
 */
import { ATTACKERS_OF_TARGET_CASES, EVENT_SUBJECT_MODEL_CASES } from "./gen-conformance-model-refs-cases.js";
import {
  readdirSync,
  readFileSync,
  writeFileSync,
  existsSync,
  mkdirSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { Dataset } from "./data/dataset.js";
import { normalizeName } from "./data/normalize.js";
import {
  describeScoringCard,
  describeAbility,
  type Effect,
  type AbilityUsage,
  type AbilityTrigger,
} from "./translate/index.js";
import type { GameEvent } from "./generated.js";
import { awardsOf } from "./scoring/index.js";
import { createRunnerState, dispatch } from "./runner.js";
import { exportRoster, type ExportFormat } from "./export/index.js";
import {
  decodeShareToken,
  encodeShareToken,
  shareRegistryVersion,
  type ShareList,
} from "./share/index.js";
import { importRoster, REGISTERED_ADAPTERS } from "./import/import-roster.js";
import { selectAdapter } from "./import/adapter.js";
import type { ParsedRoster, Roster } from "./import/types.js";
import { encodeBase } from "./runner.js";
import { attributeStages } from "./cruncher/attribution.js";
import { allocate, allocateAttached, type AllocationOutput, type AttachedAllocationOutput, type DamageZeroing } from "./cruncher/allocation.js";
import type { Buff } from "./cruncher/buffs.js";
import type { EngineInput } from "./cruncher/index.js";
import {
  resolveLayout,
  type TerrainTemplate as ResolverTemplate,
  type TerrainLayout as ResolverLayout,
} from "./terrain/resolve.js";
import { keystoneMeasurements, BOARD_INCHES } from "./terrain/keystones.js";
import {
  canonicalAttackCompareCases,
  canonicalCriticalWoundCases,
  canonicalRerollSubsetCases,
  canonicalRemovedKeywordCruncherCases,
  canonicalWeaponScopeCases,
} from "./gen-conformance-cruncher-cases.js";
import {
  GAME_MODE_LINKED_QUERIES,
  runGameModeQuery,
} from "./gen-conformance-game-mode-cases.js";
import { canonicalMortalSourceCases, canonicalUnitMortalSourceCases } from "./gen-conformance-mortal-cases.js";
import { canonicalDefensiveLeverCases } from "./gen-conformance-defensive-levers.js";
import { canonicalMfmLoadoutCases } from "./gen-conformance-mfm-loadout.js";
import { canonicalMfmUnitCases } from "./gen-conformance-mfm-unit.js";
import { canonicalDslCases, refreshResolverDslCases, withCanonicalDslCases, type ResolverDslCase } from "./gen-conformance-resolver-dsl.js";
import { canonicalSelectedEnemyCruncherCases } from "./gen-conformance-selection-cases.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = join(__dirname, "../..");
const CONFORMANCE = join(REPO_ROOT, "conformance");

const NORMALIZE_INPUTS = [
  // NFD diacritic strip
  "Khârn the Betrayer",
  "Brôkhyr",
  "Ûthar",
  "Magnús",
  // apostrophe / quote variants
  "T'au",
  "Be’lakor",
  "Kor’sarro Khan",
  "Aetaos'rau'keres",
  "‘quoted’",
  // whitespace / hyphen collapse + trim
  "Brôkhyr Iron-master",
  "  the   betrayer  ",
  "space--marines",
  // Unicode hyphens and dashes (U+2010–U+2015) and the minus sign (U+2212)
  // collapse like the ASCII hyphen: GW's data keeps the non-breaking hyphen
  // (`Grav‑Tank`, U+2011) while roster exports print ASCII `Grav-Tank`.
  "Grav\u2010Tank",
  "Grav\u2011Tank",
  "Grav\u2012Tank",
  "Grav\u2013Tank",
  "Grav\u2014Tank",
  "Grav\u2015Tank",
  "Grav\u2212Tank",
  "Agents of the Imperium \u2014 Deathwatch",
  // casefold
  "KHÂRN THE BETRAYER",
  // already-normalized (idempotence)
  "kharn the betrayer",
  // distinctness anchors (must NOT collapse together)
  "Khorne",
  "Khârn",
  // Unicode whitespace beyond ASCII — every Unicode whitespace must collapse
  // identically across implementations or `find("Khorne Lord")` and
  // `find("Khorne Lord")` will silently disagree across ports.
  "Khorne Lord",
  "Khorne　Lord",
  // Turkish dotted-I: NFD decomposes to `I` + combining dot above; the dot is
  // stripped, then locale-independent lowercase yields `i`. The case pins that
  // no implementation introduces locale-aware casefolding (which would map
  // `I` → `ı` under Turkish locale and break ASCII-text search).
  "İmperial Fists",
  // Zero-width joiner: passes through every step today. Pinned so behavior
  // does not silently change — if a future commit strips Cf-category chars,
  // this golden updates in the same PR.
  "Khorne‍Lord",
];

function writeJson(path: string, value: unknown): void {
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);
}

function writeText(path: string, value: string): void {
  writeFileSync(path, value);
}

function genNormalize(): void {
  const table = NORMALIZE_INPUTS.map((input) => ({
    input,
    expected: normalizeName(input),
  }));
  writeJson(join(CONFORMANCE, "normalize.json"), table);
  console.log(`normalize.json: ${table.length} cases`);
}

/** Locate the canonical input for a fixture dir: prefer `input.json` (legacy
 * ListForge), then `input.newrecruit-json.json` (NewRecruit), then the
 * text-only `input.gw.txt` / `input.listforge-text.txt` (app text exports —
 * import-only, like ListForge). */
function seedRoster(caseDir: string, ds: Dataset): Roster {
  const decoded = decodeCanonicalSeed(caseDir);
  return importRoster(decoded, { dataset: ds });
}

/** Return the decoded payload for the canonical seed — the same value the
 * import pipeline would dispatch on. JSON seeds come back parsed; text seeds
 * come back as the raw string. */
function decodeCanonicalSeed(caseDir: string): unknown {
  const jsonSeed = join(caseDir, "input.json");
  if (existsSync(jsonSeed)) {
    return JSON.parse(readFileSync(jsonSeed, "utf8"));
  }
  const nrSeed = join(caseDir, "input.newrecruit-json.json");
  if (existsSync(nrSeed)) {
    return JSON.parse(readFileSync(nrSeed, "utf8"));
  }
  const gwSeed = join(caseDir, "input.gw.txt");
  if (existsSync(gwSeed)) {
    return readFileSync(gwSeed, "utf8");
  }
  const lfTextSeed = join(caseDir, "input.listforge-text.txt");
  if (existsSync(lfTextSeed)) {
    return readFileSync(lfTextSeed, "utf8");
  }
  // A hand-authored WTC-full seed — used for cases exercising WTC-only header
  // features (e.g. `+ FORCE DISPOSITION:`). Import-only, like the other text
  // seeds: the non-WTC formats can't carry the disposition, so their derived
  // round-trip inputs would diverge structurally. Checked after the
  // NewRecruit-JSON seed above, so it never shadows a NewRecruit-seeded case's
  // DERIVED `input.newrecruit-wtc-full.txt`.
  const wtcFullSeed = join(caseDir, "input.newrecruit-wtc-full.txt");
  if (existsSync(wtcFullSeed)) {
    return readFileSync(wtcFullSeed, "utf8");
  }
  // A hand-authored canonical Roster (roster-json) — the lossless carrier used
  // for cases that no upstream format can yet express, e.g. multi-detachment
  // 11e lists. Like the legacy seeds it is import-only (no derived round-trip
  // inputs are generated), since the text/header exporters print every
  // detachment but their importers read only one.
  const rosterJsonSeed = join(caseDir, "input.roster-json.json");
  if (existsSync(rosterJsonSeed)) {
    return JSON.parse(readFileSync(rosterJsonSeed, "utf8"));
  }
  throw new Error(`no canonical input found in ${caseDir}`);
}

/** Run a decoded payload through the adapter pipeline up to (but not past)
 * resolution. The result is the format-agnostic ParsedRoster — the same
 * intermediate the resolver consumes. Pinning this layer surfaces parser
 * regressions even when resolution masks them. */
function parsedFromCanonicalSeed(caseDir: string): ParsedRoster {
  const decoded = decodeCanonicalSeed(caseDir);
  const adapter = selectAdapter(decoded, [...REGISTERED_ADAPTERS]);
  return adapter.parse(decoded);
}

const TEXT_FORMATS: {
  format: ExportFormat;
  inputName: string;
  goldenName: string;
}[] = [
  {
    format: "newrecruit-wtc-compact",
    inputName: "input.newrecruit-wtc-compact.txt",
    goldenName: "expected.newrecruit-wtc-compact.txt",
  },
  {
    format: "newrecruit-wtc-full",
    inputName: "input.newrecruit-wtc-full.txt",
    goldenName: "expected.newrecruit-wtc-full.txt",
  },
  {
    format: "newrecruit-simple",
    inputName: "input.newrecruit-simple.txt",
    goldenName: "expected.newrecruit-simple.txt",
  },
];

// Export-only text formats — no importer exists, so they get an `expected.*.txt`
// byte-equality golden but never a derived `input.*.txt` round-trip seed.
const EXPORT_ONLY_TEXT_FORMATS: { format: ExportFormat; goldenName: string }[] =
  [
    { format: "atc-2026-compact", goldenName: "expected.atc-2026-compact.txt" },
    { format: "atc-2026-full", goldenName: "expected.atc-2026-full.txt" },
  ];

// Export-only *Dataset-backed* formats — no importer, and the serializer reads
// the dataset (not just the Roster), so the golden is generated with `ds`
// passed through `exportRoster`. Byte-parity holds across ports because every
// port embeds the same dataset.
const EXPORT_ONLY_DATASET_FORMATS: {
  format: ExportFormat;
  goldenName: string;
}[] = [{ format: "yellowscribe", goldenName: "expected.yellowscribe.ros" }];

function genRosters(): void {
  const ds = Dataset.embedded();
  const rosterDir = join(CONFORMANCE, "roster");
  for (const entry of readdirSync(rosterDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const caseDir = join(rosterDir, entry.name);

    const seed = seedRoster(caseDir, ds);
    writeJson(join(caseDir, "expected.roster.json"), seed);

    // Parsed-stage golden — the intermediate ParsedRoster produced by the
    // adapter for the canonical seed, before resolution. Catches parser bugs
    // that resolution would otherwise mask (e.g. wrong unit count from a
    // duplicate cost line that resolves to the same unit twice).
    writeJson(
      join(caseDir, "expected.parsed.json"),
      parsedFromCanonicalSeed(caseDir),
    );

    // JSON export golden — NewRecruit-shaped skeleton.
    const jsonOut = exportRoster(seed, "newrecruit-json");
    writeJson(
      join(caseDir, "expected.newrecruit-json.json"),
      JSON.parse(jsonOut),
    );

    // Canonical Roster JSON export — should equal the resolved roster.
    writeJson(
      join(caseDir, "expected.roster-json.json"),
      JSON.parse(exportRoster(seed, "roster-json")),
    );

    // Text exports: always write the export golden so every fixture exercises
    // the cross-implementation byte-equality check. Only write the
    // `input.*.txt` round-trip seed when the fixture was authored for the
    // NewRecruit pipeline — legacy ListForge fixtures carry decoration
    // (multi-force warnings, leader-attachment inference) that the simple/wtc
    // exporters can't fully preserve, so the round-trip would fail
    // structurally rather than uncover a parser bug.
    const isNewRecruitSeed = existsSync(
      join(caseDir, "input.newrecruit-json.json"),
    );
    // The header text formats (wtc-compact/full, simple) print every detachment
    // but their parsers read only one, so a multi-detachment roster can't
    // round-trip through them — emit the export golden but not the derived
    // round-trip input (the same reasoning as the legacy-ListForge skip).
    const textRoundTrippable = isNewRecruitSeed && seed.detachments.length <= 1;
    for (const { format, inputName, goldenName } of TEXT_FORMATS) {
      const out = exportRoster(seed, format);
      writeText(join(caseDir, goldenName), out);
      if (textRoundTrippable) {
        writeText(join(caseDir, inputName), out);
      }
    }

    // Export-only text formats (ATC 2026) — golden only, never a round-trip input.
    for (const { format, goldenName } of EXPORT_ONLY_TEXT_FORMATS) {
      writeText(join(caseDir, goldenName), exportRoster(seed, format));
    }

    // Export-only Dataset-backed formats (Yellowscribe `.ros`) — golden only.
    // Pass the dataset so the serializer can resolve stat lines / weapons /
    // abilities; there's no importer, so no round-trip input.
    for (const { format, goldenName } of EXPORT_ONLY_DATASET_FORMATS) {
      writeText(join(caseDir, goldenName), exportRoster(seed, format, ds));
    }

    // Rosterizer JSON export + a derived round-trip input. The exporter is
    // deterministic and round-trips through the adapter, so emitting it as
    // both `expected.rosterizer.json` and `input.rosterizer.json` pins the
    // cross-implementation goldens and the importer regression at the same
    // time. Same NewRecruit-seed gate as the text formats — multi-force
    // ListForge fixtures lose their provisional leader-attachment under
    // round-trip, so they only get the export golden, not the derived input.
    const rosterizerOut = exportRoster(seed, "rosterizer");
    writeJson(
      join(caseDir, "expected.rosterizer.json"),
      JSON.parse(rosterizerOut),
    );
    if (isNewRecruitSeed) {
      writeJson(
        join(caseDir, "input.rosterizer.json"),
        JSON.parse(rosterizerOut),
      );
    }

    console.log(
      `roster/${entry.name}: ${seed.units.length} units, ${seed.diagnostics.warnings.length} warnings`,
    );
  }
}

/**
 * Linked-API query cases. Each descriptor names a query method on Dataset, the
 * args to call it with, and how the result should be compared.
 *
 * `comparison: "ordered"` pins the result order — used for queries that iterate
 * a data-driven array (`unit.ability_ids`, `unit.weapon_ids`) where order is
 * encoded in the data and both implementations iterate it the same way.
 *
 * `comparison: "set"` pins only the set of ids — used for queries that walk an
 * index (faction → abilities, ability → phases) where iteration order depends
 * on dataset bundler internals and is incidental. Ids are sorted before
 * comparison.
 *
 * `comparison: "scalar"` pins a single id-or-null result (find_* and
 * faction_of(unit)).
 */
type LinkedApiQuery =
  | {
      name: string;
      query: "find_unit";
      args: { query: string };
      comparison: "scalar";
    }
  | {
      name: string;
      query: "find_weapon";
      args: { query: string };
      comparison: "scalar";
    }
  | {
      name: string;
      query: "find_faction";
      args: { query: string };
      comparison: "scalar";
    }
  | {
      name: string;
      query: "find_ability";
      args: { query: string };
      comparison: "scalar";
    }
  | {
      name: string;
      query: "abilities_of";
      args: { unitId: string };
      comparison: "ordered";
    }
  | {
      name: string;
      query: "weapons_of";
      args: { unitId: string };
      comparison: "ordered";
    }
  | {
      name: string;
      query: "phases_of";
      args: { abilityId: string };
      comparison: "set";
    }
  | {
      name: string;
      query: "faction_of";
      args: { unitId: string };
      comparison: "scalar";
    }
  | {
      name: string;
      query: "abilities_of_faction";
      args: { factionId: string };
      comparison: "set";
    }
  | {
      name: string;
      query: "weapons_of_faction";
      args: { factionId: string };
      comparison: "set";
    }
  | {
      name: string;
      query: "logo_url_of_faction";
      args: { factionId: string };
      comparison: "scalar";
    }
  | {
      name: string;
      query: "base_size_of";
      args: { unitId: string };
      comparison: "scalar";
    }
  | {
      name: string;
      query: "model_bases_of";
      args: { unitId: string };
      comparison: "ordered";
    }
  | {
      name: string;
      query: "base_loadout";
      args: { unitId: string; factionId?: string; modelCount: string };
      comparison: "set";
    }
  | {
      name: string;
      query: "maximal_loadout";
      args: { unitId: string; factionId?: string; modelCount: string };
      comparison: "set";
    }
  | {
      name: string;
      query: "weapon_bounds";
      args: { unitId: string; factionId?: string; modelCount: string };
      comparison: "set";
    }
  | {
      name: string;
      query: "loadout_candidates";
      args: {
        unitId: string;
        factionId?: string;
        modelCount: string;
        limit?: string;
      };
      comparison: "ordered";
    }
  | {
      name: string;
      query: "units_with_keyword";
      args: { keyword: string };
      comparison: "set";
    }
  | {
      name: string;
      query: "allies_for";
      args: { factionId: string; detachmentIds?: string[] };
      comparison: "ordered";
    }
  | {
      name: string;
      query: "ally_units_for";
      args: { ruleId: string };
      comparison: "set";
    }
  | {
      name: string;
      query: "leaders_attachable_to";
      args: { bodyguardId: string };
      comparison: "set";
    }
  | {
      name: string;
      query: "bodyguards_attachable_from";
      args: { leaderId: string };
      comparison: "set";
    }
  | {
      name: string;
      query: "reactive_trigger_ability_ids";
      args: Record<string, never>;
      comparison: "ordered";
    }
  | {
      name: string;
      query: "events_with_triggers";
      args: Record<string, never>;
      comparison: "ordered";
    }
  | {
      name: string;
      query: "triggers_for_event";
      args: { event: string };
      comparison: "ordered";
    }
  | {
      name: string;
      query: "get_enhancement";
      args: { id: string };
      comparison: "scalar";
    };

const LINKED_API_QUERIES: LinkedApiQuery[] = [
  // find_unit: diacritic-insensitive lookup, miss returns null.
  {
    name: "find_unit by diacritic name",
    query: "find_unit",
    args: { query: "Kharn" },
    comparison: "scalar",
  },
  {
    name: "find_unit miss returns null",
    query: "find_unit",
    args: { query: "not-a-real-unit-xyz" },
    comparison: "scalar",
  },
  // find_weapon: hyphen + space tolerance.
  {
    name: "find_weapon by name",
    query: "find_weapon",
    args: { query: "bolt rifle" },
    comparison: "scalar",
  },
  // find_faction: punctuation/diacritic tolerance.
  {
    name: "find_faction by display name",
    query: "find_faction",
    args: { query: "World Eaters" },
    comparison: "scalar",
  },
  // find_faction: a faction alias is an exact match, so "Space Marines" is
  // Adeptus Astartes, not a substring hit on Chaos Space Marines.
  {
    name: "find_faction by alias",
    query: "find_faction",
    args: { query: "Space Marines" },
    comparison: "scalar",
  },
  // find_ability: ability name lookup.
  {
    name: "find_ability by name",
    query: "find_ability",
    args: { query: "Berzerker Frenzy" },
    comparison: "scalar",
  },
  // get_enhancement: exact id, a since-renamed id resolved via the share-registry
  // alias map (old id → current id), and a miss. Pins renamed-id resolution so a
  // persisted roster/share link authored before an enhancement id was normalized
  // to the RAW GW form still resolves to the current record.
  {
    name: "get_enhancement direct hit",
    query: "get_enhancement",
    args: { id: "a-chink-in-their-armour-host-of-ascension-genestealer-cults" },
    comparison: "scalar",
  },
  {
    name: "get_enhancement resolves a renamed id via alias",
    query: "get_enhancement",
    args: { id: "a-chink-in-their-armour" },
    comparison: "scalar",
  },
  {
    name: "get_enhancement miss returns null",
    query: "get_enhancement",
    args: { id: "not-a-real-enhancement-xyz" },
    comparison: "scalar",
  },
  // abilities_of(unit): ordered, iterates unit.ability_ids array.
  {
    name: "abilities_of intercessor-squad",
    query: "abilities_of",
    args: { unitId: "intercessor-squad" },
    comparison: "ordered",
  },
  {
    name: "abilities_of kharn-the-betrayer",
    query: "abilities_of",
    args: { unitId: "kharn-the-betrayer" },
    comparison: "ordered",
  },
  // weapons_of(unit): ordered, iterates unit.weapon_ids array.
  {
    name: "weapons_of intercessor-squad",
    query: "weapons_of",
    args: { unitId: "intercessor-squad" },
    comparison: "ordered",
  },
  {
    name: "weapons_of kharn-the-betrayer",
    query: "weapons_of",
    args: { unitId: "kharn-the-betrayer" },
    comparison: "ordered",
  },
  // phases_of(ability): compared as set (phase index iteration order is incidental).
  {
    name: "phases_of berzerker-frenzy",
    query: "phases_of",
    args: { abilityId: "berzerker-frenzy-world-eaters" },
    comparison: "set",
  },
  // faction_of(unit): scalar id or null.
  {
    name: "faction_of intercessor-squad",
    query: "faction_of",
    args: { unitId: "intercessor-squad" },
    comparison: "scalar",
  },
  // abilities_of_faction: compared as set (collection-index order is incidental).
  {
    name: "abilities_of_faction world-eaters",
    query: "abilities_of_faction",
    args: { factionId: "world-eaters" },
    comparison: "set",
  },
  // weapons_of_faction: compared as set.
  {
    name: "weapons_of_faction world-eaters",
    query: "weapons_of_faction",
    args: { factionId: "world-eaters" },
    comparison: "set",
  },
  // logo_url_of_faction: scalar logo URL string, or null if unset.
  {
    name: "logo_url_of_faction adepta-sororitas",
    query: "logo_url_of_faction",
    args: { factionId: "adepta-sororitas" },
    comparison: "scalar",
  },
  // base_size_of(unit): scalar encoded base — round, oval, and a draft flying-base.
  {
    name: "base_size_of intercessor-squad",
    query: "base_size_of",
    args: { unitId: "intercessor-squad" },
    comparison: "scalar",
  },
  {
    name: "base_size_of vertus-praetors",
    query: "base_size_of",
    args: { unitId: "vertus-praetors" },
    comparison: "scalar",
  },
  {
    name: "base_size_of windriders (draft flying base)",
    query: "base_size_of",
    args: { unitId: "windriders" },
    comparison: "scalar",
  },
  // model_bases_of(unit): ordered per-model bases; jakhals mixes 28.5mm bodies with a 40mm Dishonoured.
  {
    name: "model_bases_of jakhals (mixed)",
    query: "model_bases_of",
    args: { unitId: "jakhals" },
    comparison: "ordered",
  },
  // units_with_keyword: case-insensitive over keywords ∪ faction_keywords; compared as set.
  {
    name: "units_with_keyword Khorne",
    query: "units_with_keyword",
    args: { keyword: "Khorne" },
    comparison: "set",
  },
  {
    name: "units_with_keyword damned (lowercase)",
    query: "units_with_keyword",
    args: { keyword: "damned" },
    comparison: "set",
  },
  // allies_for: two-gate offer; ordered (allied-rules data-file order, locale-independent).
  {
    name: "allies_for chaos-knights (no detachment)",
    query: "allies_for",
    args: { factionId: "chaos-knights" },
    comparison: "ordered",
  },
  {
    name: "allies_for chaos-knights with iconoclast-fiefdom",
    query: "allies_for",
    args: { factionId: "chaos-knights", detachmentIds: ["iconoclast-fiefdom"] },
    comparison: "ordered",
  },
  {
    name: "allies_for world-eaters (no detachment → chaos-knights-allies)",
    query: "allies_for",
    args: { factionId: "world-eaters" },
    comparison: "ordered",
  },
  {
    name: "allies_for world-eaters with khorne-daemonkin",
    query: "allies_for",
    args: { factionId: "world-eaters", detachmentIds: ["khorne-daemonkin"] },
    comparison: "ordered",
  },
  {
    name: "allies_for imperial-knights (no detachment)",
    query: "allies_for",
    args: { factionId: "imperial-knights" },
    comparison: "ordered",
  },
  {
    name: "allies_for imperial-knights with questor-forgepact",
    query: "allies_for",
    args: {
      factionId: "imperial-knights",
      detachmentIds: ["questor-forgepact"],
    },
    comparison: "ordered",
  },
  {
    name: "allies_for genestealer-cults with final-day",
    query: "allies_for",
    args: { factionId: "genestealer-cults", detachmentIds: ["final-day"] },
    comparison: "ordered",
  },
  // Cross-namespace host gates: Aeldari armies carry the Asuryani faction keyword, Chaos Daemons the Legiones Daemonica one.
  {
    name: "allies_for aeldari (no detachment → harlequins)",
    query: "allies_for",
    args: { factionId: "aeldari" },
    comparison: "ordered",
  },
  {
    name: "allies_for aeldari with devoted-of-ynnead",
    query: "allies_for",
    args: { factionId: "aeldari", detachmentIds: ["devoted-of-ynnead"] },
    comparison: "ordered",
  },
  {
    name: "allies_for chaos-daemons with shadow-legion",
    query: "allies_for",
    args: { factionId: "chaos-daemons", detachmentIds: ["shadow-legion"] },
    comparison: "ordered",
  },
  // Host gate: Deathwatch and Grey Knights carry ADEPTUS ASTARTES, but neither hosts the
  // Space Marine armies' Deathwatch pool; Deathwatch takes its own Agents pool, not the generic one.
  {
    name: "allies_for deathwatch (host gate → own agents pool, not the generic one)",
    query: "allies_for",
    args: { factionId: "deathwatch" },
    comparison: "ordered",
  },
  {
    name: "allies_for grey-knights (host gate → no Deathwatch pool)",
    query: "allies_for",
    args: { factionId: "grey-knights" },
    comparison: "ordered",
  },
  // ally_units_for: resolved pool; compared as set (accessor sorts by name, locale-dependent).
  {
    name: "ally_units_for iconoclast-fiefdom-damned",
    query: "ally_units_for",
    args: { ruleId: "iconoclast-fiefdom-damned" },
    comparison: "set",
  },
  {
    name: "ally_units_for world-eaters-khorne-daemons",
    query: "ally_units_for",
    args: { ruleId: "world-eaters-khorne-daemons" },
    comparison: "set",
  },
  {
    name: "ally_units_for star-childrens-blessings (Vanguard Invader allowlist)",
    query: "ally_units_for",
    args: { ruleId: "star-childrens-blessings" },
    comparison: "set",
  },
  {
    name: "ally_units_for imperial-knights-questor-forgepact (5 AdMech datasheets)",
    query: "ally_units_for",
    args: { ruleId: "imperial-knights-questor-forgepact" },
    comparison: "set",
  },
  {
    name: "ally_units_for agents-of-the-imperium-allies (29 datasheets)",
    query: "ally_units_for",
    args: { ruleId: "agents-of-the-imperium-allies" },
    comparison: "set",
  },
  {
    name: "ally_units_for chaos-knights-allies (20 datasheets)",
    query: "ally_units_for",
    args: { ruleId: "chaos-knights-allies" },
    comparison: "set",
  },
  // leader attachment (both directions); compared as set (accessors sort by name).
  // inquisitor-draxus mixes explicit eligible_bodyguard_ids with keyword eligibility
  // (Imperium ∧ Battleline ∧ Infantry), so the expected pool is her 6 Agents units
  // plus every Imperium Battleline Infantry datasheet. kharn-the-betrayer has no
  // keyword rule (id-list only) — the baseline that keyword logic must not perturb.
  {
    name: "bodyguards_attachable_from inquisitor-draxus (id-list + Imperium Battleline Infantry keywords)",
    query: "bodyguards_attachable_from",
    args: { leaderId: "inquisitor-draxus" },
    comparison: "set",
  },
  {
    name: "bodyguards_attachable_from kharn-the-betrayer (id-list only)",
    query: "bodyguards_attachable_from",
    args: { leaderId: "kharn-the-betrayer" },
    comparison: "set",
  },
  {
    name: "leaders_attachable_to cadian-shock-troops (Battleline → includes inquisitor-draxus)",
    query: "leaders_attachable_to",
    args: { bodyguardId: "cadian-shock-troops" },
    comparison: "set",
  },
  {
    name: "leaders_attachable_to kasrkin (not Battleline → excludes inquisitor-draxus)",
    query: "leaders_attachable_to",
    args: { bodyguardId: "kasrkin" },
    comparison: "set",
  },
  {
    name: "leaders_attachable_to sanctifiers (leader shared across factions listed once)",
    query: "leaders_attachable_to",
    args: { bodyguardId: "sanctifiers" },
    comparison: "set",
  },
  // base_loadout(unit, modelCount): the default loadout at that size, encoded as a sorted
  // "weaponId:count" multiset; empty when the size cannot be built. crusader-squad exercises
  // leader+bulk per-figure allocation.
  {
    name: "base_loadout chaos-terminators @5 (legal default, no swaps)",
    query: "base_loadout",
    args: { unitId: "chaos-terminators", modelCount: "5" },
    comparison: "set",
  },
  {
    name: "base_loadout chaos-terminators @10 is no squad size of the first copy",
    query: "base_loadout",
    args: { unitId: "chaos-terminators", modelCount: "10" },
    comparison: "set",
  },
  // A shared chassis resolves in the requested faction: the World Eaters copy fields ten
  // models, the first-wins (Emperor's Children) copy does not.
  {
    name: "base_loadout chaos-terminators @10 in world-eaters resolves that faction's copy",
    query: "base_loadout",
    args: { unitId: "chaos-terminators", factionId: "world-eaters", modelCount: "10" },
    comparison: "set",
  },
  {
    name: "weapon_bounds chaos-terminators @10 in world-eaters resolves that faction's copy",
    query: "weapon_bounds",
    args: { unitId: "chaos-terminators", factionId: "world-eaters", modelCount: "10" },
    comparison: "set",
  },
  {
    name: "maximal_loadout chaos-terminators @10 in world-eaters resolves that faction's copy",
    query: "maximal_loadout",
    args: { unitId: "chaos-terminators", factionId: "world-eaters", modelCount: "10" },
    comparison: "set",
  },
  {
    name: "base_loadout khorne-berzerkers @20 grows the bulk row by its template",
    query: "base_loadout",
    args: { unitId: "khorne-berzerkers", modelCount: "20" },
    comparison: "set",
  },
  {
    name: "base_loadout crusader-squad @10 exercises leader+bulk allocation",
    query: "base_loadout",
    args: { unitId: "crusader-squad", modelCount: "10" },
    comparison: "set",
  },
  {
    name: "base_loadout imperial-navy-breachers @10 sums same-named split rows",
    query: "base_loadout",
    args: { unitId: "imperial-navy-breachers", modelCount: "10" },
    comparison: "set",
  },
  {
    name: "base_loadout pink-horrors @10 reads authored options without MFM rules",
    query: "base_loadout",
    args: { unitId: "pink-horrors", modelCount: "10" },
    comparison: "set",
  },
  // maximal_loadout(unit, modelCount): the legal loadout that adds the most copies over the
  // base, as a sorted "id:count" multiset; empty when the size cannot be built.
  {
    name: "maximal_loadout khorne-berzerkers @10 takes every special the rules allow",
    query: "maximal_loadout",
    args: { unitId: "khorne-berzerkers", modelCount: "10" },
    comparison: "set",
  },
  {
    name: "maximal_loadout khorne-berzerkers @7 cannot be built",
    query: "maximal_loadout",
    args: { unitId: "khorne-berzerkers", modelCount: "7" },
    comparison: "set",
  },
  {
    name: "maximal_loadout sternguard-veteran-squad @5 keeps the first of several tied configurations",
    query: "maximal_loadout",
    args: { unitId: "sternguard-veteran-squad", modelCount: "5" },
    comparison: "set",
  },
  {
    name: "maximal_loadout pink-horrors @10 applies every authored option",
    query: "maximal_loadout",
    args: { unitId: "pink-horrors", modelCount: "10" },
    comparison: "set",
  },
  // weapon_bounds(unit, modelCount): each id's inclusive count range, encoded as a
  // sorted "id:min-max" set. Breachers' Navis Armsmen are three same-named rows, so
  // each row's swap is capped by the models carrying what it replaces.
  {
    name: "weapon_bounds imperial-navy-breachers @10 caps split-row swaps by their carriers",
    query: "weapon_bounds",
    args: { unitId: "imperial-navy-breachers", modelCount: "10" },
    comparison: "set",
  },
  {
    name: "weapon_bounds corsair-voidscarred @8 widens each range over every row split",
    query: "weapon_bounds",
    args: { unitId: "corsair-voidscarred", modelCount: "8" },
    comparison: "set",
  },
  {
    name: "loadout_candidates chaos-terminators @5 matches the base allocation",
    query: "loadout_candidates",
    args: {
      unitId: "chaos-terminators",
      factionId: "world-eaters",
      modelCount: "5",
    },
    comparison: "ordered",
  },
  {
    name: "loadout_candidates scarab-occult-terminators @10 enumerates allocations under a pooled heavy budget",
    query: "loadout_candidates",
    args: { unitId: "scarab-occult-terminators", factionId: "thousand-sons", modelCount: "10" },
    comparison: "ordered",
  },
  {
    name: "loadout_candidates boyz @10 allows one of each special",
    query: "loadout_candidates",
    args: { unitId: "boyz", factionId: "orks", modelCount: "10" },
    comparison: "ordered",
  },
  {
    name: "loadout_candidates boyz @18 is no squad size",
    query: "loadout_candidates",
    args: { unitId: "boyz", factionId: "orks", modelCount: "18" },
    comparison: "ordered",
  },
  {
    name: "loadout_candidates boyz @20 allows two of each special",
    query: "loadout_candidates",
    args: { unitId: "boyz", factionId: "orks", modelCount: "20" },
    comparison: "ordered",
  },
  // reactive triggers: reactiveTriggers() sorts by ability id; triggerIndex() keys are
  // event-sorted and each bucket ability-id-sorted, so all three are order-pinned.
  {
    name: "reactive_trigger_ability_ids (all triggered abilities)",
    query: "reactive_trigger_ability_ids",
    args: {},
    comparison: "ordered",
  },
  {
    name: "events_with_triggers (index keys)",
    query: "events_with_triggers",
    args: {},
    comparison: "ordered",
  },
  {
    name: "triggers_for_event phase-started",
    query: "triggers_for_event",
    args: { event: "phase-started" },
    comparison: "ordered",
  },
  {
    name: "triggers_for_event targets-selected",
    query: "triggers_for_event",
    args: { event: "targets-selected" },
    comparison: "ordered",
  },
];

function genLinkedApi(): void {
  const ds = Dataset.embedded();
  const cases = [
    ...LINKED_API_QUERIES.map((q) => ({ ...q, expected: runLinkedQuery(ds, q) })),
    ...GAME_MODE_LINKED_QUERIES.map((q) => ({
      ...q,
      expected: runGameModeQuery(ds, q),
    })),
  ];
  writeJson(join(CONFORMANCE, "linked-api", "cases.json"), cases);
  console.log(`linked-api/cases.json: ${cases.length} cases`);
}

function runLinkedQuery(
  ds: Dataset,
  q: LinkedApiQuery,
): string | null | string[] {
  switch (q.query) {
    case "find_unit":
      return ds.units.find(q.args.query)?.id ?? null;
    case "find_weapon":
      return ds.weapons.find(q.args.query)?.id ?? null;
    case "find_faction":
      return ds.factions.find(q.args.query)?.id ?? null;
    case "find_ability":
      return ds.abilities.find(q.args.query)?.id ?? null;
    case "get_enhancement":
      return ds.enhancements.get(q.args.id)?.id ?? null;
    case "abilities_of": {
      const u = ds.units.getAny(q.args.unitId);
      if (!u) throw new Error(`abilities_of: unknown unit ${q.args.unitId}`);
      return u.abilities.map((a) => a.id);
    }
    case "weapons_of": {
      const u = ds.units.getAny(q.args.unitId);
      if (!u) throw new Error(`weapons_of: unknown unit ${q.args.unitId}`);
      return u.weapons.map((w) => w.id);
    }
    case "phases_of": {
      const a = ds.abilities.getAny(q.args.abilityId);
      if (!a) throw new Error(`phases_of: unknown ability ${q.args.abilityId}`);
      return [...a.phases].sort();
    }
    case "faction_of": {
      const u = ds.units.getAny(q.args.unitId);
      if (!u) throw new Error(`faction_of: unknown unit ${q.args.unitId}`);
      return u.faction?.id ?? null;
    }
    case "abilities_of_faction":
      return ds.abilities
        .byFaction(q.args.factionId)
        .map((a) => a.id)
        .sort();
    case "weapons_of_faction": {
      // Mirrors Rust `weapons_of_faction`: aggregate weapons across the
      // faction's units and dedupe by id. The collection-level
      // `weapons.byFaction()` is a different operation (it looks up weapons
      // whose own `faction_id` is set, which is empty for most factions).
      const f = ds.factions.get(q.args.factionId);
      if (!f)
        throw new Error(
          `weapons_of_faction: unknown faction ${q.args.factionId}`,
        );
      return f.weapons.map((w) => w.id).sort();
    }
    case "logo_url_of_faction": {
      const f = ds.factions.get(q.args.factionId);
      if (!f)
        throw new Error(
          `logo_url_of_faction: unknown faction ${q.args.factionId}`,
        );
      return f.logoUrl ?? null;
    }
    case "base_size_of": {
      const u = ds.units.getAny(q.args.unitId);
      if (!u) throw new Error(`base_size_of: unknown unit ${q.args.unitId}`);
      return encodeBase(u.raw.base_size_mm);
    }
    case "model_bases_of": {
      const u = ds.units.getAny(q.args.unitId);
      if (!u) throw new Error(`model_bases_of: unknown unit ${q.args.unitId}`);
      const comp = ds.unitCompositionOf(u.raw);
      return (comp?.models ?? []).map(
        (m) => `${m.name}=${encodeBase(m.base_size_mm) ?? "none"}`,
      );
    }
    case "weapon_bounds": {
      // Mirrors the runner's weapon_bounds op: each id's inclusive range as a sorted
      // "id:min-max" set; empty when the size cannot be built.
      const u = q.args.factionId ? ds.units.getInFaction(q.args.unitId, q.args.factionId) : ds.units.getAny(q.args.unitId);
      if (!u) throw new Error(`weapon_bounds: unknown unit ${q.args.unitId}`);
      const bounds = ds.loadoutOf(u.raw).bounds(Number(q.args.modelCount));
      return [...(bounds ?? [])].map(([id, b]) => `${id}:${b.min}-${b.max}`).sort();
    }
    case "maximal_loadout": {
      // Mirrors the runner's maximal_loadout op: a sorted "id:count" multiset.
      const u = q.args.factionId ? ds.units.getInFaction(q.args.unitId, q.args.factionId) : ds.units.getAny(q.args.unitId);
      if (!u) throw new Error(`maximal_loadout: unknown unit ${q.args.unitId}`);
      const counts = ds.loadoutOf(u.raw).maximal(Number(q.args.modelCount));
      return [...(counts ?? [])].map(([id, n]) => `${id}:${n}`).sort();
    }
    case "base_loadout": {
      // Mirrors the runner's base_loadout op: the default loadout encoded as a sorted
      // "id:count" multiset (set-compared); empty when the size cannot be built.
      const u = q.args.factionId ? ds.units.getInFaction(q.args.unitId, q.args.factionId) : ds.units.getAny(q.args.unitId);
      if (!u) throw new Error(`base_loadout: unknown unit ${q.args.unitId}`);
      const counts = ds.loadoutOf(u.raw).base(Number(q.args.modelCount));
      return [...(counts ?? [])].map(([id, n]) => `${id}:${n}`).sort();
    }
    case "loadout_candidates": {
      const u = q.args.factionId
        ? ds.units.getInFaction(q.args.unitId, q.args.factionId)
        : ds.units.getAny(q.args.unitId);
      if (!u)
        throw new Error(`loadout_candidates: unknown unit ${q.args.unitId}`);
      return ds.loadoutOf(u.raw).candidates(
        Number(q.args.modelCount),
        q.args.limit == null ? undefined : Number(q.args.limit),
      );
    }
    case "units_with_keyword":
      return ds
        .unitsWithKeyword(q.args.keyword)
        .map((u) => u.id)
        .sort();
    case "allies_for":
      // Ordered: allied-rules data-file order (deterministic across impls).
      return ds
        .alliesFor(q.args.factionId, q.args.detachmentIds ?? [])
        .map((r) => r.id);
    case "ally_units_for":
      return ds
        .allyUnitsFor(q.args.ruleId)
        .map((u) => u.id)
        .sort();
    case "leaders_attachable_to":
      return ds
        .leadersAttachableTo(q.args.bodyguardId)
        .map((u) => u.id)
        .sort();
    case "bodyguards_attachable_from":
      return ds
        .bodyguardsAttachableFrom(q.args.leaderId)
        .map((u) => u.id)
        .sort();
    case "reactive_trigger_ability_ids":
      return ds.reactiveTriggers().map((rt) => rt.abilityId);
    case "events_with_triggers":
      return [...ds.triggerIndex().keys()];
    case "triggers_for_event":
      return (ds.triggerIndex().get(q.args.event as GameEvent) ?? []).map(
        (rt) => rt.abilityId,
      );
  }
}

/**
 * Attribution corpus: reuses the existing cruncher inputs from the cases that
 * carry at least one groupable buff (ability or manual). The expected shape
 * is the AttributedStage array produced by attributeStages; both
 * implementations of the leave-one-out decomposition must reproduce it
 * within the per-stage float tolerance.
 */
const ATTRIBUTION_CASE_FILES = [
  "05-anti-infantry-vs-cultist.json",
  "07-twin-linked-heavy-stationary-vs-knight.json",
];

interface CruncherCaseInput {
  name: string;
  attacker: { weaponId: string; profileIndex: number };
  modelsFiring: number;
  target: { unitId: string; profileIndex: number; modelCount?: number };
  context: EngineInput["context"];
  buffs: EngineInput["buffs"];
}

function loadAttributionInput(
  ds: Dataset,
  filename: string,
): {
  name: string;
  input: EngineInput;
} {
  const path = join(CONFORMANCE, "cruncher", filename);
  const c = JSON.parse(readFileSync(path, "utf8")) as CruncherCaseInput;
  const weapon = ds.weapons.getAny(c.attacker.weaponId);
  const unit = ds.units.getAny(c.target.unitId);
  if (!weapon)
    throw new Error(`attribution: unknown weapon ${c.attacker.weaponId}`);
  if (!unit) throw new Error(`attribution: unknown unit ${c.target.unitId}`);
  return {
    name: c.name,
    input: {
      attacker: { weapon: weapon.raw, profileIndex: c.attacker.profileIndex },
      target: {
        unit: unit.raw,
        profileIndex: c.target.profileIndex,
        ...(c.target.modelCount !== undefined
          ? { modelCount: c.target.modelCount }
          : {}),
      },
      modelsFiring: c.modelsFiring,
      buffs: c.buffs,
      context: c.context,
    },
  };
}

function genAttribution(): void {
  const ds = Dataset.embedded();
  const cases = ATTRIBUTION_CASE_FILES.map((filename, idx) => {
    const { name, input } = loadAttributionInput(ds, filename);
    const stages = attributeStages(input, ds);
    return {
      // Persist the input by file reference so the corpus stays a single
      // source of truth — the cruncher case file already pins the EngineInput.
      name,
      cruncher_case: filename,
      expected: stages.map((s) => ({
        name: s.name,
        expected: s.expected,
        baseline: s.baseline,
        lifts: s.lifts.map((l) => ({ source: l.source, delta: l.delta })),
        residual: s.residual,
        intrinsics: s.intrinsics,
      })),
      // Stable ordering of cases in the corpus file.
      _order: idx,
    };
  });
  // Sort by _order and strip the helper before writing.
  cases.sort((a, b) => a._order - b._order);
  const serialised = cases.map(({ _order: _o, ...rest }) => rest);
  writeJson(join(CONFORMANCE, "attribution", "cases.json"), serialised);
  console.log(`attribution/cases.json: ${cases.length} cases`);
}

/**
 * Discrete allocation corpus: the exact distribution of wounds removed and
 * models destroyed when one crunch's attacks are allocated into the target's
 * models. Cases reference cruncher inputs and are chosen to cover overkill,
 * partial kills on multi-wound models, Sustained/Lethal Hits, Devastating
 * Wounds with mortal-only Feel No Pain, mortal wounds on a roll, and variable Damage.
 */
const ALLOCATION_CASE_FILES = [
  "01-bolter-vs-intercessor.json",
  "03-chainsword-vs-cultist.json",
  "04-multi-melta-half-range-stationary-vs-knight.json",
  "06-sustained-hits-chainsword-vs-cultist.json",
  "10-fnp-vs-mortal-devastating-lascannon-vs-cultists.json",
  "15-wailing-doom-ranged-vs-intercessor.json",
  "16-wailing-doom-sweep-melee-vs-intercessor.json",
  "17-wailing-doom-strike-melee-vs-intercessor.json",
  "24-crit-threshold-hit-5-lethal-bolter-vs-intercessor.json",
  // Critical wounds with their own save (AP) or Damage, and as Devastating Wounds mortal wounds.
  "canonical-critical-wound-ap.json",
  "canonical-critical-wound-damage.json",
  "canonical-critical-wound-devastating-damage.json",
  "canonical-critical-wound-sustained-damage.json",
  // Mortal wounds an ability inflicts on a roll: on each wound, on critical hits beside Devastating
  // Wounds with mortal-only Feel No Pain, and on critical wounds allocated hit by hit.
  "48-mortal-wounds-per-wound-bolter-vs-intercessor.json",
  "49-mortal-wounds-per-critical-hit-stacked-mortal-fnp-lascannon-vs-cultists.json",
  "canonical-critical-wound-mortal-wounds.json",
];

/**
 * Allocation cases with a damage-zeroing defence: a single big model spending a unit-wide use,
 * multi-wound models each with their own use (a spent undamaged model passing the next attack to
 * one that can still zero it), and Devastating Wounds whose mortal wounds the defence never zeroes.
 */
const ALLOCATION_ZEROING_CASES: Array<{ cruncher_case: string; label: string; zeroing?: DamageZeroing; buffs?: Buff[] }> = [
  { cruncher_case: "04-multi-melta-half-range-stationary-vs-knight.json", label: "1 use per unit", zeroing: { uses: 1, per: "unit" } },
  { cruncher_case: "15-wailing-doom-ranged-vs-intercessor.json", label: "1 use per model", zeroing: { uses: 1, per: "model" } },
  // D1 into 2-wound models: once a model zeroes an attack, the next goes to a model that still can.
  { cruncher_case: "01-bolter-vs-intercessor.json", label: "1 use per model", zeroing: { uses: 1, per: "model" } },
  { cruncher_case: "16-wailing-doom-sweep-melee-vs-intercessor.json", label: "2 uses per unit", zeroing: { uses: 2, per: "unit" } },
  { cruncher_case: "10-fnp-vs-mortal-devastating-lascannon-vs-cultists.json", label: "2 uses per unit", zeroing: { uses: 2, per: "unit" } },
  // The defence comes from the defender's buffs, uses from two sources adding up.
  { cruncher_case: "16-wailing-doom-sweep-melee-vs-intercessor.json", label: "2 uses per unit from buffs", buffs: [
    { source: { kind: "ability", abilityId: "fabricated-plating", abilityKind: "unit" }, contribution: { type: "damage-zeroing", uses: 1, per: "unit" } },
    { source: { kind: "ability", abilityId: "fabricated-shroud", abilityKind: "unit" }, contribution: { type: "damage-zeroing", uses: 1, per: "unit" } },
  ] },
];

/**
 * Allocation cases that append buffs to a cruncher case. Devastating Wounds events of Damage 2
 * plus 1 mortal wound on each critical wound, against 2-wound models, pin the order: the ability's
 * mortal wound is inflicted first, so a D2 event that follows it loses its excess.
 */
const ALLOCATION_BUFF_CASES: Array<{ cruncher_case: string; label: string; buffs: Buff[] }> = [
  { cruncher_case: "canonical-critical-wound-devastating-damage.json", label: "1 mortal wound on each critical wound", buffs: [
    { source: { kind: "ability", abilityId: "fabricated-critical-wound", abilityKind: "unit" }, contribution: { type: "mortal-wounds-on-roll", roll: "wound", outcome: "success", count: 1 }, applicableWhen: { onCritical: "wound" } },
  ] },
  // +1 Wounds on the target: the same D2 events against 3-wound models.
  { cruncher_case: "canonical-critical-wound-devastating-damage.json", label: "+1 Wounds on the target", buffs: [
    { source: { kind: "ability", abilityId: "fabricated-wounds", abilityKind: "unit" }, contribution: { type: "wounds-mod", value: 1 } },
  ] },
  // Two set Wounds and a -1: the highest set (4) applies first, then the modifier, so 3-wound
  // models. Modifying before setting gives 4; taking the lowest set gives 2.
  { cruncher_case: "canonical-critical-wound-devastating-damage.json", label: "Wounds set to 4 and 3, then -1", buffs: [
    { source: { kind: "ability", abilityId: "fabricated-wounds-three", abilityKind: "unit" }, contribution: { type: "wounds-characteristic", value: 3 } },
    { source: { kind: "ability", abilityId: "fabricated-wounds-four", abilityKind: "unit" }, contribution: { type: "wounds-characteristic", value: 4 } },
    { source: { kind: "ability", abilityId: "fabricated-wounds-minus", abilityKind: "unit" }, contribution: { type: "wounds-mod", value: -1 } },
  ] },
];

function genAllocation(): void {
  const ds = Dataset.embedded();
  const cases: Array<{ name: string; cruncher_case: string; zeroing?: DamageZeroing; buffs?: Buff[]; expected: AllocationOutput }> = ALLOCATION_CASE_FILES.map((filename) => {
    const { name, input } = loadAttributionInput(ds, filename);
    return { name, cruncher_case: filename, expected: allocate(input, ds) };
  });
  for (const { cruncher_case, label, zeroing, buffs } of ALLOCATION_ZEROING_CASES) {
    const { name, input } = loadAttributionInput(ds, cruncher_case);
    // `buffs` are appended to the cruncher case's own buffs.
    const withBuffs = buffs ? { ...input, buffs: [...input.buffs, ...buffs] } : input;
    cases.push({
      name: `${name} + damage zeroing (${label})`, cruncher_case,
      ...(zeroing ? { zeroing } : {}), ...(buffs ? { buffs } : {}),
      expected: allocate(withBuffs, ds, zeroing ? { zeroing } : {}),
    });
  }
  for (const { cruncher_case, label, buffs } of ALLOCATION_BUFF_CASES) {
    const { name, input } = loadAttributionInput(ds, cruncher_case);
    cases.push({ name: `${name} + ${label}`, cruncher_case, buffs, expected: allocate({ ...input, buffs: [...input.buffs, ...buffs] }, ds) });
  }
  writeJson(join(CONFORMANCE, "allocation", "cases.json"), cases);
  console.log(`allocation/cases.json: ${cases.length} cases`);
}

/** One group of an attached target in `allocation/attached.json`: its unit, models and own buffs. */
type AttachedGroupCase = { character: boolean; unitId: string; profileIndex: number; modelCount: number; buffs: Buff[] };
/** One attack line in `allocation/attached.json`, crunched once against each group. */
type AttachedLineCase = { attacker: { weaponId: string; profileIndex: number }; modelsFiring: number; context: EngineInput["context"]; buffs: Buff[] };

const precisionCritAp: Buff = { source: { kind: "ability", abilityId: "fabricated-critical-ap", abilityKind: "unit" }, contribution: { type: "ap-mod", value: -2 }, applicableWhen: { onCritical: "wound" } };
const fnp5: Buff = { source: { kind: "ability", abilityId: "fabricated-fnp", abilityKind: "unit" }, contribution: { type: "feel-no-pain", threshold: 5 } };
// An attached unit uses the highest Toughness among its Bodyguard models (05.02.01).
const bodyguardToughness = (value: number): Buff => ({ source: { kind: "manual", label: "Bodyguard Toughness" }, contribution: { type: "toughness-mod", value } });
const shooting = { phase: "shooting", attackerStationary: false, withinHalfRange: false } as EngineInput["context"];
const stationary = { phase: "shooting", attackerStationary: true, withinHalfRange: false } as EngineInput["context"];
const squad = (unitId: string, modelCount: number): AttachedGroupCase => ({ character: false, unitId, profileIndex: 0, modelCount, buffs: [] });
const leader = (unitId: string, buffs: Buff[] = []): AttachedGroupCase => ({ character: true, unitId, profileIndex: 0, modelCount: 1, buffs });
const line = (weaponId: string, profileIndex: number, modelsFiring: number, context = shooting, buffs: Buff[] = []): AttachedLineCase => ({ attacker: { weaponId, profileIndex }, modelsFiring, context, buffs });

/**
 * Attached-unit allocation corpus: lines into a Bodyguard group then CHARACTER groups, each with its
 * own save, Wounds and Feel No Pain, with and without [PRECISION], across lines, with Devastating
 * Wounds, with critical wounds of their own AP allocated hit by hit, with a CHARACTER given the
 * Bodyguard's Toughness, with Blast counting the whole unit's models, and with groups of different
 * saves resolving the save rolls lowest first.
 */
const ALLOCATION_ATTACHED_CASES: Array<{ name: string; groups: AttachedGroupCase[]; lines: AttachedLineCase[] }> = [
  { name: "bolt-rifle x10 into intercessors x5 led by a captain", groups: [squad("intercessor-squad", 5), leader("captain")], lines: [line("bolt-rifle", 1, 10)] },
  { name: "eliminator bolt sniper rifle x3 [PRECISION] into intercessors x5 led by a captain", groups: [squad("intercessor-squad", 5), leader("captain")], lines: [line("bolt-sniper-rifle-eliminator-squad", 0, 3, stationary)] },
  {
    name: "executioner relic blade [PRECISION] then bolt-rifle x10 into intercessors x3, a captain and a lieutenant",
    groups: [squad("intercessor-squad", 3), leader("captain"), leader("lieutenant")],
    lines: [line("executioner-relic-blade", 0, 1, { phase: "fight" } as EngineInput["context"]), line("bolt-rifle", 1, 10)],
  },
  {
    name: "stalker bolt rifle x5 [PRECISION] with critical AP into eliminators x3 led by a captain with FNP 5+ at the Bodyguard's T4",
    groups: [squad("eliminator-squad", 3), leader("captain", [fnp5, bodyguardToughness(-1)])],
    lines: [line("stalker-bolt-rifle", 0, 5, stationary, [precisionCritAp])],
  },
  {
    // Blast counts the whole attached unit: ten models, so two more attacks a firer, not one.
    name: "frag missile x2 [BLAST] into intercessors x9 led by a captain, ten models for Blast",
    groups: [squad("intercessor-squad", 9), leader("captain")],
    lines: [line("missile-launcher", 0, 2, { ...shooting, targetModelCount: 10 } as EngineInput["context"])],
  },
  {
    // A Wounds modifier on the CHARACTER group only: two D3 hits no longer kill its model.
    name: "eliminator bolt sniper rifle x3 [PRECISION] into intercessors x5 led by a captain with +2 Wounds",
    groups: [squad("intercessor-squad", 5), leader("captain", [{ source: { kind: "ability", abilityId: "fabricated-wounds", abilityKind: "unit" }, contribution: { type: "wounds-mod", value: 2 } }])],
    lines: [line("bolt-sniper-rifle-eliminator-squad", 0, 3, stationary)],
  },
  {
    // The Bodyguard fails more saves than the CHARACTER's 4++: the saves are resolved lowest first,
    // so the low rolls go to the Bodyguard before the CHARACTER group is current.
    name: "supercharged plasma gun x20 into intercessors x3 led by a captain, saves resolved lowest first",
    groups: [squad("intercessor-squad", 3), leader("captain")],
    lines: [line("plasma-gun", 1, 20)],
  },
];

function genAllocationAttached(): void {
  const ds = Dataset.embedded();
  const inputOf = (l: AttachedLineCase, g: AttachedGroupCase): EngineInput => {
    const weapon = ds.weapons.getAny(l.attacker.weaponId);
    const unit = ds.units.getAny(g.unitId);
    if (!weapon || !unit) throw new Error(`allocation/attached: unknown ${weapon ? g.unitId : l.attacker.weaponId}`);
    return {
      attacker: { weapon: weapon.raw, profileIndex: l.attacker.profileIndex },
      target: { unit: unit.raw, profileIndex: g.profileIndex, modelCount: g.modelCount },
      modelsFiring: l.modelsFiring,
      buffs: [...l.buffs, ...g.buffs],
      context: l.context,
    };
  };
  const cases: Array<{ name: string; groups: AttachedGroupCase[]; lines: AttachedLineCase[]; expected: AttachedAllocationOutput }> = ALLOCATION_ATTACHED_CASES.map(({ name, groups, lines }) => ({
    name, groups, lines,
    expected: allocateAttached(lines.map((l) => groups.map((g) => inputOf(l, g))), groups, ds),
  }));
  writeJson(join(CONFORMANCE, "allocation", "attached.json"), cases);
  console.log(`allocation/attached.json: ${cases.length} cases`);
}

/**
 * Scoring-card translation corpus: humanize each primary mission card's
 * `awards` into plain English. The TS translator is the oracle; the Rust port
 * must reproduce every string byte-for-byte (the differ compares structurally,
 * no tolerance). Only `card_type: "primary"` cards are pinned — the 14-card
 * secondary deck isn't revealed yet. Cases are sorted by id for stability, and
 * the `awards` array order within each card is load-bearing.
 */
function genScoringTranslation(): void {
  const ds = Dataset.embedded();
  mkdirSync(join(CONFORMANCE, "scoring-translation"), { recursive: true });
  // Pin the translation of every mission card's awards — primary and secondary
  // alike (the secondary deck has the same `awards` shape and deserves the same
  // cross-impl pinning).
  const cases = ds.missionCards.all
    .filter((c) => c.card_type === "primary" || c.card_type === "secondary")
    .slice()
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map((card) => ({
      cardId: card.id,
      expected: { awards: describeScoringCard(card) },
    }));
  writeJson(join(CONFORMANCE, "scoring-translation", "cases.json"), cases);
  console.log(`scoring-translation/cases.json: ${cases.length} cases`);
}

/**
 * Scoring-engine corpus: pin the pure VP arithmetic of the scoring engine
 * (`tools/src/scoring/` — the oracle) so the Rust `wh40kdc::scoring` port
 * reproduces it. Three ops, each case `{ name, op, args, expected }`:
 *
 * - `score_event` — per card and approach, assert every award matching the
 *   approach (by its full-`awards`-array index). Pins `scoreAward`, `scoreTurn`
 *   (exclusive-group "highest only", `vp_per × count` clamped to `per_max`,
 *   cumulative sums), `scoreCap` (tactical 5 vs fixed `vp_max`/uncapped), and
 *   `scoreSecondaryEvent`; primary cards also carry a `roundCap` to pin
 *   `scorePrimaryEvent`. `cap: null` means uncapped (Infinity has no JSON form).
 * - `score_state` — replay scenarios over a `PlayerGame`, pinning the per-round
 *   cap (15), per-game primary cap (45), grand-total cap (100), score+discard,
 *   and undo.
 * - `wtc_result` — the 20-point band mapping across its boundaries.
 *
 * Goldens are produced by driving the TS runner's own `dispatch`, so the corpus
 * and the runner agree by construction; the cross-impl contract is the Rust
 * runner reproducing them. Integers are compared exactly (no tolerance).
 */
function genScoring(): void {
  const ds = Dataset.embedded();
  mkdirSync(join(CONFORMANCE, "scoring"), { recursive: true });

  // One initialized runner state, reused across cases (the ops don't mutate it).
  const specVersion = Number.parseInt(
    readFileSync(join(CONFORMANCE, "SPEC_VERSION"), "utf8").trim(),
    10,
  );
  const state = createRunnerState();
  const init = dispatch(state, {
    op: "init",
    args: { spec_version: specVersion, locale: "C", tz: "UTC", seed: 0 },
  });
  if (!init.ok)
    throw new Error(`gen scoring: init failed: ${JSON.stringify(init)}`);
  const run = (op: string, args: unknown): unknown => {
    const r = dispatch(state, { op, args });
    if (!r.ok)
      throw new Error(
        `gen scoring: ${op} failed: ${JSON.stringify(r)} for ${JSON.stringify(args)}`,
      );
    return r.value;
  };

  type Case = { name: string; op: string; args: unknown; expected: unknown };
  const cases: Case[] = [];

  // score_event: every mission card, both approaches. Assert the approach's
  // awards by their full-array index; count vp_per awards to their per_max
  // (else 2) so the cap logic actually bites.
  const cards = ds.missionCards.all
    .slice()
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  for (const card of cards) {
    for (const approach of ["fixed", "tactical"] as const) {
      const asserted = awardsOf(card)
        .map((aw, index) => ({ aw, index }))
        .filter(({ aw }) => aw.mode == null || aw.mode === approach)
        .map(({ aw, index }) =>
          aw.vp_per != null ? { index, count: aw.per_max ?? 2 } : { index },
        );
      const args: Record<string, unknown> = {
        cardId: card.id,
        approach,
        asserted,
      };
      if (card.card_type === "primary") args.roundCap = 15;
      cases.push({
        name: `score_event/${card.id}/${approach}`,
        op: "score_event",
        args,
        expected: run("score_event", args),
      });
    }
  }

  // score_state: hand-authored replay scenarios. Card ids are real deck/mission
  // cards; expected state is whatever the engine produces.
  const stateScenarios: { name: string; args: unknown }[] = [
    {
      name: "primary-round-and-game-caps",
      args: {
        approach: "tactical",
        ops: [
          { kind: "set-primary", round: 1, vp: 30, roundCap: 15, gameCap: 45 },
          { kind: "set-primary", round: 2, vp: 30, roundCap: 15, gameCap: 45 },
          { kind: "set-primary", round: 3, vp: 30, roundCap: 15, gameCap: 45 },
          { kind: "set-primary", round: 4, vp: 30, roundCap: 15, gameCap: 45 },
        ],
      },
    },
    {
      // The full primary path: a card's raw round total, clamped to the round
      // cap on store, then cleared back to 0 by a set-primary 0.
      name: "score-primary-then-clear",
      args: {
        approach: "tactical",
        ops: [
          {
            kind: "score-primary",
            cardId: "battlefield-dominance",
            round: 2,
            asserted: awardsOf(
              ds.missionCards.get("battlefield-dominance")!,
            ).map((aw, index) =>
              aw.vp_per != null ? { index, count: aw.per_max ?? 3 } : { index },
            ),
            roundCap: 15,
            gameCap: 45,
          },
          { kind: "set-primary", round: 3, vp: 99, roundCap: 15, gameCap: 45 },
          { kind: "set-primary", round: 2, vp: 0, roundCap: 15, gameCap: 45 },
        ],
      },
    },
    {
      name: "secondary-score-and-undo",
      args: {
        approach: "tactical",
        ops: [
          { kind: "draw", cardId: "no-prisoners" },
          {
            kind: "score-secondary",
            cardId: "no-prisoners",
            round: 2,
            asserted: [{ index: 0, count: 3 }],
          },
          { kind: "remove-score", index: 0 },
        ],
      },
    },
    {
      // Uncapped set-primary (no caps) overshoots so the 100 grand-total cap bites.
      name: "grand-total-cap-at-100",
      args: {
        approach: "tactical",
        ops: [
          { kind: "set-primary", round: 1, vp: 30 },
          { kind: "set-primary", round: 2, vp: 30 },
          { kind: "set-primary", round: 3, vp: 30 },
          { kind: "set-primary", round: 4, vp: 30 },
          { kind: "set-primary", round: 5, vp: 30 },
          { kind: "draw", cardId: "no-prisoners" },
          {
            kind: "score-secondary",
            cardId: "no-prisoners",
            round: 5,
            asserted: [{ index: 0, count: 99 }],
          },
        ],
      },
    },
  ];
  for (const s of stateScenarios) {
    cases.push({
      name: `score_state/${s.name}`,
      op: "score_state",
      args: s.args,
      expected: run("score_state", s.args),
    });
  }

  // wtc_result: band boundaries and symmetry.
  const wtcPairs: [number, number][] = [
    [50, 50],
    [48, 45],
    [45, 50],
    [56, 50],
    [50, 61],
    [100, 50],
    [100, 49],
    [0, 100],
    [60, 40],
    [55, 50],
  ];
  for (const [a, b] of wtcPairs) {
    const args = { a, b };
    cases.push({
      name: `wtc_result/${a}-${b}`,
      op: "wtc_result",
      args,
      expected: run("wtc_result", args),
    });
  }

  writeJson(join(CONFORMANCE, "scoring", "cases.json"), cases);
  console.log(`scoring/cases.json: ${cases.length} cases`);
}

/**
 * Terrain-resolver corpus: resolve template-anchored layouts to absolute
 * board-space vertices (y-down inches). The TS resolver is the oracle; the Rust
 * port must reproduce every vertex within 5e-4 (per-area invariant in
 * CONFORMANCE.md). Cases are self-contained — each carries its own `templates`
 * and `layout` — so the corpus does not depend on the bundled catalog and the
 * runner op can pass both in `args`. Coverage: per-template centroid anchoring
 * (identity), cardinal + oblique rotations, both mirror axes on an asymmetric
 * shape, embedded-feature composition, explicit parenting, and the inline
 * footprint escape hatch.
 */
function genTerrainResolver(): void {
  mkdirSync(join(CONFORMANCE, "terrain-resolver"), { recursive: true });

  const areaLarge: ResolverTemplate = {
    id: "area-large",
    name: "Large Area",
    kind: "area",
    footprint: { type: "rectangle", width: 11.5, height: 7 },
  };
  const areaMedium: ResolverTemplate = {
    id: "area-medium",
    name: "Medium Area",
    kind: "area",
    footprint: { type: "rectangle", width: 6, height: 4 },
  };
  const areaTrapezoid: ResolverTemplate = {
    id: "area-trapezoid",
    name: "Trapezoid Area",
    kind: "area",
    footprint: {
      type: "polygon",
      points: [
        { x: 0, y: 0 },
        { x: 8, y: 0 },
        { x: 2, y: 11.5 },
        { x: 0, y: 11.5 },
      ],
    },
  };
  const wedge: ResolverTemplate = {
    id: "wedge",
    name: "Right Wedge",
    kind: "area",
    footprint: { type: "right-triangle", width: 8, height: 11.5 },
  };
  const wallLong: ResolverTemplate = {
    id: "wall-long",
    name: "Long Wall",
    kind: "feature",
    footprint: { type: "rectangle", width: 7, height: 0.25 },
    walls: [
      {
        points: [
          { x: 0, y: 0 },
          { x: 7, y: 0 },
        ],
        thickness: 0.5,
      },
    ],
    has_roof: true,
    terrain_category: "dense",
  };
  const ruinComposed: ResolverTemplate = {
    id: "ruin-composed",
    name: "Composed Ruin",
    kind: "area",
    footprint: { type: "rectangle", width: 11.5, height: 7 },
    features: [
      { id: "back-wall", template: "wall-long", position: { x: 0, y: -3 } },
      {
        id: "side-wall",
        template: "wall-long",
        position: { x: -5, y: 0 },
        rotation_degrees: 90,
        mirror: "horizontal",
      },
    ],
  };

  const baseCatalog = [areaLarge, areaMedium, areaTrapezoid, wedge, wallLong];

  const layoutCases: {
    name: string;
    templates: ResolverTemplate[];
    layout: ResolverLayout;
  }[] = [
    {
      name: "identity-large",
      templates: baseCatalog,
      layout: {
        id: "c",
        name: "c",
        pieces: [
          { id: "p", template: "area-large", position: { x: 30, y: 22 } },
        ],
      },
    },
    {
      name: "identity-wedge",
      templates: baseCatalog,
      layout: {
        id: "c",
        name: "c",
        pieces: [{ id: "p", template: "wedge", position: { x: 12, y: 30 } }],
      },
    },
    {
      name: "identity-trapezoid",
      templates: baseCatalog,
      layout: {
        id: "c",
        name: "c",
        pieces: [
          { id: "p", template: "area-trapezoid", position: { x: 40, y: 18 } },
        ],
      },
    },
    {
      name: "rotate-medium-90",
      templates: baseCatalog,
      layout: {
        id: "c",
        name: "c",
        pieces: [
          {
            id: "p",
            template: "area-medium",
            position: { x: 30, y: 22 },
            rotation_degrees: 90,
          },
        ],
      },
    },
    {
      name: "rotate-medium-180",
      templates: baseCatalog,
      layout: {
        id: "c",
        name: "c",
        pieces: [
          {
            id: "p",
            template: "area-medium",
            position: { x: 30, y: 22 },
            rotation_degrees: 180,
          },
        ],
      },
    },
    {
      name: "rotate-medium-270",
      templates: baseCatalog,
      layout: {
        id: "c",
        name: "c",
        pieces: [
          {
            id: "p",
            template: "area-medium",
            position: { x: 30, y: 22 },
            rotation_degrees: 270,
          },
        ],
      },
    },
    {
      name: "rotate-large-oblique-55",
      templates: baseCatalog,
      layout: {
        id: "c",
        name: "c",
        pieces: [
          {
            id: "p",
            template: "area-large",
            position: { x: 30, y: 22 },
            rotation_degrees: 55,
          },
        ],
      },
    },
    {
      name: "rotate-trapezoid-oblique-235",
      templates: baseCatalog,
      layout: {
        id: "c",
        name: "c",
        pieces: [
          {
            id: "p",
            template: "area-trapezoid",
            position: { x: 35.75, y: 27 },
            rotation_degrees: 235,
          },
        ],
      },
    },
    {
      name: "mirror-trapezoid-horizontal",
      templates: baseCatalog,
      layout: {
        id: "c",
        name: "c",
        pieces: [
          {
            id: "p",
            template: "area-trapezoid",
            position: { x: 40, y: 18 },
            mirror: "horizontal",
          },
        ],
      },
    },
    {
      name: "mirror-trapezoid-vertical-rot90",
      templates: baseCatalog,
      layout: {
        id: "c",
        name: "c",
        pieces: [
          {
            id: "p",
            template: "area-trapezoid",
            position: { x: 40, y: 18 },
            rotation_degrees: 90,
            mirror: "vertical",
          },
        ],
      },
    },
    {
      name: "composition-ruin-rot90-mirror-h",
      templates: [ruinComposed, wallLong],
      layout: {
        id: "c",
        name: "c",
        pieces: [
          {
            id: "a1",
            template: "ruin-composed",
            position: { x: 30, y: 22 },
            rotation_degrees: 90,
            mirror: "horizontal",
          },
        ],
      },
    },
    {
      name: "explicit-parent-feature",
      templates: [areaLarge, wallLong],
      layout: {
        id: "c",
        name: "c",
        pieces: [
          {
            id: "a1",
            template: "area-large",
            position: { x: 30, y: 22 },
            rotation_degrees: 90,
            mirror: "horizontal",
          },
          {
            id: "back-wall",
            template: "wall-long",
            parent_area_id: "a1",
            position: { x: 0, y: -3 },
          },
        ],
      },
    },
    {
      name: "inline-footprint-polygon",
      templates: [],
      layout: {
        id: "c",
        name: "c",
        pieces: [
          {
            id: "p",
            footprint: {
              type: "polygon",
              points: [
                { x: 0, y: 0 },
                { x: 4, y: 0 },
                { x: 2, y: 5 },
              ],
            },
            position: { x: 50, y: 40 },
            rotation_degrees: 30,
          },
        ],
      },
    },
  ];

  const cases = layoutCases.map((c) => ({
    name: c.name,
    templates: c.templates,
    layout: c.layout,
    expected: { pieces: resolveLayout(c.layout, c.templates) },
  }));
  writeJson(join(CONFORMANCE, "terrain-resolver", "cases.json"), cases);
  console.log(`terrain-resolver/cases.json: ${cases.length} cases`);
}

/**
 * Terrain-keystones corpus: derive the printed distance of each authored
 * keystone (board edge → piece feature) from resolved geometry. The TS helper
 * is the oracle; the Rust port must reproduce every distance within 5e-4.
 * Cases are self-contained like the resolver corpus. Coverage: all four
 * edges, vertex and bounding-face refs, an oblique rotation, a mirrored
 * asymmetric shape, a parented feature (composition through the parent
 * frame), an inline footprint, and a custom board size.
 */
function genTerrainKeystones(): void {
  mkdirSync(join(CONFORMANCE, "terrain-keystones"), { recursive: true });

  const areaLarge: ResolverTemplate = {
    id: "area-large",
    name: "Large Area",
    kind: "area",
    footprint: { type: "rectangle", width: 11.5, height: 7 },
  };
  const areaTrapezoid: ResolverTemplate = {
    id: "area-trapezoid",
    name: "Trapezoid Area",
    kind: "area",
    footprint: {
      type: "polygon",
      points: [
        { x: 0, y: 0 },
        { x: 8, y: 0 },
        { x: 2, y: 11.5 },
        { x: 0, y: 11.5 },
      ],
    },
  };
  const wallLong: ResolverTemplate = {
    id: "wall-long",
    name: "Long Wall",
    kind: "feature",
    footprint: { type: "rectangle", width: 7, height: 0.25 },
  };
  const catalog = [areaLarge, areaTrapezoid, wallLong];

  const keystoneCases: {
    name: string;
    templates: ResolverTemplate[];
    layout: ResolverLayout;
    board?: { width: number; height: number };
  }[] = [
    {
      name: "identity-four-edges-vertices",
      templates: catalog,
      layout: {
        id: "c",
        name: "c",
        pieces: [
          {
            id: "p",
            template: "area-large",
            position: { x: 30, y: 22 },
            keystones: [
              { edge: "left", ref: { kind: "vertex", index: 0 } },
              { edge: "top", ref: { kind: "vertex", index: 1 } },
              { edge: "right", ref: { kind: "vertex", index: 2 } },
              { edge: "bottom", ref: { kind: "vertex", index: 3 } },
            ],
          },
        ],
      },
    },
    {
      name: "identity-bounding-faces",
      templates: catalog,
      layout: {
        id: "c",
        name: "c",
        pieces: [
          {
            id: "p",
            template: "area-large",
            position: { x: 20, y: 30 },
            keystones: [
              { edge: "left", ref: { kind: "face", side: "min-x" } },
              { edge: "right", ref: { kind: "face", side: "max-x" } },
              { edge: "top", ref: { kind: "face", side: "min-y" } },
              { edge: "bottom", ref: { kind: "face", side: "max-y" } },
            ],
          },
        ],
      },
    },
    {
      name: "oblique-rotation-vertex",
      templates: catalog,
      layout: {
        id: "c",
        name: "c",
        pieces: [
          {
            id: "p",
            template: "area-trapezoid",
            position: { x: 35.75, y: 27 },
            rotation_degrees: 235,
            keystones: [
              { edge: "left", ref: { kind: "vertex", index: 2 } },
              { edge: "bottom", ref: { kind: "face", side: "max-y" } },
            ],
          },
        ],
      },
    },
    {
      name: "mirrored-trapezoid-vertex",
      templates: catalog,
      layout: {
        id: "c",
        name: "c",
        pieces: [
          {
            id: "p",
            template: "area-trapezoid",
            position: { x: 40, y: 18 },
            mirror: "horizontal",
            keystones: [
              { edge: "right", ref: { kind: "vertex", index: 1 } },
              { edge: "top", ref: { kind: "vertex", index: 0 } },
            ],
          },
        ],
      },
    },
    {
      name: "parented-feature-keystone",
      templates: catalog,
      layout: {
        id: "c",
        name: "c",
        pieces: [
          {
            id: "a1",
            template: "area-large",
            position: { x: 30, y: 22 },
            rotation_degrees: 90,
            mirror: "horizontal",
            keystones: [{ edge: "left", ref: { kind: "vertex", index: 0 } }],
          },
          {
            id: "back-wall",
            template: "wall-long",
            parent_area_id: "a1",
            position: { x: 0, y: -3 },
            keystones: [
              { edge: "top", ref: { kind: "vertex", index: 1 } },
              { edge: "right", ref: { kind: "face", side: "max-x" } },
            ],
          },
        ],
      },
    },
    {
      name: "inline-footprint-keystone",
      templates: [],
      layout: {
        id: "c",
        name: "c",
        pieces: [
          {
            id: "p",
            footprint: {
              type: "polygon",
              points: [
                { x: 0, y: 0 },
                { x: 4, y: 0 },
                { x: 2, y: 5 },
              ],
            },
            position: { x: 50, y: 40 },
            rotation_degrees: 30,
            keystones: [
              { edge: "right", ref: { kind: "vertex", index: 0 } },
              { edge: "bottom", ref: { kind: "vertex", index: 2 } },
            ],
          },
        ],
      },
    },
    {
      name: "custom-board-extents",
      templates: catalog,
      layout: {
        id: "c",
        name: "c",
        pieces: [
          {
            id: "p",
            template: "area-large",
            position: { x: 15, y: 15 },
            keystones: [
              { edge: "right", ref: { kind: "face", side: "max-x" } },
              { edge: "bottom", ref: { kind: "face", side: "max-y" } },
            ],
          },
        ],
      },
      board: { width: 30, height: 22.4 },
    },
  ];

  const cases = keystoneCases.map((c) => ({
    name: c.name,
    templates: c.templates,
    layout: c.layout,
    ...(c.board ? { board: c.board } : {}),
    expected: {
      measurements: keystoneMeasurements(
        c.layout,
        c.templates,
        c.board ?? BOARD_INCHES,
      ),
    },
  }));
  writeJson(join(CONFORMANCE, "terrain-keystones", "cases.json"), cases);
  console.log(`terrain-keystones/cases.json: ${cases.length} cases`);
}

/**
 * Effect-translation corpus: pin the Ability-DSL effect describer
 * (`describeEffect`/`describeAbility` — the "ability.print()") across the TS
 * and Rust ports. Cases embed the raw `effect` (+ `scope`) so parity does not
 * depend on collection dup-id resolution; selection greedily covers every
 * effect node type at least once (up to 5 exemplars per type) over the
 * id-sorted ability list, so the corpus stays small but exhaustive by shape.
 */
function genEffectTranslation(): void {
  const ds = Dataset.embedded();
  mkdirSync(join(CONFORMANCE, "effect-translation"), { recursive: true });

  const collectTypes = (e: unknown, out: Set<string>): void => {
    if (Array.isArray(e)) {
      for (const v of e) collectTypes(v, out);
      return;
    }
    if (typeof e !== "object" || e === null) return;
    const rec = e as Record<string, unknown>;
    if (typeof rec.type === "string") {
      out.add(rec.type);
      // Variant-aware keys for types whose modifier picks a distinct render
      // branch — the per-type cap alone would leave later-alphabet variants
      // (a psychic-scoped FNP, a rolled pool die) unpinned cross-impl.
      const m = (rec.modifier ?? {}) as Record<string, unknown>;
      if (rec.type === "feel-no-pain" && typeof m.scope === "string") {
        out.add(`feel-no-pain@${m.scope}`);
      }
      if (rec.type === "pool-add-die") {
        const kind =
          m.value === "rolled" || m.value === "highest" ? m.value : "shown";
        const per = m.count_per_pool != null ? "@per-pool" : "";
        out.add(`pool-add-die@${kind}${per}`);
      }
      // A shoot permission limited to named weapons renders its own weapon clause.
      if (rec.type === "permission" && Array.isArray(m.weapons)) {
        out.add("permission@weapons");
      }
    }
    for (const key of [
      "effect",
      "on_success",
      "on_fail",
      "steps",
      "options",
      "condition",
    ]) {
      if (key in rec) collectTypes(rec[key], out);
    }
  };

  // One copy per ability id: the collection retains per-faction copies of a
  // shared id, but identical copies would only fill the per-type exemplar
  // caps with redundant cases (pushing out genuinely distinct later-alphabet
  // shapes). First-registered copy wins — the stable sort preserves bundle
  // order within an id, matching the collection's own byId index.
  const seenIds = new Set<string>();
  const abilities = ds.abilities.all
    .slice()
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .filter((a) => (seenIds.has(a.id) ? false : (seenIds.add(a.id), true)));

  const seen = new Map<string, number>();
  const CAP = 5;
  // Also cover the `applies_to` render path: force-include a few abilities that
  // carry a curated filter even when their effect-node types are already
  // exhausted, so the trailing `Applies to:` line stays pinned cross-impl.
  const APPLIES_CAP = 3;
  let appliesToSeen = 0;
  const cases: unknown[] = [];
  for (const a of abilities) {
    const types = new Set<string>();
    collectTypes(a.raw.effect, types);
    let fresh = false;
    for (const t of types) {
      if ((seen.get(t) ?? 0) < CAP) fresh = true;
    }
    const coversAppliesTo =
      a.raw.applies_to != null && appliesToSeen < APPLIES_CAP;
    if (coversAppliesTo) fresh = true;
    if (!fresh) continue;
    for (const t of types) seen.set(t, (seen.get(t) ?? 0) + 1);
    if (a.raw.applies_to != null) appliesToSeen += 1;
    const entry: Record<string, unknown> = {
      caseId: `${a.id}#${cases.length}`,
      effect: a.raw.effect,
      scope: a.raw.scope ?? null,
    };
    if (a.raw.applies_to != null) entry.applies_to = a.raw.applies_to;
    if (a.raw.usage != null) entry.usage = a.raw.usage;
    if (a.raw.trigger != null) entry.trigger = a.raw.trigger;
    if (a.raw.optional === true) entry.optional = true;
    entry.expected = {
      text: describeAbility({
        effect: a.raw.effect as Effect,
        scope: a.raw.scope,
        usage: a.raw.usage as AbilityUsage | undefined,
        trigger: a.raw.trigger as AbilityTrigger | undefined,
        applies_to: a.raw.applies_to,
        optional: a.raw.optional,
      }),
    };
    cases.push(entry);
  }
  // Pin the Scouts ability-grant — ability-grant caps out before scouts-6 sorts
  // in alphabetically, so force-include one case to keep the rated Scouts
  // phrasing pinned cross-impl.
  {
    const fc = {
      effect: {
        type: "ability-grant",
        target: "this-unit",
        modifier: { ability: "scouts", value: 6 },
      },
      scope: { duration: "permanent" },
    };
    cases.push({
      caseId: `ability-grant-scouts#${cases.length}`,
      effect: fc.effect,
      scope: fc.scope,
      expected: {
        text: describeAbility({ effect: fc.effect as Effect, scope: fc.scope }),
      },
    });
  }
  // Pin a dice-rated grant ("Deadly Demise D3+1"): the rating is a dice string, not a number.
  {
    const fc = {
      effect: {
        type: "ability-grant",
        target: "this-model",
        modifier: { ability: "deadly-demise", value: "D3+1" },
      },
      scope: { duration: "permanent" },
    };
    cases.push({
      caseId: `ability-grant-deadly-demise-dice#${cases.length}`,
      effect: fc.effect,
      scope: fc.scope,
      expected: {
        text: describeAbility({ effect: fc.effect as Effect, scope: fc.scope }),
      },
    });
  }
  // Pin the faces a ones-and-twos re-roll names, uncounted and counted.
  for (const modifier of [{ roll: "hit", subset: "ones-and-twos" }, { roll: "wound", subset: "ones-and-twos", count: 1 }]) {
    const effect = { type: "re-roll", target: "this-unit", modifier } as unknown as Effect;
    const scope = { duration: "permanent" };
    cases.push({ caseId: `reroll-ones-and-twos#${cases.length}`, effect, scope, expected: { text: describeAbility({ effect, scope }) } });
  }
  // Pin a history move phrase's verb and article: "did not embark", "did not make an Advance or Fall Back move".
  for (const move_types of [["embark"], ["advance", "fall-back"], ["normal", "advance"]]) {
    const effect = { type: "conditional", condition: { operator: "not", operands: [{ type: "happened", parameters: { subject: "bearer-transport", event: "move-ended", filter: { move_types }, window: "phase" } }] }, effect: { type: "ability-grant", target: "this-unit", modifier: { ability: "fights-first" } } } as unknown as Effect;
    const scope = { duration: "permanent" };
    cases.push({ caseId: `history-move-verb#${cases.length}`, effect, scope, expected: { text: describeAbility({ effect, scope }) } });
  }
  // Pin the move-type container: a disembark mode with its set-up distance and eligibility, and a move
  // of its own with a distance, how it moves and what follows, inline (in a sequence) and as a block.
  {
    const noCharge = { type: "ability-part", duration: "turn", effect: { type: "permission", target: "this-unit", modifier: { activity: "declare-charge", allow: false } } };
    const penalty = { type: "ability-part", duration: "until-start-next-turn", effect: { type: "roll-modifier", target: "this-unit", modifier: { roll: "hit", operation: "subtract", value: 1, incoming: true } } };
    const drop = {
      type: "move-type", name: "Example Drop Move", move_type: "disembark", mode: "shock", setup_distance: { inches: 3 },
      eligible_if: { operator: "not", operands: [{ type: "happened", parameters: { event: "move-ended", subject: "bearer-transport", filter: { move_types: ["advance", "fall-back"] }, window: "phase" } }] },
      after: noCharge,
    };
    const jet = {
      type: "move-type", name: "Example Jet Move", move_type: "pulse-jet", distance: "D6+18",
      while: { type: "move-modifier", target: "this-unit", modifier: { ignore_vertical: true, passthrough: [{ kind: "models" }, { kind: "terrain" }], no_end_in_engagement: true } },
      after: { type: "sequence", steps: [noCharge, penalty] },
    };
    const bare = { type: "move-type", name: "Example Bare Move", move_type: "disembark", mode: "assault" };
    for (const effect of [drop, jet, bare, { type: "sequence", steps: [drop, jet] }, { type: "conditional", condition: { type: "phase-is", parameters: { phase: "movement" } }, effect: jet }]) {
      const scope = { duration: "permanent" };
      cases.push({ caseId: `move-type#${cases.length}`, effect: effect as unknown as Effect, scope, expected: { text: describeAbility({ effect: effect as unknown as Effect, scope }) } });
    }
  }
  // Pin a condition on each unit an effect reaches (subject `recipient`): the condition names the unit
  // with the effect's filter ("an enemy unit", "an enemy model", "an enemy VEHICLE unit") and the effect
  // says "that unit"/"that model", top level, in a sequence and inline in a part; a condition on the ability's own unit
  // keeps its old reading.
  {
    const within = (of: string) => ({ type: "matches", parameters: { subject: "recipient", filter: { within: { of, range: { inches: 3 } } } } });
    const oc = (target: Record<string, unknown>) => ({ type: "stat-modifier", target, modifier: { stat: "OC", operation: "worsen", value: 1 } });
    const shocked = { type: "matches", parameters: { subject: "recipient", filter: { state: "battle-shocked" } } };
    const own = { type: "matches", parameters: { subject: "this-unit", filter: { within: { of: "this-model", range: { inches: 3 } } } } };
    const improve = { type: "stat-modifier", target: "this-unit", modifier: { stat: "OC", operation: "improve", value: 1 } };
    for (const effect of [
      { type: "conditional", condition: within("this-unit"), effect: oc({ owner: "enemy" }) },
      { type: "conditional", condition: { operator: "and", operands: [within("this-unit"), shocked] }, effect: oc({ owner: "enemy", level: "model" }) },
      { type: "sequence", steps: [{ type: "conditional", condition: within("this-unit"), effect: oc({ owner: "enemy", all_of: ["VEHICLE"] }) }, improve] },
      { type: "conditional", condition: own, effect: oc({ owner: "enemy" }) },
      { type: "ability-part", name: "Example Part", effect: { type: "conditional", condition: within("this-unit"), effect: oc({ owner: "enemy" }) } },
    ]) {
      const scope = { duration: "permanent" };
      cases.push({ caseId: `recipient-gate#${cases.length}`, effect: effect as unknown as Effect, scope, expected: { text: describeAbility({ effect: effect as unknown as Effect, scope }) } });
    }
  }
  // Pin the charge permission's `after` clause for the sibling moves — they
  // rarely surface in the capped sample above (permission caps out on the
  // common charge-after-Advance). Shapes mirror real enrichment data; expected
  // text still comes from the reference describer, so a second impl must
  // independently reproduce it. See AFTER in translate/effect-leaf.ts.
  const FORCED_GRANT_CASES: {
    id: string;
    effect: Record<string, unknown>;
    scope: Record<string, unknown>;
  }[] = [
    {
      id: "disembark",
      effect: {
        type: "permission",
        target: "this-unit",
        modifier: { activity: "declare-charge", allow: true, after: ["disembark"] },
      },
      scope: { duration: "permanent" },
    },
    {
      id: "fall-back",
      effect: {
        type: "permission",
        target: "this-model",
        modifier: { activity: "declare-charge", allow: true, after: ["fall-back"] },
      },
      scope: { duration: "turn" },
    },
  ];
  for (const fc of FORCED_GRANT_CASES) {
    cases.push({
      caseId: `permission-charge-after-${fc.id}#${cases.length}`,
      effect: fc.effect,
      scope: fc.scope,
      expected: {
        text: describeAbility({ effect: fc.effect as Effect, scope: fc.scope }),
      },
    });
  }
  // Batch A (describer-only gaps): pin the new condition lead-ins
  // (engagement-state / disposition-matches / fights-first), the `scaling`
  // trailing clause, and the inline dice-pool requirement label cross-impl.
  // `scaling` and `fights-first` have no enrichment usage, and several
  // engagement-state param branches never surface in the capped auto-sample, so
  // force-include exemplars; expected text still comes from the reference
  // describer, so a second impl must independently reproduce it.
  const FORCED_DESCRIBER_CASES: {
    id: string;
    effect: Record<string, unknown>;
    scope: Record<string, unknown>;
  }[] = [
    {
      id: "unit-state-engaged",
      effect: {
        type: "conditional",
        condition: { type: "matches", parameters: { filter: { state: "engaged" } } },
        effect: {
          type: "ability-grant",
          target: "this-unit",
          modifier: { ability: "fights-first" },
        },
      },
      scope: { duration: "permanent" },
    },
    {
      id: "unit-state-on-battlefield",
      effect: {
        type: "conditional",
        condition: { type: "matches", parameters: { filter: { state: "on-battlefield" } } },
        effect: {
          type: "ability-grant",
          target: "this-unit",
          modifier: { ability: "deep-strike" },
        },
      },
      scope: { duration: "permanent" },
    },
    {
      id: "unit-state-embarked",
      effect: {
        type: "conditional",
        condition: { type: "matches", parameters: { filter: { state: "embarked" } } },
        effect: {
          type: "ability-grant",
          target: "this-unit",
          modifier: { ability: "deep-strike" },
        },
      },
      scope: { duration: "permanent" },
    },
    {
      id: "unit-state-unengaged",
      effect: {
        type: "conditional",
        condition: {
          operator: "not",
          operands: [{ type: "matches", parameters: { filter: { state: "engaged" } } }],
        },
        effect: {
          type: "ability-grant",
          target: "this-unit",
          modifier: { ability: "deep-strike" },
        },
      },
      scope: { duration: "permanent" },
    },
    {
      id: "unit-state-negated",
      effect: {
        type: "conditional",
        condition: {
          operator: "not",
          operands: [{ type: "matches", parameters: { filter: { state: "embarked" } } }],
        },
        effect: {
          type: "ability-grant",
          target: "this-unit",
          modifier: { ability: "deep-strike" },
        },
      },
      scope: { duration: "permanent" },
    },
    {
      id: "unit-state-in-strategic-reserves",
      effect: {
        type: "conditional",
        condition: { type: "matches", parameters: { filter: { state: "in-strategic-reserves" } } },
        effect: {
          type: "ability-grant",
          target: "this-unit",
          modifier: { ability: "deep-strike" },
        },
      },
      scope: { duration: "permanent" },
    },
    {
      id: "owned-by-enemy",
      effect: {
        type: "conditional",
        condition: { type: "matches", parameters: { subject: "attacker", filter: { owner: "enemy" } } },
        effect: {
          type: "ability-grant",
          target: "this-unit",
          modifier: { ability: "deep-strike" },
        },
      },
      scope: { duration: "permanent" },
    },
    {
      id: "fights-first-cond",
      effect: {
        type: "conditional",
        condition: { type: "matches", parameters: { filter: { state: "fights-first" } } },
        effect: {
          type: "stat-modifier",
          target: "this-unit",
          modifier: { stat: "A", operation: "add", value: 1 },
        },
      },
      scope: { duration: "permanent" },
    },
    {
      id: "scaling-attacks-per-models",
      effect: {
        type: "stat-modifier",
        target: "this-unit",
        modifier: { stat: "A", operation: "add", value: 1 },
        scaling: { per: 5, of: "enemy-models-in-range", within: { inches: 6 } },
      },
      scope: { duration: "permanent" },
    },
    {
      id: "scaling-strength-wounds-lost",
      effect: {
        type: "stat-modifier",
        target: "this-model",
        modifier: { stat: "S", operation: "add", value: 1 },
        scaling: { per: 1, of: "wounds-lost", round: "up", max_value: 3 },
      },
      scope: { duration: "permanent" },
    },
    {
      id: "dice-pool-inline-label",
      effect: {
        type: "choice",
        options: [
          {
            type: "dice-pool-allocation",
            pool: { count: 3, die: "D6" },
            max_activations: 1,
            options: [
              {
                id: "carnage",
                name: "Carnage",
                requirement: { type: "pair", min_value: 4 },
                effect: {
                  type: "mortal-wounds",
                  target: { owner: "enemy" },
                  modifier: { count: 3 },
                },
              },
            ],
          },
          { type: "ability-grant", target: "this-unit", modifier: { ability: "fights-first" } },
        ],
      },
      scope: { duration: "permanent" },
    },
    {
      // closest-eligible target with a range bound — pins the `within N"` clause
      // (blood-hungry-annihilator's targeting).
      id: "closest-eligible-within-range",
      effect: {
        type: "conditional",
        condition: {
          type: "closest",
          parameters: { subject: "defender", among: "eligible-targets", range: { inches: 18 } },
        },
        effect: {
          type: "re-roll",
          target: "this-model",
          modifier: { roll: "wound", subset: "all-failures" },
        },
      },
      scope: { duration: "permanent" },
    },
    {
      // dice-pool requirement with an `any_of` alternative (double X OR triple Y) —
      // World Eaters Blessings of Khorne; pins the "pair of 4+ or triple of 1+" join.
      id: "dice-pool-requirement-anyof",
      effect: {
        type: "dice-pool-allocation",
        pool: { count: 8, die: "D6" },
        max_activations: 2,
        options: [
          {
            id: "martial-excellence",
            name: "Martial Excellence",
            requirement: {
              any_of: [{ type: "pair", min_value: 4 }, { type: "triple", min_value: 1 }],
            },
            effect: {
              type: "weapon-ability-grant",
              target: { owner: "friendly" },
              modifier: { keywords: [{ keyword_id: "sustained-hits", parameters: { value: 1 } }], weapons: { type: "melee" } },
            },
          },
        ],
      },
      scope: { duration: "battle-round" },
    },
  ];
  for (const fc of FORCED_DESCRIBER_CASES) {
    cases.push({
      caseId: `${fc.id}#${cases.length}`,
      effect: fc.effect,
      scope: fc.scope,
      expected: {
        text: describeAbility({ effect: fc.effect as Effect, scope: fc.scope }),
      },
    });
  }
  // rule-state: the auto-sample caps each node type at 5, so alphabetically-late
  // abilities (Angron's reborn-in-blood faction-rule forgo) and the no-enrichment
  // branches (faction-rule granted, keyword kind, desperate-escape, a forbidden
  // Advance) fall out. Force-include one exemplar per distinct describer branch —
  // most importantly the faction-rule + suppressed path, carried as an
  // ability-part whose cost and duration give the forgo its price and length.
  // Expected text comes from the reference describer, so a second impl must
  // reproduce it.
  const FORCED_RULE_STATE_CASES: {
    id: string;
    effect: Record<string, unknown>;
    scope: Record<string, unknown>;
  }[] = [
    {
      id: "rule-state-forgo-faction-rule",
      effect: {
        type: "ability-part",
        cost: {
          type: "resource-spend",
          target: "this-unit",
          modifier: { pool: "blessings-of-khorne", amount: 3 },
        },
        effect: {
          type: "rule-state",
          target: "this-model",
          modifier: {
            direction: "suppressed",
            rule_kind: "faction-rule",
            rule: "blessings-of-khorne-world-eaters",
          },
        },
        duration: "battle-round",
      },
      scope: { duration: "permanent" },
    },
    {
      id: "rule-state-faction-rule-granted",
      effect: {
        type: "rule-state",
        target: "this-model",
        modifier: { direction: "granted", rule_kind: "faction-rule", rule: "combat-doctrines-assault-force-adeptus-astartes" },
      },
      scope: { duration: "phase" },
    },
    {
      id: "rule-state-cover-granted",
      effect: {
        type: "rule-state",
        target: "this-model",
        modifier: { direction: "granted", rule_kind: "core-rule", rule: "benefit-of-cover" },
      },
      scope: { duration: "phase" },
    },
    {
      id: "permission-advance-forbidden",
      effect: {
        type: "permission",
        target: "this-unit",
        modifier: { activity: "advance", allow: false },
      },
      scope: { duration: "turn" },
    },
    {
      id: "rule-state-overwatch-against-bearer",
      effect: {
        type: "rule-state",
        target: "this-unit",
        modifier: {
          direction: "suppressed",
          rule_kind: "core-rule",
          rule: "overwatch-against-bearer",
        },
      },
      scope: { duration: "phase" },
    },
    {
      id: "rule-state-desperate-escape-granted",
      effect: {
        type: "rule-state",
        target: { owner: "enemy", within: { range: "engagement" } },
        modifier: { direction: "granted", rule_kind: "core-rule", rule: "desperate-escape" },
      },
      scope: { duration: "phase" },
    },
    {
      id: "rule-state-desperate-escape-suppressed",
      effect: {
        type: "rule-state",
        target: "this-model",
        modifier: { direction: "suppressed", rule_kind: "core-rule", rule: "desperate-escape" },
      },
      scope: { duration: "turn" },
    },
    {
      id: "rule-state-ability-granted",
      effect: {
        type: "rule-state",
        target: "this-unit",
        modifier: { direction: "granted", rule_kind: "ability", rule: "lone-operative" },
      },
      scope: { duration: "permanent" },
    },
    {
      id: "rule-state-keyword-suppressed",
      effect: {
        type: "rule-state",
        target: "this-unit",
        modifier: { direction: "suppressed", rule_kind: "keyword", rule: "infantry" },
      },
      scope: { duration: "phase" },
    },
    {
      // ordered-retreat: the lever the 11e Fall-Back move (09.07) actually
      // toggles. Suppressed (force Desperate Escape) carried on an aura target so
      // the range-threaded subject is also pinned; granted (Orks "ignore
      // Desperate Escape while battle-shocked") on a plain unit target.
      id: "rule-state-ordered-retreat-suppressed",
      effect: {
        type: "rule-state",
        target: { owner: "enemy", within: { range: { inches: 9 } } },
        modifier: { direction: "suppressed", rule_kind: "core-rule", rule: "ordered-retreat" },
      },
      scope: { duration: "permanent" },
    },
    {
      id: "rule-state-ordered-retreat-granted",
      effect: {
        type: "rule-state",
        target: "this-unit",
        modifier: { direction: "granted", rule_kind: "core-rule", rule: "ordered-retreat" },
      },
      scope: { duration: "phase" },
    },
  ];
  for (const fc of FORCED_RULE_STATE_CASES) {
    cases.push({
      caseId: `${fc.id}#${cases.length}`,
      effect: fc.effect,
      scope: fc.scope,
      expected: {
        text: describeAbility({ effect: fc.effect as Effect, scope: fc.scope }),
      },
    });
  }
  // Batch B (structured modifiers): parameterized weapon abilities (Anti-X / rated),
  // roll-result, transport (Firing Deck / disembark after a move), and the
  // ability-level `usage` limit. Shapes 3/5/6 have no enrichment usage yet; pin
  // them synthetically.
  const FORCED_BATCH_B_CASES: {
    id: string;
    effect: Record<string, unknown>;
    scope: Record<string, unknown>;
    usage?: Record<string, unknown>;
  }[] = [
    {
      id: "weapon-ability-grant-anti-titanic",
      effect: {
        type: "weapon-ability-grant",
        target: "this-unit",
        modifier: { keywords: [{ keyword_id: "anti", parameters: { target_keyword: "TITANIC", threshold: 3 } }] },
      },
      scope: { duration: "permanent" },
    },
    {
      id: "weapon-ability-grant-anti-infantry",
      effect: {
        type: "weapon-ability-grant",
        target: "this-unit",
        modifier: { keywords: [{ keyword_id: "anti", parameters: { target_keyword: "INFANTRY", threshold: 4 } }] },
      },
      scope: { duration: "permanent" },
    },
    {
      id: "weapon-ability-grant-rated-value",
      effect: {
        type: "weapon-ability-grant",
        target: "this-unit",
        modifier: { keywords: [{ keyword_id: "sustained-hits", parameters: { value: 2 } }] },
      },
      scope: { duration: "permanent" },
    },
    {
      id: "roll-result-battle-shock-pass",
      effect: {
        type: "roll-result",
        target: "this-unit",
        modifier: { roll: "battle-shock", result: "pass" },
      },
      scope: { duration: "permanent" },
    },
    {
      id: "roll-result-hit-six",
      effect: { type: "roll-result", target: "this-unit", modifier: { roll: "hit", result: 6 } },
      scope: { duration: "phase" },
    },
    {
      id: "ability-grant-firing-deck",
      effect: {
        type: "ability-grant",
        target: "this-model",
        modifier: { ability: "firing-deck", value: 2 },
      },
      scope: { duration: "permanent" },
    },
    {
      id: "permission-disembark-after-move",
      effect: {
        type: "permission",
        target: "this-model",
        modifier: { activity: "disembark", allow: true, after: ["normal"] },
      },
      scope: { duration: "permanent" },
    },
    {
      id: "usage-once-per-turn",
      effect: { type: "cp-gain", target: "this-model", modifier: { amount: 1 } },
      scope: { duration: "permanent" },
      usage: { frequency: "once-per-turn" },
    },
    {
      id: "usage-n-per-battle-per-unit",
      effect: {
        type: "stat-modifier",
        target: "this-unit",
        modifier: { stat: "A", operation: "add", value: 1 },
      },
      scope: { duration: "phase" },
      usage: { frequency: "n-per-battle", count: 2, per: "unit" },
    },
  ];
  for (const fc of FORCED_BATCH_B_CASES) {
    const entry: Record<string, unknown> = {
      caseId: `${fc.id}#${cases.length}`,
      effect: fc.effect,
      scope: fc.scope,
    };
    if (fc.usage) entry.usage = fc.usage;
    entry.expected = {
      text: describeAbility({
        effect: fc.effect as Effect,
        scope: fc.scope,
        usage: fc.usage as AbilityUsage | undefined,
      }),
    };
    cases.push(entry);
  }
  // Batch C (reactive trigger): pin the trigger lead-in across the event vocabulary
  // (no ability carries a trigger yet — forward-looking, like usage/roll-result).
  const FORCED_TRIGGER_CASES: {
    id: string;
    effect: Record<string, unknown>;
    scope: Record<string, unknown>;
    trigger: Record<string, unknown>;
  }[] = [
    {
      id: "trigger-enemy-ended-move",
      effect: {
        type: "move",
        target: "this-model",
        modifier: { move_type: "normal", distance: "D6" },
      },
      scope: { duration: "one-use" },
      trigger: {
        event: "move-ended",
        subject: { owner: "enemy" },
        proximity: { of: "this-model", range: { inches: 9 } },
      },
    },
    {
      id: "trigger-on-model-destroyed",
      effect: {
        type: "mortal-wounds",
        target: { owner: "enemy", within: { range: { inches: 6 } } },
        modifier: { count: 1 },
      },
      scope: { duration: "one-use" },
      trigger: { event: "model-destroyed", object: "model-in-this-unit" },
    },
    {
      id: "trigger-before-save-with-condition",
      effect: {
        type: "re-roll",
        target: "this-unit",
        modifier: { roll: "save", subset: "all-failures" },
      },
      scope: { duration: "phase" },
      trigger: {
        event: "before-roll",
        filter: { roll: "save" },
        condition: { type: "matches", parameters: { filter: { state: "battle-shocked" } } },
      },
    },
  ];
  for (const fc of FORCED_TRIGGER_CASES) {
    cases.push({
      caseId: `${fc.id}#${cases.length}`,
      effect: fc.effect,
      scope: fc.scope,
      trigger: fc.trigger,
      expected: {
        text: describeAbility({
          effect: fc.effect as Effect,
          scope: fc.scope,
          trigger: fc.trigger as AbilityTrigger,
        }),
      },
    });
  }
  // Batch D (moves + generic aura): pin one exemplar of every move shape — move
  // kinds, move-modifier passthrough / distance / vertical capabilities, set-up
  // redeploys and marker relocation, the generic aura (range-bonus +
  // tiered+effect), and the Deep Strike distance / engagement-no-end records.
  // Several have no enrichment usage (aura with nested effect, tiered range), so
  // force them; expected text still flows from the reference describer.
  const FORCED_BATCH_D_CASES: {
    id: string;
    effect: Record<string, unknown>;
    scope: Record<string, unknown>;
  }[] = [
    {
      id: "move-passthrough-models-terrain",
      effect: {
        type: "move-modifier",
        target: "this-model",
        modifier: { passthrough: ["non-titanic-models", "terrain-le-4"] },
      },
      scope: { duration: "permanent" },
    },
    {
      id: "move-passthrough-applies",
      effect: {
        type: "move-modifier",
        target: "this-unit",
        modifier: {
          passthrough: ["terrain-le-4"],
          applies_to_moves: ["normal", "advance", "fall-back"],
        },
      },
      scope: { duration: "permanent" },
    },
    {
      id: "move-ignore-vertical",
      effect: {
        type: "move-modifier",
        target: "this-unit",
        modifier: { ignore_vertical: true },
      },
      scope: { duration: "permanent" },
    },
    {
      id: "move-modifier-distance-bonus",
      effect: {
        type: "move-modifier",
        target: "this-unit",
        modifier: { applies_to_moves: ["normal", "advance", "fall-back"], distance_bonus: 3 },
      },
      scope: { duration: "permanent" },
    },
    {
      id: "stat-modifier-move-negative",
      effect: {
        type: "stat-modifier",
        target: "defender",
        modifier: { stat: "M", operation: "subtract", value: 2 },
      },
      scope: { duration: "turn" },
    },
    {
      id: "roll-modifier-advance-bonus",
      effect: {
        type: "roll-modifier",
        target: "this-unit",
        modifier: { roll: "advance", operation: "add", value: 6 },
      },
      scope: { duration: "permanent" },
    },
    {
      id: "move-pile-in",
      effect: {
        type: "move",
        target: "this-unit",
        modifier: { move_type: "pile-in", distance: 3 },
      },
      scope: { duration: "permanent" },
    },
    {
      id: "move-consolidation",
      effect: {
        type: "move",
        target: "this-unit",
        modifier: { move_type: "consolidation", distance: 6 },
      },
      scope: { duration: "permanent" },
    },
    {
      id: "move-surge",
      effect: {
        type: "move",
        target: "this-unit",
        modifier: { move_type: "surge", distance: "D6" },
      },
      scope: { duration: "phase" },
    },
    {
      id: "move-normal-after-shooting",
      effect: {
        type: "move",
        target: "this-unit",
        modifier: { move_type: "normal", distance: "D6" },
      },
      scope: { duration: "turn" },
    },
    {
      id: "set-up-reserves-max-units",
      effect: {
        type: "select-units",
        selector: { filter: { owner: "friendly" }, count: { min: 0, max: 3 } },
        effect: {
          type: "set-up",
          target: "selected-unit",
          modifier: { to: "strategic-reserves" },
        },
      },
      scope: { duration: "permanent" },
    },
    {
      id: "marker-relocate",
      effect: {
        type: "marker",
        target: "this-unit",
        modifier: { label: "Cult Ambush", operation: "relocate", distance: { inches: 6 } },
      },
      scope: { duration: "turn" },
    },
    {
      id: "set-up-redeploy-filtered",
      effect: {
        type: "set-up",
        target: { owner: "friendly", all_of: ["GENESTEALER CULTS", "INFANTRY"] },
        modifier: { to: "battlefield", from: "battlefield" },
      },
      scope: { duration: "permanent" },
    },
    {
      id: "ability-grant-infiltrators",
      effect: {
        type: "ability-grant",
        target: "this-unit",
        modifier: { ability: "infiltrators" },
      },
      scope: { duration: "permanent" },
    },
    {
      id: "aura-range-bonus",
      effect: {
        type: "aura",
        target: "enemy-within-aura",
        modifier: { of: "contagion", range_bonus: { inches: 3 } },
      },
      scope: { duration: "permanent" },
    },
    {
      // Orders reach only units matching the eligible keyword predicate.
      id: "issue-orders-eligible-keywords",
      effect: {
        type: "issue-orders",
        count: 1,
        range: { inches: 6 },
        eligible: { all_of: ["INFANTRY"], none_of: ["TITANIC"] },
        options: [{ name: "Take Aim!", effect: { type: "no-effect" } }],
      },
      scope: { duration: "permanent" },
    },
    {
      // An officer's datasheet issues one Order from its army rule's menu, limited to two of them.
      id: "issue-orders-menu-from",
      effect: {
        type: "issue-orders",
        count: 1,
        eligible: { any_of: ["INFANTRY", "MOUNTED"] },
        menu_from: "orders-menu-example",
        only_options: ["take-aim", "fix-bayonets"],
      },
      scope: { duration: "permanent" },
    },
    {
      // An army-wide emitter: the aura is measured from any friendly model with the keywords.
      id: "aura-army-emitter-tiered-capped",
      effect: {
        type: "aura",
        target: "enemy-within-aura",
        modifier: {
          range: { per_battle_round: [{ inches: 3 }, { inches: 6 }, { inches: 9 }] },
          range_cap: { inches: 12 },
          emitter_filter: { owner: "friendly", all_of: ["DEATH GUARD"] },
          eligible: { owner: "enemy" },
          effect: { type: "designate", target: "recipient", modifier: { tag: "afflicted" } },
        },
      },
      scope: { duration: "permanent" },
    },
    {
      // Owner any names no side; the keywords after all_of keep their own clauses.
      id: "aura-any-emitter-keyword-clauses",
      effect: {
        type: "aura",
        target: "friendly-within-aura",
        modifier: {
          range: { inches: 6 },
          emitter_filter: { owner: "any", all_of: ["PLAGUE", "SWARM"], any_of: ["MONSTER", "TITANIC"], none_of: ["VEHICLE"] },
          effect: { type: "stat-modifier", target: "recipient", modifier: { stat: "OC", operation: "add", value: 1 } },
        },
      },
      scope: { duration: "permanent" },
    },
    {
      // No owner: the filter narrows this model, as before.
      id: "aura-model-emitter-keywords",
      effect: {
        type: "aura",
        target: "friendly-within-aura",
        modifier: {
          range: { inches: 6 },
          emitter_filter: { all_of: ["PSYKER"] },
          effect: { type: "stat-modifier", target: "recipient", modifier: { stat: "OC", operation: "add", value: 1 } },
        },
      },
      scope: { duration: "permanent" },
    },
    {
      // of this-unit: the range is measured from any model of this unit.
      id: "aura-unit-origin",
      effect: {
        type: "aura",
        target: "enemy-within-aura",
        modifier: {
          range: { inches: 6 },
          of: "this-unit",
          eligible: { owner: "enemy" },
          effect: { type: "stat-modifier", target: "recipient", modifier: { stat: "OC", operation: "subtract", value: 1 } },
        },
      },
      scope: { duration: "permanent" },
    },
    {
      // An owner-less emitter filter narrows the unit origin, not this model.
      id: "aura-unit-origin-emitter-keywords",
      effect: {
        type: "aura",
        target: "friendly-within-aura",
        modifier: {
          range: { inches: 6 },
          of: "this-unit",
          emitter_filter: { all_of: ["PSYKER"] },
          effect: { type: "stat-modifier", target: "recipient", modifier: { stat: "OC", operation: "add", value: 1 } },
        },
      },
      scope: { duration: "permanent" },
    },
    {
      id: "aura-tiered-effect",
      effect: {
        type: "aura",
        target: "enemy-within-aura",
        modifier: {
          range: { per_battle_round: [{ inches: 3 }, { inches: 6 }, { inches: 9 }] },
          effect: {
            type: "stat-modifier",
            target: "recipient",
            modifier: { stat: "T", operation: "subtract", value: 1 },
          },
        },
      },
      scope: { duration: "permanent" },
    },
    {
      id: "set-up-deep-strike-min-distance",
      effect: {
        type: "set-up",
        target: "this-unit",
        modifier: { to: "battlefield", via: "deep-strike", min_enemy_distance: { inches: 6 } },
      },
      scope: { duration: "phase" },
    },
    {
      id: "move-modifier-engagement-no-end",
      effect: {
        type: "move-modifier",
        target: "this-model",
        modifier: { passthrough: ["models"], no_end_in_engagement: true },
      },
      scope: { duration: "permanent" },
    },
  ];
  for (const fc of FORCED_BATCH_D_CASES) {
    cases.push({
      caseId: `${fc.id}#${cases.length}`,
      effect: fc.effect,
      scope: fc.scope,
      expected: {
        text: describeAbility({ effect: fc.effect as Effect, scope: fc.scope }),
      },
    });
  }

  // Audit-corpus describer fixes (shoot after Falling Back, re-roll "any",
  // player-turn opponent, opponent-unit-within-range within_inches, and the
  // compound unit-has-keyword lead-in). These exact shapes come from the human-
  // corrected aeldari audit oracle; every string is engine-authored, so a second
  // impl must independently reproduce it.
  const FORCED_AUDIT_CASES: {
    id: string;
    effect: Record<string, unknown>;
    scope: Record<string, unknown>;
  }[] = [
    {
      id: "permission-shoot-after-fall-back",
      effect: {
        type: "permission",
        target: "this-unit",
        modifier: { activity: "shoot", allow: true, after: ["fall-back"] },
      },
      scope: { duration: "permanent" },
    },
    {
      id: "permission-shoot-and-charge-after-fall-back",
      effect: {
        type: "sequence",
        steps: [
          {
            type: "permission",
            target: "this-unit",
            modifier: { activity: "shoot", allow: true, after: ["fall-back"] },
          },
          {
            type: "permission",
            target: "this-unit",
            modifier: { activity: "declare-charge", allow: true, after: ["fall-back"] },
          },
        ],
      },
      scope: { duration: "permanent" },
    },
    {
      id: "superlative-strategist-aeldari",
      effect: {
        type: "conditional",
        condition: {
          type: "attachment",
          parameters: { subject: "this-model", role: "leading" },
        },
        effect: {
          type: "sequence",
          steps: [
            {
              type: "re-roll",
              target: "this-unit",
              modifier: { roll: "advance", subset: "all-failures" },
            },
            {
              type: "conditional",
              condition: {
                type: "happened",
                parameters: { event: "used", filter: { kind: "manoeuvre" }, window: "phase" },
              },
              effect: {
                type: "re-roll",
                target: "this-unit",
                modifier: { roll: "any", subset: "all-failures" },
              },
            },
          ],
        },
      },
      scope: { duration: "turn" },
    },
    {
      id: "deceptive-feint",
      effect: {
        type: "conditional",
        condition: {
          operator: "and",
          operands: [
            { type: "phase-is", parameters: { phase: "movement" } },
            { type: "player-turn-is", parameters: { turn: "opponent-turn" } },
            { type: "matches", parameters: { filter: { within: { of: { owner: "enemy" }, range: { inches: 8 } } } } },
            {
              operator: "not",
              operands: [{ type: "matches", parameters: { filter: { state: "engaged" } } }],
            },
            { type: "matches", parameters: { filter: { all_of: ["HARLEQUINS"] } } },
            { type: "matches", parameters: { filter: { all_of: ["INFANTRY"] } } },
          ],
        },
        effect: {
          type: "move",
          target: "this-unit",
          modifier: { move_type: "normal", distance: "D3+3" },
        },
      },
      scope: { duration: "turn" },
    },
    {
      id: "heal-selected-model",
      effect: {
        type: "select-units",
        selector: {
          filter: { owner: "friendly", level: "model", within: { range: { inches: 3 }, of: "this-model" }, all_of: ["ORKS", "VEHICLE"] },
          count: { min: 1, max: 1 },
        },
        effect: {
          type: "sequence",
          steps: [
            { type: "heal", target: "selected-unit", modifier: { amount: "D3" } },
            {
              type: "roll-modifier",
              target: "selected-unit",
              modifier: { roll: "hit", operation: "add", value: 1 },
            },
          ],
        },
      },
      scope: { duration: "until-next-movement-phase" },
    },
    {
      id: "marker-next-to-target",
      effect: {
        type: "sequence",
        steps: [
          {
            type: "select-units",
            selector: { filter: { owner: "enemy", within: { range: { inches: 12 }, of: "this-model" } }, count: { min: 1, max: 1 } },
            effect: {
              type: "stat-modifier",
              target: "selected-unit",
              modifier: { stat: "detection-range", operation: "add", value: 3 },
            },
          },
          {
            type: "marker",
            target: "this-unit",
            modifier: { label: "Kommandos Grot", placement: "next-to-target" },
          },
        ],
      },
      scope: { duration: "turn" },
    },
    {
      id: "psychic-model-bundle",
      effect: {
        type: "for-each-unit",
        selector: { filter: { owner: "friendly", all_of: ["ORKS", "PSYKER"], level: "model" } },
        effect: {
          type: "ability-part",
          name: "Roar of Mork",
          kind: "psychic",
          level: 1,
          optional: true,
          effect: {
            type: "sequence",
            steps: [
              {
                type: "dice-gated",
                dice: "D6",
                threshold: 1,
                comparison: "eq",
                on_success: {
                  type: "state-change",
                  target: "selected-unit",
                  modifier: { state: "battle-shocked", set: true },
                },
              },
              {
                type: "select-units",
                selector: { filter: { owner: "enemy", within: { range: { inches: 12 }, of: "selected-unit" } }, count: { min: 1, max: 1 } },
                effect: {
                  type: "test",
                  target: "selected-unit",
                  modifier: { test: "battle-shock", modifier: -1 },
                  scaling: { per: 10, of: "models-in-bearer-unit", round: "down" },
                },
              },
            ],
          },
        },
      },
      scope: { duration: "battle" },
    },
    {
      id: "designate-bearer-target-with-eligibility",
      effect: {
        type: "ability-part",
        trigger: { event: "selected", subject: "this-model", filter: { to: "shoot" } },
        effect: {
          type: "designate-target",
          designation: "pulsa-rokkit-target",
          select: {
            kind: "unit",
            selector: {
              filter: { owner: "enemy", level: "unit", within: { range: { inches: 24 }, of: "this-model" }, any_of: ["MONSTER", "VEHICLE"] },
              count: { min: 1, max: 1 },
            },
          },
          applies: {
            to: "bearer-attacks-target",
            effect: {
              type: "sequence",
              steps: [
                {
                  type: "stat-modifier",
                  target: "this-unit",
                  modifier: { stat: "AP", operation: "add", value: 1, weapons: { type: "ranged" } },
                },
                {
                  type: "weapon-ability-grant",
                  target: "this-unit",
                  modifier: { keywords: [{ keyword_id: "lethal-hits" }], weapons: { type: "ranged" } },
                },
              ],
            },
          },
          duration: "phase",
        },
      },
      scope: { duration: "phase" },
    },
    {
      id: "conditional-selected-to-shoot-this-phase",
      effect: {
        type: "conditional",
        condition: {
          type: "happened",
          parameters: { event: "selected", filter: { to: "shoot" }, window: "phase" },
        },
        effect: {
          type: "roll-modifier",
          target: "this-unit",
          modifier: { roll: "hit", operation: "add", value: 1 },
        },
      },
      scope: { duration: "phase" },
    },
    {
      id: "transport-capacity",
      effect: {
        type: "transport-capacity",
        target: "this-unit",
        modifier: {
          occupancy_kind: "grouped-models",
          subject_kind: "unit-models",
          model_keyword: "GRETCHIN",
          models_per_group: 2,
          spaces_per_group: 1,
          rounding: "up",
        },
      },
      scope: { duration: "permanent" },
    },
    {
      id: "transport-grouped-single-keyword-model",
      effect: {
        type: "transport-capacity",
        target: "this-model",
        modifier: {
          occupancy_kind: "grouped-models",
          subject_kind: "single-model",
          model_keyword: "CYCLOPS",
          models_per_group: 1,
          spaces_per_group: 2,
          rounding: "up",
        },
      },
      scope: { duration: "permanent" },
    },
    {
      id: "transport-fixed-model-spaces-with-capacity-eligibility",
      effect: {
        type: "transport-capacity",
        target: "this-model",
        modifier: {
          occupancy_kind: "fixed-model-spaces",
          subject_kind: "single-model",
          spaces_per_model: 4,
          transport_eligibility: { requires_capacity_keyword: "TERMINATOR" },
        },
      },
      scope: { duration: "permanent" },
    },
    {
      id: "transport-fixed-model-spaces-with-embark-as",
      effect: {
        type: "transport-capacity",
        target: "this-model",
        modifier: {
          occupancy_kind: "fixed-model-spaces",
          subject_kind: "single-model",
          spaces_per_model: 7,
          transport_eligibility: { embark_as_keyword: "INFANTRY" },
        },
      },
      scope: { duration: "permanent" },
    },
    {
      id: "transport-fixed-model-spaces-zero",
      effect: {
        type: "transport-capacity",
        target: "this-unit",
        modifier: { occupancy_kind: "fixed-model-spaces", subject_kind: "unit-models", model_keyword: "FABLED SERVITOR", spaces_per_model: 0 },
      },
      scope: { duration: "permanent" },
    },
    {
      id: "transport-equivalent-model-keyword",
      effect: {
        type: "transport-capacity",
        target: "this-unit",
        modifier: {
          occupancy_kind: "equivalent-model",
          subject_kind: "unit-models",
          model_keyword: "POSSESSED",
          equivalent_model_keyword: "TERMINATOR",
        },
      },
      scope: { duration: "permanent" },
    },
    {
      id: "transport-equivalent-model-count",
      effect: {
        type: "transport-capacity",
        target: "this-model",
        modifier: {
          occupancy_kind: "equivalent-model",
          subject_kind: "single-model",
          equivalent_model_count: 2,
        },
      },
      scope: { duration: "permanent" },
    },
  ];
  for (const fc of FORCED_AUDIT_CASES) {
    cases.push({
      caseId: `${fc.id}#${cases.length}`,
      effect: fc.effect,
      scope: fc.scope,
      expected: {
        text: describeAbility({ effect: fc.effect as Effect, scope: fc.scope }),
      },
    });
  }

  // A move through tall terrain, as history and as a trigger: the inline lead-in and the
  // trigger-condition form, each plain and negated, the move-ended trigger itself, and the
  // generic through-terrain filter as a control. No enrichment ability exercises every form,
  // so these are forced synthetic exemplars; expected text still comes from the reference
  // describer, so a second impl must independently reproduce it.
  const FORCED_MOVED_THROUGH_TALL_TERRAIN_CASES: {
    id: string;
    effect?: Record<string, unknown>;
    scope?: Record<string, unknown>;
    trigger?: Record<string, unknown>;
  }[] = [
    {
      id: "moved-through-tall-terrain-inline",
      effect: {
        type: "conditional",
        condition: {
          type: "happened",
          parameters: {
            event: "move-ended",
            filter: { through: "tall-terrain" },
            window: "turn",
          },
        },
        effect: {
          type: "ability-grant",
          target: "this-model",
          modifier: { ability: "stealth" },
        },
      },
      scope: { duration: "permanent" },
    },
    {
      id: "moved-through-tall-terrain-trigger-condition",
      effect: {
        type: "ability-grant",
        target: "this-model",
        modifier: { ability: "stealth" },
      },
      scope: { duration: "permanent" },
      trigger: { event: "before-roll", filter: { roll: "hit" }, condition: { type: "happened", parameters: { event: "move-ended", filter: { through: "tall-terrain" }, window: "turn" } } },
    },
    {
      id: "moved-through-tall-terrain-negated-inline",
      effect: {
        type: "conditional",
        condition: {
          operator: "not",
          operands: [
            {
              type: "happened",
              parameters: {
                event: "move-ended",
                filter: { through: "tall-terrain" },
                window: "turn",
              },
            },
          ],
        },
        effect: {
          type: "ability-grant",
          target: "this-model",
          modifier: { ability: "stealth" },
        },
      },
      scope: { duration: "permanent" },
    },
    {
      id: "moved-through-tall-terrain-negated-trigger-condition",
      effect: {
        type: "ability-grant",
        target: "this-model",
        modifier: { ability: "stealth" },
      },
      scope: { duration: "permanent" },
      trigger: { event: "before-roll", filter: { roll: "hit" }, condition: { operator: "not", operands: [{ type: "happened", parameters: { event: "move-ended", filter: { through: "tall-terrain" }, window: "turn" } }] } },
    },
    {
      id: "moved-through-tall-terrain-trigger-event",
      effect: {
        type: "ability-grant",
        target: "this-model",
        modifier: { ability: "stealth" },
      },
      scope: { duration: "permanent" },
      trigger: { event: "move-ended", filter: { through: "tall-terrain" } },
    },
    {
      id: "moved-through-terrain-generic",
      effect: {
        type: "conditional",
        condition: {
          type: "happened",
          parameters: { event: "move-ended", filter: { through: "terrain" }, window: "turn" },
        },
        effect: {
          type: "ability-grant",
          target: "this-model",
          modifier: { ability: "stealth" },
        },
      },
      scope: { duration: "permanent" },
    },
  ];
  for (const fc of FORCED_MOVED_THROUGH_TALL_TERRAIN_CASES) {
    const entry: Record<string, unknown> = {
      caseId: `${fc.id}#${cases.length}`,
      effect: fc.effect,
      scope: fc.scope,
    };
    if (fc.trigger) entry.trigger = fc.trigger;
    entry.expected = {
      text: describeAbility({
        effect: fc.effect as Effect,
        scope: fc.scope,
        trigger: fc.trigger as AbilityTrigger | undefined,
      }),
    };
    cases.push(entry);
  }
  // The trigger's event object as a model: every trigger naming a model object reads
  // `event-object` as "that model" (a keyword check, an effect on it, a history check on the
  // destroyed model, a fight-on-death leaf); a unit object, or a model object alongside a unit
  // one, keeps "that unit".
  const destroyedModel = { event: "model-destroyed", object: { owner: "friendly", level: "model", member_of: "this-unit" } };
  const destroyedUnit = { event: "destroyed", object: { owner: "friendly", all_of: ["INFANTRY"] } };
  const pinkCheck = {
    type: "conditional",
    condition: { type: "matches", parameters: { subject: "event-object", filter: { all_of: ["PINK"] } } },
    effect: { type: "ability-grant", target: "this-unit", modifier: { ability: "stealth" } },
  };
  const FORCED_EVENT_OBJECT_CASES: { id: string; effect: Record<string, unknown>; trigger: unknown }[] = [
    { id: "event-object-model-keyword", effect: pinkCheck, trigger: destroyedModel },
    { id: "event-object-unit-keyword", effect: pinkCheck, trigger: destroyedUnit },
    { id: "event-object-mixed-triggers", effect: pinkCheck, trigger: [destroyedModel, destroyedUnit] },
    {
      id: "event-object-model-target",
      effect: { type: "ability-grant", target: "event-object", modifier: { ability: "stealth" } },
      trigger: { event: "damage-allocated", object: { owner: "friendly", level: "model" } },
    },
    {
      id: "event-object-model-history",
      effect: {
        type: "conditional",
        condition: { type: "happened", parameters: { event: "model-destroyed", object: "event-object", window: "event", filter: { weapons: { type: "melee" } } } },
        effect: { type: "ability-grant", target: "this-unit", modifier: { ability: "stealth" } },
      },
      trigger: destroyedModel,
    },
    {
      id: "event-object-model-act-on-death",
      effect: {
        type: "act-on-death",
        target: "event-object",
        modifier: {
          act: "fight",
          resolution: "after-attacking-unit-finishes",
          removal: "after-destroyed-model-fights",
          gate: { dice: "D6", threshold: 2, comparison: "gte", modifiers: [] },
          eligibility: { operator: "not", operands: [{ type: "happened", parameters: { subject: "event-object", event: "selected", filter: { to: "fight" }, window: "phase" } }] },
        },
      },
      trigger: destroyedModel,
    },
  ];
  // A selection of a unit as the target of all of a model's attacks, as a negated history
  // condition and as a trigger.
  const enemyTargets = { event: "targets-selected", subject: { owner: "enemy", level: "model" }, filter: { kind: "attack" } };
  FORCED_EVENT_OBJECT_CASES.push(
    {
      id: "targets-selected-all-attacks-negated",
      effect: {
        type: "conditional",
        condition: { operator: "not", operands: [{ type: "happened", parameters: { event: "targets-selected", subject: "event-subject", object: "this-unit", filter: { kind: "attack", all_attacks: true }, window: "event" } }] },
        effect: { type: "roll-modifier", target: "event-subject", modifier: { roll: "hit", operation: "subtract", value: 1 } },
      },
      trigger: enemyTargets,
    },
    {
      id: "targets-selected-all-attacks-trigger",
      effect: { type: "roll-modifier", target: "this-unit", modifier: { roll: "hit", operation: "add", value: 1 } },
      trigger: { ...enemyTargets, object: "this-unit", filter: { kind: "attack", all_attacks: true } },
    },
  );
  for (const fc of FORCED_EVENT_OBJECT_CASES) {
    const scope = { duration: "permanent" };
    cases.push({
      caseId: `${fc.id}#${cases.length}`,
      effect: fc.effect,
      scope,
      trigger: fc.trigger,
      expected: { text: describeAbility({ effect: fc.effect as Effect, scope, trigger: fc.trigger as AbilityTrigger | AbilityTrigger[] }) },
    });
  }
  const filteredAuraEffect: Effect = {
    type: "aura",
    target: "friendly-within-aura",
    modifier: {
      range: { inches: 6 },
      emitter_filter: { all_of: ["EMITTER"] },
      recipient_filter: { all_of: ["ALLY"] },
      effect: {
        type: "re-roll",
        target: "recipient",
        modifier: { roll: "hit", subset: "ones" },
      },
    },
  };
  const filteredAuraScope = { duration: "permanent" };
  cases.push({
    caseId: `aura-role-filtered-effect#${cases.length}`,
    effect: filteredAuraEffect,
    scope: filteredAuraScope,
    expected: {
      text: describeAbility({
        effect: filteredAuraEffect,
        scope: filteredAuraScope,
      }),
    },
  });
  // Faction-scoped worklist pins: the global by-id index can resolve another
  // faction's copy of shared names such as Blessing of the Omnissiah.
  const fidelityWorklists: Array<[string, string[]]> = [
    ["grey-knights", ["dauntless-champions-grey-knights","attuned-onslaught-grey-knights","blessing-of-the-omnissiah-grey-knights","guardians-of-the-machine-grey-knights","techmarine-grey-knights","force-edge-grey-knights","champion-of-the-order-of-purifiers-grey-knights","might-of-titan-grey-knights","warrior-strategist-grey-knights","surge-of-wrath-grey-knights","sanctuary-grey-knights","hammer-aflame-grey-knights","personal-teleporters-grey-knights","indomitable-spirit-grey-knights","righteous-persecution-grey-knights","sanctity-of-purpose-grey-knights","sanctifying-ritual-grey-knights","guidance-of-the-ancients-grey-knights","litanies-of-sanctity-grey-knights","prescient-redeployment-grey-knights","channelled-force-grey-knights","hallowed-ground-grey-knights","fury-of-titan-grey-knights","searing-soulflame-grey-knights"]],
    ["adepta-sororitas", ["sworn-protectors-adepta-sororitas","anguish-of-the-unredeemed-adepta-sororitas","anchorite-sarcophagus-adepta-sororitas","sacred-command-adepta-sororitas","divine-deliverance-adepta-sororitas","rapturous-blows-adepta-sororitas","ministorum-sermon-adepta-sororitas","cherub-adepta-sororitas","salvationist-medikit-adepta-sororitas","simulacrum-imperialis-adepta-sororitas","attached-unit-sanctifiers-adepta-sororitas","extremis-trigger-word-adepta-sororitas","rituale-nullificatus-adepta-sororitas","virtue-of-intolerance-adepta-sororitas","denuncia-oratory-adepta-sororitas","litany-of-deeds-adepta-sororitas","stanchion-of-holy-martyrs-adepta-sororitas","relics-of-the-matriarchs-adepta-sororitas","solemn-procession-adepta-sororitas","overseer-of-redemption-adepta-sororitas","laud-hailer-adepta-sororitas","stirring-rhetoric-adepta-sororitas","purge-and-cleanse-adepta-sororitas","sacred-healing-adepta-sororitas","righteous-repugnance-adepta-sororitas","cherubs-adepta-sororitas","storm-of-retribution-adepta-sororitas","impetuous-fervour-adepta-sororitas","sacred-banner-adepta-sororitas","holy-judgement-adepta-sororitas","mysterious-saviours-adepta-sororitas","self-repair-adepta-sororitas","righteous-paragons-adepta-sororitas","rites-of-castigation-adepta-sororitas","devastating-refrain-adepta-sororitas","fiery-conviction-adepta-sororitas","zealot-adepta-sororitas","holy-mission-adepta-sororitas","embodied-prophecy-adepta-sororitas","righteous-awareness-adepta-sororitas","lifewards-adepta-sororitas","defenders-of-the-faith-adepta-sororitas","null-rod-adepta-sororitas","judged-for-execution-adepta-sororitas","angelic-judgement-adepta-sororitas","clarion-of-urgency-chorus-of-condemnation-adepta-sororitas","inspirational-battle-canticles-chorus-of-condemnation-adepta-sororitas","harmonised-exorcism-chorus-of-condemnation-adepta-sororitas","devastating-reprise-chorus-of-condemnation-adepta-sororitas","holy-quest-adepta-sororitas"]],
    ["adeptus-astartes", ["techmarine-adeptus-astartes", "blessing-of-the-omnissiah-adeptus-astartes", "wisdom-of-the-ancients-adeptus-astartes"]],
  ];
  fidelityWorklists.push(
    ["adeptus-astartes", ["prescience-adeptus-astartes"]],
    ["adeptus-custodes", ["superhuman-reserves-auric-champions-adeptus-custodes", "gilded-champion-auric-champions-adeptus-custodes", "synchronised-inferno-silent-hunters-adeptus-custodes"]],
    ["adeptus-mechanicus", ["neurostatic-interference-adeptus-mechanicus", "precision-onslaught-eradication-cohort-adeptus-mechanicus"]],
    ["aeldari", ["shepherds-of-the-dead-aeldari"]],
    ["agents-of-the-imperium", ["micromelta-rounds-veiled-blade-elimination-force-agents-of-the-imperium"]],
    ["chaos-daemons", ["harmonic-alignment-chaos-daemons"]],
    ["chaos-space-marines", ["enhanced-warriors-chaos-space-marines"]],
    ["death-guard", ["tainted-narthecium-death-guard", "lord-of-the-death-guard", "host-of-the-hybridised-pox-paragons-of-putrescence-death-guard"]],
    ["imperial-knights", ["heroes-of-legend-imperial-knights", "knightly-teachings-imperial-knights"]],
    ["leagues-of-votann", ["prioritised-efficiency-leagues-of-votann", "ruthless-reinvestment-leagues-of-votann"]],
    ["necrons", ["transdimensional-displacement-necrons"]],
    ["orks", ["krushin-impetus-orks"]],
    ["space-wolves", ["slayers-oath-space-wolves"]],
    ["tau-empire", ["autoreactive-camouflage-advanced-acquisition-cadre-tau-empire", "titan-hunter-tau-empire"]],
    ["thousand-sons", ["unearthly-power-thousand-sons"]],
    ["tyranids", ["domination-of-the-hive-mind-tyranids"]],
    ["world-eaters", ["idols-of-khorne-world-eaters", "rage-eternal-world-eaters"]],
  );
  // Pins whose ability has left the dataset (its datasheet was removed by an MFM release), or is
  // back only as an unauthored stub (its datasheet returned as a Legends unit), keep their frozen
  // DSL here, so the describer shape they pin stays covered.
  const retiredFidelityAbilities: Record<string, Record<string, unknown>> = {
    // The Dreadnought datasheet left the dump at MFM data version 963.
    "adeptus-astartes/wisdom-of-the-ancients-adeptus-astartes": {
      effect: {
        type: "re-roll",
        target: { owner: "friendly", all_of: ["ADEPTUS ASTARTES", "INFANTRY"], within: { range: { inches: 6 } } },
        modifier: { roll: "hit", subset: "ones" },
      },
      scope: { duration: "permanent" },
    },
    // The codex Techmarine datasheet stopped printing it at MFM data version 963.
    "adeptus-astartes/blessing-of-the-omnissiah-adeptus-astartes": {
      effect: {
        type: "conditional",
        condition: { operator: "and", operands: [{ type: "phase-is", parameters: { phase: "command" } }, { type: "player-turn-is", parameters: { turn: "your-turn" } }] },
        effect: {
          type: "select-units",
          selector: { filter: { owner: "friendly", level: "model", all_of: ["ADEPTUS ASTARTES", "VEHICLE"], within: { range: { inches: 3 }, of: "this-model" } }, count: { min: 0, max: 1 }, limit: { count: 1, period: "turn" } },
          effect: {
            type: "sequence",
            steps: [
              { type: "heal", target: "selected-unit", modifier: { amount: "D3" } },
              { type: "roll-modifier", target: "selected-unit", modifier: { roll: "hit", operation: "add", value: 1 } },
            ],
          },
        },
      },
      scope: { duration: "until-next-command-phase" },
    },
    // Auric Champions stopped printing this stratagem at MFM data version 995.
    "adeptus-custodes/superhuman-reserves-auric-champions-adeptus-custodes": {
      effect: {
        type: "ability-modifier",
        target: "this-model",
        modifier: { ability: { event: "used", event_var: "used-ability" }, aspect: "uses", operation: "add", value: 1, not_same: "phase" },
      },
      scope: { duration: "battle" },
      trigger: {
        event: "used",
        filter: { kind: "ability", source: ["unit", "enhancement"], usage: { frequency: "n-per-battle", count: 1 } },
        binds_event_variable: "used-ability",
        subject: { owner: "friendly", all_of: ["ADEPTUS CUSTODES"], level: "model", designated: "warlord" },
      },
      usage: { frequency: "n-per-battle", count: 1, per: "army" },
      applies_to: { all_of: ["ADEPTUS CUSTODES", "Warlord"] },
    },
    // The Silent Hunters detachment left the dump at MFM data version 995.
    "adeptus-custodes/synchronised-inferno-silent-hunters-adeptus-custodes": {
      effect: {
        type: "conditional",
        condition: { type: "attack-is", parameters: { attack_type: "ranged" } },
        effect: {
          type: "weapon-ability-grant",
          target: "this-unit",
          modifier: { keywords: [{ keyword_id: "blast", parameters: { value: 1 } }], weapons: { type: "ranged", keyword: { keyword_id: "torrent" } } },
        },
      },
      scope: { duration: "phase" },
      trigger: { event: "selected", filter: { to: "shoot" }, subject: { owner: "friendly", all_of: ["WITCHSEEKERS"] } },
      applies_to: { all_of: ["WITCHSEEKERS"] },
    },
    // Replaced by Tactical Leader at MFM data version 1008.
    "grey-knights/warrior-strategist-grey-knights": {
      effect: {
        type: "cost-modifier",
        target: "this-unit",
        modifier: { of: "stratagem", operation: "decrease", amount: 1, applies_to: "the-triggering-use" },
      },
      scope: { duration: "permanent" },
      trigger: { event: "used", filter: { kind: "stratagem" }, object: "this-unit", optional: true },
      usage: { frequency: "once-per-battle-round", per: "army" },
    },
    // Replaced by Tactical Leader / Strategic Commander at MFM data version 1008.
    "adepta-sororitas/sacred-command-adepta-sororitas": {
      effect: {
        type: "conditional",
        condition: { type: "matches", parameters: { subject: "this-unit", filter: { has_ability: ["sacred-command-adepta-sororitas"] } } },
        effect: { type: "cost-modifier", target: "this-unit", modifier: { of: "stratagem", operation: "decrease", amount: 1, applies_to: "the-triggering-use" } },
      },
      scope: { duration: "permanent" },
      trigger: { event: "targets-selected", subject: { owner: "friendly" }, filter: { kind: "stratagem" }, object: "this-unit", optional: true },
      usage: { frequency: "once-per-battle-round", per: "army" },
    },
    "adepta-sororitas/fiery-conviction-adepta-sororitas": {
      effect: {
        type: "conditional",
        condition: { type: "matches", parameters: { subject: "this-model", filter: { state: "on-battlefield" } } },
        effect: {
          type: "choice",
          options: [
            { type: "sequence", steps: [{ type: "resource-spend", target: "this-model", modifier: { pool: "miracle-dice-pool", amount: 1 } }, { type: "cp-gain", target: "this-model", modifier: { amount: 1 } }] },
            { type: "sequence", steps: [{ type: "test", target: "this-model", modifier: { test: "leadership" } }, { type: "conditional", condition: { type: "roll-result", parameters: { roll: "leadership", result: "success" } }, effect: { type: "cp-gain", target: "this-model", modifier: { amount: 1 } } }] },
          ],
          min_choices: 1,
          max_choices: 1,
        },
      },
      scope: { duration: "phase" },
      trigger: { event: "phase-started", condition: { operator: "and", operands: [{ type: "phase-is", parameters: { phase: "command" } }, { type: "player-turn-is", parameters: { turn: "your-turn" } }] }, optional: true },
    },
  };
  for (const [faction, ids] of fidelityWorklists) {
    const abilities = JSON.parse(readFileSync(join(REPO_ROOT, `data/enrichment/${faction}/abilities.json`), "utf8")) as Array<Record<string, unknown>>;
    for (const id of ids) {
      const record = abilities.find((ability) => ability.ability_id === id);
      const raw = (record?.stub === true ? undefined : record) ?? retiredFidelityAbilities[`${faction}/${id}`] ?? record;
      if (!raw) throw new Error(`Missing fidelity case ability: ${faction}/${id}`);
      cases.push({
        caseId: `${faction}-fidelity/${id}`,
        effect: raw.effect, scope: raw.scope,
        ...(raw.trigger ? { trigger: raw.trigger } : {}),
        ...(raw.usage ? { usage: raw.usage } : {}),
        ...(raw.applies_to != null ? { applies_to: raw.applies_to } : {}),
        ...(raw.optional === true ? { optional: true } : {}),
        expected: { text: describeAbility(raw as Parameters<typeof describeAbility>[0]) },
      });
    }
  }
  const fidelityBoundaryCases = [
    { caseId: "fidelity/no-effect", effect: { type: "no-effect" } },
    { caseId: "fidelity/leadership-model-with-failure", effect: {
      type: "dice-gated", dice: "2D6", threshold: "leadership", comparison: "gte",
      test: { kind: "leadership", subject: "this-model" },
      on_success: { type: "no-effect" }, on_fail: { type: "no-effect" },
    } },
    { caseId: "fidelity/friendly-selected-target", trigger: {
      event: "targets-selected", filter: { kind: "ability" }, subject: { owner: "friendly" },
      source_ability: { ability_id: "example-selection", owner: "friendly", keywords: ["SOURCE"] },
    }, effect: { type: "no-effect" } },
    { caseId: "fidelity/non-numeric-weapon-characteristic", effect: {
      type: "stat-modifier",
      target: "this-model",
      modifier: {
        stat: "A",
        operation: "add",
        value: "D3",
        weapons: { type: "melee", name: "Example blade", keyword: { keyword_id: "psychic" } },
      },
    } },
    { caseId: "fidelity/model-advance-reroll", effect: {
      type: "re-roll",
      target: "this-model",
      modifier: { roll: "advance", result_scope: "any-result" },
    } },
    { caseId: "fidelity/condition-subject-charged", effect: {
      type: "conditional",
      condition: { type: "happened", parameters: { subject: "defender", event: "move-ended", filter: { move_types: ["charge"] }, window: "turn" } },
      effect: { type: "no-effect" },
    } },
    { caseId: "fidelity/condition-subject-below-half-strength", effect: {
      type: "conditional",
      condition: { type: "strength", parameters: { subject: "defender", below: "half" } },
      effect: { type: "no-effect" },
    } },
    { caseId: "fidelity/condition-at-or-below-half-strength", effect: {
      type: "conditional",
      condition: { type: "strength", parameters: { subject: "this-unit", below: "half", at_or_below: true } },
      effect: { type: "roll-modifier", target: "this-unit", modifier: { roll: "hit", operation: "add", value: 1 } },
    } },
    { caseId: "fidelity/condition-not-at-or-below-half-strength", effect: {
      type: "conditional",
      condition: { operator: "not", operands: [{ type: "strength", parameters: { subject: "defender", below: "half", at_or_below: true } }] },
      effect: { type: "roll-modifier", target: "this-unit", modifier: { roll: "wound", operation: "add", value: 1 } },
    } },
    { caseId: "fidelity/condition-subject-battle-shocked", effect: {
      type: "conditional",
      condition: { type: "matches", parameters: { subject: "defender", filter: { state: "battle-shocked" } } },
      effect: { type: "no-effect" },
    } },
    { caseId: "fidelity/reroll-count-one-hit", effect: {
      type: "re-roll",
      target: "this-unit",
      modifier: { roll: "hit", result_scope: "any-result", count: 1 },
    } },
    { caseId: "fidelity/reroll-count-one-failed-wound", effect: {
      type: "re-roll",
      target: "this-unit",
      modifier: { roll: "wound", subset: "all-failures", count: 1 },
    } },
    { caseId: "fidelity/reroll-count-two-any", effect: {
      type: "re-roll",
      target: "this-unit",
      modifier: { roll: "any", result_scope: "any-result", count: 2 },
    } },
    { caseId: "fidelity/named-region-reroll-count-two-any", effect: {
      type: "named-region-state",
      target: { owner: "friendly" },
      modifier: {
        region_ref: { region_id: "example-region", owner_faction: "example-faction" },
        producer: {
          region_ref: { region_id: "example-region", owner_faction: "example-faction" },
          mode: "complete",
          parent_ref: null,
          baseline: [{ region: { territory: "your-deployment-zone" }, duration: "permanent" }],
          phase_extensions: ["no-mans-land", "enemy-deployment-zone"].map((territory) => ({
            region: { territory },
            condition: { type: "controls", parameters: { by: "friendly", objective: { territory: territory === "no-mans-land" ? "no-mans-land" : "enemy-territory" }, proportion: { comparison: "gte", fraction: 0.5 } } },
            trigger: { event: "phase-started" },
            duration: "phase",
            evaluation: "snapshot-once",
          })),
          additive_extensions: [],
        },
        consumer: {
          state_ref: { region_id: "example-region", owner_faction: "example-faction" },
          beneficiary_filter: { owner: "friendly", all_of: ["example-faction", "EXAMPLE"] },
          membership: { unit_scope: "whole-unit", relation: "wholly-within" },
          qualified_condition: { type: "matches", parameters: { filter: { all_of: ["EXAMPLE"] } } },
          default_branch: {
            effect: {
              type: "ability-part",
              duration: "resolution",
              effect: {
                type: "re-roll",
                target: "attacker",
                modifier: { roll: "any", result_scope: "any-result", count: 2 },
              },
              optional: true,
            },
          },
          qualified_branch: {
            effect: {
              type: "ability-part",
              duration: "resolution",
              effect: {
                type: "re-roll",
                target: "attacker",
                modifier: { roll: "any", result_scope: "any-result", count: 2 },
              },
              optional: true,
            },
          },
        },
        branch_precedence: "qualified-replaces-default",
      },
    } },
    { caseId: "fidelity/reroll-count-one-of-one", effect: {
      type: "re-roll",
      target: "this-unit",
      modifier: { roll: "hit", subset: "ones", count: 1 },
    } },
    { caseId: "fidelity/stance-selection-capacity-fixed-option", effect: {
      type: "stance-selection-capacity",
      modifier: {
        ability_id: "combat-doctrines-assault-force-adeptus-astartes",
        option: { ability_id: "combat-doctrines-assault-force-adeptus-astartes", option_id: "assault-doctrine" },
        additional_selections: 1,
        allocation: "fixed-option",
      },
    } },
    { caseId: "fidelity/permission-despite-restrictions", effect: {
      type: "permission",
      target: "this-unit",
      modifier: { activity: "declare-charge", allow: true, despite: ["advanced", "fell-back"] },
    } },
    { caseId: "fidelity/resource-action-menu-capacity", effect: {
      type: "resource-action-menu",
      menu_id: "chief-librarian-psychic-abilities",
      pool_id: "psychic-level",
      capacity: {
        amount: 3,
        resource_label: "Psychic Level",
        ability_noun: "Psychic",
        refresh: "battle-round",
      },
      actions: [
        {
          id: "prescience",
          label: "Prescience",
          when: { event: "phase-started" },
          cost: { pool_id: "psychic-level", amount: 2, resource_label: "Psychic Level" },
          effect: {
            type: "stat-modifier",
            target: "this-unit",
            modifier: { stat: "Sv", operation: "improve", value: 1 },
          },
        },
      ],
    } },
    { caseId: "fidelity/roll-with-rider", effect: {
      type: "sequence",
      steps: [
        {
          type: "dice-gated",
          rider: true,
          dice: "D6",
          threshold: 1,
          comparison: "eq",
          on_success: {
            type: "state-change",
            target: "this-unit",
            modifier: { state: "battle-shocked", set: true },
          },
        },
        {
          type: "stat-modifier",
          target: "this-unit",
          modifier: { stat: "Sv", operation: "improve", value: 1 },
        },
      ],
    } },
    { caseId: "fidelity/roll-with-rider-absent-is-a-gate", effect: {
      type: "sequence",
      steps: [
        {
          type: "dice-gated",
          dice: "D6",
          threshold: 1,
          comparison: "eq",
          on_success: {
            type: "state-change",
            target: "this-unit",
            modifier: { state: "battle-shocked", set: true },
          },
        },
        {
          type: "stat-modifier",
          target: "this-unit",
          modifier: { stat: "Sv", operation: "improve", value: 1 },
        },
      ],
    } },
    { caseId: "fidelity/designate-objective-self-clearing", effect: {
      type: "sequence",
      steps: [
        { type: "mortal-wounds", target: "event-subject", modifier: { count: "D3" } },
        {
          type: "designate",
          target: "this-model",
          modifier: { subject: { objective: {} }, tag: "Mortis Snares", clear: true },
        },
      ],
    } },
    { caseId: "fidelity/designate-objective-persistent", effect: {
      type: "designate",
      target: "this-model",
      modifier: { subject: { objective: {} }, tag: "Mortis Snares", clears_on: "permanent" },
    } },
    { caseId: "fidelity/marker-place-consumed", effect: {
      type: "marker",
      target: "this-model",
      modifier: {
        label: "Teleport Homer",
        operation: "place",
        placement: "next-to-this-model",
        consume: "on-use",
      },
    } },
    { caseId: "fidelity/marker-place-battlefield", effect: {
      type: "marker",
      target: "this-model",
      modifier: { label: "Teleport Homer", operation: "place", placement: "anywhere-on-the-battlefield" },
    } },
    { caseId: "fidelity/reference-bearer-transport", effect: {
      type: "select-units",
      selector: { filter: { owner: "friendly", within: { range: { inches: 6 }, of: "bearer-transport" } }, count: { min: 1, max: 1 } },
      effect: {
        type: "stat-modifier",
        target: "selected-unit",
        modifier: { stat: "Ld", operation: "add", value: 1 },
      },
    } },
    { caseId: "fidelity/keyword-match-all-default", effect: {
      type: "for-each-unit",
      selector: { filter: { owner: "friendly", all_of: ["adeptus-astartes", "black-templars"] } },
      effect: {
        type: "stat-modifier",
        target: "selected-unit",
        modifier: { stat: "Ld", operation: "add", value: 1 },
      },
    } },
    { caseId: "fidelity/keyword-match-any", effect: {
      type: "for-each-unit",
      selector: { filter: { owner: "friendly", any_of: ["adeptus-astartes", "black-templars"] } },
      effect: {
        type: "stat-modifier",
        target: "selected-unit",
        modifier: { stat: "Ld", operation: "add", value: 1 },
      },
    } },
    { caseId: "fidelity/move-type-ingress", effect: {
      type: "move",
      target: "this-unit",
      modifier: { move_type: "ingress", distance: 6 },
    } },
    { caseId: "fidelity/act-on-death-gate-plain", effect: {
      type: "act-on-death",
      target: "event-object",
      modifier: {
        act: "fight",
        eligibility: {
          operator: "not",
          operands: [
            {
              type: "happened",
              parameters: { event: "selected", filter: { to: "fight" }, window: "phase" },
            },
          ],
        },
        gate: { dice: "D6", threshold: 4, comparison: "gte", modifiers: [] },
        resolution: "when-unit-fights",
        removal: "after-unit-fights-or-phase-end",
      },
    } },
    { caseId: "fidelity/act-on-death-gate-modified-roll", effect: {
      type: "act-on-death",
      target: "event-object",
      modifier: {
        act: "fight",
        eligibility: {
          operator: "not",
          operands: [
            {
              type: "happened",
              parameters: { event: "selected", filter: { to: "fight" }, window: "phase" },
            },
          ],
        },
        gate: {
          dice: "D6",
          threshold: 4,
          comparison: "gte",
          modifiers: [
            {
              condition: { type: "rule-active", parameters: { rule: { ability_id: "combat-doctrines-assault-force-adeptus-astartes", option_id: "assault-doctrine" } } },
              value: 1,
            },
          ],
        },
        resolution: "when-unit-fights",
        removal: "after-unit-fights-or-phase-end",
      },
    } },
    { caseId: "fidelity/selected-to-move-condition", effect: {
      type: "conditional",
      condition: {
        operator: "not",
        operands: [
          {
            type: "happened",
            parameters: { event: "selected", filter: { to: "move" }, window: "phase" },
          },
        ],
      },
      effect: {
        type: "ability-grant",
        target: "this-unit",
        modifier: { ability: "fights-first" },
      },
    } },
    { caseId: "fidelity/weapon-grant-curated-label", effect: {
      type: "weapon-grant",
      target: "this-model",
      modifier: { weapon_id: "imperiums-sword", count: 1 },
    } },
    { caseId: "fidelity/weapon-grant-slug-fallback", effect: {
      type: "weapon-grant",
      target: "this-unit",
      modifier: { weapon_id: "some-new-blade" },
    } },
    { caseId: "fidelity/for-each-unit-engaged-with-bearer-unit", effect: {
      type: "for-each-unit",
      selector: { filter: { owner: "enemy", engaged_with: "this-unit" } },
      effect: { type: "mortal-wounds", target: "selected-unit", modifier: { count: 1 } },
    } },
    // An aura reaching only units wholly within it, in a state, with one of several keywords.
    { caseId: "fidelity/aura-wholly-states-any-keywords", effect: {
      type: "aura",
      target: "friendly-within-aura",
      modifier: {
        range: { inches: 6 },
        wholly: true,
        eligible: { state: "battle-shocked", all_of: ["NECRONS"], any_of: ["MOUNTED", "VEHICLE"] },
        effect: { type: "roll-modifier", target: "this-unit", modifier: { roll: "hit", operation: "add", value: 1 } },
      },
    } },
    // A Stratagem that can still target a unit just destroyed ("even though it was just destroyed").
    { caseId: "fidelity/permission-despite-destroyed", effect: {
      type: "permission",
      target: "this-unit",
      modifier: { activity: "use-stratagem", allow: true, despite: ["destroyed"] },
    } },
    // One roll the player picks gets the result ("change the result of one Hit roll to a 6").
    { caseId: "fidelity/roll-result-count-one", effect: {
      type: "roll-result",
      target: "this-unit",
      modifier: { roll: "hit", count: 1, result: 6, unmodified: true },
    } },
    // A move that must end where a condition holds ("… either wholly within your deployment zone
    // or within range of an objective marker"): the move's ends_when.
    { caseId: "fidelity/move-ends-when-either", effect: {
      type: "move",
      target: "this-unit",
      modifier: {
        move_type: "fall-back",
        distance: 6,
        ends_when: {
          operator: "or",
          operands: [
            { type: "in-region", parameters: { subject: "this-unit", region: { territory: "your-deployment-zone" }, wholly: true } },
            { type: "matches", parameters: { filter: { within: { of: { objective: {} }, range: "objective-control" } } } },
          ],
        },
      },
    } },
    // DSL extension round (SPEC 149): a move starting, Reserves states, negated filter states,
    // an all-of exclusion, a mortal-wound cap, the Transport disembarked from, Deadly Demise rolls,
    // as-if phases, a copied unit's fields, and describer readings for fields earlier rounds hid.
    { caseId: "fidelity/trigger-move-started", trigger: { event: "move-started", filter: { move_types: ["normal"] } }, effect: { type: "feel-no-pain", target: "this-unit", modifier: { threshold: 6 } } },
    { caseId: "fidelity/trigger-move-started-enemy-consolidation", trigger: { event: "move-started", subject: { owner: "enemy" }, filter: { move_types: ["consolidation"] } }, effect: { type: "feel-no-pain", target: "this-unit", modifier: { threshold: 6 } } },
    { caseId: "fidelity/permission-as-if-charge-phase", effect: { type: "permission", target: "this-unit", modifier: { activity: "declare-charge", allow: true, as_if: "charge-phase" } } },
    { caseId: "fidelity/permission-as-if-command-phase", effect: { type: "permission", target: "this-unit", modifier: { activity: "shoot", allow: true, as_if: "command-phase" } } },
    { caseId: "fidelity/permission-as-if-movement-phase", effect: { type: "permission", target: "this-unit", modifier: { activity: "shoot", allow: true, as_if: "movement-phase" } } },
    { caseId: "fidelity/set-up-cult-ambush-marker-range", effect: { type: "set-up", target: "this-unit", modifier: { to: "battlefield", via: "cult-ambush", marker_range: { range: { inches: 6 }, wholly: true } } } },
    { caseId: "fidelity/marker-relocate-not-moved", effect: { type: "marker", target: "this-unit", modifier: { label: "cult-ambush-marker", operation: "relocate", distance: { inches: 6 }, not_moved_this_turn: true } } },
    { caseId: "fidelity/move-as-if-movement-phase", effect: { type: "move", target: "this-unit", modifier: { move_type: "normal", distance: 6, as_if: "movement-phase" } } },
    { caseId: "fidelity/add-unit-copy-cult-ambush", effect: { type: "add-unit", target: "this-unit", modifier: { copy_of: "event-object", count: 1, excluded_keywords: ["CHARACTER"], at_starting_strength: true, reset_one_shot: true, placement: "cult-ambush" } } },
    { caseId: "fidelity/condition-in-cult-ambush", effect: { type: "conditional", condition: { type: "matches", parameters: { filter: { state: "in-cult-ambush" } } }, effect: { type: "feel-no-pain", target: "this-unit", modifier: { threshold: 6 } } } },
    { caseId: "fidelity/filter-not-states-not-all-of", effect: { type: "mortal-wounds", target: { owner: "enemy", not_states: ["engaged", "battle-shocked"], not_all_of: ["MONSTER", "CHARACTER"] }, modifier: { count: 1 } } },
    // Unit-filter alternatives (any_of_filters): keyword-only alternatives read "A or B C units";
    // any other alternatives are named one by one; the outer level reaches every alternative.
    { caseId: "fidelity/filter-any-of-filters-keywords", effect: { type: "keyword-grant", target: { owner: "friendly", any_of_filters: [{ all_of: ["ALPHA"] }, { all_of: ["BETA", "GAMMA"] }] }, modifier: { keywords: ["DELTA"] } } },
    { caseId: "fidelity/filter-any-of-filters-state", effect: { type: "mortal-wounds", target: { owner: "enemy", any_of_filters: [{ all_of: ["ALPHA"] }, { state: "battle-shocked" }, { all_of: ["BETA"], not_states: ["engaged"] }] }, modifier: { count: 1 } } },
    { caseId: "fidelity/filter-any-of-filters-shared-keywords", effect: { type: "keyword-grant", target: { owner: "friendly", all_of: ["ALPHA"], any_of_filters: [{ all_of: ["BETA"], none_of: ["DELTA"] }, { all_of: ["GAMMA", "EPSILON"] }] }, modifier: { keywords: ["ZETA"] } } },
    { caseId: "fidelity/filter-any-of-filters-models", effect: { type: "re-roll", target: { owner: "friendly", level: "model", any_of_filters: [{ all_of: ["ALPHA"] }, { all_of: ["BETA", "GAMMA"] }] }, modifier: { roll: "hit", result_scope: "any-result" } } },
    { caseId: "fidelity/within-any-of-filters", effect: { type: "conditional", condition: { type: "matches", parameters: { filter: { within: { of: { owner: "friendly", level: "model", any_of_filters: [{ all_of: ["ALPHA"] }, { all_of: ["BETA"], state: "battle-shocked" }] }, range: { inches: 3 } } } } }, effect: { type: "feel-no-pain", target: "this-unit", modifier: { threshold: 6 } } } },
    { caseId: "fidelity/trigger-subject-any-of-filters", trigger: { event: "destroyed", subject: { owner: "friendly", level: "model", any_of_filters: [{ all_of: ["ALPHA"] }, { all_of: ["BETA", "GAMMA"] }] } }, effect: { type: "feel-no-pain", target: "this-unit", modifier: { threshold: 6 } } },
    { caseId: "fidelity/trigger-subject-not-states", trigger: { event: "move-ended", subject: { owner: "enemy", not_states: ["engaged"] } }, effect: { type: "feel-no-pain", target: "this-unit", modifier: { threshold: 6 } } },
    { caseId: "fidelity/mortal-wounds-max", effect: { type: "mortal-wounds", target: "event-subject", modifier: { count: "2D6", max: 6 } } },
    { caseId: "fidelity/mortal-wounds-roll-max", effect: { type: "mortal-wounds", target: "this-unit", modifier: { count: 1, roll: { dice: "3D6", threshold: 4 }, max: 3 } } },
    { caseId: "fidelity/trigger-disembarked-from-this-transport", trigger: { event: "disembarked", filter: { transport: "this-unit" } }, effect: { type: "feel-no-pain", target: "this-unit", modifier: { threshold: 6 } } },
    { caseId: "fidelity/happened-disembarked-from-this-transport", effect: { type: "conditional", condition: { type: "happened", parameters: { event: "disembarked", filter: { transport: "this-unit" }, window: "turn" } }, effect: { type: "feel-no-pain", target: "this-unit", modifier: { threshold: 6 } } } },
    { caseId: "fidelity/trigger-before-deadly-demise", trigger: { event: "before-roll", filter: { roll: "deadly-demise" } }, effect: { type: "feel-no-pain", target: "this-unit", modifier: { threshold: 6 } } },
    { caseId: "fidelity/happened-set-up-deep-strike", effect: { type: "conditional", condition: { type: "happened", parameters: { event: "set-up", filter: { from: "deep-strike" }, window: "turn" } }, effect: { type: "feel-no-pain", target: "this-unit", modifier: { threshold: 6 } } } },
    { caseId: "fidelity/dice-table-two-dice-distinct", effect: { type: "dice-table", dice: "D6", count: 2, distinct: true, outcomes: [{ results: [1, 2, 3], effect: { type: "feel-no-pain", target: "this-unit", modifier: { threshold: 6 } } }, { results: [4, 5, 6], effect: { type: "feel-no-pain", target: "this-unit", modifier: { threshold: 5 } } }] } },
    { caseId: "fidelity/army-rule-allied-faction", effect: { type: "army-rule", target: "this-unit", modifier: { rule: "composition", max: 500, measure: "points", faction: "chaos-daemons" } } },
    { caseId: "fidelity/condition-attached-to-keywords", effect: { type: "conditional", condition: { type: "attachment", parameters: { role: "attached", with: { all_of: ["DOMINION SQUAD"] } } }, effect: { type: "feel-no-pain", target: "this-unit", modifier: { threshold: 6 } } } },
    // Orders: a change to how a unit issues Orders, Orders shared between two units, and the Order an
    // issuer just issued, issued again to another unit.
    { caseId: "fidelity/orders-modifier-named-any-unlimited", effect: { type: "orders-modifier", target: "this-model", modifier: { only_options: [{ ability_id: "voice-of-command-astra-militarum", option_id: "move-move-move" }], recipients: { all_of: ["INFANTRY", "REGIMENT"] }, count: "any", range: "unlimited" } } },
    { caseId: "fidelity/orders-modifier-two-orders-count-any", effect: { type: "orders-modifier", target: "this-unit", modifier: { only_options: [{ ability_id: "voice-of-command-astra-militarum", option_id: "take-aim" }, { ability_id: "voice-of-command-astra-militarum", option_id: "fix-bayonets" }], count: "any" } } },
    { caseId: "fidelity/orders-modifier-range-proxy", effect: { type: "orders-modifier", target: { owner: "friendly", all_of: ["OFFICER"] }, modifier: { recipients: { all_of: ["ASTRA MILITARUM", "REGIMENT"] }, range_proxy: { marker: "vox-relay-beacon", inches: 6 } } } },
    { caseId: "fidelity/orders-modifier-adds-recipients-off-battlefield", effect: { type: "orders-modifier", target: "this-unit", modifier: { recipients: { all_of: ["ASTRA MILITARUM", "TRANSPORT"], none_of: ["TITANIC"] }, adds_recipients: true, off_battlefield: true, range: "unlimited" } } },
    { caseId: "fidelity/order-share-mutual", effect: { type: "order-share", target: { stratagem_target: "first" }, modifier: { with: { stratagem_target: "second" }, mutual: true } } },
    { caseId: "fidelity/order-share-one-way", effect: { type: "order-share", target: "this-unit", modifier: { with: "event-object" } } },
    { caseId: "fidelity/trigger-used-order-to-filter-same-order", trigger: { event: "used", subject: "this-model", filter: { kind: "order" }, object: { owner: "friendly", all_of: ["SQUADRON"] } }, effect: { type: "issue-orders", count: 1, eligible: { all_of: ["SQUADRON"] }, same_order: true, exclude: "event-object" } },
    { caseId: "fidelity/trigger-used-order-to-filter-same-order-two", trigger: { event: "used", subject: "this-model", filter: { kind: "order" }, object: { owner: "friendly", all_of: ["SQUADRON"] } }, effect: { type: "issue-orders", count: 2, eligible: { all_of: ["SQUADRON"] }, same_order: true, exclude: "event-object", as_if_phase: "command" } },
    { caseId: "fidelity/issue-orders-same-order-and-as-if-phase-inline", effect: { type: "choice", options: [
      { type: "issue-orders", count: 1, eligible: { all_of: ["SQUADRON"] }, same_order: true, exclude: "event-object", counts_toward_limit: false },
      { type: "issue-orders", count: 1, menu_from: "orders-menu-example", as_if_phase: "command" }] } },
    { caseId: "fidelity/issue-orders-menu-from-as-if-phase", effect: { type: "issue-orders", count: 1, issuer: { all_of: ["OFFICER"] }, menu_from: "orders-menu-example", as_if_phase: "command" } },
    // One Order of a menu reaches only units with its own keywords.
    { caseId: "fidelity/issue-orders-option-eligible-as-if-phase", effect: { type: "issue-orders", count: 1, range: { inches: 6 }, eligible: { all_of: ["INFANTRY"] }, as_if_phase: "command", options: [
      { name: "Take Aim!", effect: { type: "no-effect" } },
      { name: "On My Signal!", eligible: { all_of: ["ARMOURED", "SKIRMISHER"], none_of: ["TITANIC"] }, effect: { type: "no-effect" } }] } },
    // A record that defines one Order: that Order on the army's menu, only to units with its keywords.
    { caseId: "fidelity/ability-modifier-added-order-eligible", effect: { type: "ability-modifier", target: { owner: "friendly" }, modifier: { ability: "voice-of-command-astra-militarum", aspect: "options", operation: "add",
      add_option: { id: "fabricated-order", name: "Fabricated Order", eligible: { all_of: ["ALPHA", "BETA"], none_of: ["TITANIC"] }, effect: { type: "feel-no-pain", target: "this-unit", modifier: { threshold: 6 } } } } } },
    // A Stratagem that can target its unit while that unit is embarked within a Transport.
    { caseId: "fidelity/permission-despite-embarked", effect: { type: "permission", target: "this-unit", modifier: { activity: "use-stratagem", allow: true, despite: ["embarked"] } } },
    { caseId: "fidelity/permission-despite-embarked-plural", effect: { type: "permission", target: { owner: "friendly", all_of: ["ALPHA"] }, modifier: { activity: "use-stratagem", allow: true, despite: ["embarked", "battle-shocked"] } } },
    // Combat Patrol: a rule gated on the game mode, a reserves arrival schedule, and an amount with a
    // Combat Patrol row.
    { caseId: "fidelity/condition-game-mode-combat-patrol", effect: { type: "conditional", condition: { type: "game-mode", parameters: { modes: ["combat-patrol"] } }, effect: { type: "feel-no-pain", target: "this-unit", modifier: { threshold: 6 } } } },
    { caseId: "fidelity/condition-game-mode-negated-two", effect: { type: "conditional", condition: { operator: "not", operands: [{ type: "game-mode", parameters: { modes: ["matched-play", "combat-patrol"] } }] }, effect: { type: "feel-no-pain", target: "this-unit", modifier: { threshold: 6 } } } },
    { caseId: "fidelity/reserves-schedule-wholly-within-deployment-zone", effect: { type: "reserves-schedule", target: { owner: "friendly" }, modifier: { entries: [{ unit_id: "alpha-squad", battle_round: 2 }, { unit_id: "beta-walker", battle_round: 3 }], set_up: "wholly-within-deployment-zone" } } },
    { caseId: "fidelity/reserves-schedule-one-unit", effect: { type: "reserves-schedule", target: { owner: "friendly" }, modifier: { entries: [{ unit_id: "alpha-squad", battle_round: 2 }] } } },
    { caseId: "fidelity/resource-gain-combat-patrol-table", effect: { type: "resource-gain", target: "this-model", modifier: { pool: "resurgence-points", amount: { "combat-patrol": 2, incursion: 6, "strike-force": 10, onslaught: 14 } } } },
    { caseId: "fidelity/trigger-used-by-opponent", trigger: { event: "used", subject: { owner: "enemy" }, filter: { kind: "stratagem" } }, effect: { type: "feel-no-pain", target: "this-unit", modifier: { threshold: 6 } } },
    { caseId: "fidelity/trigger-after-roll-failed-test", trigger: { event: "after-roll", filter: { roll: "battle-shock", result: "failure" } }, effect: { type: "feel-no-pain", target: "this-unit", modifier: { threshold: 6 } } },
    { caseId: "fidelity/trigger-after-roll-save-failed-for-model", trigger: { event: "after-roll", subject: "this-model", filter: { roll: "save", result: "failure" } }, effect: { type: "feel-no-pain", target: "this-unit", modifier: { threshold: 6 } } },
    { caseId: "fidelity/trigger-after-roll-successful-charge", trigger: { event: "after-roll", filter: { roll: "charge", result: "success" } }, effect: { type: "feel-no-pain", target: "this-unit", modifier: { threshold: 6 } } },
    { caseId: "fidelity/trigger-destroyed-by-this-unit", trigger: { event: "destroyed", subject: "this-unit", object: { owner: "enemy" } }, effect: { type: "feel-no-pain", target: "this-unit", modifier: { threshold: 6 } } },
    // A named rule used: which one (filter.id) and who used it; a use in progress now (window event).
    { caseId: "fidelity/trigger-used-named-ability-by-model", trigger: { event: "used", subject: "this-model", filter: { kind: "ability", id: "crude-surgery-orks" } }, effect: { type: "feel-no-pain", target: "this-unit", modifier: { threshold: 6 } } },
    { caseId: "fidelity/trigger-used-named-ability-holder", trigger: { event: "used", filter: { kind: "ability", id: "reanimation-protocols-necrons" } }, effect: { type: "feel-no-pain", target: "this-unit", modifier: { threshold: 6 } } },
    { caseId: "fidelity/trigger-used-named-manoeuvre", trigger: { event: "used", subject: { owner: "friendly" }, filter: { kind: "manoeuvre", id: "swift-as-the-wind" } }, effect: { type: "feel-no-pain", target: "this-unit", modifier: { threshold: 6 } } },
    { caseId: "fidelity/trigger-used-named-stratagem-by-opponent", trigger: { event: "used", subject: { owner: "enemy" }, filter: { kind: "stratagem", id: "fire-overwatch" } }, effect: { type: "feel-no-pain", target: "this-unit", modifier: { threshold: 6 } } },
    { caseId: "fidelity/trigger-used-named-ability-aura-proximity", trigger: { event: "used", subject: { owner: "friendly", all_of: ["NECRONS"] }, filter: { kind: "ability", id: "reanimation-protocols-necrons" }, proximity: { of: "this-model", range: { inches: 3 } } }, effect: { type: "heal", target: "event-subject", modifier: { amount: "D3" } } },
    { caseId: "fidelity/happened-used-manoeuvre-now", effect: { type: "conditional", condition: { type: "happened", parameters: { event: "used", filter: { kind: "manoeuvre" }, window: "event" } }, effect: { type: "feel-no-pain", target: "this-unit", modifier: { threshold: 6 } } } },
    { caseId: "fidelity/happened-used-named-ability-now-negated", effect: { type: "conditional", condition: { operator: "not", operands: [{ type: "happened", parameters: { event: "used", subject: "event-subject", filter: { kind: "ability", id: "reanimation-protocols-necrons" }, window: "event" } }] }, effect: { type: "feel-no-pain", target: "this-unit", modifier: { threshold: 6 } } } },
    { caseId: "fidelity/happened-used-named-ability-turn", effect: { type: "conditional", condition: { type: "happened", parameters: { event: "used", filter: { kind: "ability", id: "flickerjump-aeldari" }, window: "turn" } }, effect: { type: "feel-no-pain", target: "this-unit", modifier: { threshold: 6 } } } },
    // What a model set back up, a returned model or a split unit comes back with.
    { caseId: "fidelity/set-up-wounds-remaining-full", effect: { type: "set-up", target: "this-model", modifier: { to: "battlefield", placement: "closest-to-destruction", wounds_remaining: "full" } } },
    { caseId: "fidelity/set-up-wounds-remaining-number", effect: { type: "set-up", target: "this-model", modifier: { to: "battlefield", via: "deep-strike", wounds_remaining: 3 } } },
    { caseId: "fidelity/set-up-wounds-remaining-dice", effect: { type: "set-up", target: "this-model", modifier: { to: "battlefield", placement: "closest-to-destruction", wounds_remaining: "D3" } } },
    { caseId: "fidelity/set-up-half-starting-detach", effect: { type: "set-up", target: "this-model", modifier: { to: "battlefield", placement: ["closest-to-destruction", "unengaged"], wounds_remaining: "half-starting", detach: true, starting_strength: 1 } } },
    { caseId: "fidelity/set-up-starting-strength", effect: { type: "set-up", target: "this-model", modifier: { to: "battlefield", placement: "closest-to-destruction", starting_strength: 1 } } },
    { caseId: "fidelity/return-models-half-starting", effect: { type: "return-models", target: "this-unit", modifier: { count: 1, wounds_remaining: "half-starting" } } },
    { caseId: "fidelity/split-unit-starting-strength", effect: { type: "split-unit", target: "this-unit", modifier: { by: "model", starting_strength: 1 } } },
    // "Those attacks": a hidden suppression naming the attacks a shooting trigger bound, against
    // the same suppression unbound.
    { caseId: "fidelity/rule-state-hidden-bound-attacks-resolved", trigger: { event: "attacks-resolved", subject: { owner: "friendly", all_of: ["ALPHA"] }, filter: { kind: "shoot" }, binds_event_variable: "those-attacks" }, effect: { type: "rule-state", target: "this-unit", modifier: { direction: "suppressed", rule_kind: "core-rule", rule: "attacking-ends-hidden", attacks: { event_var: "those-attacks" } } } },
    { caseId: "fidelity/rule-state-hidden-bound-selected-to-shoot", trigger: { event: "selected", subject: { owner: "friendly", all_of: ["BETA"] }, filter: { to: "shoot" }, binds_event_variable: "those-attacks" }, effect: { type: "rule-state", target: "event-subject", modifier: { direction: "suppressed", rule_kind: "core-rule", rule: "attacking-ends-hidden", attacks: { event_var: "those-attacks" } } } },
    { caseId: "fidelity/rule-state-hidden-unbound", trigger: { event: "selected", subject: { owner: "friendly", all_of: ["BETA"] }, filter: { to: "shoot" } }, effect: { type: "rule-state", target: "event-subject", modifier: { direction: "suppressed", rule_kind: "core-rule", rule: "attacking-ends-hidden" } } },
    // List-building rules (wave 8): permissions and bans, datasheet groups, groups as subjects,
    // Enhancement sourcing, limit exemptions, Leader attachment eligibility, army contents.
    { caseId: "fidelity/army-rule-composition-permission", effect: { type: "army-rule", target: "this-unit", modifier: { rule: "composition", with: { owner: "friendly", all_of: ["ALPHA"] } } } },
    { caseId: "fidelity/army-rule-composition-forbidden", effect: { type: "army-rule", target: "this-unit", modifier: { rule: "composition", max: 0, with: { owner: "friendly", all_of: ["ALPHA"], none_of: ["BETA"] } } } },
    { caseId: "fidelity/army-rule-composition-datasheets", effect: { type: "army-rule", target: "this-unit", modifier: { rule: "composition", max: 0, datasheets: ["alpha-squad", "beta-squad"] } } },
    { caseId: "fidelity/army-rule-composition-datasheets-with", effect: { type: "army-rule", target: "this-unit", modifier: { rule: "composition", max: 2, with: { owner: "friendly", all_of: ["ALPHA"] }, datasheets: ["alpha-squad"] } } },
    { caseId: "fidelity/army-rule-unique-with", effect: { type: "army-rule", target: "this-unit", modifier: { rule: "unique", with: { owner: "friendly", all_of: ["ALPHA"], level: "model" } } } },
    { caseId: "fidelity/army-rule-warlord-forbidden-group", effect: { type: "army-rule", target: { owner: "friendly", any_of: ["ALPHA", "BETA"], level: "model" }, modifier: { rule: "warlord-forbidden" } } },
    // "you can select a friendly X CHARACTER model to be your Warlord", past a rule that forbids it.
    { caseId: "fidelity/army-rule-warlord-allowed-group", effect: { type: "army-rule", target: { owner: "friendly", all_of: ["ALPHA", "CHARACTER"], level: "model" }, modifier: { rule: "warlord-allowed" } } },
    { caseId: "fidelity/army-rule-enhancement-source", effect: { type: "army-rule", target: { owner: "friendly", all_of: ["ALPHA"] }, modifier: { rule: "enhancement-source" } } },
    { caseId: "fidelity/army-rule-limit-exemption-enhancements", effect: { type: "army-rule", target: "this-unit", modifier: { rule: "limit-exemption", exempt_from: ["enhancement-limit"] } } },
    { caseId: "fidelity/army-rule-limit-exemption-unit-enhancements", effect: { type: "army-rule", target: { owner: "friendly", all_of: ["ALPHA"] }, modifier: { rule: "limit-exemption", exempt_from: ["enhancement-limit"] } } },
    { caseId: "fidelity/army-rule-limit-exemption-reserves", effect: { type: "army-rule", target: { owner: "friendly", all_of: ["ALPHA"] }, modifier: { rule: "limit-exemption", exempt_from: ["strategic-reserves-points"] } } },
    { caseId: "fidelity/army-rule-attachment-transfer", effect: { type: "army-rule", target: "this-unit", modifier: { rule: "attachment", with: { owner: "friendly", all_of: ["CHARACTER"], none_of: ["EPIC HERO"], has_ability: ["leader"] }, attach_as: { owner: "friendly", all_of: ["ALPHA"] } } } },
    { caseId: "fidelity/army-rule-attachment-transfer-models", effect: { type: "army-rule", target: "this-unit", modifier: { rule: "attachment", with: { owner: "friendly", all_of: ["ADEPTUS"], level: "model", has_ability: ["leader"] }, attach_as: { owner: "friendly", all_of: ["ALPHA"] } } } },
    { caseId: "fidelity/army-rule-attachment-can-lead", effect: { type: "army-rule", target: "this-model", modifier: { rule: "attachment", can_lead: { owner: "friendly", any_of: ["ALPHA", "BETA"] } } } },
    { caseId: "fidelity/condition-army-includes", effect: { type: "conditional", condition: { type: "army-includes", parameters: { filter: { owner: "friendly", all_of: ["ALPHA"], none_of: ["BETA"] } } }, effect: { type: "army-rule", target: "this-unit", modifier: { rule: "composition", max: 0, with: { owner: "friendly", all_of: ["GAMMA"] } } } } },
    { caseId: "fidelity/condition-army-includes-min", effect: { type: "conditional", condition: { type: "army-includes", parameters: { filter: { owner: "friendly", all_of: ["ALPHA"] }, min: 2 } }, effect: { type: "army-rule", target: "this-unit", modifier: { rule: "composition", max: 0, with: { owner: "friendly", all_of: ["GAMMA"] } } } } },
    { caseId: "fidelity/condition-army-includes-every", effect: { type: "conditional", condition: { type: "army-includes", parameters: { filter: { owner: "friendly", any_of: ["ALPHA", "BETA"], level: "model" }, every: true } }, effect: { type: "army-rule", target: "this-unit", modifier: { rule: "composition", max: 1, with: { owner: "friendly", all_of: ["GAMMA"] } } } } },
    { caseId: "fidelity/condition-army-includes-every-all", effect: { type: "conditional", condition: { type: "army-includes", parameters: { filter: { owner: "friendly", all_of: ["ALPHA", "BETA"], level: "model" }, every: true } }, effect: { type: "army-rule", target: "this-unit", modifier: { rule: "composition", max: 1, with: { owner: "friendly", all_of: ["GAMMA"] } } } } },
    { caseId: "fidelity/condition-army-includes-negated", effect: { type: "conditional", condition: { operator: "not", operands: [{ type: "army-includes", parameters: { filter: { owner: "friendly", all_of: ["ALPHA"] } } }] }, effect: { type: "army-rule", target: "this-unit", modifier: { rule: "composition", max: 0, with: { owner: "friendly", all_of: ["GAMMA"] } } } } },
    { caseId: "fidelity/condition-army-includes-every-negated", effect: { type: "conditional", condition: { operator: "not", operands: [{ type: "army-includes", parameters: { filter: { owner: "friendly", all_of: ["ALPHA"], level: "model" }, every: true } }] }, effect: { type: "army-rule", target: "this-unit", modifier: { rule: "composition", max: 0, with: { owner: "friendly", all_of: ["GAMMA"] } } } } },
    { caseId: "fidelity/condition-army-faction-negated", effect: { type: "conditional", condition: { operator: "not", operands: [{ type: "army-faction", parameters: { faction: "alpha-legion" } }] }, effect: { type: "army-rule", target: "this-unit", modifier: { rule: "composition", max: 1, with: { owner: "friendly", all_of: ["GAMMA"] }, per: { owner: "friendly", all_of: ["ALPHA"] }, exempt_from: ["retinue-limit"] } } } },
    // Destruction qualified by its weapon or attack type (wave 10): the trigger and the happened
    // condition carry the destroying attacks' shared weapons scope or attack_type.
    { caseId: "fidelity/trigger-destroyed-weapon-name", trigger: { event: "model-destroyed", subject: "this-model", object: { owner: "enemy", level: "model" }, filter: { weapons: { name: "quake cannon" } } }, effect: { type: "resource-gain", target: "this-model", modifier: { pool: "blood-tithe-pool", amount: 1 } } },
    { caseId: "fidelity/trigger-destroyed-weapon-keyword", trigger: { event: "destroyed", subject: "this-unit", object: { owner: "enemy" }, filter: { weapons: { keyword: { keyword_id: "psychic" } } } }, effect: { type: "resource-gain", target: "this-model", modifier: { pool: "blood-tithe-pool", amount: 1 } } },
    { caseId: "fidelity/condition-destroyed-melee-event", effect: { type: "conditional", condition: { type: "happened", parameters: { event: "destroyed", object: { owner: "enemy" }, filter: { by: "this-unit", attack_type: "melee" }, window: "event" } }, effect: { type: "resource-gain", target: "this-model", modifier: { pool: "blood-tithe-pool", amount: 1 } } } },
    { caseId: "fidelity/condition-destroyed-melee-phase", effect: { type: "conditional", condition: { type: "happened", parameters: { event: "destroyed", object: { owner: "enemy" }, filter: { by: "this-unit", attack_type: "melee" }, window: "phase" } }, effect: { type: "resource-gain", target: "this-model", modifier: { pool: "blood-tithe-pool", amount: 1 } } } },
    // An attack condition gating a defensive effect is the incoming attack ("against ranged attacks");
    // gating anything else it stays the unit's own attacks ("while making ranged attacks").
    { caseId: "fidelity/condition-attack-is-defensive-invuln", effect: { type: "conditional", condition: { type: "attack-is", parameters: { attack_type: "ranged" } }, effect: { type: "invulnerable-save", target: { owner: "friendly", all_of: ["ALPHA"] }, modifier: { invuln_sv: 4 } } } },
    { caseId: "fidelity/condition-attack-is-defensive-fnp-weapons", effect: { type: "conditional", condition: { type: "attack-is", parameters: { attack_type: "ranged", weapons: { keyword: { keyword_id: "blast" } } } }, effect: { type: "feel-no-pain", target: "this-unit", modifier: { threshold: 5 } } } },
    { caseId: "fidelity/condition-attack-is-defensive-save-and", effect: { type: "conditional", condition: { operator: "and", operands: [{ type: "matches", parameters: { filter: { within: { of: { objective: {} }, range: "objective-control" } } } }, { type: "attack-is", parameters: { attack_type: "ranged" } }] }, effect: { type: "stat-modifier", target: "this-unit", modifier: { stat: "Sv", operation: "improve", value: 1 } } } },
    { caseId: "fidelity/condition-attack-is-defensive-or-block", effect: { type: "sequence", steps: [{ type: "invulnerable-save", target: "this-unit", modifier: { invuln_sv: 6 } }, { type: "conditional", condition: { operator: "or", operands: [{ type: "attack-is", parameters: { attack_type: "psychic" } }, { type: "matches", parameters: { subject: "attacker", filter: { all_of: ["DAEMON"] } } }] }, effect: { type: "invulnerable-save", target: "this-unit", modifier: { invuln_sv: 4 } } }] } },
    // A modifier that hinders the attacker is resolved from the attacked unit's side too; one that helps it is not.
    { caseId: "fidelity/condition-attack-is-attacker-damage", effect: { type: "conditional", condition: { type: "attack-is", parameters: { attack_type: "ranged" } }, effect: { type: "stat-modifier", target: "attacker", modifier: { stat: "D", operation: "subtract", value: 1 } } } },
    { caseId: "fidelity/condition-attack-is-attacker-hit-trigger", trigger: { event: "targets-selected", filter: { kind: "attack" }, subject: { owner: "enemy" }, object: { owner: "friendly", all_of: ["ALPHA"] } }, effect: { type: "conditional", condition: { type: "attack-is", parameters: { attack_type: "ranged" } }, effect: { type: "roll-modifier", target: "attacker", modifier: { roll: "hit", operation: "subtract", value: 1 } } } },
    { caseId: "fidelity/condition-attack-is-attacker-negated", effect: { type: "conditional", condition: { operator: "not", operands: [{ type: "attack-is", parameters: { attack_type: "psychic" } }] }, effect: { type: "stat-modifier", target: "attacker", modifier: { stat: "AP", operation: "worsen", value: 1 } } } },
    { caseId: "fidelity/condition-attack-is-attacker-reroll", effect: { type: "conditional", condition: { type: "attack-is", parameters: { attack_type: "ranged" } }, effect: { type: "re-roll", target: "attacker", modifier: { roll: "hit", subset: "ones" } } } },
    { caseId: "fidelity/condition-attack-is-attacker-bs-subtract", effect: { type: "conditional", condition: { type: "attack-is", parameters: { attack_type: "melee" } }, effect: { type: "stat-modifier", target: "attacker", modifier: { stat: "WS", operation: "subtract", value: 1 } } } },
    { caseId: "fidelity/condition-attack-is-offensive", effect: { type: "conditional", condition: { type: "attack-is", parameters: { attack_type: "ranged" } }, effect: { type: "stat-modifier", target: "this-unit", modifier: { stat: "AP", operation: "improve", value: 1 } } } },
    // An objective selection's reach: your unit's own control, a bearer's control range, an explicit distance.
    { caseId: "fidelity/select-objective-unit-controls", effect: { type: "select-objective", selector: { filter: { controlled_by: "friendly", within: { range: "objective-control", of: "this-unit" } }, bind_as: "objective", count: { min: 1, max: 1 } }, effect: { type: "objective-sticky", target: "this-unit" } } },
    { caseId: "fidelity/select-objective-model-range", effect: { type: "select-objective", selector: { filter: { controlled_by: "friendly", within: { range: "objective-control", of: "this-model" } }, bind_as: "objective", count: { min: 1, max: 1 } }, effect: { type: "objective-sticky", target: "this-unit" } } },
    { caseId: "fidelity/select-objective-within-inches", effect: { type: "select-objective", selector: { filter: { within: { range: { inches: 18 }, of: "this-model" } }, bind_as: "objective", count: { min: 1, max: 1 } }, effect: { type: "objective-sticky", target: "this-unit" } } },
    // An Advance with no roll that adds 8" instead of the core 6".
    { caseId: "fidelity/move-modifier-advance-fixed-8", effect: { type: "move-modifier", target: "this-unit", modifier: { advance: "fixed-8" } } },
    // Modifiers to every roll but the listed ones are ignored ("excluding modifiers to saving throws").
    { caseId: "fidelity/ignore-modifiers-rolls-except-save", effect: { type: "ignore-modifiers", target: "this-unit", modifier: { what: "rolls", rolls: ["all"], except_rolls: ["save"] } } },
    // Registered designations print their own term ("is in defence stance", "is rotted").
    ...["defence-stance", "rotted"].map((tag) => ({ caseId: `fidelity/designate-${tag}`, effect: { type: "designate", target: "this-unit", modifier: { tag } } })),
    // A used Stratagem's object filter names the unit it targets; a role reads "the unit".
    ...[
      ["any", { kind: "stratagem" }, undefined],
      ["named", { kind: "stratagem", id: "example-gambit" }, undefined],
      ["opponent", { kind: "stratagem" }, { owner: "enemy" }],
      ["opponent-named", { kind: "stratagem", id: "example-gambit" }, { owner: "enemy" }],
    ].map(([name, filter, subject]) => ({
      caseId: `fidelity/used-stratagem-object-filter-${name as string}`,
      trigger: { event: "used", filter, ...(subject ? { subject } : {}), object: { owner: "friendly", all_of: ["EXAMPLE HOST"], within: { of: "this-model", range: { inches: 12 } } }, optional: true },
      effect: { type: "cp-gain", target: "this-model", modifier: { amount: 1 } },
    })),
    // An event's phase filter leads the history window, and follows a trigger's event.
    ...[
      ["destroyed-by", { event: "destroyed", object: { owner: "enemy" }, filter: { by: "this-unit", phase: "fight" }, window: "battle" }],
      ["destroyed-by-melee", { event: "destroyed", object: { owner: "enemy" }, filter: { by: "this-unit", attack_type: "melee", phase: "fight" }, window: "battle" }],
      ["destroyed", { event: "destroyed", object: { owner: "enemy" }, filter: { phase: "shooting" }, window: "turn" }],
      ["charged", { event: "move-ended", filter: { move_types: ["charge"], phase: "charge" }, window: "turn" }],
      ["disembarked", { event: "disembarked", filter: { phase: "movement" }, window: "turn" }],
    ].map(([name, parameters]) => ({
      caseId: `fidelity/happened-phase-filter-${name as string}`,
      effect: { type: "conditional", condition: { type: "happened", parameters }, effect: { type: "cp-gain", target: "this-model", modifier: { amount: 1 } } },
    })),
    // A destruction's subject names who destroyed the units when the filter names no attacker.
    ...[
      ["subject-phase", { type: "happened", parameters: { event: "destroyed", subject: "this-unit", object: { owner: "enemy" }, filter: { phase: "fight" }, window: "battle" } }],
      ["subject-phase-negated", { operator: "not", operands: [{ type: "happened", parameters: { event: "destroyed", subject: "this-unit", object: { owner: "enemy" }, filter: { phase: "fight" }, window: "battle" } }] }],
      ["subject-event-window", { type: "happened", parameters: { event: "destroyed", subject: "this-model", object: { owner: "enemy" }, window: "event" } }],
    ].map(([name, condition]) => ({
      caseId: `fidelity/happened-destroyed-${name as string}`,
      effect: { type: "conditional", condition, effect: { type: "cp-gain", target: "this-model", modifier: { amount: 1 } } },
    })),
    { caseId: "fidelity/trigger-phase-filter-destroyed", trigger: { event: "destroyed", subject: "this-unit", object: { owner: "enemy" }, filter: { phase: "fight" } },
      effect: { type: "cp-gain", target: "this-model", modifier: { amount: 1 } } },
    // A faction rule granted whatever the army's faction is.
    { caseId: "fidelity/rule-state-faction-rule-any-army-faction", effect: { type: "rule-state", target: "this-unit", modifier: { direction: "granted", rule_kind: "faction-rule", rule: "example-pact-rule", any_army_faction: true } } },
    // A destruction resolved once the attacking unit has finished its attacks.
    { caseId: "fidelity/trigger-model-destroyed-after-attacks", trigger: { event: "model-destroyed", object: { owner: "friendly", all_of: ["FABLED SPRITE"], level: "model", member_of: "this-unit" }, filter: { timing: "after-attacks" } },
      effect: { type: "cp-gain", target: "this-model", modifier: { amount: 1 } } },
    // One or more of this unit's own models selected after an enemy unit: a roll per model, and wounds on the bound enemy unit.
    { caseId: "fidelity/own-models-after-unit-selection", effect: { type: "select-units",
      selector: { filter: { owner: "enemy" }, count: { min: 1, max: 1 }, eligibility: { type: "matches", parameters: { subject: "selected-unit", filter: { engaged_with: "this-unit" } } }, bind_as: "enemy" },
      effect: { type: "select-units", selector: { filter: { owner: "friendly", all_of: ["EMBER SPRITE"], level: "model", member_of: "this-unit" }, count: { min: 1 }, bind_as: "sprites" },
        effect: { type: "dice-gated", dice: "D6", threshold: 4, comparison: "gte", on_fail: null, on_success: { type: "sequence", steps: [
          { type: "destroy-models", target: "selected-unit", modifier: { count: 1 } },
          { type: "mortal-wounds", target: { selection_var: "enemy" }, modifier: { count: 1 } },
        ] } } } } },
    // A consolidation mode the unit could not otherwise select, regardless of the move's Before Moving restrictions.
    { caseId: "fidelity/move-modifier-mode-choice-any", effect: { type: "move-modifier", target: "this-unit", modifier: { applies_to_moves: ["consolidation"], mode_choice: { modes: "any", ignore_before_moving: true } } } },
    // An objective marker the unit was controlling when the rule was triggered, clear of enemy units, then secured.
    { caseId: "fidelity/select-objective-controlled-by-unit-clear-of", effect: { type: "select-objective",
      selector: { filter: { controlled_by_unit: "this-unit", clear_of: { owner: "enemy", none_of: ["AIRCRAFT"] } }, bind_as: "objective", count: { min: 1, max: 1 } },
      effect: { type: "objective-sticky", target: "this-unit", modifier: { objective: { selection_var: "objective" } } } } },
    // The same marker, with the unit's control read at the end of the previous phase instead.
    { caseId: "fidelity/select-objective-controlled-at-previous-phase-end", effect: { type: "select-objective",
      selector: { filter: { controlled_by_unit: "this-unit", controlled_at: "previous-phase-end" }, bind_as: "objective", count: { min: 1, max: 1 } },
      effect: { type: "objective-sticky", target: "this-unit", modifier: { objective: { selection_var: "objective" } } } } },
    // A rolled ceiling on the named moves: "can move up to D3+3\"".
    { caseId: "fidelity/move-modifier-maximum-dice", effect: { type: "move-modifier", target: "this-unit", modifier: { applies_to_moves: ["pile-in", "consolidation"], maximum: "D3+3" } } },
    // "you can only select enemy units that made a Fall Back move this phase".
    { caseId: "fidelity/targeting-target-fell-back-this-phase", effect: { type: "targeting", target: "this-unit", modifier: { by: "this-unit", may: "must-target", kind: "charge", target: { owner: "enemy" },
      target_condition: { type: "happened", parameters: { event: "move-ended", subject: "this-unit", filter: { move_types: ["fall-back"] }, window: "phase" } } } } },
    // Melee weapons other than one named weapon: "Other melee weapons have +1 D".
    { caseId: "fidelity/stat-modifier-exclude-weapon-name", effect: { type: "stat-modifier", target: "this-unit", modifier: { stat: "D", operation: "improve", value: 1, weapons: { type: "melee", exclude_name: "Fabled maul" } } } },
    // "equipped with one or more Torrent/Melta weapons": a minimum over a keyword set, across the unit's models.
    { caseId: "fidelity/equipped-weapon-count-keyword-min", effect: { type: "conditional",
      condition: { type: "equipped-weapon-count", parameters: { subject: "this-unit", weapons: { keyword: [{ keyword_id: "melta" }, { keyword_id: "torrent" }] }, count: { min: 1 } } },
      effect: { type: "roll-modifier", target: "this-unit", modifier: { roll: "hit", operation: "add", value: 1 } } } },
    // "split this unit into two units, each containing as equal a number of models as possible".
    { caseId: "fidelity/split-unit-equal-units", effect: { type: "split-unit", target: "this-unit", modifier: { equal_units: 2 } } },
    // A disembark within, not wholly within, the Transport's set-up distance.
    { caseId: "fidelity/set-up-disembark-within", effect: { type: "set-up", target: "this-unit", modifier: { to: "battlefield", from: "transport", placement: "within" } } },
    // "That enemy unit can then select new charge targets for that charge move".
    { caseId: "fidelity/targeting-reselect-charge", effect: { type: "targeting", target: "event-subject", modifier: { may: "reselect", kind: "charge" } } },
    // "select one visible terrain feature. That terrain feature is identified".
    { caseId: "fidelity/designate-visible-terrain", effect: { type: "designate", target: "this-unit", modifier: { tag: "identified", subject: { terrain_area: { visible: true } } } } },
    // A unit's own pool set to one of its characteristics each battle round: a Psyker unit's psychic-level budget.
    { caseId: "fidelity/resource-gain-set-characteristic", effect: { type: "ability-part", trigger: { event: "round-started" }, effect: { type: "resource-gain", target: "this-unit", modifier: { pool: "psychic-level", amount: { characteristic: "psyker-level" }, set: true, label: "Psychic Level" } } } },
    // A gain as large as one of the unit's characteristics.
    { caseId: "fidelity/resource-gain-characteristic", effect: { type: "resource-gain", target: "this-unit", modifier: { pool: "fury", amount: { characteristic: "W" } } } },
    // A heal of a two-dice amount.
    { caseId: "fidelity/heal-two-d3", effect: { type: "heal", target: "this-model", modifier: { amount: "2D3" } } },
    // A heal of every model in the unit, against a heal of one model the player picks.
    { caseId: "fidelity/heal-per-model", effect: { type: "heal", target: "this-unit", modifier: { amount: 3, per: "model" } } },
    { caseId: "fidelity/heal-per-one-model", effect: { type: "heal", target: "this-unit", modifier: { amount: 3, per: "one-model" } } },
    // A return of a destroyed model named by its datasheet entry, not any model of the unit.
    { caseId: "fidelity/return-models-named", effect: { type: "return-models", target: { level: "model", member_of: "this-unit", model_names: ["Healer Twin"] }, modifier: { count: 1 } } },
    // A cap on a roll after modifiers: "if the result is greater than 6, change it to 6".
    { caseId: "fidelity/roll-result-at-most", effect: { type: "roll-result", target: "this-unit", modifier: { roll: "charge", at_most: 6 } } },
    // An embark under the core rules with a longer distance to the Transport than 3".
    { caseId: "fidelity/move-embark-reach", effect: { type: "move", target: "this-unit", modifier: { move_type: "embark", reach: { inches: 6 } } } },
    // A move's distance ceiling as printed: "can move up to 4\"".
    { caseId: "fidelity/move-modifier-maximum-inches", effect: { type: "move-modifier", target: "this-unit", modifier: { applies_to_moves: ["consolidation"], maximum: 4 } } },
    // A targeting restriction that covers only targets meeting a condition (this-unit is the checked target).
    { caseId: "fidelity/targeting-target-condition-engaged-at-turn-start", effect: { type: "targeting", target: "this-unit", modifier: { by: "this-unit", may: "cannot-target", kind: "attack", target: { owner: "enemy" },
      target_condition: { type: "unit-state", parameters: { subject: "this-unit", state: "engaged", with: "ability-unit", at: "turn-start" } } } } },
    { caseId: "fidelity/targeting-target-condition-targeted-by-another", effect: { type: "targeting", target: "this-unit", modifier: { by: "this-unit", may: "cannot-target", kind: "attack", target: { owner: "enemy" },
      target_condition: { type: "happened", parameters: { event: "targets-selected", subject: { owner: "any", excluding: "ability-unit" }, object: "this-unit", filter: { kind: "attack" }, window: "phase" } } } } },
    // Targeted by another unit's attack or by its charge: the two histories read apart.
    { caseId: "fidelity/targeting-target-condition-attack-or-charge-target", effect: { type: "targeting", target: "this-unit", modifier: { by: "this-unit", may: "cannot-target", kind: "attack", target: { owner: "enemy" },
      target_condition: { operator: "or", operands: [
        { type: "happened", parameters: { event: "targets-selected", subject: { owner: "any", excluding: "ability-unit" }, object: "this-unit", filter: { kind: "attack" }, window: "phase" } },
        { type: "happened", parameters: { event: "targets-selected", subject: { owner: "any", excluding: "ability-unit" }, object: "this-unit", filter: { kind: "charge" }, window: "phase" } }] } } } },
    // A disembark permission despite the Transport having Advanced, not the disembarking unit.
    { caseId: "fidelity/disembark-despite-transport-advanced", effect: { type: "permission", target: "this-unit", modifier: { activity: "disembark", allow: true, despite: ["transport-advanced"] } } },
    // Two for-each passes: the first secures and tags markers, a later part with its own duration reads them back.
    { caseId: "fidelity/for-each-passes-secured-markers-later-part", effect: { type: "sequence", steps: [
      { type: "for-each-unit", selector: { filter: { owner: "friendly", all_of: ["SPRITE"] } }, effect: { type: "sequence", steps: [
        { type: "objective-sticky", target: "recipient" },
        { type: "designate", target: "recipient", modifier: { subject: { objective: { controlled_by_unit: "recipient" } }, tag: "secured" } }] } },
      { type: "ability-part", duration: "control-lost", effect: { type: "for-each-unit", selector: { filter: { owner: "enemy" } }, effect: { type: "conditional",
        condition: { type: "matches", parameters: { subject: "recipient", filter: { within: { of: { objective: { controlled_by: "friendly", designated: "secured" } }, range: "objective-control" } } } },
        effect: { type: "designate", target: "recipient", modifier: { tag: "spotted" } } } } }] } },
    // A part lasting until the end of the turn after this one, whoever's turn that is.
    { caseId: "fidelity/part-until-end-of-next-turn", effect: { type: "ability-part", duration: "until-end-of-next-turn",
      effect: { type: "designate", target: { owner: "friendly", all_of: ["SPRITE"] }, modifier: { tag: "riled-up" } } } },
    // A stance menu with an option in force from the start of the battle, before any selection.
    { caseId: "fidelity/stance-select-initial-option", effect: { type: "stance-select", mode: "re-selectable", initial: "guard-stance", options: [
      { id: "guard-stance", name: "Guard Stance", effect: { type: "stat-modifier", target: "this-unit", modifier: { stat: "T", operation: "add", value: 1 } } },
      { id: "strike-stance", name: "Strike Stance", effect: { type: "stat-modifier", target: "this-unit", modifier: { stat: "A", operation: "add", value: 1 } } }] } },
    // One enemy unit among those that lost a model to the triggering attacks takes the test.
    { caseId: "fidelity/select-unit-that-lost-models-to-triggering-attacks", effect: { type: "ability-part", trigger: { event: "attacks-resolved", filter: { attack_type: "melee" } },
      effect: { type: "select-units", selector: { filter: { owner: "enemy" }, count: { min: 1, max: 1 },
        eligibility: { type: "happened", parameters: { event: "model-destroyed", object: { level: "model", member_of: "selected-unit" }, filter: { by: "this-unit" }, window: "event" } } },
        effect: { type: "test", target: "selected-unit", modifier: { test: "battle-shock" } } } } },
    // A move the unit can end at the closest objective marker in place of the closest enemy unit: either end is legal.
    { caseId: "fidelity/move-end-nearest-objective-optional-instead", effect: { type: "move-modifier", target: "this-unit",
      modifier: { applies_to_moves: ["normal"], ends_nearest: { of: { objective: {} }, instead_of: "closest-enemy-unit", optional: true } } } },
    // The option the triggering use of another ability selected becomes active for this unit.
    { caseId: "fidelity/activate-option-the-triggering-use-selected", effect: { type: "ability-activate", target: "this-unit",
      modifier: { ability: "rite-of-wards", select: { by: "event" } } } },
    // A pick that cannot be the option already active for the army.
    { caseId: "fidelity/activate-player-pick-excluding-army-active", effect: { type: "ability-activate", target: "this-unit",
      modifier: { ability: "rite-of-wards", select: { by: "player", excluding: "army-active" }, exclusive: true } } },
    // The same pick, made once and shared across two targets, still excludes the army's option.
    { caseId: "fidelity/activate-shared-pick-excluding-army-active", effect: { type: "sequence", steps: ["first", "second"].map((which) => ({ type: "ability-activate", target: { stratagem_target: which },
      modifier: { ability: "rite-of-wards", select: { by: "player", excluding: "army-active", option_var: "picked-option" } } })) } },
    // Two friendly groups hold opposite designations: tagging one group tags the other with the opposite and clears each stale tag.
    { caseId: "fidelity/opposed-designations-on-unit-groups", effect: { type: "sequence", steps: [
      { type: "designate", target: { owner: "friendly", all_of: ["CRIMSON"] }, modifier: { tag: "winning-the-wager" } },
      { type: "designate", target: { owner: "friendly", all_of: ["CRIMSON"] }, modifier: { tag: "losing-the-wager", clear: true } },
      { type: "designate", target: { owner: "friendly", all_of: ["AZURE"] }, modifier: { tag: "losing-the-wager" } },
      { type: "designate", target: { owner: "friendly", all_of: ["AZURE"] }, modifier: { tag: "winning-the-wager", clear: true } }] } },
    // The unit's controlled markers are tagged; a reaction while tagged clears the tag from the one near the triggering unit.
    { caseId: "fidelity/tag-controlled-objective-then-clear-near-trigger", effect: { type: "sequence", steps: [
      { type: "designate", target: "this-unit", modifier: { subject: { objective: { controlled_by_unit: "this-unit" } }, tag: "snared" } },
      { type: "ability-part", trigger: { event: "move-ended", subject: { owner: "enemy" },
        condition: { type: "matches", parameters: { subject: "event-subject", filter: { within: { of: { objective: { designated: "snared" } }, range: "objective-control" } } } } },
      effect: { type: "sequence", steps: [
        { type: "mortal-wounds", target: "event-subject", modifier: { count: "D3" } },
        { type: "designate", target: "this-unit", modifier: { subject: { objective: { designated: "snared", within: { range: "objective-control", of: "event-subject" } } }, tag: "snared", clear: true } }] } }] } },
    // A named region declared with nothing reading it here (a producer-only named-region-state).
    { caseId: "fidelity/named-region-producer-only", effect: { type: "conditional", condition: { type: "army-faction", parameters: { faction: "example-faction" } },
      effect: { type: "named-region-state", target: { owner: "friendly" }, modifier: {
        region_ref: { region_id: "the-fabled-glade", owner_faction: "example-faction" },
        producer: { region_ref: { region_id: "the-fabled-glade", owner_faction: "example-faction" }, mode: "complete", parent_ref: null,
          baseline: [{ region: { territory: "your-deployment-zone" }, duration: "permanent" }],
          phase_extensions: [{ region: { territory: "no-mans-land" }, condition: { type: "controls", parameters: { by: "friendly", objective: { territory: "no-mans-land" }, proportion: { comparison: "gte", fraction: 0.5 } } },
            trigger: { event: "phase-started" }, duration: "phase", evaluation: "snapshot-once" }],
          additive_extensions: [] } } } } },
    // Half the objective markers in the opponent's deployment zone, and those in your own.
    { caseId: "fidelity/controls-objectives-in-deployment-zones", effect: { type: "conditional",
      condition: { operator: "and", operands: [
        { type: "controls", parameters: { by: "friendly", objective: { territory: "enemy-deployment-zone" }, proportion: { comparison: "gte", fraction: 0.5 } } },
        { type: "controls", parameters: { by: "friendly", objective: { territory: "your-deployment-zone" }, count: { min: 1 } } },
      ] },
      effect: { type: "cp-gain", target: "this-model", modifier: { amount: 1 } } } },
    // A unit selected to make a disembark move of a named mode.
    { caseId: "fidelity/trigger-selected-disembark-mode", trigger: { event: "selected", subject: { owner: "friendly", all_of: ["FABLED SPRITE"], embarked_in: "this-unit" }, filter: { to: "move", move_types: ["disembark"], mode: "tactical" } },
      effect: { type: "cp-gain", target: "this-model", modifier: { amount: 1 } } },
    // The cruncher's generated leaf for one outcome of a dice table, as a Needs toggle reads it.
    { caseId: "fidelity/dice-table-result-run", effect: { type: "conditional",
      condition: { type: "dice-table-result", parameters: { ability: "fabricated-barrier", dice: "D6", results: [2, 3, 4, 5, 6] } },
      effect: { type: "invulnerable-save", target: "this-unit", modifier: { invuln_sv: 4 } } } },
    { caseId: "fidelity/dice-table-result-negated-list", effect: { type: "conditional",
      condition: { operator: "not", operands: [{ type: "dice-table-result", parameters: { ability: "fabricated-barrier", dice: "D6", results: [1, 3] } }] },
      effect: { type: "cp-gain", target: "this-model", modifier: { amount: 1 } } } },
    // A Psychic test gated on the Ritual the testing unit attempts with it, and its negation.
    { caseId: "fidelity/trigger-psychic-test-for-ritual", trigger: { event: "before-roll", filter: { roll: "psychic" }, binds_event_variable: "ritual-test",
      condition: { type: "happened", parameters: { event: "used", subject: "event-subject", filter: { kind: "ritual", same_rule_as: { event_var: "ritual-test" } }, window: "event" } } },
      effect: { type: "cp-gain", target: "this-model", modifier: { amount: 1 } } },
    { caseId: "fidelity/trigger-psychic-test-not-for-ritual", trigger: { event: "after-roll", filter: { roll: "psychic" }, binds_event_variable: "psychic-test",
      condition: { operator: "not", operands: [{ type: "happened", parameters: { event: "used", subject: "event-subject", filter: { kind: "ritual", same_rule_as: { event_var: "psychic-test" } }, window: "event" } }] } },
      effect: { type: "cp-gain", target: "this-model", modifier: { amount: 1 } } },
    // A trigger whose subject is an aura's recipient names the unit the aura reaches, found through a sequence step or inside a part.
    { caseId: "fidelity/trigger-subject-aura-recipient-in-sequence", trigger: { event: "selected", subject: "recipient", filter: { to: "shoot" } },
      effect: { type: "sequence", steps: [{ type: "cp-gain", target: "this-model", modifier: { amount: 1 } },
        { type: "aura", target: "friendly-within-aura", modifier: { range: { inches: 6 }, wholly: true, eligible: { owner: "friendly", all_of: ["INFANTRY"] },
          effect: { type: "stat-modifier", target: "recipient", modifier: { stat: "OC", operation: "add", value: 1 } } } }] } },
    { caseId: "fidelity/part-trigger-subject-aura-recipient", effect: { type: "ability-part", trigger: { event: "after-roll", subject: "recipient", filter: { roll: "battle-shock", result: "failure" } },
      effect: { type: "aura", target: "enemy-within-aura", modifier: { range: { inches: 9 }, of: "this-unit", eligible: { owner: "enemy" },
        effect: { type: "mortal-wounds", target: "recipient", modifier: { count: 1 } } } } } },
    // A negated alternative of an or reads as its own negated predicate, not as "unless" over the whole or.
    { caseId: "fidelity/or-with-negated-first-alternative", effect: { type: "conditional",
      condition: { operator: "or", operands: [{ operator: "not", operands: [{ type: "resource", parameters: { pool: "glory-points", count: { min: 2 } } }] }, { type: "phase-is", parameters: { phase: "fight" } }] },
      effect: { type: "stat-modifier", target: "this-unit", modifier: { stat: "OC", operation: "add", value: 1 } } } },
    { caseId: "fidelity/or-with-negated-last-alternative", effect: { type: "conditional",
      condition: { operator: "or", operands: [{ type: "phase-is", parameters: { phase: "fight" } }, { operator: "not", operands: [{ type: "resource", parameters: { pool: "glory-points", count: { min: 2 } } }] }] },
      effect: { type: "stat-modifier", target: "this-unit", modifier: { stat: "OC", operation: "add", value: 1 } } } },
    // A negation of negations reads in its positive form: not(and[not A, not B]) is A or B, not(or[not A, not B]) is A and B.
    ...(["and", "or"] as const).map((operator) => ({ caseId: `fidelity/not-${operator}-of-negations-reads-positive`, effect: { type: "conditional",
      condition: { operator: "not", operands: [{ operator, operands: ["CHAOS", "IMPERIUM"].map((keyword) => ({ operator: "not", operands: [{ type: "matches", parameters: { filter: { all_of: [keyword] } } }] })) }] },
      effect: { type: "stat-modifier", target: "this-unit", modifier: { stat: "OC", operation: "add", value: 1 } } } })),
    // The option a choice marks as a Stratagem's secondary effect reads as the extra-CP pick, in block and inline form.
    { caseId: "fidelity/choice-secondary-option-block", effect: { type: "choice", secondary_option: 1, options: [
      { type: "roll-modifier", target: "this-unit", modifier: { roll: "hit", operation: "add", value: 1 } },
      { type: "roll-modifier", target: "this-unit", modifier: { roll: "wound", operation: "add", value: 1 } }] } },
    { caseId: "fidelity/choice-secondary-option-inline", effect: { type: "aura", target: "friendly-within-aura", modifier: { range: { inches: 6 }, of: "this-unit",
      effect: { type: "choice", secondary_option: 0, options: [
        { type: "roll-modifier", target: "recipient", modifier: { roll: "hit", operation: "add", value: 1 } },
        { type: "roll-modifier", target: "recipient", modifier: { roll: "wound", operation: "add", value: 1 } }] } } } },
    { caseId: "fidelity/move-modifier-mode-choice-named-beside-clause", effect: { type: "move-modifier", target: "this-unit", modifier: { applies_to_moves: ["consolidation"], no_end_in_engagement: true, mode_choice: { modes: ["objective"], ignore_before_moving: true } } } },
  ];
  for (const example of fidelityBoundaryCases) {
    const scope = { duration: "resolution" };
    cases.push({ ...example, scope, expected: { text: describeAbility({ ...example, scope } as Parameters<typeof describeAbility>[0]) } });
  }
  // Additional lifetime boundaries on one plain effect, independent of corpus sampling.
  const durationValues = [
    "while-leading",
    "after-resolving",
    "until-end-of-your-next-fight-phase",
    "until-end-of-your-next-shooting-phase",
    "until-end-of-your-next-movement-phase",
    "until-end-of-opponent-next-movement-phase",
    "until-start-of-opponent-next-command-phase",
  ];
  for (const duration of durationValues) {
    const effect = { type: "feel-no-pain", target: "this-unit", modifier: { threshold: 5 } };
    const scope = { duration };
    cases.push({ caseId: `fidelity/duration-${duration}`, effect, scope, expected: { text: describeAbility({ effect, scope } as Parameters<typeof describeAbility>[0]) } });
  }
  // Hand-written cases pinned by individual compiler and describer changes (fabricated wording):
  // their inputs live beside this generator so a regeneration keeps them.
  const appended = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), "gen-conformance-appended-cases.json"), "utf8")) as Record<string, unknown>[];
  for (const example of appended) {
    cases.push({ ...example, expected: { text: describeAbility(example as Parameters<typeof describeAbility>[0]) } });
  }
  // A model event subject and per-attack characteristic changes (gen-conformance-model-refs-cases.ts).
  for (const fc of [...EVENT_SUBJECT_MODEL_CASES, ...ATTACKERS_OF_TARGET_CASES]) {
    const scope = { duration: "permanent" };
    const example = { effect: fc.effect, scope, ...(fc.trigger != null ? { trigger: fc.trigger } : {}) };
    cases.push({ caseId: `model-refs/${fc.id}`, ...example, expected: { text: describeAbility(example as Parameters<typeof describeAbility>[0]) } });
  }
  writeJson(join(CONFORMANCE, "effect-translation", "cases.json"), cases);
  console.log(
    `effect-translation/cases.json: ${cases.length} cases (${seen.size} node types)`,
  );
}

/** Unsigned LEB128 of a small non-negative integer (for hand-built tokens). */
function leb128(value: number): number[] {
  const out: number[] = [];
  let v = value;
  while (v >= 0x80) {
    out.push((v & 0x7f) | 0x80);
    v = Math.floor(v / 0x80);
  }
  out.push(v);
  return out;
}

/** base64url (no padding) of a raw byte array — for negative decode goldens. */
function bytesToBase64url(bytes: number[]): string {
  return Buffer.from(bytes)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

/**
 * The share-token corpus. Each positive case pins `encodeShareToken(list)` to an
 * exact `token` and asserts `decodeShareToken(token)` round-trips to `list`;
 * negative cases pin the decoder's `malformed` / `stale-registry` verdicts. The
 * input lists are derived from the embedded dataset deterministically (sorted,
 * first-N) so the goldens are stable and self-maintaining. Rust and Python must
 * reproduce every `token` byte-for-byte and every decode verdict.
 */
function genShare(): void {
  mkdirSync(join(CONFORMANCE, "share"), { recursive: true });
  // Every game mode: the share registry and codec cover every record, and the
  // fixture lists are drawn from the full catalog, Combat Patrol included.
  const ds = Dataset.embedded().forGameMode("all");
  const f = "adeptus-astartes";
  const dets = ds.detachments.all
    .filter((d) => d.faction_id === f)
    .map((d) => d.id)
    .sort();
  const units = ds.units
    .byFaction(f)
    .map((u) => u.id)
    .sort();
  const weapons = ds.weapons.all.map((w) => w.id).sort();
  const enhancement = ds.enhancements.all.map((e) => e.id).sort()[0];
  const disposition = ds.forceDispositions.all.map((d) => d.id).sort()[0];
  const allyFactionId = "chaos-daemons";
  const allyRuleId = ds.alliedRules.all.map((r) => r.id).sort()[0];

  const plainUnit = (id: string): ShareList["units"][number] => ({
    datasheetId: id,
    modelCount: 1,
    isWarlord: false,
    enhancementId: null,
    allyFactionId: null,
    allyRuleId: null,
    attachedToOrdinal: null,
    grants: [],
    loadout: [],
  });

  const lists: { name: string; list: ShareList }[] = [
    {
      name: "minimal",
      list: {
        name: "",
        factionId: f,
        detachmentIds: [],
        battleSize: "strike-force",
        disposition: null,
        units: [],
      },
    },
    {
      name: "warlord-enhancement-grants",
      list: {
        name: "Strîke Force 🔨",
        factionId: f,
        detachmentIds: [dets[0]],
        battleSize: "strike-force",
        disposition,
        units: [
          {
            ...plainUnit(units[0]),
            modelCount: 5,
            isWarlord: true,
            enhancementId: enhancement,
            grants: ["Character"],
            loadout: [
              [weapons[0], 2],
              [weapons[1], 1],
            ],
          },
          {
            ...plainUnit(units[1]),
            modelCount: 10,
            loadout: [[weapons[2], 10]],
          },
        ],
      },
    },
    {
      name: "allies-attachment",
      list: {
        name: "Soup",
        factionId: f,
        detachmentIds: [dets[0], dets[1]],
        battleSize: "incursion",
        disposition,
        units: [
          { ...plainUnit(units[0]), isWarlord: true, attachedToOrdinal: 1 }, // leader → bodyguard
          { ...plainUnit(units[1]), modelCount: 5 },
          {
            ...plainUnit(units[2]),
            allyFactionId,
            allyRuleId,
            grants: ["Battleline"],
            loadout: [[weapons[3], 1]],
          },
        ],
      },
    },
  ];

  interface ShareCase {
    name: string;
    list?: ShareList;
    token?: string;
    decode_token?: string;
    expected_decode?: ReturnType<typeof decodeShareToken>;
  }

  const cases: ShareCase[] = lists.map(({ name, list }) => {
    const token = encodeShareToken(list);
    const decoded = decodeShareToken(token);
    if (!decoded.ok)
      throw new Error(
        `share case ${name} failed to round-trip: ${decoded.reason}`,
      );
    // Sanity: the generator's own round-trip must reproduce the input exactly.
    if (JSON.stringify(decoded.list) !== JSON.stringify(list)) {
      throw new Error(`share case ${name} did not round-trip losslessly`);
    }
    return { name, list, token };
  });

  // Negative decode cases (deterministic hand-built tokens).
  cases.push({
    name: "malformed-bad-format-byte",
    decode_token: bytesToBase64url([0x00]),
    expected_decode: { ok: false, reason: "malformed" },
  });
  cases.push({
    name: "stale-future-index",
    // Valid header (format 1, registry version, empty name) then a faction
    // index no committed registry will ever hold → stale-registry.
    decode_token: bytesToBase64url([
      0x01,
      ...leb128(shareRegistryVersion),
      0x00,
      ...leb128(2_000_000),
    ]),
    expected_decode: { ok: false, reason: "stale-registry" },
  });

  writeJson(join(CONFORMANCE, "share", "cases.json"), cases);
  console.log(
    `share/cases.json: ${cases.length} cases (registry v${shareRegistryVersion}, ` +
      `${cases.filter((c) => c.token).length} round-trip + ${cases.filter((c) => c.decode_token).length} negative)`,
  );
}

/** Refresh every seeded DSL expectation through the same public translation boundary as adapters. */
function genResolverDslCases(): void {
  const ds = Dataset.embedded();
  for (const filename of ["from-dsl.json", "defensive-from-dsl.json"] as const) {
    const path = join(CONFORMANCE, "abilities-resolver", filename);
    const corpus = JSON.parse(readFileSync(path, "utf8")) as { cases: ResolverDslCase[] };
    corpus.cases = refreshResolverDslCases(corpus.cases, ds);
    writeJson(path, corpus);
    console.log(`abilities-resolver/${filename}: ${corpus.cases.length} DSL cases`);
  }
}

/** The mortal-sources corpus: every row regenerated from the TS reference. */
function genMortalSourceCases(): void {
  const cases = canonicalMortalSourceCases(Dataset.embedded());
  writeJson(join(CONFORMANCE, "abilities-resolver", "mortal-sources.json"), { cases });
  console.log(`abilities-resolver/mortal-sources.json: ${cases.length} cases`);
}

/** The defensive-levers corpus: every row regenerated from the TS reference. */
function genDefensiveLeverCases(): void {
  const cases = canonicalDefensiveLeverCases(Dataset.embedded());
  writeJson(join(CONFORMANCE, "abilities-resolver", "defensive-levers.json"), { cases });
  console.log(`abilities-resolver/defensive-levers.json: ${cases.length} cases`);
}

/** The unit-mortal-sources corpus: a real unit's sources under the context the Dataset derives. */
function genUnitMortalSourceCases(): void {
  const cases = canonicalUnitMortalSourceCases(Dataset.embedded());
  writeJson(join(CONFORMANCE, "abilities-resolver", "unit-mortal-sources.json"), { cases });
  console.log(`abilities-resolver/unit-mortal-sources.json: ${cases.length} cases`);
}

/** The mfm_loadout corpus: every lifted unit's default and checks of it, from the TS runner. */
function genMfmLoadout(): void {
  const specVersion = Number.parseInt(readFileSync(join(CONFORMANCE, "SPEC_VERSION"), "utf8").trim(), 10);
  const { defaults, checks } = canonicalMfmLoadoutCases(Dataset.embedded(), specVersion);
  mkdirSync(join(CONFORMANCE, "mfm_loadout"), { recursive: true });
  writeJson(join(CONFORMANCE, "mfm_loadout", "defaults.json"), defaults);
  writeJson(join(CONFORMANCE, "mfm_loadout", "checks.json"), checks);
  const { units, assignments, unitChecks } = canonicalMfmUnitCases(Dataset.embedded(), specVersion);
  // One case per line keeps these large corpora small and their diffs per case.
  const writeLines = (file: string, cases: readonly unknown[]) =>
    writeText(join(CONFORMANCE, "mfm_loadout", file), `[\n${cases.map((c) => JSON.stringify(c)).join(",\n")}\n]\n`);
  writeLines("units.json", units);
  writeLines("assignments.json", assignments);
  writeLines("unit-checks.json", unitChecks);
  console.log(`mfm_loadout: ${defaults.length} defaults, ${checks.length} checks, ${units.length} units, ${assignments.length} assignments, ${unitChecks.length} unit checks`);
}

/** Append fabricated direct-API cases without duplicating their stable identities on regen. */
function genCanonicalCruncherCases(): void {
  const appended = canonicalDslCases();
  for (const [filename, perspective] of [
    ["from-dsl.json", "attacker"],
    ["defensive-from-dsl.json", "target"],
  ] as const) {
    const path = join(CONFORMANCE, "abilities-resolver", filename);
    const corpus = JSON.parse(readFileSync(path, "utf8")) as { cases: Record<string, unknown>[] };
    corpus.cases = withCanonicalDslCases(corpus.cases, perspective, appended);
    writeJson(path, corpus);
    console.log(`abilities-resolver/${filename}: ${corpus.cases.length} cases`);
  }
  for (const { filename, value } of [...canonicalWeaponScopeCases(Dataset.embedded()), ...canonicalAttackCompareCases(Dataset.embedded()), ...canonicalCriticalWoundCases(Dataset.embedded()), ...canonicalRerollSubsetCases(Dataset.embedded()), ...canonicalRemovedKeywordCruncherCases(Dataset.embedded()), ...canonicalSelectedEnemyCruncherCases(Dataset.embedded())]) {
    writeJson(join(CONFORMANCE, "cruncher", filename), value);
  }
}

genNormalize();
genRosters();
genLinkedApi();
genAttribution();
genScoringTranslation();
genEffectTranslation();
genResolverDslCases();
genCanonicalCruncherCases();
// After the canonical cruncher cases, some of which it allocates.
genAllocation();
genAllocationAttached();
genMortalSourceCases();
genDefensiveLeverCases();
genUnitMortalSourceCases();
genScoring();
genTerrainResolver();
genTerrainKeystones();
genShare();
genMfmLoadout();
