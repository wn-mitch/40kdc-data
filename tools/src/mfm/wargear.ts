/**
 * wargear.ts — Phase 5: derive per-model default loadouts AND wargear-options
 * from the GW MFM dump, the authoritative source (BSData is the fallback).
 *
 * The dump models loadouts at a different altitude than the repo schema:
 *   - `base_miniature_loadout` gives each model-type's out-of-the-box weapons →
 *     maps directly onto `unit-composition.models[].default_weapon_ids`.
 *   - `loadout_choice_set` ships two shapes: a whole-loadout *cross-product*
 *     (every swappable slot enumerated, base branch included) and a *per-slot*
 *     set (one set per independent choice, e.g. Necron Warriors' {ccw} +
 *     {gauss flayer | gauss reaper}). Each set is translated into one
 *     `replaces` + `replacement_choice` option by diffing its branches against
 *     the base loadout **restricted to the set's own scope** (the union of
 *     weapons its branches mention): the restriction is the identity for a
 *     cross-product set, keeps unrelated slots out of `replaces` for a per-slot
 *     set, and turns base-disjoint sets (icons, instruments) into pure
 *     additions. Every weapon a model can field appears in some branch, so
 *     every weapon stays reachable — no orphans.
 *   - `limited_wargear_choice_set` + `wargear_limit` carry per-weapon squad caps
 *     ("1 heavy weapon per 5 models"). The repo's per-option `model_constraint`
 *     can't express a per-weapon cap inside a cross-product option, so caps are
 *     applied best-effort (the tightest applicable ratio) and the residue is
 *     reported. Caps affect only the *advisory* maximal loadout — the pinned base
 *     loadout reads `default_weapon_ids` and is always exact.
 *
 * DRY RUN by default; `--write` applies. Matching is per faction (a datasheet is
 * reconciled against the repo unit in its own faction dir, with Space Marine /
 * Chaos shared-roster fallback to the parent dir).
 */
import { datasheetEquipment } from "./equipment.js";
import * as fs from "fs";
import * as path from "path";
import { nameToId } from "../converters/id-generator.js";
import { chapterReprints, isShadowedLegend, unitIdForDatasheet, weaponOwnerId } from "./chapter-reprints.js";
import { datasheetTwins } from "./datasheet-twins.js";
import { MfmDump, type DatasheetRow,
type PublicationRow,
type FactionKeywordRow,
type MiniatureRow,
type WargearItemRow,
type WargearOptionRow,
type WargearOptionGroupRow,
type BaseMiniatureLoadoutRow,
type BaseMiniatureLoadoutWargearOptionRow,
type LoadoutChoiceSetRow,
type LoadoutChoiceRow,
type LoadoutChoiceWargearItemRow,
type LimitedWargearChoiceSetRow,
type WargearLimitRow,
type UnitCompositionRow,
type UnitCompositionMiniatureRow, } from "./loader.js";
import { REPO_ROOT, readJsonArray, CORE_DIR } from "./repo-files.js";
import { type GoldenMode, modeOfPublication, mergeMode } from "./game-mode.js";
import { repoDirForFactionName, repoDirs, FACTION_ALIASES, SHARED_ROSTERS } from "./faction-map.js";
import type { StagedWrite } from "./apply.js";
import { currentGameVersion } from "./dataslate.js";
import { applyModelFlags, applyStatlineSource, flaggedModelNames, statlineSources } from "./model-flags.js";
import {
  mintWargear,
  mintWeapon,
  type WeaponRecord,
} from "./gear-projection.js";


const UNMATCHED_DIR = path.join(REPO_ROOT, "_private", "mfm");

interface ModelConstraint {
  model_name?: string;
  per_n_models?: number;
  max_count?: number;
  any_number?: boolean;
}
interface DerivedOption {
  replaces?: string[];
  replacement?: string[];
  replacement_choice?: string[][];
  model_constraint: ModelConstraint | null;
}
/** One same-named composition row of a miniature whose default loadout differs by model. */
export interface SplitDefault {
  /** Per-model default weapon/wargear ids. */
  ids: string[];
  /** Models of the miniature that carry them. */
  count: number;
}

export interface DerivedWargear {
  /** model-type display name → ordered default weapon/wargear ids (repeated by count). */
  defaultsByModel: Map<string, string[]>;
  /** model-type display name → its default loadouts, one same-named row each. */
  defaultsSplitByModel: Map<string, SplitDefault[]>;
  /** A name several miniatures share with different loadouts → each miniature's loadout. */
  defaultsBySharedName: Map<string, string[][]>;
  options: DerivedOption[];
  unresolved: { name: string; context: string }[];
  notes: string[];
}

interface UnitRecord {
  id: string;
  name?: string;
  weapon_ids?: string[];
  points?: { models: number; models_max?: number }[];
  external_refs?: { namespace?: string; id?: string }[];
  [k: string]: unknown;
}

/**
 * Resolve the core record for a dump datasheet. Ordinary sheets retain their
 * stable name-derived ids; Combat Patrol sheets have mode-specific display names,
 * so their seeded MFM external reference is the authoritative join key. A chapter
 * reprint resolves to its own unit (`chapter-reprints.ts`).
 */
function datasheetUnitId(
  dump: MfmDump,
  ds: DatasheetRow,
  name: string,
  byId: ReadonlyMap<string, UnitRecord>,
  byMfmId: ReadonlyMap<string, string>,
): string | null {
  // A chapter reprint or a distinct same-named copy reads only into its own unit.
  const routed = ds.id ? (chapterReprints(dump).get(ds.id) ?? datasheetTwins(dump).get(ds.id)) : undefined;
  if (routed) return byId.has(routed.unitId) ? routed.unitId : null;
  try {
    const nameId = nameToId(name);
    if (byId.has(nameId)) return nameId;
  } catch {
    // Fall through to the source identity below.
  }
  return ds.id ? (byMfmId.get(ds.id) ?? null) : null;
}
interface CoreWargearRecord {
  id: string;
  name: string;
  game_version: { edition: string; dataslate: string };
  category?: string | null;
}
interface CompModel {
  name: string;
  min: number;
  max: number;
  default_weapon_ids?: string[];
  /** Whole-loadout variants (from BSData, not the dump); renames carry into them. */
  loadout_variants?: Array<{ name: string; weapon_ids: string[]; [k: string]: unknown }>;
  is_leader_model?: boolean;
  /** The dump's miniature.excludedFromEnhancements for this model row. */
  excluded_from_enhancements?: boolean;
  /** The dump's miniature Warlord flags for this model row (see model-flags.ts). */
  cannot_be_warlord?: boolean;
  can_be_non_character_warlord?: boolean;
  is_supreme_commander?: boolean;
  [k: string]: unknown;
}
interface CompRecord {
  unit_id: string;
  models: CompModel[];
  [k: string]: unknown;
}
interface WargearOptionRecord {
  id: string;
  unit_id: string;
  faction_id: string;
  game_version: { edition: string; dataslate: string };
  model_constraint?: ModelConstraint | null;
  replaces?: string[];
  replacement?: string[];
  replacement_choice?: string[][];
  is_free?: boolean;
  [k: string]: unknown;
}



/**
 * Reviewed dump-name → repo-id overrides, by faction, for weapon-name divergences
 * the fuzzy fallback can't safely bridge (edit distance >1, or a repo "profile
 * mode" id that names the weapon differently from the GW dump). Keyed by the slug
 * `nameToId` produces from the GW wargear-item name. Each entry was confirmed by
 * the per-faction orphan diagnosis (adversarially verified: the two are the same
 * physical weapon and the target id is genuinely in the unit's weapon_ids).
 */
export const WEAPON_ALIASES: Record<string, Record<string, string>> = {
  aeldari: {
    "kha-vir": "kha-vir-the-sword-of-sorrows",
    "fire-axe": "the-fire-axe",
    "blade-of-destruction": "strike",
  },
  "chaos-space-marines": {
    "hades-battle-cannon": "defiler-cannon",
    "shearing-claws": "defiler-claws",
  },
  "genestealer-cults": {
    "leaders-bio-weapons": "leaders-cult-weapons",
  },
  tyranids: {
    "screamer-killer-talons": "scream-killer-talons",
  },
};

/**
 * Reviewed weapon-id pairs one edit apart that name DIFFERENT weapons, so the
 * fuzzy fallback in {@link makeResolver} must never bridge them. Keyed
 * `<dump-slug>|<repo-id>`. A Great Unclean One's `bilesword` (S9 AP-2) is not the
 * Plague Surgeon's `balesword`; bridging them rewrote the Plague Surgeon's weapon
 * name the first time a Death Guard Great Unclean One was projected. The
 * Venatari's `tarsus-buckler` is a melee weapon (S6); `tarsis-buckler` is a
 * separate profile-less wargear record, so bridging them dropped the weapon.
 */
export const NOT_SPELLING_DRIFT: ReadonlySet<string> = new Set([
  "bilesword|balesword",
  "tarsus-buckler|tarsis-buckler",
]);

/**
 * Per-unit weapon-name overrides, by `faction → unit_id → dump-name-slug → repo-id`.
 * Unlike {@link WEAPON_ALIASES} (faction-wide), these apply ONLY when resolving the
 * named datasheet — for cases where the GW dump reuses one display name across two
 * distinct repo weapons (different profiles) and the faction-wide alias would corrupt
 * the *other* unit that legitimately uses the generic id. Example: GW renamed Canis
 * Rex's "Chainbreaker multi-laser" to "Questoris multi-laser", but it keeps a distinct
 * BS2+/Sustained Hits 1 profile; the generic `questoris-multi-laser` (BS3+) is used by
 * `knight-preceptor`. Mapping the dump name to `chainbreaker-multi-laser` for canis-rex
 * only keeps both correct (and the override harmlessly no-ops if GW reverts the name).
 */
export const WEAPON_ALIASES_BY_UNIT: Record<string, Record<string, Record<string, string>>> = {
  "imperial-knights": {
    "canis-rex": { "questoris-multi-laser": "chainbreaker-multi-laser" },
  },
};

/**
 * Reviewed always-on weapons to ensure present in a model's `default_weapon_ids`,
 * by `faction → unit_id → model display name → [weapon ids]`. These are weapons a
 * model always carries that the GW dump does not model as a base-loadout item for
 * the matched datasheet (named-character weapons, profile variants, repo
 * weapon-id spelling that differs from the dump). Merged into the derived defaults
 * after resolution — making the implicit orphan→base fallback explicit so the
 * loadout-coverage gate sees no orphan. Each entry was confirmed by the
 * per-faction orphan resolution (the weapon is fixed, not a swap/choice).
 */
const MANUAL_DEFAULTS: Record<string, Record<string, Record<string, string[]>>> = {
  // Single fixed model (min=max=1) carries the weapon the GW dump doesn't model
  // as a base item for the matched datasheet. Verified per-unit (resolution pass):
  // each target is a single-figure model row, so the weapon lands on exactly that
  // figure — never multiplied across a bulk model-type.
  "adeptus-astartes": {
    "decimus-kill-team": { "Watch Sergeant": ["plasma-pistol"] },
  },
  aeldari: {
    // The Corsair Voidscarred specialist miniatures each carry a close combat
    // weapon per the GW app, but the dump's base_miniature_loadout omits it for
    // these figures (it lists only their distinguishing wargear). Re-add it so a
    // wargear --write keeps the per-figure rows matching the datasheet.
    "corsair-voidscarred": {
      "Shade Runner": ["close-combat-weapon"],
      "Soul Weaver": ["close-combat-weapon"],
      "Way Seeker": ["close-combat-weapon"],
    },
  },
  "agents-of-the-imperium": {
    "aquila-kill-team": { "Watch Sergeant": ["plasma-pistol"] },
    "rogue-trader-entourage": { "Lectro-Maester": ["voltaic-pistol"] },
  },
  "astra-militarum": {
    "gaunts-ghosts": { "Try Again Bragg": ["braggs-autocannon"] },
  },
  necrons: {
    "tesseract-vault": { "Tesseract Vault": ["tesla-spheres"] },
    "the-silent-king": { Szarekh: ["scythe-of-dust", "staff-of-stars"] },
  },
  "tau-empire": {
    "breacher-team": { "Breacher Fire Warrior Shas’ui": ["support-turret"] },
    "strike-team": { "Fire Warrior Shas’ui": ["support-turret"] },
  },
};

/**
 * A model's {@link MANUAL_DEFAULTS}, each id replaced by the unit's own stat variant
 * (`${id}-${unitId}`) when the faction vocabulary holds one, as {@link unitScopedResolver}
 * does for dump names.
 */
function manualDefaults(dir: string, unitId: string, rowName: string, validIds: ReadonlySet<string>): string[] {
  return (MANUAL_DEFAULTS[dir]?.[unitId]?.[rowName] ?? []).map((id) =>
    validIds.has(`${id}-${unitId}`) ? `${id}-${unitId}` : id);
}

/** True when `a` and `b` differ by at most one insertion/deletion/substitution. */
export function withinEditDistance1(a: string, b: string): boolean {
  if (a === b) return true;
  const la = a.length;
  const lb = b.length;
  if (Math.abs(la - lb) > 1) return false;
  if (la === lb) {
    let diff = 0;
    for (let i = 0; i < la; i++) if (a[i] !== b[i]) if (++diff > 1) return false;
    return diff === 1;
  }
  // One longer: check it's the shorter with a single char inserted.
  const [short, long] = la < lb ? [a, b] : [b, a];
  let i = 0;
  let j = 0;
  let skipped = false;
  while (i < short.length && j < long.length) {
    if (short[i] === long[j]) {
      i++;
      j++;
    } else {
      if (skipped) return false;
      skipped = true;
      j++; // consume one extra char from the longer string
    }
  }
  return true;
}

export interface AutoResolution {
  name: string;
  from: string;
  to: string;
}

/**
 * A faction-scoped name→id resolver. Exact kebab match first; on a miss, a
 * *conservative* fuzzy fallback maps GW↔repo spelling drift (e.g. "Absolvor bolt
 * pistol" → `absolver-bolt-pistol`, plural drift) — edit distance ≤1 against the
 * faction vocabulary, the candidate unique and ≥6 chars so short ids never
 * collide. Every fuzzy hit is recorded for the report; genuine misses return null
 * (→ triaged). Mutates `audit` with each fuzzy resolution.
 *
 * `priorityAliases` (reviewed per-unit overrides) are applied BEFORE the direct
 * `validIds` match — they REMAP one valid id to another (the GW dump reuses a display
 * name across two distinct repo weapons), so they must win over the exact-slug return
 * that would otherwise pick the wrong weapon. They are not fuzzy, so they skip `audit`.
 */
export function makeResolver(
  validIds: Set<string>,
  audit: AutoResolution[],
  aliases: Record<string, string> = {},
  priorityAliases: Record<string, string> = {},
): (name: string) => string | null {
  const idList = [...validIds].filter((id) => id.length >= 6);
  return (name: string) => {
    let id: string;
    try {
      id = nameToId(name);
    } catch {
      return null;
    }
    const forced = priorityAliases[id];
    if (forced && validIds.has(forced)) return forced;
    if (validIds.has(id)) return id;
    // Reviewed faction override (weapon-name divergence the fuzzy pass can't bridge).
    const aliased = aliases[id];
    if (aliased && validIds.has(aliased)) {
      audit.push({ name, from: id, to: aliased });
      return aliased;
    }
    if (id.length < 6) return null;
    const near = idList.filter(
      (v) => withinEditDistance1(id, v) && !NOT_SPELLING_DRIFT.has(`${id}|${v}`),
    );
    if (near.length === 1) {
      audit.push({ name, from: id, to: near[0] });
      return near[0];
    }
    return null;
  };
}

/**
 * Per-unit resolver: layers the unit's reviewed alias overrides (when any) on the
 * faction resolver, then prefers the unit's own **stat variant** of the resolved
 * id. The `weapon-variants` pass splits stat-conflicting weapons into a bare entry
 * plus `${baseId}-${unitId}` variants and rewires this unit's references to the
 * variant — so resolving a dump name back to the bare id on a wargear re-run would
 * silently undo that rewiring and orphan the variant. If the faction vocabulary
 * holds a variant of the resolved id for this unit, the variant wins. `variantOwner`
 * names the unit whose variants and aliases apply (a chapter reprint uses its generic
 * unit's, see `chapter-reprints.ts`).
 */
export function unitScopedResolver(
  validIds: Set<string>,
  autoResolved: AutoResolution[],
  dir: string,
  unitId: string,
  factionResolve: (name: string) => string | null,
  variantOwner: string = unitId,
): (name: string) => string | null {
  const unitAliases = WEAPON_ALIASES_BY_UNIT[dir]?.[variantOwner];
  const base = unitAliases
    ? makeResolver(validIds, autoResolved, WEAPON_ALIASES[dir] ?? {}, unitAliases)
    : factionResolve;
  return (name: string) => {
    const id = base(name);
    if (id && validIds.has(`${id}-${variantOwner}`)) return `${id}-${variantOwner}`;
    return id;
  };
}

/**
 * Wargear items reachable through every datasheet-owned loadout path. This is
 * also the vocabulary used to mint non-weapon equipment before option/default
 * projection, so mechanically selectable items are never dropped merely
 * because they have no weapon profile.
 */
export function wargearItemsForDatasheet(
  dump: MfmDump,
  datasheetId: string,
  { includeLimited = true }: { includeLimited?: boolean } = {},
): readonly WargearItemRow[] {
  const wargearItems = dump.byId("wargear_item");
  const options = dump.byId("wargear_option");
  const found = new Map<string, WargearItemRow>();
  const add = (itemId: string | null | undefined): void => {
    if (!itemId) return;
    const item = wargearItems.get(itemId);
    if (item) found.set(item.id, item);
  };

  for (const group of dump.groupBy("wargear_option_group", "datasheetId").get(datasheetId) ?? []) {
    for (const option of dump.groupBy("wargear_option", "wargearOptionGroupId").get(group.id) ?? []) {
      add(option.wargearItemId);
    }
  }

  for (const set of dump.groupBy("all_model_wargear_choice_set", "datasheetId").get(datasheetId) ?? []) {
    for (const choice of dump
      .groupBy("all_model_wargear_choice", "allModelWargearChoiceSetId")
      .get(set.id) ?? []) {
      for (const item of dump
        .groupBy("all_model_wargear_choice_wargear_item", "allModelWargearChoiceId")
        .get(choice.id) ?? []) {
        add(item.wargearItemId);
      }
    }
  }
  for (const set of dump.groupBy("loadout_choice_set", "datasheetId").get(datasheetId) ?? []) {
    for (const choice of dump.groupBy("loadout_choice", "loadoutChoiceSetId").get(set.id) ?? []) {
      for (const item of dump.groupBy("loadout_choice_wargear_item", "loadoutChoiceId").get(choice.id) ?? []) {
        add(item.wargearItemId);
      }
    }
  }

  for (const loadout of dump.groupBy("base_miniature_loadout", "datasheetId").get(datasheetId) ?? []) {
    for (const optionRef of dump
      .groupBy("base_miniature_loadout_wargear_option", "baseMiniatureLoadoutId")
      .get(loadout.id) ?? []) {
      add(options.get(optionRef.wargearOptionId)?.wargearItemId);
    }
  }

  if (!includeLimited) return [...found.values()];
  for (const set of dump.groupBy("limited_wargear_choice_set", "datasheetId").get(datasheetId) ?? []) {
    for (const choice of dump
      .groupBy("limited_wargear_choice", "limitedWargearChoiceSetId")
      .get(set.id) ?? []) {
      for (const item of dump
        .groupBy("limited_wargear_choice_wargear_item", "limitedWargearChoiceId")
        .get(choice.id) ?? []) {
        add(item.wargearItemId);
      }
    }
  }

  return [...found.values()];
}

/** Faction-wide valid weapon-id vocabulary for `dir`: every id in `weapons.json`,
 *  plus every id already referenced by a unit (`weapon_ids`) or an existing option
 *  (so a dump weapon missing from `weapons.json` but present as a unit weapon still
 *  resolves). Shared by {@link runWargear} and {@link forEachDirDatasheet} so the
 *  golden resolves dump weapon names through the exact vocabulary ingest uses. */
export function dirValidIds(dir: string, units: UnitRecord[], wopts: WargearOptionRecord[]): Set<string> {
  const validIds = new Set<string>();
  for (const filename of ["weapons.json", "wargear.json"]) {
    for (const item of readJsonArray<{ id?: string }>(path.join(CORE_DIR, dir, filename))) {
      if (item.id) validIds.add(item.id);
    }
  }
  for (const u of units) for (const id of u.weapon_ids ?? []) validIds.add(id);
  for (const o of wopts) {
    for (const id of o.replaces ?? []) validIds.add(id);
    for (const id of o.replacement ?? []) validIds.add(id);
    for (const g of o.replacement_choice ?? []) for (const id of g) validIds.add(id);
  }
  return validIds;
}

/** Multiset difference `a − b` (per-id counts), preserving a's order. */
function multisetDiff(a: string[], b: string[]): string[] {
  const rem = new Map<string, number>();
  for (const x of b) rem.set(x, (rem.get(x) ?? 0) + 1);
  const out: string[] = [];
  for (const x of a) {
    const n = rem.get(x) ?? 0;
    if (n > 0) rem.set(x, n - 1);
    else out.push(x);
  }
  return out;
}

/** Set-equality on two id multisets (order-insensitive, count-sensitive). */
function sameMultiset(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const count = new Map<string, number>();
  for (const x of a) count.set(x, (count.get(x) ?? 0) + 1);
  for (const x of b) {
    const n = (count.get(x) ?? 0) - 1;
    if (n < 0) return false;
    count.set(x, n);
  }
  return true;
}

/** The dump's *default* unit composition row for a datasheet (isDefault, else lowest displayOrder). */
function defaultUnitComposition(dump: MfmDump, datasheetId: string): UnitCompositionRow | undefined {
  const ucs = (dump.groupBy("unit_composition", "datasheetId").get(datasheetId) ?? [])
    .slice()
    .sort((a, b) => a.displayOrder - b.displayOrder);
  return ucs.find((c) => c.isDefault) ?? ucs[0];
}

/** Per-miniature default model count (Σ `unit_composition_miniature.min`) for the default composition. */
function modelCountByMiniId(dump: MfmDump, datasheetId: string): Map<string, number> {
  const out = new Map<string, number>();
  const uc = defaultUnitComposition(dump, datasheetId);
  if (!uc) return out;
  const minis = dump.compositionMiniatures(uc.id!);
  for (const m of minis ?? []) out.set(m.miniatureId, (out.get(m.miniatureId) ?? 0) + m.min);
  return out;
}

/**
 * Resolve a datasheet's per-model default loadout from the GW `wargear_option_group`
 * / `wargear_option` model — the authoritative default the army builder shows.
 * Returns a map keyed by miniature display name; unresolved items are collected.
 *
 * A group is, in this dump, either entirely `defaultValue>0` (a base-loadout slot)
 * or entirely `defaultValue==0` (a swap slot). We read the base slots: each option's
 * per-model quantity is `defaultValue / model_count` (a checkbox `default=1` on a
 * single figure → 1; a bulk stepper `default=N` over N models → 1 each; a genuine
 * multi-weapon like the Megatrakk's twin big shoota `default=2` over 1 model → 2).
 * The matching swap slots (`defaultValue==0`) carry no `replaces` relationship, so
 * options stay derived from `loadout_choice_set` (delta-factored against this base).
 */
/**
 * The legacy base loadout from `base_miniature_loadout` (per miniature id) — the
 * 1.0.2 derivation source, kept as the *fallback* for miniatures the option-group
 * model can't cleanly express (heterogeneous / non-uniform). `skip` holds the
 * miniature ids already populated from option groups so the fallback never
 * re-reports their unresolved names or overrides their corrected default.
 */
function baseFromMiniatureLoadout(
  dump: MfmDump,
  datasheetId: string,
  resolve: (name: string) => string | null,
  unresolved: { name: string; context: string }[],
  skip: ReadonlySet<string>,
): Map<string, string[]> {
  const out = new Map<string, string[]>();
  if (!dump.tables["base_miniature_loadout"] || !dump.tables["base_miniature_loadout_wargear_option"]) {
    return out; // dump (or test fixture) without the legacy tables — no fallback
  }
  const miniById = dump.byId("miniature");
  const miniName = (id: string) => dump.enName(miniById.get(id)) ?? id;
  const wiName = dump.byId("wargear_item");
  const woById = dump.byId("wargear_option");
  const bmlOpts = dump.groupBy("base_miniature_loadout_wargear_option", "baseMiniatureLoadoutId");
  for (const b of dump.groupBy("base_miniature_loadout", "datasheetId").get(datasheetId) ?? []) {
    if (skip.has(b.miniatureId)) continue;
    const ids: string[] = [];
    let unresolvedWeapon = false;
    for (const x of bmlOpts.get(b.id) ?? []) {
      const wo = woById.get(x.wargearOptionId);
      if (!wo) continue;
      const item = wiName.get(wo.wargearItemId);
      const name = dump.enName(item);
      if (!name) continue;
      const id = resolve(name);
      if (!id) {
        unresolved.push({ name, context: `base loadout of ${miniName(b.miniatureId)}` });
        if (item?.wargearType === "weapon") unresolvedWeapon = true;
        continue;
      }
      for (let i = 0; i < Math.max(1, x.count); i++) ids.push(id);
    }
    if (ids.length && !unresolvedWeapon) out.set(b.miniatureId, ids);
  }
  return out;
}

function deriveDefaults(
  dump: MfmDump,
  datasheetId: string,
  resolve: (name: string) => string | null,
  unresolved: { name: string; context: string }[],
  notes: string[],
): {
  byName: Map<string, string[]>;
  byMiniId: Map<string, string[]>;
  bySharedName: Map<string, string[][]>;
  splitByMiniId: Map<string, SplitDefault[]>;
  splitByName: Map<string, SplitDefault[]>;
} {
  const miniById = dump.byId("miniature");
  const miniName = (id: string) => dump.enName(miniById.get(id)) ?? id;
  const wiName = dump.byId("wargear_item");
  const woByGroup = dump.groupBy("wargear_option", "wargearOptionGroupId");
  const groups = (dump.groupBy("wargear_option_group", "datasheetId").get(datasheetId) ?? [])
    .slice()
    .sort((a, b) => a.displayOrder - b.displayOrder);
  const modelCounts = modelCountByMiniId(dump, datasheetId);

  // Per miniature, the base (default>0) groups. A datasheet-wide group
  // (miniatureId null) names a unit-wide always-on item the dump can't attribute
  // to a model row — leave those to the reviewed MANUAL_DEFAULTS channel.
  const baseGroupsByMini = new Map<string, WargearOptionGroupRow[]>();
  for (const g of groups) {
    if (!g.miniatureId) continue;
    if ((woByGroup.get(g.id) ?? []).some((o) => o.defaultValue > 0)) {
      (baseGroupsByMini.get(g.miniatureId) ?? baseGroupsByMini.set(g.miniatureId, []).get(g.miniatureId)!).push(g);
    }
  }

  // One default group's per-model ids, each option's default divided by the models the
  // group covers (`divisor`). `null` when a base *weapon* fails to resolve (a partial default
  // would leave it a false orphan; a non-weapon item failing is harmless and only skipped);
  // "non-uniform" when an option's share is not a whole number per model.
  const groupIds = (group: WargearOptionGroupRow, divisor: number, miniId: string): string[] | null | "non-uniform" => {
    const ids: string[] = [];
    let unresolvedWeapon = false;
    for (const o of (woByGroup.get(group.id) ?? []).slice().sort((a, b) => a.displayOrder - b.displayOrder)) {
      if (o.defaultValue <= 0) continue;
      const item = wiName.get(o.wargearItemId);
      const name = dump.enName(item);
      if (!name) continue;
      const id = resolve(name);
      if (!id) {
        unresolved.push({ name, context: `default loadout of ${miniName(miniId)}` });
        if (item?.wargearType === "weapon") unresolvedWeapon = true;
        continue;
      }
      // A checkbox is per-model (every model the group covers carries it); a stepper is a
      // total spread across the covered models (Breaka Boy hammer 5/5 = 1; Megatrakk twin
      // big shoota 2/1 = 2).
      const perModel = o.inputType === "stepper" ? o.defaultValue / divisor : o.defaultValue;
      if (!Number.isInteger(perModel) || perModel < 1) return "non-uniform";
      for (let i = 0; i < perModel; i++) ids.push(id);
    }
    return unresolvedWeapon ? null : ids;
  };

  const byMiniId = new Map<string, string[]>();
  const multiGroup = new Map<string, WargearOptionGroupRow[]>();
  for (const [miniId, gs] of baseGroupsByMini) {
    // A miniature split across >1 default group has a non-uniform per-figure loadout
    // no single row can express (e.g. Voidsmen-at-Arms: 3 lasguns and 1 rotor cannon) —
    // fall back to base_miniature_loadout below, else split it into same-named rows.
    if (gs.length > 1) {
      notes.push(`${miniName(miniId)}: ${gs.length} default loadout groups — base_miniature_loadout fallback`);
      multiGroup.set(miniId, gs);
      continue;
    }
    const mc = modelCounts.get(miniId) ?? 0;
    if (!mc) {
      notes.push(`${miniName(miniId)}: no model_count — base_miniature_loadout fallback`);
      continue;
    }
    // A fractional stepper share (only some models carry it by default) can't be a
    // uniform per-model row → fall back.
    const ids = groupIds(gs[0], mc, miniId);
    if (ids === "non-uniform") {
      notes.push(`${miniName(miniId)}: non-uniform default count — base_miniature_loadout fallback`);
      continue;
    }
    if (ids?.length) byMiniId.set(miniId, ids);
  }

  // Fallback for every miniature the option-group path did not cleanly populate —
  // preserves the 1.0.2 base for heterogeneous/odd datasheets (no regression) while
  // the clean ones keep the corrected option-group default.
  for (const [miniId, ids] of baseFromMiniatureLoadout(dump, datasheetId, resolve, unresolved, new Set(byMiniId.keys()))) {
    if (!byMiniId.has(miniId)) byMiniId.set(miniId, ids);
  }

  // A multi-group miniature with no recorded base loadout (Imperial Navy Breachers' Navis
  // Armsman: 1 heavy shotgun, 1 las-volley, 7 navis shotguns) keeps every group as its own
  // default: one same-named row per group, sized by the models the group covers. A stepper
  // group covers its (shared) default count, a checkbox group one model; the groups must
  // cover the miniature's model count exactly, or the miniature stays unpopulated.
  const splitByMiniId = new Map<string, SplitDefault[]>();
  for (const [miniId, gs] of multiGroup) {
    if (byMiniId.has(miniId)) continue;
    const mc = modelCounts.get(miniId) ?? 0;
    const split: SplitDefault[] = [];
    for (const g of gs) {
      const opts = (woByGroup.get(g.id) ?? []).filter((o) => o.defaultValue > 0);
      const steppers = new Set(opts.filter((o) => o.inputType === "stepper").map((o) => o.defaultValue));
      const covered = steppers.size === 0 ? 1 : steppers.size === 1 && opts.every((o) => o.inputType === "stepper") ? [...steppers][0]! : 0;
      const ids = covered > 0 ? groupIds(g, covered, miniId) : "non-uniform";
      if (ids === null || ids === "non-uniform" || ids.length === 0) {
        split.length = 0;
        break;
      }
      split.push({ ids, count: covered });
    }
    const total = split.reduce((sum, row) => sum + row.count, 0);
    if (!split.length || total !== mc) {
      notes.push(`${miniName(miniId)}: default loadout groups cover ${total} of ${mc} models — left unpopulated`);
      continue;
    }
    splitByMiniId.set(miniId, split);
    notes.push(`${miniName(miniId)}: default loadout groups split into same-named rows (${split.map((row) => row.count).join(" + ")})`);
  }
  const splitByName = new Map([...splitByMiniId].map(([miniId, rows]) => [miniName(miniId), rows]));

  // Rows are matched to the repository by model name. Several miniatures can share a name with
  // different loadouts (a command squad's veterans: one with the standard, one with the vox);
  // one name cannot carry them all, so such names come back separately in `bySharedName` and
  // are paired row by row (runWargear).
  const byName = new Map<string, string[]>();
  const ambiguous = new Set<string>();
  for (const [miniId, ids] of byMiniId) {
    const name = miniName(miniId);
    const seen = byName.get(name);
    if (seen && (seen.length !== ids.length || seen.some((id, index) => id !== ids[index]))) ambiguous.add(name);
    byName.set(name, ids);
  }
  const bySharedName = new Map<string, string[][]>();
  for (const name of ambiguous) {
    byName.delete(name);
    bySharedName.set(name, [...byMiniId].filter(([miniId]) => miniName(miniId) === name).map(([, ids]) => ids));
  }
  return { byName, byMiniId, bySharedName, splitByMiniId, splitByName };
}

/**
 * A per-option cap from one mini-scoped single-weapon limited set: either a
 * "1 per N models" ratio (`perN`) or, for a set whose only `wargear_limit` rows
 * have `modelCount = 0`, a flat count of models of that miniature (`maxCount`).
 */
interface MiniCap {
  perN: number | null;
  maxCount: number | null;
  setId: string;
}

/**
 * Per-weapon caps from the **mini-scoped single-weapon** limited sets only.
 * The set identity is retained as well as the cap: two independent "1 per N"
 * rules can be projected into one app choice menu, but remain two
 * independently usable swaps in the game contract. A flat set (Legionaries'
 * heavy melee weapon, 1 per unit on the ordinary Legionary) caps the models of
 * its miniature only, so it binds even when another miniature (the champion)
 * may also take the weapon and the weapon therefore carries no unit budget.
 */
function miniScopedSingleCaps(
  dump: MfmDump,
  datasheetId: string,
  resolve: (name: string) => string | null,
): Map<string, MiniCap> {
  const sets =
    dump.groupBy("limited_wargear_choice_set", "datasheetId").get(datasheetId) ?? [];
  const limitsBySet = dump.groupBy("wargear_limit", "limitedWargearChoiceSetId");
  const choicesBySet = dump.groupBy("limited_wargear_choice", "limitedWargearChoiceSetId");
  const itemsByChoice = dump.groupBy("limited_wargear_choice_wargear_item", "limitedWargearChoiceId");
  const wiName = dump.byId("wargear_item");

  const out = new Map<string, MiniCap>();
  for (const s of sets) {
    if (!s.miniatureId) continue; // datasheet-wide → a budget, not a per-option cap
    const itemIds = new Set<string>();
    for (const c of choicesBySet.get(s.id) ?? []) {
      for (const it of itemsByChoice.get(c.id) ?? []) {
        const id = resolve(dump.enName(wiName.get(it.wargearItemId)) ?? "");
        if (id) itemIds.add(id);
      }
    }
    if (itemIds.size !== 1) continue; // shared (≥2) sets are budgets
    let minRatio: number | null = null;
    let flat: number | null = null;
    for (const l of limitsBySet.get(s.id) ?? []) {
      if (l.choiceLimit <= 0) continue;
      if (l.modelCount > 0) {
        const ratio = l.choiceLimit / l.modelCount;
        if (minRatio == null || ratio < minRatio) minRatio = ratio;
      } else if (flat == null || l.choiceLimit < flat) {
        flat = l.choiceLimit;
      }
    }
    const [id] = [...itemIds];
    const key = `${s.miniatureId}::${id}`;
    if (minRatio == null) {
      if (flat == null) continue;
      const current = out.get(key);
      // A ratio cap from another set wins; among flat caps the tightest binds.
      if (
        !current ||
        (current.perN == null &&
          (flat < current.maxCount! || (flat === current.maxCount && s.id.localeCompare(current.setId) < 0)))
      ) {
        out.set(key, { perN: null, maxCount: flat, setId: s.id });
      }
      continue;
    }
    // Only an exactly-expressible "1 per N" ratio becomes a per-option cap:
    // `per_n_models` computes floor(models / N), so a k-per-N row with k > 1
    // (e.g. Plague Marines' "2 per 5" → 1/ratio = 2.5) has no faithful N —
    // rounding up under-caps (3 at 10 models instead of 4) and flags legal
    // squads. Those stay loose (any_number); under-enforcing beats false-illegal.
    const perN = 1 / minRatio;
    if (!Number.isInteger(perN)) continue;
    const current = out.get(key);
    if (
      !current ||
      current.perN == null ||
      perN < current.perN ||
      (perN === current.perN && s.id.localeCompare(current.setId) < 0)
    ) {
      out.set(key, { perN, maxCount: null, setId: s.id });
    }
  }
  return out;
}

/**
 * A limited-wargear **squad budget**: the listed items share one allowance whose
 * size is `count` per `per_models` models — i.e. `floor(modelCount * count /
 * per_models)` copies across the unit. Stored per unit and enforced as a sum over
 * the final loadout (`Σ counts(items) ≤ cap`), which is robust to the dump's
 * cross-product option representation in a way per-option caps are not.
 */
export interface WargearBudget {
  items: string[];
  count: number;
  per_models: number;
  /**
   * Optional per-item sub-cap from the set's `wargear_limit.duplicateLimit` — at
   * most this many copies of any ONE item, on top of the shared `count` allowance.
   * Read from the SAME binding `wargear_limit` row that sets `count`/`per_models`
   * so the two tiers stay consistent. Omitted when the dump has no duplicate cap.
   */
  duplicate_limit?: number;
}

/**
 * The limited-wargear budgets for a datasheet, derived from its dump
 * `limited_wargear_choice_set` rows — but ONLY the allowances the per-weapon
 * bounds cannot model:
 *
 *   - **Shared** sets (≥2 distinct items competing for one allowance, e.g. Chaos
 *     Terminators' `heavy flamer / reaper autocannon`, 1 per 5). The per-weapon
 *     bound would let each hit the cap independently; the budget enforces the sum.
 *   - **Flat** per-unit caps (a set whose ONLY `wargear_limit` rows have
 *     `modelCount = 0`, e.g. Khorne Berzerkers' `icon of Khorne`, 1 per unit).
 *     Emitted with `per_models = 0`. When a flat row accompanies scaling rows,
 *     it is the allowance at the default composition size. Most such sets reduce
 *     to the scaling ratio; an offset shape such as `(0,2)+(10,3)` needs both a
 *     baseline ratio and a flat upper cap to preserve its 2-at-5 / 3-at-10 tiers.
 *
 * The dump caps **choices picked**, and one choice may bundle several item
 * copies (a Battle Sisters special-weapon *pair*, Custodian vexilla+misericordia,
 * a Seraphim 2-hand-flamer swap via item-row `count: 2`) — while the checker
 * (`budgetViolations`) enforces `Σ item copies ≤ count`. The emitted `count` is
 * therefore `choiceLimit × the largest single choice's surviving item copies`,
 * the faithful copy ceiling. For the common all-single-item sets this is
 * `choiceLimit × 1` — byte-identical to the historic output.
 *
 * An item is EXCLUDED from a budget when its copies are obtainable outside the
 * set — a summed check cannot attribute those copies, so listing the item flags
 * stock or plainly-legal squads (the ATC false-positive classes):
 *   - it is a **derived default** (a retained "cannot be replaced" weapon in a
 *     choice, e.g. `[Boltgun, Simulacrum]` — the ~10 stock boltguns would spend
 *     the allowance);
 *   - it appears in **another limited set** of the datasheet (Kommandos'
 *     close-combat-weapon rides in every special-swap set's bundles);
 *   - a repo wargear-option **on a different model type** adds it (the Plague
 *     Marine champion's own plasma-gun swap must not spend the troopers'
 *     per-5 allowance);
 *   - an **uncapped** repo option adds it (Boyz close-combat-weapon via the
 *     any-number shoota swap — unbounded legal copies).
 * A choice with no surviving items contributes nothing; a set with none emits
 * no budget (under-enforcing beats false-illegal). Pass the unit's derived
 * wargear-option records as `unitOptions` to enable the option-based layers.
 *
 * A **single-weapon per-N** set (e.g. plasma pistol: 2 on the troopers PLUS 1 on
 * the champion = 3) is deliberately NOT a budget — the per-weapon bound already
 * sums the weapon's capacity across the model types that may take it, which is the
 * correct total. Forcing it into a unit-wide budget would wrongly cap that total at
 * the troopers' ratio alone. EXCEPTION: when the derived options grant the weapon
 * from ≥2 records, the per-record `per_n_models` caps stack the SAME allowance
 * (a non-factorable enumeration can leave the weapon in a bundle record AND a
 * lone-swap record of one miniature) — there the summed budget is the only
 * correct enforcement, and the cross-model case can't reach this path because
 * a weapon another model type grants was already excluded above. Items resolved
 * via `resolve`; unresolved-item budgets are dropped. The binding ratio is the
 * smallest `choiceLimit/modelCount` across the set's `wargear_limit` rows (GW
 * lists the same ratio at several breakpoints).
 */
export function limitedSetBudgets(
  dump: MfmDump,
  datasheetId: string,
  resolve: (name: string) => string | null,
  unitOptions: readonly WargearOptionRecord[] = [],
): WargearBudget[] {
  return sourcedLimitedSetBudgets(dump, datasheetId, resolve, unitOptions).map((b) => b.budget);
}

/**
 * A {@link limitedSetBudgets} budget paired with its source set's miniature
 * (`null` for a datasheet-wide set). The persisted budget is unit-wide, but a
 * consumer applying it as a per-option cap must scope it to that miniature.
 */
interface SourcedBudget {
  budget: WargearBudget;
  miniatureId: string | null;
}

function sourcedLimitedSetBudgets(
  dump: MfmDump,
  datasheetId: string,
  resolve: (name: string) => string | null,
  unitOptions: readonly WargearOptionRecord[],
): SourcedBudget[] {
  const sets =
    dump.groupBy("limited_wargear_choice_set", "datasheetId").get(datasheetId) ?? [];
  if (sets.length === 0) return [];
  const limitsBySet = dump.groupBy("wargear_limit", "limitedWargearChoiceSetId");
  const choicesBySet = dump.groupBy("limited_wargear_choice", "limitedWargearChoiceSetId");
  const itemsByChoice = dump.groupBy("limited_wargear_choice_wargear_item", "limitedWargearChoiceId");
  const wiName = dump.byId("wargear_item");

  // A modelCount:0 limit paired with scaling rows describes the allowance at
  // the default (minimum) composition, not necessarily a unit-wide flat cap.
  // The default composition lets us detect offset progressions such as
  // Death Company jump packs: 2 picks at 5 models, 3 at 10.
  let defaultModelCount = 0;
  let modelCounts = new Map<string, number>();
  try {
    modelCounts = modelCountByMiniId(dump, datasheetId);
    defaultModelCount = [...modelCounts.values()].reduce((sum, count) => sum + count, 0);
  } catch {
    /* focused fixture without composition tables */
  }

  // Derived defaults — stock copies of these would spend the allowance. Guarded:
  // a focused fixture may omit the default-loadout tables (the real dump never
  // does); it then simply contributes no default exclusions.
  const defaultIds = new Set<string>();
  const defaultsByMini = new Map<string, readonly string[]>();
  try {
    const defaults = deriveDefaults(dump, datasheetId, resolve, [], []);
    for (const [miniId, ids] of defaults.byMiniId) {
      defaultsByMini.set(miniId, ids);
      for (const id of ids) defaultIds.add(id);
    }
    for (const rows of defaults.splitByMiniId.values()) for (const row of rows) for (const id of row.ids) defaultIds.add(id);
  } catch {
    /* fixture without default-loadout tables */
  }
  let miniNameOf: (miniId: string) => string | null = () => null;
  try {
    const miniById = dump.byId("miniature");
    miniNameOf = (miniId) => dump.enName(miniById.get(miniId)) ?? null;
  } catch {
    /* fixture without a miniature table */
  }

  // The repo-option surface: which items an option adds on which model type,
  // and every UNCAPPED option branch (no constraint / any_number). NB: budget-
  // governed swaps are deliberately authored `any_number` (the budget IS their
  // enforcement — see deriveWargear), so an uncapped branch only disqualifies a
  // set's items when it fails to realize one of the set's own choices below.
  const addedByModelName = new Map<string, Set<string>>();
  const uncappedBranches: Set<string>[] = [];
  for (const o of unitOptions) {
    const branches = o.replacement ? [o.replacement] : (o.replacement_choice ?? []);
    const c = o.model_constraint;
    const uncapped = !c || c.any_number === true;
    for (const branch of branches) {
      if (uncapped) uncappedBranches.push(new Set(branch));
      const name = c?.model_name;
      if (name) {
        for (const id of branch) {
          const names = addedByModelName.get(id) ?? new Set<string>();
          names.add(name);
          addedByModelName.set(id, names);
        }
      }
    }
  }

  // Resolve every set's choices up front (each item at its row `count` copies)
  // so the cross-set exclusion layer sees the whole surface.
  const choicesOfSet = new Map<string, { id: string; copies: number }[][]>();
  const itemsOfSet = new Map<string, Set<string>>();
  for (const s of sets) {
    const choices: { id: string; copies: number }[][] = [];
    for (const c of choicesBySet.get(s.id) ?? []) {
      const line: { id: string; copies: number }[] = [];
      for (const it of itemsByChoice.get(c.id) ?? []) {
        const id = resolve(dump.enName(wiName.get(it.wargearItemId)) ?? "");
        if (id) line.push({ id, copies: Math.max(1, it.count ?? 1) });
      }
      choices.push(line);
    }
    choicesOfSet.set(s.id, choices);
    itemsOfSet.set(
      s.id,
      new Set(choices.flat().map((x) => x.id)),
    );
  }

  // Distinct derived records granting an item — ≥2 means per-record caps would
  // stack one allowance (the split-allowance exception in the doc above).
  const grantingRecords = (id: string): number => {
    let n = 0;
    for (const o of unitOptions) {
      const branches = o.replacement ? [o.replacement] : (o.replacement_choice ?? []);
      if (branches.some((b) => b.includes(id))) n++;
    }
    return n;
  };

  const out: SourcedBudget[] = [];
  for (const s of [...sets].sort((a, b) => a.id.localeCompare(b.id))) {
    const setMini = s.miniatureId ? miniNameOf(s.miniatureId) : null;
    const emit = (budget: WargearBudget) =>
      out.push({ budget, miniatureId: s.miniatureId ?? null });

    const stock = stockChoiceBudget(
      choicesOfSet.get(s.id) ?? [],
      limitsBySet.get(s.id) ?? [],
      s.miniatureId ? defaultsByMini.get(s.miniatureId) : undefined,
      s.miniatureId ? modelCounts.get(s.miniatureId) : undefined,
    );
    if (stock) emit(stock);

    // Uncapped-branch leakage: a branch that grants some of this set's items
    // WITHOUT realizing one of the set's choices is an ungoverned path (the
    // Boyz any-number shoota swap carries the close-combat-weapon that also
    // rides in the rokkit bundles) — its items have unbounded legal copies, so
    // they leave the budget. A branch that CONTAINS a full choice (defaults
    // aside) is just that pick with other swaps' grants alongside (a WE
    // Terminator taking chainfist + the free combi-weapon swap) — governed.
    const setChoices = choicesOfSet.get(s.id) ?? [];
    const leaked = new Set<string>();
    const setItems = itemsOfSet.get(s.id) ?? new Set<string>();
    for (const branch of uncappedBranches) {
      const hit = [...branch].filter((id) => setItems.has(id));
      if (hit.length === 0) continue;
      const governed = setChoices.some((choice) => {
        const cIds = choice.map((x) => x.id).filter((id) => !defaultIds.has(id));
        return cIds.length > 0 && cIds.every((id) => branch.has(id));
      });
      if (!governed) for (const id of hit) leaked.add(id);
    }

    const excluded = (id: string): boolean => {
      if (defaultIds.has(id)) return true;
      if (leaked.has(id)) return true;
      for (const o of sets) {
        if (o.id !== s.id && itemsOfSet.get(o.id)?.has(id)) return true;
      }
      if (s.miniatureId && setMini) {
        const names = addedByModelName.get(id);
        if (names && [...names].some((n) => n !== setMini)) return true;
      }
      return false;
    };

    const items = new Set<string>();
    let maxTake = 0;
    for (const choice of choicesOfSet.get(s.id) ?? []) {
      const kept = choice.filter((x) => !excluded(x.id));
      if (kept.length === 0) continue;
      for (const x of kept) items.add(x.id);
      const take = kept.reduce((sum, x) => sum + x.copies, 0);
      if (take > maxTake) maxTake = take;
    }
    if (items.size === 0 || maxTake === 0) continue;

    // The binding limit: smallest `choiceLimit/modelCount` ratio among the
    // scaling rows; flat only when the set has NO scaling row. The optional
    // `duplicateLimit` (max copies of one item) is captured from the SAME
    // winning row so the sub-cap tier tracks the `count`/`per_models` tier.
    let flat: number | null = null;
    let flatDup: number | null = null;
    let ratioCount: number | null = null;
    let ratioPer: number | null = null;
    let ratioDup: number | null = null;
    let maximumCount = 0;
    let maximumDup: number | null = null;
    for (const l of limitsBySet.get(s.id) ?? []) {
      if (l.choiceLimit > maximumCount) {
        maximumCount = l.choiceLimit;
        maximumDup = l.duplicateLimit ?? null;
      }
      if (l.choiceLimit <= 0) continue;
      if (l.modelCount === 0) {
        if (flat == null || l.choiceLimit < flat) {
          flat = l.choiceLimit;
          flatDup = l.duplicateLimit ?? null;
        }
      } else if (ratioCount == null || l.choiceLimit / l.modelCount < ratioCount / ratioPer!) {
        ratioCount = l.choiceLimit;
        ratioPer = l.modelCount;
        ratioDup = l.duplicateLimit ?? null;
      }
    }

    const sorted = [...items].sort();
    const splitAllowance =
      items.size === 1 && s.miniatureId != null && grantingRecords(sorted[0]) >= 2;
    // A k-per-N ratio with no exact `per_n_models` form (Deathwatch storm
    // shields: 2 per 5) never reaches a per-option cap (see
    // miniScopedSingleCaps), so its swap stays any_number and only a budget
    // can carry the allowance.
    const inexpressibleRatio =
      ratioCount != null && ratioPer != null && !Number.isInteger(ratioPer / ratioCount);
    if (ratioCount != null && ratioPer != null) {
      if (items.size >= 2 || s.miniatureId == null || splitAllowance || inexpressibleRatio) {
        // Shared ratio allowances (≥2 items) AND datasheet-wide single-weapon ratio
        // sets become summed budgets: the dump scopes these to the whole unit, so the
        // squad-wide sum is the correct cap. A flat baseline that is looser than the
        // binding through-origin ratio is an offset progression. Intersect its
        // baseline ratio with the maximum flat cap to preserve both legal tiers.
        const hasOffsetBaseline =
          flat != null &&
          defaultModelCount > 0 &&
          flat / defaultModelCount > ratioCount / ratioPer;
        if (hasOffsetBaseline) {
          emit({
            items: sorted,
            count: flat! * maxTake,
            per_models: defaultModelCount,
            ...(flatDup != null ? { duplicate_limit: flatDup } : {}),
          });
          emit({
            items: sorted,
            count: maximumCount * maxTake,
            per_models: 0,
            ...(maximumDup != null ? { duplicate_limit: maximumDup } : {}),
          });
        } else {
          emit({
            items: sorted,
            count: ratioCount * maxTake,
            per_models: ratioPer,
            ...(ratioDup != null ? { duplicate_limit: ratioDup } : {}),
          });
        }
      }
    } else if (flat != null) {
      // Flat per-unit cap (shared or single) — the per-weapon bound can't express it.
      emit({
        items: sorted,
        count: flat * maxTake,
        per_models: 0,
        ...(flatDup != null ? { duplicate_limit: flatDup } : {}),
      });
    }
  }
  return out;
}

/**
 * The budget of a flat limited set that lists its miniature's stock loadout as one of its choices
 * (Tankbustas: `5 busta rokkit launchas` / `1 pulsa rokkit` / `1 busta rokkit launcha`, pick 2).
 * The stock choice spends a pick, so the extra copies the remaining picks add are the cap. Stock
 * items are derived defaults, which the ordinary budget excludes, so without this the extra copy of
 * a stock item is uncapped. The budget sums the stock copies with the most the remaining picks can
 * add. Returns undefined for any other shape.
 */
function stockChoiceBudget(
  choices: readonly (readonly { id: string; copies: number }[])[],
  limits: readonly { modelCount: number; choiceLimit: number; duplicateLimit?: number | null }[],
  miniDefaults: readonly string[] | undefined,
  modelCount: number | undefined,
): WargearBudget | undefined {
  if (!miniDefaults || modelCount === undefined || modelCount < 2) return undefined;
  if (limits.length === 0 || limits.some((limit) => limit.modelCount !== 0)) return undefined;
  const binding = limits
    .filter((limit) => limit.choiceLimit > 0)
    .sort((a, b) => a.choiceLimit - b.choiceLimit)[0];
  if (!binding) return undefined;
  // A stock item appears once in each model's default loadout, so the stock choice lists it once per model.
  const isStock = (choice: readonly { id: string; copies: number }[]) =>
    choice.length > 0 &&
    choice.every((item) => item.copies === modelCount && miniDefaults.filter((id) => id === item.id).length === 1);
  const stock = choices.filter(isStock);
  if (stock.length === 0) return undefined;
  const extras = choices.filter((choice) => choice.length > 0 && !isStock(choice));
  if (extras.length === 0) return undefined;
  const picks = Math.max(0, binding.choiceLimit - stock.length);
  const repeats = Math.min(binding.duplicateLimit ?? picks, picks);
  const takes = extras
    .flatMap((choice) => Array<number>(repeats).fill(choice.reduce((sum, item) => sum + item.copies, 0)))
    .sort((a, b) => b - a)
    .slice(0, picks);
  const items = new Set([...stock, ...extras].flat().map((item) => item.id));
  return {
    items: [...items].sort(),
    count: stock.flat().reduce((sum, item) => sum + item.copies, 0) + takes.reduce((sum, take) => sum + take, 0),
    per_models: 0,
  };
}

/**
 * Factor a whole-loadout enumeration into independent per-slot menus — but ONLY
 * when the branch set is EXACTLY the cross-product of those menus, which makes
 * the factorization lossless (the reachable per-model loadouts are identical).
 *
 * The dump often enumerates independent slots as their full cross-product
 * (Death Company jump packs: {heavy bolt pistol | hand flamer | inferno |
 * plasma} × {chainsword | power fist | power weapon | eviscerator} = 16
 * branches). Removed-key grouping shreds that into OVERLAPPING records — the
 * lone-swap branches and the both-slot bundles land in different records — with
 * two failure modes: a mini-scoped limited-set allowance (eviscerator, 1 per 5)
 * is stamped on several records and the checker sums the caps (4 eviscerators
 * pass on a 10-model squad), and readers face a wall of bundle branches for
 * what the datasheet states as independent swaps.
 *
 * Verification is structural and exact, no heuristics:
 *   - branches are deduped; any repeated item inside a branch, or an empty
 *     branch ("take none" menus are additions, not slots), disqualifies;
 *   - the base loadout must itself be a branch (every slot's "keep" pick is
 *     explicit) and every branch must have the same width k;
 *   - slots = connected components of the never-co-occur graph over the items
 *     (in an exact cross-product, same-slot items never share a branch and
 *     cross-slot items always do);
 *   - every branch picks exactly one item per slot, and the number of distinct
 *     branches equals Π slot sizes — distinct one-per-slot branches inject into
 *     the cross-product, so equal cardinality proves full coverage.
 * Anything short of exact returns null and the caller falls back to
 * removed-key grouping (bundles like Custodian blade+shield stay bundles).
 *
 * Returns groups in the removed-key shape: one per slot that actually offers a
 * swap (`removed` = the slot's base item, `added` = its single-item branches);
 * a fixed one-item slot contributes nothing.
 */
function factorCrossProduct(
  branches: string[][],
  baseSet: string[],
): Map<string, { removed: string[]; added: string[][] }> | null {
  const keys = new Set<string>();
  const uniq: string[][] = [];
  for (const b of branches) {
    if (b.length === 0 || new Set(b).size !== b.length) return null;
    const k = [...b].sort().join("|");
    if (!keys.has(k)) {
      keys.add(k);
      uniq.push(b);
    }
  }
  // The smallest true cross-product is 2×2; the base branch must be a member.
  if (uniq.length < 4) return null;
  if (baseSet.length === 0 || new Set(baseSet).size !== baseSet.length) return null;
  if (!keys.has([...baseSet].sort().join("|"))) return null;
  const width = uniq[0].length;
  if (width < 2 || uniq.some((b) => b.length !== width)) return null;

  // Slots = connected components of the "never co-occur" graph.
  const items = [...new Set(uniq.flat())];
  const co = new Map<string, Set<string>>(items.map((i) => [i, new Set<string>()]));
  for (const b of uniq) {
    for (const x of b) for (const y of b) if (x !== y) co.get(x)!.add(y);
  }
  const slotOf = new Map<string, number>();
  const slots: string[][] = [];
  for (const seed of items) {
    if (slotOf.has(seed)) continue;
    const slot: string[] = [];
    const queue = [seed];
    slotOf.set(seed, slots.length);
    while (queue.length > 0) {
      const cur = queue.pop()!;
      slot.push(cur);
      for (const cand of items) {
        if (slotOf.has(cand) || co.get(cur)!.has(cand)) continue;
        slotOf.set(cand, slots.length);
        queue.push(cand);
      }
    }
    slots.push(slot);
  }
  if (slots.length !== width) return null;

  // Every branch must pick exactly one item per slot…
  for (const b of uniq) {
    const seen = new Set<number>();
    for (const x of b) {
      const s = slotOf.get(x)!;
      if (seen.has(s)) return null;
      seen.add(s);
    }
    if (seen.size !== width) return null;
  }
  // …and the enumeration must be the FULL cross-product (injective + equal
  // cardinality ⇒ surjective).
  let product = 1;
  for (const s of slots) product *= s.length;
  if (product !== uniq.length) return null;

  const out = new Map<string, { removed: string[]; added: string[][] }>();
  for (const slot of slots) {
    const baseItems = slot.filter((x) => baseSet.includes(x));
    if (baseItems.length !== 1) return null; // implied by base ∈ branches; defensive
    const [base] = baseItems;
    const others = slot.filter((x) => x !== base).sort();
    if (others.length === 0) continue; // fixed slot — no option to offer
    out.set(base, { removed: [base], added: others.map((x) => [x]) });
  }
  return out.size > 0 ? out : null;
}

/**
 * Guard a single-pick menu's removed-key grouping against stacking. The groups
 * become independent options, and a model may take one option per disjoint
 * slot, so two groups whose `removed` sets do not overlap combine on one model.
 * The menu is one pick, so a combination is legal only when the dump enumerates
 * it as its own branch (Legionaries' Aspiring Champion lists 19 pairs for its
 * boltgun and bolt pistol but never two plasma pistols). When some combination
 * of mutually disjoint groups is not a branch, every branch becomes one choice
 * of a single option that replaces the union of the removed items; a branch
 * that keeps one of those items re-adds it. Returns `groups` unchanged when
 * every stack is enumerated.
 */
function guardUnsanctionedStacking(
  groups: Map<string, { removed: string[]; added: string[][] }>,
  branches: string[][],
  baseSet: string[],
): Map<string, { removed: string[]; added: string[][] }> {
  const list = [...groups.values()].filter((g) => g.added.length > 0);
  if (list.length < 2) return groups;
  const key = (ids: string[]) => [...ids].sort().join("|");
  const branchKeys = new Set(branches.map(key));
  const disjoint = (a: string[], b: string[]) => a.every((id) => !b.includes(id));
  // Every combination of ≥2 mutually disjoint groups, one added bundle each.
  let unsanctioned = false;
  const visit = (start: number, removed: string[], added: string[], depth: number): void => {
    if (unsanctioned) return;
    if (depth >= 2 && !branchKeys.has(key([...multisetDiff(baseSet, removed), ...added]))) {
      unsanctioned = true;
      return;
    }
    for (let i = start; i < list.length && !unsanctioned; i++) {
      if (!disjoint(list[i].removed, removed)) continue;
      for (const bundle of list[i].added) visit(i + 1, [...removed, ...list[i].removed], [...added, ...bundle], depth + 1);
    }
  };
  visit(0, [], [], 0);
  if (!unsanctioned) return groups;

  const removed: string[] = [];
  for (const g of list) for (const id of multisetDiff(g.removed, removed)) removed.push(id);
  const kept = multisetDiff(baseSet, removed);
  const added: string[][] = [];
  const seen = new Set<string>();
  for (const b of branches) {
    const bundle = multisetDiff(b, kept);
    if (bundle.length === 0 || sameMultiset(bundle, removed)) continue;
    const k = key(bundle);
    if (seen.has(k)) continue;
    seen.add(k);
    added.push(bundle);
  }
  return new Map([[key(removed), { removed, added }]]);
}

/**
 * Derive defaults + wargear-options for one datasheet. Pure over the dump + a
 * faction-scoped name resolver; the caller persists.
 */
export function deriveWargear(
  dump: MfmDump,
  datasheetId: string,
  resolve: (name: string) => string | null,
): DerivedWargear {
  const unresolved: { name: string; context: string }[] = [];
  const notes: string[] = [];
  const {
    byName: defaultsByModel,
    byMiniId: baseByMiniId,
    bySharedName: defaultsBySharedName,
    splitByMiniId,
    splitByName: defaultsSplitByModel,
  } = deriveDefaults(dump, datasheetId, resolve, unresolved, notes);

  const miniName = (id: string) => dump.enName(dump.byId("miniature").get(id)) ?? id;
  const wiName = dump.byId("wargear_item");
  const choicesBySet = dump.groupBy("loadout_choice", "loadoutChoiceSetId");
  const itemsByChoice = dump.groupBy("loadout_choice_wargear_item", "loadoutChoiceId");
  // Equipment drawn as a miniature is offered below as wargear of its model, not a model's slot.
  const equipmentMinis = dump.equipmentMiniatureIds();
  const sets = dump.groupBy("loadout_choice_set", "datasheetId")
    .get(datasheetId)
    ?.filter((set) => !set.miniatureId || !equipmentMinis.has(set.miniatureId));

  // Multi-model = the datasheet fields >1 miniature type in any buildable size (drives
  // whether an option is scoped with model_constraint.model_name). Read it from every dump
  // composition tier, not the default alone (Broadsides' default size is one Shas'vre, yet
  // each miniature carries its own drone menu), nor defaultsByModel.size — a miniature the
  // heterogeneity guard skipped still counts.
  const multiModel = aggregateComposition(dump, datasheetId).envelope.size > 1;
  const miniCaps = miniScopedSingleCaps(dump, datasheetId, resolve);

  // Flat limited-set allowances: when a swap's granted weapons are all covered
  // by flat budgets, the option's own model cap is the summed allowance (e.g.
  // Battle Sisters' TWO "1 model's boltgun can be replaced" rules collapse into
  // one dump menu — the flat budget carries the real total of 2, and a checkbox
  // cap of 1 would over-tighten the replaced weapon's floor).
  // A miniature-scoped flat set (a trooper-only heavy weapon) binds only that
  // miniature's swaps — another miniature's swap of the same weapon is outside
  // the allowance — so each cap carries its source set's miniature.
  const flatBudgetCap = new Map<string, { key: string; count: number; miniatureId: string | null }>();
  sourcedLimitedSetBudgets(dump, datasheetId, resolve, []).forEach(({ budget: b, miniatureId }, i) => {
    if (b.per_models !== 0) return;
    for (const id of b.items) flatBudgetCap.set(id, { key: `b${i}`, count: b.count, miniatureId });
  });
  const flatCapFor = (id: string, miniatureId: string | null) => {
    const cap = flatBudgetCap.get(id);
    return cap && (cap.miniatureId === null || cap.miniatureId === miniatureId) ? cap : undefined;
  };

  const options: DerivedOption[] = [];

  // Base = the miniature's recorded base loadout (by id — robust to a dump↔repo model-name
  // mismatch that would otherwise misidentify the no-swap branch). A miniature split into
  // same-named rows has one base per row, so its sets are derived once against each.
  const setPasses = (sets ?? [])
    .slice()
    .sort((a, b) => a.id.localeCompare(b.id))
    .flatMap((set) => {
      const split = set.miniatureId ? splitByMiniId.get(set.miniatureId) : undefined;
      if (split) return split.map((row, index) => ({ set, base: row.ids as string[] | null, first: index === 0, split: true }));
      return [{ set, base: (set.miniatureId && baseByMiniId.get(set.miniatureId)) || null, first: true, split: false }];
    });
  const seenOptions = new Set<string>();
  for (const { set, base, first, split } of setPasses) {
    const mini = set.miniatureId ? miniName(set.miniatureId) : null;
    if (set.alternate && first) notes.push(`alternate loadout_choice_set ${set.id.slice(0, 8)} (${mini ?? "all"}) — review`);

    // Resolve each choice branch to an id multiset; drop unresolved-emptied branches.
    const branches: string[][] = [];
    for (const ch of (choicesBySet.get(set.id) ?? []).slice().sort((a, b) => a.id.localeCompare(b.id))) {
      const ids: string[] = [];
      let dropped = false;
      for (const it of itemsByChoice.get(ch.id) ?? []) {
        const name = dump.enName(wiName.get(it.wargearItemId));
        if (!name) continue;
        const id = resolve(name);
        if (!id) {
          if (first) unresolved.push({ name, context: `loadout choice (${mini ?? "all"})` });
          dropped = true;
          continue;
        }
        for (let i = 0; i < Math.max(1, it.count); i++) ids.push(id);
      }
      if (dropped && ids.length === 0) continue;
      branches.push(ids);
    }
    if (branches.length === 0) continue;

    // Factor each branch into its DELTA vs the model's base loadout, restricted
    // to the SET'S OWN SCOPE (the union of weapons its branches mention). The
    // dump ships two shapes under `loadout_choice_set`:
    //   - a whole-loadout cross-product (every slot enumerated, base branch
    //     included) — the scope covers the full base, so the restriction is the
    //     identity and the delta is the branch's real diff;
    //   - a PER-SLOT set (e.g. Necron Warriors: one set = {ccw}, another =
    //     {gauss flayer | gauss reaper}) — diffing against the FULL base would
    //     drag every other slot's weapon into `replaces` (the reaper swap ate
    //     the ccw), so the base is first restricted to the slot's weapons.
    // A set none of whose branches touch the base at all (icons, instruments)
    // restricts the base to ∅ and correctly becomes a pure addition rather than
    // a corrupt "replaces the whole kit" swap. Only weapons that actually change
    // become a swap, so an unchanged slot's weapon never lands on both the
    // `replaces` and `replacement` side (which would make a fixed base weapon
    // look swappable and corrupt its bounds). Branches that remove the same set
    // are grouped into one option's `replacement_choice`.
    const setLimit = Math.max(1, set.limit ?? 1);
    const allowDup = set.allowDuplicates === true;
    const fullBase = mini === null ? [] : (base ?? branches[0]);
    const scope = new Set<string>(branches.flat());
    let baseSet = fullBase.filter((id) => scope.has(id));
    // An explicit empty branch means "take none" in this independent menu.
    // Its non-empty branches are additions even when they duplicate a default
    // item already carried by the model (for example, a Rhino may add a second
    // storm bolter). Diffing those branches against the base would erase the
    // optional extra copy.
    if (branches.some((branch) => branch.length === 0)) baseSet = [];
    // A duplicates-allowed multi-pick set is a per-SLOT menu taken `limit`
    // times (Wraithlord: "each of this model's [2] shuriken catapults can be
    // replaced…" ships as choices [catapult]/[flamer] with limit 2). Each
    // branch describes ONE pick, so the delta base is one pick's slice of the
    // base — dividing the base counts by the pick limit (2 catapults / 2 picks
    // = 1 per pick). Pure-addition sets (seeker missiles, battlesuit mounts)
    // have an empty in-scope base and are unaffected.
    if (allowDup && setLimit > 1 && baseSet.length > 0) {
      const counts = new Map<string, number>();
      for (const id of baseSet) counts.set(id, (counts.get(id) ?? 0) + 1);
      const perPick: string[] = [];
      for (const [id, n] of counts) {
        for (let i = 0; i < Math.floor(n / setLimit); i++) perPick.push(id);
      }
      baseSet = perPick;
    }
    // An exact cross-product enumeration factors losslessly into independent
    // per-slot swaps (see factorCrossProduct) — the shape the datasheet states.
    // Anything short of exact keeps the removed-key grouping below, which
    // preserves genuine bundles (blade+shield) as atomic replacement branches.
    const factored =
      setLimit === 1 && !allowDup && set.miniatureId
        ? factorCrossProduct(branches, baseSet)
        : null;
    if (factored && first) {
      notes.push(
        `cross-product loadout set ${set.id.slice(0, 8)} factored into ${factored.size} independent slot swap${factored.size === 1 ? "" : "s"} (${mini ?? "all"})`,
      );
    }
    let groups = factored ?? new Map<string, { removed: string[]; added: string[][] }>();
    const seenAdded = new Set<string>();
    if (!factored)
      for (const b of branches) {
        const removed = multisetDiff(baseSet, b);
        const added = multisetDiff(b, baseSet);
        if (removed.length === 0 && added.length === 0) continue; // == base, no-op
        const rKey = [...removed].sort().join("|");
        const aKey = `${rKey}>>${[...added].sort().join("|")}`;
        if (seenAdded.has(aKey)) continue; // duplicate delta
        seenAdded.add(aKey);
        const g = groups.get(rKey) ?? { removed, added: [] };
        // A pure-removal branch (added empty) can't be a replacement; skip it — the
        // base already covers "not taking the upgrade".
        if (added.length > 0) g.added.push(added);
        groups.set(rKey, g);
      }
    if (!factored && setLimit === 1 && !allowDup && set.miniatureId) {
      const guarded = guardUnsanctionedStacking(groups, branches, baseSet);
      if (guarded !== groups && first) {
        notes.push(`loadout set ${set.id.slice(0, 8)} kept as one menu: its swaps do not stack freely (${mini ?? "all"})`);
      }
      groups = guarded;
    }

    for (const { removed, added } of groups.values()) {
      if (added.length === 0) continue;
      const baseConstraint = (): ModelConstraint => {
        const mc: ModelConstraint = {};
        if (mini && multiModel) mc.model_name = mini;
        return mc;
      };
      const pushOption = (mc: ModelConstraint, branches_: string[][]) => {
        const opt: DerivedOption = {
          model_constraint: Object.keys(mc).length ? mc : null,
        };
        if (removed.length > 0) opt.replaces = removed;
        if (branches_.length === 1) opt.replacement = branches_[0];
        else opt.replacement_choice = branches_;
        // Split rows can share a swap (a slot every row carries); emit it once.
        if (split) {
          const key = JSON.stringify(opt);
          if (seenOptions.has(key)) return;
          seenOptions.add(key);
        }
        options.push(opt);
      };

      // Multi-pick sets (`limit > 1`): the set's limit IS the cap the app
      // enforces (the MFM checkbox-cap principle, generalized).
      if (setLimit > 1 && allowDup) {
        // "up to N of the following, and can take duplicates" — each pick may
        // repeat, so the option is per-model multi-take: `any_number` with
        // `max_count = limit` (the checker caps at model_count × max_count).
        const mc = baseConstraint();
        mc.any_number = true;
        mc.max_count = setLimit;
        pushOption(mc, added);
        continue;
      }
      if (setLimit > 1 && !allowDup) {
        // "up to N of the following" without duplicates — the picks are
        // DIFFERENT items (a Battlewagon takes the wreckin' ball AND the
        // grabbin' klaw; every Broadside takes a seeker missile AND a support
        // system), so each branch is its own once-PER-MODEL option rather than
        // one one-of-N choice. The menu is per-model (the set scopes to a
        // miniature), so the cap is any_number — a flat max_count of 1 falsely
        // capped multi-model squads at one copy unit-wide.
        for (const branch of added) {
          const mc = baseConstraint();
          mc.any_number = true;
          pushOption(mc, [branch]);
        }
        continue;
      }

      // Single-pick sets: the model_constraint caps how many MODELS may take
      // this swap. Squad caps on the *weapons* it grants are enforced by
      // `wargear_budgets` (shared and datasheet-wide single-weapon sets), so an
      // option whose granted weapons are ratio-budgeted or uncapped stays
      // `any_number` (the swap itself is per-model — this is what lets a base
      // weapon drop to 0). Per-option caps come from, in precedence order:
      //   1. the mini-scoped single-weapon `wargear_limit` ratio sets — applied
      //      PER BRANCH, not option-wide: one dump menu can mix a per-5 sniper
      //      rifle with an any-number combat knife (Scout Squad), and stamping
      //      the tightest ratio on every branch falsely caps the loose ones;
      //   2. flat budgets covering every granted weapon of the partition — the
      //      summed allowance (several GW rules can collapse into one dump
      //      menu, so the flat budget's total bounds the swaps away);
      //   3. the mini-scoped single-weapon flat sets — a per-unit count of
      //      models of this miniature, which binds where no unit budget exists
      //      because another miniature may take the same weapon.
      // There is deliberately NO input-type (checkbox) heuristic: the app's
      // checkbox is a per-MODEL-card toggle ("any number of models can each be
      // equipped with 1 bio-plasma" ships as a checkbox), and every true
      // unit-wide 1-cap lives in a limited set (the caps-live-in-limit-tables
      // principle) — reading checkboxes as unit-wide caps falsely froze
      // per-model add-ons on multi-model squads at one copy.
      // Branches partition by their source limited-set identity, not merely
      // their ratio. Separate "1 per 5" meltagun and plasma-gun rules may share
      // one app menu, but each grants one independently legal swap.
      // Ratio caps precede flat caps, so a branch that already carried a
      // ratio keeps it; a flat cap binds only branches with no ratio.
      const branchCap = (branch: string[]): MiniCap | null => {
        if (!set.miniatureId) return null;
        return branch
          .flatMap((id) => {
            const cap = miniCaps.get(`${set.miniatureId}::${id}`);
            return cap ? [cap] : [];
          })
          .sort(
            (a, b) =>
              (a.perN == null ? 1 : 0) - (b.perN == null ? 1 : 0) ||
              (a.perN ?? 0) - (b.perN ?? 0) ||
              (a.maxCount ?? 0) - (b.maxCount ?? 0) ||
              a.setId.localeCompare(b.setId),
          )[0] ?? null;
      };
      const partitions = new Map<
        string,
        { cap: MiniCap | null; branches: string[][] }
      >();
      for (const branch of added) {
        const cap = branchCap(branch);
        const key = cap ? `${cap.perN ?? "flat"}:${cap.maxCount ?? ""}:${cap.setId}` : "uncapped";
        const partition = partitions.get(key) ?? { cap, branches: [] };
        partition.branches.push(branch);
        partitions.set(key, partition);
      }
      for (const { cap, branches: partBranches } of partitions.values()) {
        const mc = baseConstraint();
        const grantedIds = partBranches.flat();
        const flatCovered =
          removed.length > 0 &&
          grantedIds.length > 0 &&
          grantedIds.every((id) => flatCapFor(id, set.miniatureId ?? null) !== undefined);
        if (!set.miniatureId) {
          // A unit-scoped menu is selected once for the whole unit. Its
          // loadout_choice_set.limit is therefore a flat unit-wide cap.
          mc.max_count = setLimit;
        } else if (cap?.perN != null) {
          mc.per_n_models = cap.perN;
        } else if (flatCovered) {
          const byBudget = new Map<string, number>();
          for (const id of grantedIds) {
            const budget = flatCapFor(id, set.miniatureId ?? null)!;
            byBudget.set(budget.key, budget.count);
          }
          mc.max_count = [...byBudget.values()].reduce((sum, count) => sum + count, 0);
        } else if (cap?.maxCount != null) {
          mc.max_count = cap.maxCount;
        } else {
          mc.any_number = true;
        }
        pushOption(mc, partBranches);
      }
    }
  }

  for (const item of datasheetEquipment(dump, datasheetId)) {
    const id = resolve(item.name);
    if (!id) unresolved.push({ name: item.name, context: "equipment miniature" });
    else options.push({ replacement: [id], model_constraint: item.max > 1 ? { max_count: item.max } : null });
  }

  return { defaultsByModel, defaultsSplitByModel, defaultsBySharedName, options, unresolved, notes };
}

/** One miniature row of the dump's default unit composition. */
export interface DumpMini {
  name: string;
  min: number;
  max: number;
}

/**
 * The dump's *default* unit composition for a datasheet, as an ordered list of
 * (miniature name, min, max) — sorted by the miniature's `displayOrder` so the
 * special/champion figure (which the dump lists first) leads. Empty when the
 * datasheet has no composition rows in the dump.
 */
export function dumpComposition(dump: MfmDump, datasheetId: string): DumpMini[] {
  const miniById = dump.byId("miniature");
  const miniName = (id: string) => dump.enName(miniById.get(id)) ?? id;
  const order = (id: string) => miniById.get(id)?.displayOrder ?? 0;
  const uc = defaultUnitComposition(dump, datasheetId);
  if (!uc) return [];
  const minis = (
    dump.compositionMiniatures(uc.id!)
  )
    .slice()
    .sort((a, b) => order(a.miniatureId) - order(b.miniatureId));
  // Collapse duplicate miniature rows (same display name) by summing counts.
  const byName = new Map<string, DumpMini>();
  for (const m of minis) {
    const name = miniName(m.miniatureId);
    const cur = byName.get(name);
    if (cur) {
      cur.min += m.min;
      cur.max += m.max;
    } else {
      byName.set(name, { name, min: m.min, max: m.max });
    }
  }
  // Drop figures absent from the default composition (max 0) — these are optional
  // attachments the dump lists at 0/0, not model rows to synthesize.
  return [...byName.values()].filter((m) => m.max > 0);
}

/** A single dump composition tier as ordered per-miniature count ranges. */
export type DumpTier = { name: string; min: number; max: number }[];

export interface AggregatedComposition {
  /** One tier per dump `unit_composition` row, displayOrder-sorted; rows miniature-ordered. */
  tiers: DumpTier[];
  /** Per-miniature aggregate envelope: min-of-mins / max-of-maxes across all tiers. */
  envelope: Map<string, { min: number; max: number }>;
  /** Set when a tier listed a miniature name more than once (kill-team shape — do not auto-apply). */
  skip?: "duplicate-names";
}

/**
 * The dump's *full* set of buildable sizes for a datasheet — every
 * `unit_composition` row (not just the default), each as a per-miniature count
 * range, plus the aggregate envelope across them. This is the authoritative
 * source for a unit's composition tiers and the corrected `models[]` min/max.
 *
 * A tier that repeats a miniature display name (the kill-team per-slot shape,
 * e.g. several "Deathwatch Veteran" rows) cannot map onto the repo's
 * one-row-per-name model, so {@link AggregatedComposition.skip} is set and the
 * caller leaves the unit untouched. Rows the dump lists at max 0 (optional
 * attachments) are dropped, matching {@link dumpComposition}.
 */
export function aggregateComposition(dump: MfmDump, datasheetId: string): AggregatedComposition {
  const miniById = dump.byId("miniature");
  const miniName = (id: string) => dump.enName(miniById.get(id)) ?? id;
  const order = (id: string) => miniById.get(id)?.displayOrder ?? 0;
  const comps = (dump.groupBy("unit_composition", "datasheetId").get(datasheetId) ?? [])
    .slice()
    .sort((a, b) => a.displayOrder - b.displayOrder);

  const equipment = dump.equipmentMiniatureIds();
  const addsEquipment = (compId: string) =>
    (dump.groupBy("unit_composition_miniature", "unitCompositionId").get(compId) ?? [])
      .some((row) => row.max > 0 && equipment.has(row.miniatureId));
  const tiers: DumpTier[] = [];
  const envelope = new Map<string, { min: number; max: number }>();
  let skip: "duplicate-names" | undefined;
  for (const c of comps) {
    const minis = (
      dump.compositionMiniatures(c.id!)
    )
      .slice()
      .sort((a, b) => order(a.miniatureId) - order(b.miniatureId));
    const rows: DumpTier = [];
    const seen = new Set<string>();
    for (const m of minis) {
      if (m.max <= 0) continue; // optional attachment listed at 0/0 — not a model row
      const name = miniName(m.miniatureId);
      if (seen.has(name)) skip = "duplicate-names";
      seen.add(name);
      rows.push({ name, min: m.min, max: m.max });
    }
    if (!rows.length) continue;
    // A composition that adds equipment (see `equipment.ts`) is a same-size build of another one.
    if (addsEquipment(c.id!)) continue;
    tiers.push(rows);
  }
  // Aggregate envelope: a figure absent from a tier (listed at 0/0 there) counts as
  // 0 for that tier, so an optional figure gets envelope min 0 — min-of-mins /
  // max-of-maxes across every tier over the union of figure names.
  const names = new Set<string>();
  for (const t of tiers) for (const r of t) names.add(r.name);
  for (const name of names) {
    let min = Infinity;
    let max = 0;
    for (const t of tiers) {
      const r = t.find((x) => x.name === name);
      min = Math.min(min, r?.min ?? 0);
      max = Math.max(max, r?.max ?? 0);
    }
    envelope.set(name, { min, max });
  }
  return { tiers, envelope, skip };
}

interface BaseSize {
  shape: string;
  [k: string]: unknown;
}

/**
 * Reconcile a repo composition's `models` against the dump's authoritative
 * miniature list, *synthesizing* any per-figure row the dump lists but the repo
 * collapsed away (the Category ② "missing single-figure" defect). Dump-derived:
 * row name, `min`/`max`, and `default_weapon_ids` (the miniature's base loadout).
 * Inferred (the dump carries neither): `base_size_mm` is inherited from the repo's
 * existing rows when uniform, else the unit's own base; `is_leader_model` is the
 * singleton-among-a-bulk-squad heuristic. Both inferences are flagged in `notes`.
 *
 * Returns `null` when there is nothing to synthesize (no missing row). Returns a
 * result with empty `synthesized` (and a diagnostic note) when the repo carries a
 * row the dump does not list while also missing one — an ambiguous divergence the
 * importer refuses to auto-mangle, leaving it for manual reconciliation.
 */
export function reconcileModels(
  models: CompModel[],
  dumpMinis: DumpMini[],
  defaultsByModel: Map<string, string[]>,
  unit: UnitRecord,
): { models: CompModel[]; synthesized: string[]; notes: string[] } | null {
  if (dumpMinis.length === 0) return null;
  const byName = new Map(models.map((m) => [m.name, m]));
  const missing = dumpMinis.filter((d) => !byName.has(d.name));
  if (missing.length === 0) return null; // defaults-patch path already covers this

  const dumpNames = new Set(dumpMinis.map((d) => d.name));
  const extra = models.filter((m) => !dumpNames.has(m.name));
  if (extra.length) {
    return {
      models,
      synthesized: [],
      notes: [
        `composition has row(s) absent from the dump (${extra
          .map((m) => m.name)
          .join(", ")}) while ${missing.length} dump row(s) are missing — manual reconcile, not auto-synthesized`,
      ],
    };
  }

  // base_size_mm inheritance: the repo siblings' base when they share exactly one,
  // else the unit's own base. Never invented.
  const sibBases = models
    .map((m) => (m as { base_size_mm?: BaseSize }).base_size_mm)
    .filter((b): b is BaseSize => !!b);
  const uniform =
    sibBases.length && sibBases.every((b) => JSON.stringify(b) === JSON.stringify(sibBases[0]))
      ? sibBases[0]
      : (unit as { base_size_mm?: BaseSize }).base_size_mm;

  const notes: string[] = [];
  const synthesized: string[] = [];
  const out: CompModel[] = [];
  for (const d of dumpMinis) {
    const existing = byName.get(d.name);
    if (existing) {
      // Adopt the dump's authoritative counts (e.g. a collapsed bulk row of N
      // shrinks to N−1 once the champion gets its own row); preserve every other
      // hand-authored field and the already-patched defaults.
      existing.min = d.min;
      existing.max = d.max;
      out.push(existing);
      continue;
    }
    const row: CompModel = { name: d.name, min: d.min, max: d.max };
    row.is_leader_model = d.max === 1 && dumpMinis.some((x) => x.name !== d.name && x.max > 1);
    if (uniform) (row as { base_size_mm?: BaseSize }).base_size_mm = uniform;
    else notes.push(`synthesized row "${d.name}": no uniform base_size_mm to inherit — left unset`);
    const def = defaultsByModel.get(d.name);
    if (def?.length) row.default_weapon_ids = def;
    else notes.push(`synthesized row "${d.name}": dump has no resolvable base loadout — default_weapon_ids left empty`);
    notes.push(
      `synthesized model row "${d.name}" (min ${d.min}/max ${d.max}, leader=${row.is_leader_model}) from dump composition`,
    );
    synthesized.push(d.name);
    out.push(row);
  }

  const mc = (unit as { model_count?: { min?: number; max?: number } }).model_count;
  if (mc) {
    const sumMin = out.reduce((s, m) => s + m.min, 0);
    const sumMax = out.reduce((s, m) => s + m.max, 0);
    if (typeof mc.min === "number" && sumMin !== mc.min)
      notes.push(`synthesized composition min ${sumMin} ≠ unit model_count.min ${mc.min} — review`);
    if (typeof mc.max === "number" && sumMax !== mc.max)
      notes.push(`synthesized composition max ${sumMax} ≠ unit model_count.max ${mc.max} — review`);
  }
  return { models: out, synthesized, notes };
}

// ─────────────────────────── per-faction apply ───────────────────────────

/**
 * All candidate repo dirs for a datasheet's faction keyword. The direct dir
 * (when one exists) PLUS any shared-roster parents: a Space Marine chapter dir
 * (`black-templars`) holds only chapter-specific entities — its generic units
 * (Crusader Squad) live in the shared `adeptus-astartes` roster — so a chapter
 * datasheet must be allowed to match in the parent too. The first candidate that
 * actually contains the unit id wins (handled by the caller's matched-set guard).
 */
export function candidateDirs(dump: MfmDump, ds: DatasheetRow): string[] {
  const pub = dump.byId("publication").get(ds.publicationId);
  const name = pub?.factionKeywordId
    ? dump.enName(dump.byId("faction_keyword").get(pub.factionKeywordId))
    : undefined;
  if (!name) return [];
  const out: string[] = [];
  const direct = repoDirForFactionName(name);
  if (direct) out.push(direct);
  let slug: string | undefined;
  try {
    slug = FACTION_ALIASES[name] ?? nameToId(name);
  } catch {
    slug = undefined;
  }
  for (const p of (slug ? SHARED_ROSTERS[slug] : undefined) ?? []) {
    if (repoDirs().has(p) && !out.includes(p)) out.push(p);
  }
  return out.filter((d) => repoDirs().has(d));
}

/** 0 when `dir` is the datasheet's own home faction dir, 1 when it's a shared-roster import. */
export function homeScore(dump: MfmDump, ds: DatasheetRow, dir: string): number {
  const pub = dump.byId("publication").get(ds.publicationId);
  const name = pub?.factionKeywordId
    ? dump.enName(dump.byId("faction_keyword").get(pub.factionKeywordId))
    : undefined;
  return name && repoDirForFactionName(name) === dir ? 0 : 1;
}

/**
 * The order in which `dir`'s wargear pass tries datasheets; the first to claim a unit wins. A
 * current datasheet comes before a Legends one a unit also cites (the Space Wolves Venerable
 * Dreadnought before the Legends Space Marines one), then the dir's own before a shared import.
 */
export function datasheetPreference(dump: MfmDump, dir: string): (a: DatasheetRow, b: DatasheetRow) => number {
  return (a, b) => Number(!!a.isLegends) - Number(!!b.isLegends) || homeScore(dump, a, dir) - homeScore(dump, b, dir);
}

export interface DirWargearResult {
  dir: string;
  matched: number;
  optionsChanged: number;
  defaultsChanged: number;
  weaponIdsChanged: number;
  /** Profile-bearing weapon records minted from datasheet-owned MFM items. */
  weaponsAdded: number;
  /** Near-spelling legacy names synchronized to the source display name. */
  weaponNamesChanged: number;
  /** Non-weapon equipment records minted from datasheet-owned MFM items. */
  wargearAdded: number;
  /** per-figure composition rows synthesized from the dump (Category ② fill). */
  synthesizedRows: number;
  defaultChanges: { id: string; model: string; from: string[]; to: string[] }[];
  unresolvedNames: { id: string; name: string; context: string }[];
  /** GW↔repo spelling drift auto-resolved by the fuzzy fallback (auditable). */
  autoResolved: { name: string; from: string; to: string }[];
  notes: { id: string; note: string }[];
  /** dump-present datasheet with no repo unit by that id (author follow-up). */
  newInDump: string[];
  /** repo unit not present in the dump → keeps its BSData-derived data (fallback). */
  repoOnlyFallback: string[];
  /** Repo units matched to a dump datasheet; their options are rebuilt from the dump. */
  matchedUnitIds: string[];
}
export interface WargearReport {
  dirs: DirWargearResult[];
  /** Projected file contents for {@link applyWrites} — populated in both modes. */
  staged: StagedWrite[];
}

export function runWargear(dump: MfmDump, write: boolean, onlyDir?: string): WargearReport {
  const confirmed = currentGameVersion(dump);
  const dirs = repoDirs();
  // Bucket datasheets by candidate repo dir.
  const byDir = new Map<string, DatasheetRow[]>();
  for (const ds of dump.table("datasheet")) {
    if (isShadowedLegend(dump, ds)) continue;
    for (const dir of candidateDirs(dump, ds)) {
      if (!dirs.has(dir)) continue;
      (byDir.get(dir) ?? byDir.set(dir, []).get(dir)!).push(ds);
    }
  }

  const results: DirWargearResult[] = [];
  const staged: StagedWrite[] = [];
  // Equipment already recorded in some faction: a copy minted into another faction must be
  // byte-identical (integrity.ts replicated-identical), so it reuses the recorded entity.
  const recordedGear = new Map<string, CoreWargearRecord>();
  for (const dir of [...dirs].sort()) {
    for (const record of readJsonArray<CoreWargearRecord>(path.join(CORE_DIR, dir, "wargear.json"))) {
      if (!recordedGear.has(record.id)) recordedGear.set(record.id, record);
    }
  }
  for (const dir of [...dirs].sort()) {
    if (onlyDir && dir !== onlyDir) continue;
    const upath = path.join(CORE_DIR, dir, "units.json");
    const wpath = path.join(CORE_DIR, dir, "wargear-options.json");
    const cpath = path.join(CORE_DIR, dir, "unit-compositions.json");
    if (!fs.existsSync(upath)) continue;

    const units = readJsonArray<UnitRecord>(upath);
    const byId = new Map(units.map((u) => [u.id, u]));
    const byMfmId = new Map(
      units.flatMap((unit) =>
        (unit.external_refs ?? [])
          .filter((ref) => ref.namespace === "mfm" && !!ref.id)
          .map((ref) => [ref.id!, unit.id] as const),
      ),
    );
    const comps = readJsonArray<CompRecord>(cpath);
    // A unit can carry several compositions (different build tiers) — index ALL
    // of them so derived defaults and manual overrides patch every one, not just
    // the last (a Map keyed by unit_id would silently drop the earlier tiers).
    const compsByUnit = new Map<string, CompRecord[]>();
    for (const c of comps) (compsByUnit.get(c.unit_id) ?? compsByUnit.set(c.unit_id, []).get(c.unit_id)!).push(c);
    const wopts = readJsonArray<WargearOptionRecord>(wpath);
    const weaponsPath = path.join(CORE_DIR, dir, "weapons.json");
    const weapons = readJsonArray<WeaponRecord>(weaponsPath);
    const weaponsById = new Map(weapons.map((weapon) => [weapon.id, weapon]));
    const weaponEntityIds = new Set(weapons.map((weapon) => weapon.id));
    const gearPath = path.join(CORE_DIR, dir, "wargear.json");
    const gear = readJsonArray<CoreWargearRecord>(gearPath);
    // Faction-wide valid id vocabulary (weapons.json ∪ unit/option-referenced ids),
    // shared with forEachDirDatasheet so the golden resolves names exactly as ingest.
    const validIds = dirValidIds(dir, units, wopts);
    const autoResolved: AutoResolution[] = [];
    const resolve = makeResolver(validIds, autoResolved, WEAPON_ALIASES[dir] ?? {});

    const res: DirWargearResult = {
      dir,
      matched: 0,
      optionsChanged: 0,
      defaultsChanged: 0,
      synthesizedRows: 0,
      weaponIdsChanged: 0,
      weaponsAdded: 0,
      weaponNamesChanged: 0,
      wargearAdded: 0,
      defaultChanges: [],
      unresolvedNames: [],
      autoResolved: [],
      notes: [],
      newInDump: [],
      repoOnlyFallback: [],
      matchedUnitIds: [],
    };
    const matchedRepoIds = new Set<string>();
    const optionsByUnit = new Map<string, WargearOptionRecord[]>();
    let compsChanged = false;
    let optsChanged = false;
    let unitsChanged = false;

    const dsList = [
      ...new Map(
        [
          ...(byDir.get(dir) ?? []),
          ...dump.table("datasheet").filter((ds) => !!ds.id && byMfmId.has(ds.id)),
        ].map((ds) => [ds.id!, ds] as const),
      ).values(),
    ].sort(datasheetPreference(dump, dir));
    for (const ds of dsList) {
      const name = dump.enName(ds);
      if (!name) continue;
      const id = datasheetUnitId(dump, ds, name, byId, byMfmId);
      if (!id) {
        try {
          const sourceId = nameToId(name);
          if (!res.newInDump.includes(sourceId)) res.newInDump.push(sourceId);
        } catch {
          // No stable source slug exists to report.
        }
        continue;
      }
      const rec = byId.get(id)!;
      if (matchedRepoIds.has(id)) continue; // first candidate dir wins
      matchedRepoIds.add(id);
      res.matched++;
      // A unit with reviewed per-unit overrides gets a resolver that layers them on
      // top of the faction aliases. Construct it before minting so an existing
      // reviewed alias wins over creating a duplicate source-name slug.
      const unitResolve = unitScopedResolver(validIds, autoResolved, dir, id, resolve, weaponOwnerId(dump, id));
      // Mint source-owned weapons and non-weapon equipment before deriving the
      // loadout. The resolver can then retain every mechanically selectable item
      // instead of dropping names merely because a generated entity was absent.
      for (const item of wargearItemsForDatasheet(dump, ds.id!)) {
        const itemName = dump.enName(item)?.trim();
        if (!itemName) continue;
        let itemId: string;
        try {
          itemId = nameToId(itemName);
        } catch {
          continue;
        }

        const existingId = unitResolve(itemName);
        if (item.wargearType === "weapon") {
          if (
            existingId &&
            existingId !== itemId &&
            withinEditDistance1(existingId, itemId)
          ) {
            const existing = weaponsById.get(existingId);
            if (existing && existing.name !== itemName) {
              const previousName = existing.name;
              existing.name = itemName;
              existing.profiles = existing.profiles.map((profile) => ({
                ...profile,
                name: profile.name === previousName ? itemName : profile.name,
              }));
              // A spelling sync checks no stats, so the weapon keeps its dataslate; the
              // `dataslates` pass re-verifies it against the dump item.
              res.weaponNamesChanged++;
              res.notes.push({
                id,
                note: `source spelling synchronized: "${previousName}" → "${itemName}" (${existingId})`,
              });
            }
          }
          // As for wargear below: an id only option or unit data names still needs its record.
          if (!existingId || !(weaponEntityIds.has(existingId) || gear.some((record) => record.id === existingId))) {
            const weaponId = existingId ?? itemId;
            const warnings: string[] = [];
            try {
              weapons.push(mintWeapon({ dump, gv: { ...confirmed }, warnings }, item, weaponId, itemName));
              validIds.add(weaponId);
              weaponEntityIds.add(weaponId);
              weaponsById.set(weaponId, weapons[weapons.length - 1]);
              res.weaponsAdded++;
            } catch (error) {
              res.notes.push({ id, note: `could not mint "${itemName}": ${(error as Error).message}` });
            }
            for (const warning of warnings) res.notes.push({ id, note: warning });
          }
          continue;
        }

        // An id only option or unit data names (no wargear.json or weapons.json record) still
        // needs its catalog record, minted under that id.
        if (item.wargearType !== "wargear") continue;
        if (existingId && (weaponEntityIds.has(existingId) || gear.some((record) => record.id === existingId))) continue;
        const gearId = existingId ?? itemId;
        const recorded = recordedGear.get(gearId);
        gear.push(recorded ? structuredClone(recorded) : mintWargear({ dump, gv: { ...confirmed }, warnings: [] }, item, gearId, itemName));
        validIds.add(gearId);
        res.wargearAdded++;
      }

      // The live resolver now sees every newly minted exact id.
      const derived = deriveWargear(dump, ds.id!, unitResolve);
      for (const u of derived.unresolved) res.unresolvedNames.push({ id, name: u.name, context: u.context });
      for (const n of derived.notes) res.notes.push({ id, note: n });

      // ── defaults → composition model rows (match by model name), every tier ──
      if (derived.defaultsByModel.size) {
        for (const comp of compsByUnit.get(id) ?? []) {
          for (const m of comp.models) {
            const ids = derived.defaultsByModel.get(m.name);
            if (!ids?.length) continue;
            const manual = manualDefaults(dir, weaponOwnerId(dump, id), m.name, validIds);
            const expected = [...ids, ...manual.filter((itemId) => !ids.includes(itemId))];
            const cur = Array.isArray(m.default_weapon_ids) ? m.default_weapon_ids : [];
            if (!sameMultiset(cur, expected)) {
              res.defaultsChanged++;
              res.defaultChanges.push({ id, model: m.name, from: cur, to: expected });
              m.default_weapon_ids = expected;
              compsChanged = true;
              // A default that swapped exactly one id for another is the source renaming that
              // item (astartes-chainsword → chainsword): the model's whole-loadout variants,
              // which the dump does not carry, follow the rename instead of naming a retired id.
              const removed = multisetDiff(cur, expected);
              const added = multisetDiff(expected, cur);
              if (removed.length === 1 && added.length === 1) {
                for (const variant of m.loadout_variants ?? []) {
                  if (!variant.weapon_ids.includes(removed[0]!)) continue;
                  variant.weapon_ids = variant.weapon_ids.map((itemId) => (itemId === removed[0] ? added[0]! : itemId));
                  res.notes.push({ id, note: `loadout variant "${variant.name}" follows rename ${removed[0]} → ${added[0]}` });
                }
              }
            }
          }
        }
      }

      // ── same-named rows (a command squad's veterans): pair each repository row with the dump
      // miniature whose loadout shares the most items with the row's current defaults ──
      for (const [name, loadouts] of derived.defaultsBySharedName) {
        for (const comp of compsByUnit.get(id) ?? []) {
          const rows = comp.models.filter((m) => m.name === name);
          if (rows.length !== loadouts.length) {
            res.notes.push({ id, note: `${name}: ${rows.length} row(s) for ${loadouts.length} distinct dump loadouts — defaults left as they are` });
            continue;
          }
          const overlap = (a: string[], b: string[]) => a.length - multisetDiff(a, b).length;
          const pairs = rows.flatMap((row, r) => loadouts.map((loadout, l) => ({ r, l, score: overlap(row.default_weapon_ids ?? [], loadout) })))
            .sort((a, b) => b.score - a.score || a.r - b.r || a.l - b.l);
          const takenRows = new Set<number>();
          const takenLoadouts = new Set<number>();
          for (const pair of pairs) {
            if (takenRows.has(pair.r) || takenLoadouts.has(pair.l)) continue;
            takenRows.add(pair.r);
            takenLoadouts.add(pair.l);
            const row = rows[pair.r]!;
            const expected = loadouts[pair.l]!;
            const cur = Array.isArray(row.default_weapon_ids) ? row.default_weapon_ids : [];
            if (!sameMultiset(cur, expected)) {
              res.defaultsChanged++;
              res.defaultChanges.push({ id, model: row.name, from: cur, to: expected });
              row.default_weapon_ids = [...expected];
              compsChanged = true;
            }
          }
        }
      }

      // ── split rows (a miniature whose default loadout differs by model): one same-named row
      // per default group, sized by the models it covers. Whole-loadout variants on the old row
      // described the collapsed row and are dropped with it; tiers merge onto rows by name, so a
      // tier naming the split miniature cannot describe its rows and is dropped too ──
      for (const [name, split] of derived.defaultsSplitByModel) {
        for (const comp of compsByUnit.get(id) ?? []) {
          const rows = comp.models.filter((m) => m.name === name);
          if (rows.length !== 1 && rows.length !== split.length) {
            res.notes.push({ id, note: `${name}: ${rows.length} row(s) for ${split.length} default loadouts — defaults left as they are` });
            continue;
          }
          const template = rows[0]!;
          const next = split.map((row, index) => {
            const { loadout_variants: _variants, loadout_variant_budgets: _budgets, default_weapon_ids: _defaults, ...rest } =
              rows.length === split.length ? rows[index]! : template;
            return { ...rest, name, min: row.count, max: row.count, default_weapon_ids: [...row.ids] };
          });
          const changed = rows.length !== next.length || rows.some((row, index) => JSON.stringify(row) !== JSON.stringify(next[index]));
          if (!changed) continue;
          for (let index = 0; index < next.length; index++) {
            const from = rows.length === next.length ? rows[index]!.default_weapon_ids ?? [] : template.default_weapon_ids ?? [];
            if (!sameMultiset(from, next[index]!.default_weapon_ids)) {
              res.defaultsChanged++;
              res.defaultChanges.push({ id, model: name, from, to: next[index]!.default_weapon_ids });
            }
          }
          const at = comp.models.indexOf(template);
          comp.models = [...comp.models.slice(0, at), ...next, ...comp.models.slice(at + 1).filter((m) => m.name !== name)];
          const tiers = comp.tiers as { models?: { name?: string }[] }[] | undefined;
          if (tiers?.some((tier) => tier.models?.some((m) => m.name === name))) {
            delete comp.tiers;
            res.notes.push({ id, note: `${name}: tiers dropped — they name a miniature split into ${next.length} rows` });
          }
          res.notes.push({ id, note: `${name}: split into ${next.length} same-named rows (${split.map((row) => row.count).join(" + ")})` });
          compsChanged = true;
        }
      }

      // ── synthesize per-figure rows the dump lists but the repo collapsed away ──
      // The importer is patch-only on existing rows, so a datasheet whose dump
      // composition has a distinct single-figure miniature (e.g. a Boss Nob) with
      // no matching repo row would otherwise leave that figure's fixed weapon an
      // orphan. Rebuild the composition from the dump's authoritative miniature
      // Synthesize figures that appear in any source tier, not only the default
      // tier. Some valid specialists are 0/0 in one tier and required in another.
      const composition = aggregateComposition(dump, ds.id!);
      const dumpMinis =
        composition.skip === "duplicate-names"
          ? []
          : [...composition.envelope].map(([modelName, counts]) => ({
              name: modelName,
              ...counts,
            }));
      if (dumpMinis.length) {
        for (const comp of compsByUnit.get(id) ?? []) {
          const rec = reconcileModels(comp.models, dumpMinis, derived.defaultsByModel, byId.get(id)!);
          if (!rec) continue;
          for (const n of rec.notes) res.notes.push({ id, note: n });
          if (rec.synthesized.length) {
            res.synthesizedRows += rec.synthesized.length;
            comp.models = rec.models;
            compsChanged = true;
          }
        }
      }

      // ── options → wargear-options for this unit ──
      const built: WargearOptionRecord[] = derived.options.map((o, i) => {
        const rec: WargearOptionRecord = {
          id: `${id}-wgo-mfm-${i + 1}`,
          unit_id: id,
          // faction-scope the rebuilt option to the dir it lands in (Stage A made
          // faction_id required + the lookup key). A shared chassis (e.g.
          // chaos-terminators) thus gets a WE-scoped option here and an EC-scoped
          // one when the EC dir is processed — never a merged cross-faction set.
          faction_id: dir,
          game_version: { ...confirmed },
          is_free: true,
        };
        if (o.replaces) rec.replaces = o.replaces;
        if (o.replacement) rec.replacement = o.replacement;
        if (o.replacement_choice) rec.replacement_choice = o.replacement_choice;
        if (o.model_constraint) rec.model_constraint = o.model_constraint;
        // An option is in its unit's game modes (game-mode-stamps.ts).
        const modes = (byId.get(id) as { game_modes?: string[] } | undefined)?.game_modes;
        if (modes?.length) (rec as WargearOptionRecord & { game_modes?: string[] }).game_modes = [...modes];
        return rec;
      });
      optionsByUnit.set(id, built);
      if (built.length) {
        res.optionsChanged += built.length;
        optsChanged = true;
      }
    }

    // ── MANUAL_DEFAULTS: reviewed always-on weapons appended to a model's defaults
    // (faction → unit → model → ids). Applied here, after the dump pass, so it lands
    // whether or not the dump matched the datasheet, and APPENDS to the model's
    // current default loadout — never dropping a derived or pre-existing weapon.
    for (const unitId of Object.keys(MANUAL_DEFAULTS[dir] ?? {})) {
      for (const comp of compsByUnit.get(unitId) ?? []) {
        for (const m of comp.models) {
          const add = manualDefaults(dir, unitId, m.name, validIds);
          if (!add?.length) continue;
          const cur = Array.isArray(m.default_weapon_ids) ? m.default_weapon_ids : [];
          const merged = [...cur, ...add.filter((x) => !cur.includes(x))];
          if (!sameMultiset(cur, merged)) {
            res.defaultsChanged++;
            res.defaultChanges.push({ id: unitId, model: m.name, from: cur, to: merged });
            m.default_weapon_ids = merged;
            compsChanged = true;
          }
        }
      }
    }
    // Keep each matched unit's weapon vocabulary exactly aligned with the
    // projected defaults and options. This removes stale source-renamed ids while
    // retaining repository ordering for ids that remain reachable.
    for (const unitId of matchedRepoIds) {
      const unit = byId.get(unitId)!;
      const reachable = new Set<string>();
      for (const comp of compsByUnit.get(unitId) ?? []) {
        for (const model of comp.models) {
          for (const itemId of model.default_weapon_ids ?? []) {
            if (weaponEntityIds.has(itemId)) reachable.add(itemId);
          }
          // A whole-loadout variant is a legal build too: its weapons stay declared.
          for (const variant of model.loadout_variants ?? []) {
            for (const itemId of variant.weapon_ids) if (weaponEntityIds.has(itemId)) reachable.add(itemId);
          }
        }
      }
      for (const option of optionsByUnit.get(unitId) ?? []) {
        for (const itemId of option.replaces ?? []) if (weaponEntityIds.has(itemId)) reachable.add(itemId);
        for (const itemId of option.replacement ?? []) if (weaponEntityIds.has(itemId)) reachable.add(itemId);
        for (const group of option.replacement_choice ?? []) {
          for (const itemId of group) if (weaponEntityIds.has(itemId)) reachable.add(itemId);
        }
      }
      const current = unit.weapon_ids ?? [];
      const expected = [
        ...current.filter((itemId) => reachable.has(itemId)),
        ...[...reachable].filter((itemId) => !current.includes(itemId)),
      ];
      if (!sameMultiset(current, expected)) {
        unit.weapon_ids = expected;
        res.weaponIdsChanged++;
        unitsChanged = true;
      }
    }

    // Dump-primary rebuild of wargear-options: replace every matched unit's
    // options with the dump-derived set; keep options for dump-absent units. Built
    // and staged in BOTH modes so the dry-run rehearsal validates the exact array a
    // write would persist (cross-faction id collisions, shadowing, schema breaks).
    if (optsChanged) {
      const kept = wopts.filter((o) => !optionsByUnit.has(o.unit_id));
      const rebuilt = [...kept];
      for (const u of units) {
        const built = optionsByUnit.get(u.id);
        if (built) rebuilt.push(...built);
      }
      staged.push({ path: wpath, value: rebuilt });
    }
    if (compsChanged) staged.push({ path: cpath, value: comps });
    if (unitsChanged) staged.push({ path: upath, value: units });
    if (res.weaponsAdded > 0 || res.weaponNamesChanged > 0) staged.push({ path: weaponsPath, value: weapons });
    if (res.wargearAdded > 0) staged.push({ path: gearPath, value: gear });

    const seenAuto = new Set<string>();
    for (const a of autoResolved) {
      const k = `${a.from}→${a.to}`;
      if (seenAuto.has(k)) continue;
      seenAuto.add(k);
      res.autoResolved.push(a);
    }
    res.autoResolved.sort((a, b) => a.from.localeCompare(b.from));
    for (const u of units) {
      if (!matchedRepoIds.has(u.id)) res.repoOnlyFallback.push(u.id);
    }
    res.repoOnlyFallback.sort();
    res.matchedUnitIds = [...matchedRepoIds].sort();
    res.newInDump.sort();
    res.unresolvedNames.sort((a, b) => a.id.localeCompare(b.id) || a.name.localeCompare(b.name));
    results.push(res);
  }

  if (write && results.some((r) => r.unresolvedNames.length)) {
    if (!fs.existsSync(UNMATCHED_DIR)) fs.mkdirSync(UNMATCHED_DIR, { recursive: true });
    fs.writeFileSync(
      path.join(UNMATCHED_DIR, "unmatched-wargear.json"),
      JSON.stringify(
        results.flatMap((r) => r.unresolvedNames.map((u) => ({ dir: r.dir, ...u }))),
        null,
        2,
      ) + "\n",
    );
  }
  return { dirs: results, staged };
}

/** Context handed to the {@link forEachDirDatasheet} callback for one repo unit. */
export interface DirDatasheetCtx {
  dir: string;
  ds: DatasheetRow;
  unitId: string;
  /** Per-unit resolver (faction aliases + any WEAPON_ALIASES_BY_UNIT override). */
  resolve: (name: string) => string | null;
}

/**
 * Walk every live dump datasheet that maps to an existing repo unit, exactly as
 * {@link runWargear} does — same candidate-dir routing (home faction first,
 * shared-roster fallback), same first-dir-wins dedupe, same per-unit resolver — and
 * invoke `cb` once per (dir, repo unit). The inventory builders below sit on top of
 * this so their dump→repo derivation cannot drift from the reconcile path.
 */
export function forEachDirDatasheet(dump: MfmDump, cb: (ctx: DirDatasheetCtx) => void): void {
  const dirs = repoDirs();
  const byDir = new Map<string, DatasheetRow[]>();
  for (const ds of dump.table("datasheet")) {
    if (isShadowedLegend(dump, ds)) continue;
    for (const dir of candidateDirs(dump, ds)) {
      if (!dirs.has(dir)) continue;
      (byDir.get(dir) ?? byDir.set(dir, []).get(dir)!).push(ds);
    }
  }
  for (const dir of [...dirs].sort()) {
    const upath = path.join(CORE_DIR, dir, "units.json");
    if (!fs.existsSync(upath)) continue;
    const units = readJsonArray<UnitRecord>(upath);
    const wopts = readJsonArray<WargearOptionRecord>(path.join(CORE_DIR, dir, "wargear-options.json"));
    const validIds = dirValidIds(dir, units, wopts);
    const autoResolved: AutoResolution[] = [];
    const resolve = makeResolver(validIds, autoResolved, WEAPON_ALIASES[dir] ?? {});
    const byId = new Map(units.map((u) => [u.id, u]));
    const matchedRepoIds = new Set<string>();
    const dsList = (byDir.get(dir) ?? [])
      .slice()
      .sort((a, b) => homeScore(dump, a, dir) - homeScore(dump, b, dir));
    for (const ds of dsList) {
      const name = dump.enName(ds);
      if (!name) continue;
      const id = unitIdForDatasheet(dump, ds);
      if (!id) continue;
      if (!byId.has(id)) continue; // dump datasheet with no repo unit → caught by unitInventory
      if (matchedRepoIds.has(id)) continue; // first candidate dir wins
      matchedRepoIds.add(id);
      const unitResolve = unitScopedResolver(validIds, autoResolved, dir, id, resolve, weaponOwnerId(dump, id));
      cb({ dir, ds, unitId: id, resolve: unitResolve });
    }
  }
}

/** dir → unit-ids the dump grants ≥1 wargear option (the golden's `wargear_options`
 *  category — catches a repo unit missing its loadout options entirely). */
export function wargearOptionInventory(dump: MfmDump): Map<string, Map<string, GoldenMode>> {
  const out = new Map<string, Map<string, GoldenMode>>();
  forEachDirDatasheet(dump, ({ dir, ds, unitId, resolve }) => {
    if (deriveWargear(dump, ds.id!, resolve).options.length === 0) return;
    const m = out.get(dir) ?? out.set(dir, new Map<string, GoldenMode>()).get(dir)!;
    m.set(unitId, mergeMode(m.get(unitId), modeOfPublication(dump, ds.publicationId)));
  });
  return out;
}

/** dir → unit-ids the dump has a datasheet for (the golden's `unit_compositions`
 *  category — catches a repo unit with no `unit-compositions.json` row). */
export function compositionInventory(dump: MfmDump): Map<string, Map<string, GoldenMode>> {
  const out = new Map<string, Map<string, GoldenMode>>();
  forEachDirDatasheet(dump, ({ dir, ds, unitId }) => {
    const m = out.get(dir) ?? out.set(dir, new Map<string, GoldenMode>()).get(dir)!;
    m.set(unitId, mergeMode(m.get(unitId), modeOfPublication(dump, ds.publicationId)));
  });
  return out;
}

/** dir → weapon repo-ids the dump implies for the dir's units (the golden's `weapons`
 *  category). Every resolved default + option id (covered by construction) plus a
 *  `nameToId` slug for each UNRESOLVED dump weapon — the genuinely-missing ids that
 *  land in `mfm-gaps.json` until authored. The only signal that catches a dump
 *  weapon the repo never references. */
export function weaponInventory(dump: MfmDump): Map<string, Map<string, GoldenMode>> {
  const out = new Map<string, Map<string, GoldenMode>>();
  forEachDirDatasheet(dump, ({ dir, ds, resolve }) => {
    const dw = deriveWargear(dump, ds.id!, resolve);
    const mode = modeOfPublication(dump, ds.publicationId);
    const m = out.get(dir) ?? out.set(dir, new Map<string, GoldenMode>()).get(dir)!;
    const add = (id: string): void => {
      m.set(id, mergeMode(m.get(id), mode));
    };
    for (const ids of dw.defaultsByModel.values()) for (const id of ids) add(id);
    for (const loadouts of dw.defaultsBySharedName.values()) for (const ids of loadouts) for (const id of ids) add(id);
    for (const rows of dw.defaultsSplitByModel.values()) for (const row of rows) for (const id of row.ids) add(id);
    for (const o of dw.options) {
      for (const id of o.replaces ?? []) add(id);
      for (const id of o.replacement ?? []) add(id);
      for (const g of o.replacement_choice ?? []) for (const id of g) add(id);
    }
    for (const u of dw.unresolved) {
      try {
        add(nameToId(u.name));
      } catch {
        /* unsluggable — skip */
      }
    }
  });
  return out;
}

export interface BudgetReport {
  dirs: { dir: string; matched: number; unitsWithBudgets: number; budgets: number }[];
  staged: StagedWrite[];
}

/**
 * Backfill each unit's {@link limitedSetBudgets} onto `units.json` `wargear_budgets`,
 * faction-scoped, **without touching its options** — the shared-allowance caps the
 * roster checker enforces as a per-budget sum. Mirrors {@link runWargear}'s
 * datasheet→repo-unit matching (home-faction first, shared-roster fallback) and
 * resolver so budget item names resolve identically. Field-additive: only
 * `wargear_budgets` changes; a unit with no limited sets has the field removed.
 */
export function runWargearBudgets(dump: MfmDump, onlyDir?: string): BudgetReport {
  const dirs = repoDirs();
  const byDir = new Map<string, DatasheetRow[]>();
  for (const ds of dump.table("datasheet")) {
    if (isShadowedLegend(dump, ds)) continue;
    for (const dir of candidateDirs(dump, ds)) {
      if (!dirs.has(dir)) continue;
      (byDir.get(dir) ?? byDir.set(dir, []).get(dir)!).push(ds);
    }
  }

  const reportDirs: BudgetReport["dirs"] = [];
  const staged: StagedWrite[] = [];
  for (const dir of [...dirs].sort()) {
    if (onlyDir && dir !== onlyDir) continue;
    const upath = path.join(CORE_DIR, dir, "units.json");
    if (!fs.existsSync(upath)) continue;
    const units = readJsonArray<UnitRecord>(upath);
    const byId = new Map(units.map((u) => [u.id, u]));
    const wopts = readJsonArray<WargearOptionRecord>(path.join(CORE_DIR, dir, "wargear-options.json"));

    const validIds = new Set<string>(
      readJsonArray<{ id?: string }>(path.join(CORE_DIR, dir, "weapons.json")).map((w) => w.id ?? ""),
    );
    for (const u of units) for (const id of u.weapon_ids ?? []) validIds.add(id);
    for (const o of wopts) {
      for (const id of o.replaces ?? []) validIds.add(id);
      for (const id of o.replacement ?? []) validIds.add(id);
      for (const g of o.replacement_choice ?? []) for (const id of g) validIds.add(id);
    }
    const autoResolved: AutoResolution[] = [];
    const resolve = makeResolver(validIds, autoResolved, WEAPON_ALIASES[dir] ?? {});

    const dsList = (byDir.get(dir) ?? [])
      .slice()
      .sort((a, b) => homeScore(dump, a, dir) - homeScore(dump, b, dir));
    const matchedRepoIds = new Set<string>();
    let matched = 0;
    let unitsWithBudgets = 0;
    let budgetCount = 0;
    let changed = false;
    for (const ds of dsList) {
      const name = dump.enName(ds);
      if (!name) continue;
      const id = unitIdForDatasheet(dump, ds);
      if (!id) continue;
      const rec = byId.get(id);
      if (!rec || matchedRepoIds.has(id)) continue;
      matchedRepoIds.add(id);
      matched++;

      const unitResolve = unitScopedResolver(validIds, autoResolved, dir, id, resolve, weaponOwnerId(dump, id));
      const budgets = limitedSetBudgets(
        dump,
        ds.id!,
        unitResolve,
        wopts.filter((o) => o.unit_id === id),
      );

      const before = JSON.stringify(rec.wargear_budgets ?? null);
      if (budgets.length) {
        rec.wargear_budgets = budgets;
        unitsWithBudgets++;
        budgetCount += budgets.length;
      } else {
        delete (rec as { wargear_budgets?: unknown }).wargear_budgets;
      }
      if (JSON.stringify(rec.wargear_budgets ?? null) !== before) changed = true;
    }
    if (changed) staged.push({ path: upath, value: units });
    reportDirs.push({ dir, matched, unitsWithBudgets, budgets: budgetCount });
  }
  return { dirs: reportDirs, staged };
}

export interface WargearCost {
  item_id: string;
  cost: number;
}

/**
 * Per-item MFM wargear prices for a datasheet: every priced `wargear_option`
 * row (`points > 0`) across the datasheet's option groups, resolved to its repo
 * item id and charged **per copy** present in the final loadout. This is the
 * authoritative form of the prices the option-level `additional_cost` on
 * wargear-option records cannot express — priced default-loadout items (which
 * have no swap option to hang a cost on, e.g. a Terminator Assault Squad's
 * thunder hammers) and heterogeneous choice groups where only some items in a
 * group cost points (e.g. only the storm shield in a Thunderwolf Cavalry
 * plasma-pistol/storm-shield/boltgun group). It also subsumes the expressible
 * swaps: the dump prices per copy (a swap granting two of an item is two priced
 * rows at the per-item cost, so `additional_cost = n * cost`), so a per-copy sum
 * over the final loadout reproduces those totals too — letting `wargear_costs`
 * be the single per-item price representation.
 *
 * Deduped by repo id: the same item recurs across a checkbox + a stepper group
 * at the same price, and the dump never prices one item two different ways
 * within a datasheet (verified). Sorted by id for deterministic output.
 */
export function pricedWargearItems(
  dump: MfmDump,
  datasheetId: string,
  resolve: (name: string) => string | null,
): WargearCost[] {
  const wiName = dump.byId("wargear_item");
  const woByGroup = dump.groupBy("wargear_option", "wargearOptionGroupId");
  const groups = dump.groupBy("wargear_option_group", "datasheetId").get(datasheetId) ?? [];
  const byItem = new Map<string, number>();
  for (const g of groups) {
    for (const o of woByGroup.get(g.id) ?? []) {
      if (!o.points || o.points <= 0) continue;
      const id = resolve(dump.enName(wiName.get(o.wargearItemId)) ?? "");
      if (!id) continue;
      // Same item can appear in several groups (checkbox + stepper) at the same
      // price; keep the max defensively so a stray lower row can't under-price it.
      const prev = byItem.get(id);
      byItem.set(id, prev == null ? o.points : Math.max(prev, o.points));
    }
  }
  // Equipment drawn as a miniature is priced by the composition that adds it.
  for (const item of datasheetEquipment(dump, datasheetId)) {
    const id = resolve(item.name);
    if (id && item.cost > 0) byItem.set(id, Math.max(byItem.get(id) ?? 0, item.cost));
  }
  return [...byItem.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([item_id, cost]) => ({ item_id, cost }));
}

export interface WargearCostsReport {
  dirs: { dir: string; matched: number; unitsWithCosts: number; costs: number; strippedAdditionalCost: number }[];
  staged: StagedWrite[];
}

/**
 * Backfill each unit's {@link pricedWargearItems} onto `units.json`
 * `wargear_costs`, faction-scoped — the per-item MFM prices consumers charge per
 * copy in the final loadout. Mirrors {@link runWargear}'s datasheet→repo-unit
 * matching (home-faction first, shared-roster fallback) and resolver so item
 * names resolve to the same ids the loadout uses. Field-additive on units.json:
 * only `wargear_costs` changes; a unit with no priced wargear has the field
 * removed.
 *
 * Because `wargear_costs` is the single per-item price representation (it
 * subsumes the expressible swaps the interim option-level `additional_cost`
 * carried), this pass also **strips** any `additional_cost` from the dir's
 * wargear-options.json in the same write — retiring the redundant encoding so no
 * consumer can double-charge. The `additional_cost` field remains in the schema
 * (additive-optional) but is no longer populated.
 */
export function runWargearCosts(dump: MfmDump, onlyDir?: string): WargearCostsReport {
  const dirs = repoDirs();
  const byDir = new Map<string, DatasheetRow[]>();
  for (const ds of dump.table("datasheet")) {
    if (isShadowedLegend(dump, ds)) continue;
    for (const dir of candidateDirs(dump, ds)) {
      if (!dirs.has(dir)) continue;
      (byDir.get(dir) ?? byDir.set(dir, []).get(dir)!).push(ds);
    }
  }

  const reportDirs: WargearCostsReport["dirs"] = [];
  const staged: StagedWrite[] = [];
  for (const dir of [...dirs].sort()) {
    if (onlyDir && dir !== onlyDir) continue;
    const upath = path.join(CORE_DIR, dir, "units.json");
    const wpath = path.join(CORE_DIR, dir, "wargear-options.json");
    if (!fs.existsSync(upath)) continue;
    const units = readJsonArray<UnitRecord>(upath);
    const byId = new Map(units.map((u) => [u.id, u]));
    const wopts = readJsonArray<WargearOptionRecord>(wpath);

    // A priced item can be non-weapon wargear the unit carries (e.g. the Banner of
    // Macragge on the Chapter Ancient): those live in `wargear.json` and the model's
    // `default_weapon_ids`, not `weapons.json`. Extend the pricing vocabulary with both
    // so such items resolve — the weapon reconcile's narrower `dirValidIds` never sees them.
    const validIds = dirValidIds(dir, units, wopts);
    for (const w of readJsonArray<{ id?: string }>(path.join(CORE_DIR, dir, "wargear.json"))) {
      if (w.id) validIds.add(w.id);
    }
    for (const c of readJsonArray<CompRecord>(path.join(CORE_DIR, dir, "unit-compositions.json"))) {
      for (const m of c.models ?? []) for (const id of m.default_weapon_ids ?? []) validIds.add(id);
    }
    const autoResolved: AutoResolution[] = [];
    const resolve = makeResolver(validIds, autoResolved, WEAPON_ALIASES[dir] ?? {});

    const dsList = (byDir.get(dir) ?? [])
      .slice()
      .sort((a, b) => homeScore(dump, a, dir) - homeScore(dump, b, dir));
    const matchedRepoIds = new Set<string>();
    let matched = 0;
    let unitsWithCosts = 0;
    let costCount = 0;
    let unitsChanged = false;
    for (const ds of dsList) {
      const name = dump.enName(ds);
      if (!name) continue;
      const id = unitIdForDatasheet(dump, ds);
      if (!id) continue;
      const rec = byId.get(id);
      if (!rec || matchedRepoIds.has(id)) continue;
      matchedRepoIds.add(id);
      matched++;

      const unitResolve = unitScopedResolver(validIds, autoResolved, dir, id, resolve, weaponOwnerId(dump, id));
      const costs = pricedWargearItems(dump, ds.id!, unitResolve);

      const before = JSON.stringify(rec.wargear_costs ?? null);
      if (costs.length) {
        rec.wargear_costs = costs;
        unitsWithCosts++;
        costCount += costs.length;
      } else {
        delete (rec as { wargear_costs?: unknown }).wargear_costs;
      }
      if (JSON.stringify(rec.wargear_costs ?? null) !== before) unitsChanged = true;
    }

    // Retire the interim option-level `additional_cost` — `wargear_costs` is now
    // the single per-item price source, so leaving these would double-charge.
    let stripped = 0;
    let optsChanged = false;
    for (const o of wopts) {
      if (o.additional_cost != null) {
        delete (o as { additional_cost?: unknown }).additional_cost;
        stripped++;
        optsChanged = true;
      }
    }

    if (unitsChanged) staged.push({ path: upath, value: units });
    if (optsChanged) staged.push({ path: wpath, value: wopts });
    reportDirs.push({ dir, matched, unitsWithCosts, costs: costCount, strippedAdditionalCost: stripped });
  }
  return { dirs: reportDirs, staged };
}

export interface CompNamesReport {
  dirs: { dir: string; matched: number; rowsRenamed: number; unitsRebuilt: number; unitsCreated: number }[];
  skipped: { dir: string; id: string; reason: string }[];
  notes: { dir: string; id: string; note: string }[];
  staged: StagedWrite[];
}

/**
 * The weapon ids a composition rebuild leaves unreached: old default (and dropped-row variant)
 * ids that neither the rebuilt rows nor the unit's wargear options still carry. A kept row
 * reaches the dump's defaults when the dump prints any, since they replace the row's old
 * ones, else its old defaults; a dropped row's defaults and whole-loadout variants go with it.
 */
export function strandedByRebuild(
  models: readonly CompModel[],
  view: readonly { name: string; defaults: readonly string[] | undefined }[],
  unitOptions: readonly Pick<WargearOptionRecord, "replaces" | "replacement" | "replacement_choice">[],
): string[] {
  const oldByNorm = new Map(models.map((m) => [normModelName(m.name), m]));
  const kept = new Set<string>();
  for (const d of view) {
    const old = oldByNorm.get(normModelName(d.name));
    for (const wid of d.defaults?.length ? d.defaults : old?.default_weapon_ids ?? []) kept.add(wid);
    for (const variant of old?.loadout_variants ?? []) for (const wid of variant.weapon_ids) kept.add(wid);
  }
  for (const o of unitOptions) {
    for (const wid of o.replaces ?? []) kept.add(wid);
    for (const wid of o.replacement ?? []) kept.add(wid);
    for (const g of o.replacement_choice ?? []) for (const wid of g) kept.add(wid);
  }
  const inView = (m: CompModel): boolean => view.some((d) => normModelName(d.name) === normModelName(m.name));
  const candidates = models.flatMap((m) =>
    inView(m)
      ? (m.default_weapon_ids ?? [])
      : [...(m.default_weapon_ids ?? []), ...(m.loadout_variants ?? []).flatMap((variant) => variant.weapon_ids)],
  );
  return [...new Set(candidates.filter((wid) => !kept.has(wid)))].sort();
}

/**
 * Align each unit's composition **model rows** to its home-faction dump view —
 * the dump is authoritative for row names, counts, and per-model defaults, and
 * the options' `model_name` (which the eligible-model clamp keys on) comes from
 * the same dump miniatures, so a diverged composition breaks the clamp AND the
 * loadout maths.
 *
 * Three escalating paths per unit:
 *   1. **Rename** — the repo rows correspond 1:1 to the dump view (same row
 *      count, same `min`/`max` sequence): only `name` changes.
 *   2. **Rebuild** — the rows diverge (a stale 10e shape like Cultist Mob's
 *      autogun row, phantom variant rows like the Horrors' Iridescent/Brimstone,
 *      a missing 2-sergeant tier row): the model list is rebuilt from the dump's
 *      composition — dump name/min/max, defaults from the dump base loadout —
 *      preserving `base_size_mm`/`is_leader_model` (and any other hand-authored
 *      field) from the old row when one maps by normalized name, else inheriting
 *      the siblings' uniform base and the singleton-leader heuristic.
 *   3. **Skip** — the dump view itself repeats a display name (the kill-team
 *      per-slot shape, e.g. Decimus' five distinct "Deathwatch Veteran" rows):
 *      the repo's one-row-per-name model cannot express it; reported untouched.
 */
export function runCompositionNames(dump: MfmDump, onlyDir?: string): CompNamesReport {
  const dirs = repoDirs();
  const byDir = new Map<string, DatasheetRow[]>();
  for (const ds of dump.table("datasheet")) {
    if (isShadowedLegend(dump, ds)) continue;
    for (const dir of candidateDirs(dump, ds)) {
      if (!dirs.has(dir)) continue;
      (byDir.get(dir) ?? byDir.set(dir, []).get(dir)!).push(ds);
    }
  }

  const reportDirs: CompNamesReport["dirs"] = [];
  const skipped: CompNamesReport["skipped"] = [];
  const notes: CompNamesReport["notes"] = [];
  const staged: StagedWrite[] = [];
  for (const dir of [...dirs].sort()) {
    if (onlyDir && dir !== onlyDir) continue;
    const cpath = path.join(CORE_DIR, dir, "unit-compositions.json");
    if (!fs.existsSync(cpath)) continue;
    const comps = readJsonArray<CompRecord>(cpath);
    const compsByUnit = new Map<string, CompRecord[]>();
    for (const c of comps)
      (compsByUnit.get(c.unit_id) ?? compsByUnit.set(c.unit_id, []).get(c.unit_id)!).push(c);

    // Resolver mirroring runWargearBudgets, so rebuilt defaults resolve
    // identically to the wargear pass.
    const upath = path.join(CORE_DIR, dir, "units.json");
    const units = fs.existsSync(upath) ? readJsonArray<UnitRecord>(upath) : [];
    const wopts = readJsonArray<WargearOptionRecord>(path.join(CORE_DIR, dir, "wargear-options.json"));
    const validIds = dirValidIds(dir, units, wopts);
    const autoResolved: AutoResolution[] = [];
    const resolve = makeResolver(validIds, autoResolved, WEAPON_ALIASES[dir] ?? {});
    const unitById = new Map(units.map((u) => [u.id, u]));

    const dsList = (byDir.get(dir) ?? [])
      .slice()
      .sort((a, b) => homeScore(dump, a, dir) - homeScore(dump, b, dir));
    const matchedRepoIds = new Set<string>();
    let matched = 0;
    let rowsRenamed = 0;
    let unitsRebuilt = 0;
    let unitsCreated = 0;
    let changed = false;
    let unitsFileChanged = false;
    for (const ds of dsList) {
      const name = dump.enName(ds);
      if (!name) continue;
      const id = unitIdForDatasheet(dump, ds);
      if (!id) continue;
      // A unit with no composition yet (a freshly seeded datasheet) gets one built below.
      if (matchedRepoIds.has(id) || (!compsByUnit.has(id) && !unitById.has(id))) continue;
      matchedRepoIds.add(id);
      matched++;
      // Per-model flags (miniature.excludedFromEnhancements, the Warlord flags),
      // authoritative and matched by model name: set on the matching row, cleared
      // when the dump drops it. Runs before the composition rebuild, which skips
      // datasheets with no composition rows (Sir Hekhtur).
      const flagged = flaggedModelNames(dump, ds.id!);
      // Which unit profile each row prints (`profile_name`), from the statlines the dump shows.
      const sources = statlineSources(dump, ds.id!);
      const unitProfiles = ((unitById.get(id) as { profiles?: { name?: string }[] } | undefined)?.profiles ?? []);
      const profileNames = new Set(unitProfiles.map((p) => p.name).filter((n): n is string => !!n));
      for (const comp of compsByUnit.get(id) ?? []) {
        for (const row of comp.models) {
          if (applyModelFlags(row, flagged)) changed = true;
          if (applyStatlineSource(row as never, sources, profileNames)) changed = true;
        }
      }
      const agg = aggregateComposition(dump, ds.id!);
      if (agg.skip === "duplicate-names") {
        skipped.push({ dir, id, reason: "kill-team duplicate-name shape — cannot rebuild" });
        continue;
      }
      const view = [...agg.envelope].map(([modelName, counts]) => ({
        name: modelName,
        ...counts,
      }));
      if (!view.length) continue;
      const unitResolve = unitScopedResolver(validIds, autoResolved, dir, id, resolve, weaponOwnerId(dump, id));
      const { byName: defaultsByModel, splitByName } = deriveDefaults(dump, ds.id!, unitResolve, [], []);
      // Reviewed always-on additions ride on top of the dump defaults, exactly
      // as runWargear applies them (a refresh must not drop a support turret).
      const withManual = (rowName: string, ids: string[] | undefined): string[] | undefined => {
        const add = manualDefaults(dir, weaponOwnerId(dump, id), rowName, validIds);
        if (!ids?.length) return add.length ? [...add] : ids;
        return [...ids, ...add.filter((x) => !ids.includes(x))];
      };
      if (!compsByUnit.has(id)) {
        // **Create** — the unit exists but no composition does: build one from the dump
        // view as a rebuild would, counts from the all-tiers envelope (composition-tiers
        // then adds the tiers), carrying the unit's faction and game modes.
        const unit = unitById.get(id)!;
        const models: CompModel[] = view.map((d) => {
          const env = agg.envelope.get(d.name);
          const row: CompModel = { name: d.name, min: env?.min ?? d.min, max: env?.max ?? d.max };
          row.is_leader_model = view.length > 1 && d.max === 1 && view.some((x) => x.name !== d.name && x.max > 1);
          const def = withManual(d.name, defaultsByModel.get(d.name));
          if (def?.length) row.default_weapon_ids = def;
          applyModelFlags(row, flagged);
          return row;
        });
        const modes = (unit as { game_modes?: string[] }).game_modes;
        comps.push({
          unit_id: id,
          faction_id: (unit as { faction_id?: string }).faction_id ?? dir,
          models,
          game_version: { ...currentGameVersion(dump) },
          ...(modes?.length ? { game_modes: [...modes] } : {}),
        });
        compsByUnit.set(id, []);
        unitsCreated++;
        changed = true;
        continue;
      }
      for (const comp of compsByUnit.get(id) ?? []) {
        // Names map cleanly onto the dump view (identical, or drifting only by
        // pluralisation/punctuation) → rename + refresh defaults, leaving the
        // counts alone: composition-tiers owns min/max (it sets the envelope,
        // which deliberately differs from the default view — comparing counts
        // here would re-flag every tiered unit as diverged on each run).
        const rowNames = comp.models.map((m) => m.name);
        let mapped = matchNamesNormalized(rowNames, view.map((d) => d.name));
        // Same-named split rows (runWargear: one row per default group of a miniature) are
        // one dump miniature; map them by name. Their defaults stay with runWargear, since
        // `defaultsByModel` carries no single loadout for a split name.
        const unique = [...new Set(rowNames)];
        const repeats = (name: string) => rowNames.filter((n) => n === name).length;
        if (!mapped && unique.length < rowNames.length && unique.every((n) => repeats(n) === 1 || splitByName.get(n)?.length === repeats(n))) {
          const byUnique = matchNamesNormalized(unique, view.map((d) => d.name));
          if (byUnique) mapped = rowNames.map((n) => byUnique[unique.indexOf(n)]!);
        }
        if (mapped) {
          for (let i = 0; i < comp.models.length; i++) {
            if (comp.models[i].name !== mapped[i]) {
              comp.models[i].name = mapped[i];
              rowsRenamed++;
              changed = true;
            }
          }
          // Refresh defaults from the dump — but never strand a weapon only the
          // old defaults reached (The Silent King's sceptre is hand-authored;
          // the dump base group doesn't carry it): a row whose replacement
          // would orphan keeps its current defaults.
          const proposed = comp.models.map((m) =>
            withManual(m.name, defaultsByModel.get(m.name)),
          );
          const reachable = new Set<string>();
          proposed.forEach((def, i) => {
            for (const wid of def?.length ? def : comp.models[i].default_weapon_ids ?? []) {
              reachable.add(wid);
            }
          });
          for (const o of wopts) {
            if (o.unit_id !== id) continue;
            for (const wid of o.replaces ?? []) reachable.add(wid);
            for (const wid of o.replacement ?? []) reachable.add(wid);
            for (const g of o.replacement_choice ?? []) for (const wid of g) reachable.add(wid);
          }
          const unitWeapons = new Set(unitById.get(id)?.weapon_ids ?? []);
          for (let i = 0; i < comp.models.length; i++) {
            const def = proposed[i];
            if (!def?.length || sameMultiset(comp.models[i].default_weapon_ids ?? [], def)) continue;
            const strands = (comp.models[i].default_weapon_ids ?? []).some(
              (wid) => unitWeapons.has(wid) && !reachable.has(wid),
            );
            if (strands) {
              notes.push({
                dir,
                id,
                note: `kept "${comp.models[i].name}" defaults — dump refresh would orphan a weapon only they reach`,
              });
              continue;
            }
            comp.models[i].default_weapon_ids = def;
            changed = true;
          }
          continue;
        }

        // Names don't map → genuinely diverged shape (stale rows, phantom
        // variants, missing figures) → rebuild from the dump view, counts from
        // the all-tiers envelope so composition-tiers agrees.
        const oldByNorm = new Map(comp.models.map((m) => [normModelName(m.name), m]));

        // Dropping a repo-only row must not orphan a weapon it alone reaches
        // (kill-team weapon-variant rows at min 0, the Horrors' split weapons):
        // such units model MORE than the dump's default view — skip, report.
        const stranded = strandedByRebuild(
          comp.models,
          view.map((d) => ({ name: d.name, defaults: withManual(d.name, defaultsByModel.get(d.name)) })),
          wopts.filter((o) => o.unit_id === id),
        );
        if (stranded.length) {
          // The dump arbitrates: a stranded id the dump's datasheet KNOWS is a
          // deliberately-richer repo modeling (kill-team weapon-variant rows) —
          // keep the skip. One the dump has NO trace of is stale residue from an
          // earlier edition's loadout — drop it from `weapon_ids` and rebuild.
          const dsItemIds = new Set<string>();
          const woByGroup = dump.groupBy("wargear_option", "wargearOptionGroupId");
          for (const g of dump.groupBy("wargear_option_group", "datasheetId").get(ds.id!) ?? []) {
            for (const o of woByGroup.get(g.id) ?? []) {
              const wid = unitResolve(dump.enName(dump.byId("wargear_item").get(o.wargearItemId)) ?? "");
              if (wid) dsItemIds.add(wid);
            }
          }
          const dumpKnown = stranded.filter((wid) => dsItemIds.has(wid));
          if (dumpKnown.length) {
            skipped.push({
              dir,
              id,
              reason: `rebuild would orphan ${dumpKnown.join(", ")} — repo models more than the dump's default view`,
            });
            continue;
          }
          const unit = unitById.get(id);
          if (unit?.weapon_ids?.some((wid) => stranded.includes(wid))) {
            unit.weapon_ids = unit.weapon_ids.filter((wid) => !stranded.includes(wid));
            unitsFileChanged = true;
            notes.push({
              dir,
              id,
              note: `dropped stale weapon_ids the dump datasheet has no trace of: ${stranded.join(", ")}`,
            });
          }
        }
        const sibBases = comp.models
          .map((m) => (m as { base_size_mm?: BaseSize }).base_size_mm)
          .filter((b): b is BaseSize => !!b);
        const uniform =
          sibBases.length &&
          sibBases.every((b) => JSON.stringify(b) === JSON.stringify(sibBases[0]))
            ? sibBases[0]
            : (unitById.get(id) as { base_size_mm?: BaseSize } | undefined)?.base_size_mm;

        const rebuilt: CompModel[] = view.map((d) => {
          const env = agg.envelope.get(d.name);
          const min = env?.min ?? d.min;
          const max = env?.max ?? d.max;
          const old = oldByNorm.get(normModelName(d.name));
          const row: CompModel = old ? { ...old, name: d.name, min, max } : { name: d.name, min, max };
          if (!old) {
            row.is_leader_model = d.max === 1 && view.some((x) => x.name !== d.name && x.max > 1);
            if (uniform) (row as { base_size_mm?: BaseSize }).base_size_mm = uniform;
          }
          const def = withManual(d.name, defaultsByModel.get(d.name));
          if (def?.length) row.default_weapon_ids = def;
          return row;
        });
        const droppedRows = comp.models.filter(
          (m) => !view.some((d) => normModelName(d.name) === normModelName(m.name)),
        );
        if (droppedRows.length) {
          notes.push({
            dir,
            id,
            note: `rebuild dropped repo-only row(s): ${droppedRows.map((m) => m.name).join(", ")}`,
          });
        }
        comp.models = rebuilt;
        unitsRebuilt++;
        changed = true;
      }
    }
    if (changed) staged.push({ path: cpath, value: comps });
    if (unitsFileChanged) staged.push({ path: upath, value: units });
    reportDirs.push({ dir, matched, rowsRenamed, unitsRebuilt, unitsCreated });
  }
  return { dirs: reportDirs, skipped, notes, staged };
}

export interface CompTiersReport {
  dirs: { dir: string; matched: number; unitsTiered: number; rowsAdjusted: number; modelCountResynced: number; maxModelCountSynced: number; modesStamped: number }[];
  skipped: { dir: string; id: string; reason: string }[];
  notes: { dir: string; id: string; note: string }[];
  staged: StagedWrite[];
}

/** Singular/plural- and punctuation-insensitive normal form for model-name matching. */
function normModelName(s: string): string {
  return s
    .toLowerCase()
    .replace(/[’'.\-]/g, "")
    .replace(/s\b/g, "") // drop trailing plural 's' on each word
    .replace(/\s+/g, "");
}

/**
 * Recover the repo→dump model-name mapping when names drift only by pluralisation
 * or punctuation (e.g. repo "Termagants" / "Allarus Custodians" vs dump "Termagant"
 * / "Allarus Custodian"). Returns the dump names in repo-row order iff the two name
 * sets form a clean bijection under {@link normModelName}; `null` otherwise — a
 * genuine GW rename ("Cadian Shock Trooper" → "Shock Trooper") or a different row
 * count is left untouched and reported, never auto-mapped onto the wrong figure.
 */
function matchNamesNormalized(repoNames: string[], dumpNames: string[]): string[] | null {
  if (repoNames.length !== dumpNames.length) return null;
  const byNorm = new Map<string, string>();
  for (const e of dumpNames) {
    const k = normModelName(e);
    if (byNorm.has(k)) return null; // ambiguous dump side
    byNorm.set(k, e);
  }
  const used = new Set<string>();
  const out: string[] = [];
  for (const rn of repoNames) {
    const e = byNorm.get(normModelName(rn));
    if (!e || used.has(e)) return null;
    used.add(e);
    out.push(e);
  }
  return out;
}

/**
 * Set each unit's discrete composition **tiers** and corrected `models[]` envelope
 * from the GW dump's full {@link aggregateComposition} (all `unit_composition` rows,
 * not just the default). Replaces the backed-out `points[].models` heuristic, which
 * could not represent units whose size scales across more than one row (Neurogaunts).
 *
 * Conservative — mirrors {@link runCompositionNames}: a unit is touched only when
 * the repo composition maps 1:1 to the dump tiers (same set of model-row names) and
 * the dump has no kill-team duplicate-name shape. Per matched unit it writes
 * `tiers[]` (rows ordered to match `models[]`), sets each `models[]` row's min/max
 * to the aggregate envelope, and re-syncs `units.json` `model_count` to the tier
 * span `{min: min Σtier-min, max: max Σtier-max}`. Everything else is preserved.
 */
/**
 * Copy a unit's `game_modes` onto the unit's compositions in the same faction file, so a
 * Combat Patrol unit's composition is Combat Patrol too and a game-mode view lists the two
 * together. A unit without `game_modes` leaves its composition's authored modes alone.
 * Returns how many compositions changed.
 */
export function stampCompositionGameModes(
  comps: { unit_id: string; [k: string]: unknown }[],
  unitsById: ReadonlyMap<string, object>,
): number {
  let stamped = 0;
  for (const comp of comps) {
    const unit = unitsById.get(comp.unit_id) as { game_modes?: unknown } | undefined;
    const modes = unit?.game_modes;
    if (!Array.isArray(modes) || modes.length === 0) continue;
    if (JSON.stringify(comp.game_modes ?? null) === JSON.stringify(modes)) continue;
    comp.game_modes = [...(modes as string[])];
    stamped++;
  }
  return stamped;
}

/** Set or clear a unit's `max_model_count` to the datasheet's `maxModelCount`; true when it changed. */
export function syncMaxModelCount(unit: { max_model_count?: number }, maxModelCount: number | null): boolean {
  if ((unit.max_model_count ?? null) === maxModelCount) return false;
  if (maxModelCount === null) delete unit.max_model_count;
  else unit.max_model_count = maxModelCount;
  return true;
}

export function runCompositionTiers(dump: MfmDump, onlyDir?: string): CompTiersReport {
  const dirs = repoDirs();
  const byDir = new Map<string, DatasheetRow[]>();
  for (const ds of dump.table("datasheet")) {
    if (isShadowedLegend(dump, ds)) continue;
    for (const dir of candidateDirs(dump, ds)) {
      if (!dirs.has(dir)) continue;
      (byDir.get(dir) ?? byDir.set(dir, []).get(dir)!).push(ds);
    }
  }

  const reportDirs: CompTiersReport["dirs"] = [];
  const skipped: CompTiersReport["skipped"] = [];
  const notes: CompTiersReport["notes"] = [];
  const staged: StagedWrite[] = [];
  for (const dir of [...dirs].sort()) {
    if (onlyDir && dir !== onlyDir) continue;
    const cpath = path.join(CORE_DIR, dir, "unit-compositions.json");
    const upath = path.join(CORE_DIR, dir, "units.json");
    if (!fs.existsSync(cpath)) continue;
    const comps = readJsonArray<CompRecord & { tiers?: { models: DumpTier }[] }>(cpath);
    const compsByUnit = new Map<string, (CompRecord & { tiers?: { models: DumpTier }[] })[]>();
    for (const c of comps)
      (compsByUnit.get(c.unit_id) ?? compsByUnit.set(c.unit_id, []).get(c.unit_id)!).push(c);
    const units = readJsonArray<UnitRecord & { model_count?: { min: number; max: number }; max_model_count?: number }>(upath);
    const unitsById = new Map(units.map((u) => [u.id, u]));
    const byMfmId = new Map(
      units.flatMap((unit) =>
        (unit.external_refs ?? [])
          .filter((ref) => ref.namespace === "mfm" && !!ref.id)
          .map((ref) => [ref.id!, unit.id] as const),
      ),
    );
    const dsList = [
      ...new Map(
        [
          ...(byDir.get(dir) ?? []),
          ...dump.table("datasheet").filter((ds) => !!ds.id && byMfmId.has(ds.id)),
        ].map((ds) => [ds.id!, ds] as const),
      ).values(),
    ].sort(datasheetPreference(dump, dir));
    const matchedRepoIds = new Set<string>();
    let matched = 0;
    let unitsTiered = 0;
    let rowsAdjusted = 0;
    let modelCountResynced = 0;
    let maxModelCountSynced = 0;
    let compsChanged = false;
    let unitsChanged = false;
    for (const ds of dsList) {
      const name = dump.enName(ds);
      if (!name) continue;
      const id = datasheetUnitId(dump, ds, name, unitsById, byMfmId);
      if (!id) continue;
      if (matchedRepoIds.has(id) || !compsByUnit.has(id)) continue;
      matchedRepoIds.add(id);
      matched++;
      const u = unitsById.get(id);
      // The datasheet's own model cap, which a composition whose row maxima sum higher obeys.
      if (u && syncMaxModelCount(u, ds.maxModelCount)) {
        maxModelCountSynced++;
        unitsChanged = true;
      }
      const agg = aggregateComposition(dump, ds.id!);
      if (agg.skip) {
        skipped.push({ dir, id, reason: `dump composition has duplicate model names (kill-team shape)` });
        continue;
      }
      if (!agg.tiers.length) continue;


      const envNames = new Set(agg.envelope.keys());

      for (const comp of compsByUnit.get(id) ?? []) {
        const matches = (ns: string[]) => ns.length === envNames.size && ns.every((n) => envNames.has(n));
        let names = comp.models.map((m) => m.name);
        if (!matches(names)) {
          // Drifted names: recover plural/punctuation drift via a normalized bijection.
          const recovered = matchNamesNormalized(names, [...envNames]);
          if (recovered && matches(recovered)) names = recovered;
        }
        if (!matches(names)) {
          skipped.push({ dir, id, reason: `repo model names ≠ dump tier names (${[...new Set(comp.models.map((m) => m.name))].sort().join(", ")})` });
          continue;
        }
        // Adopt the (possibly recovered) dump names so the envelope/tier keys align.
        comp.models.forEach((m, i) => {
          if (m.name !== names[i]) {
            m.name = names[i];
            rowsAdjusted++;
            compsChanged = true;
          }
        });
        // Corrected envelope on each models[] row.
        for (const m of comp.models) {
          const e = agg.envelope.get(m.name)!;
          if (m.min !== e.min || m.max !== e.max) {
            m.min = e.min;
            m.max = e.max;
            rowsAdjusted++;
            compsChanged = true;
          }
        }
        // Discrete tiers, each listing only the figures it contains (a tier omits a
        // figure the dump lists at 0/0 there), ordered to match models[] order.
        const tiers = agg.tiers.map((tier) => {
          const byName = new Map(tier.map((r) => [r.name, r]));
          return {
            models: comp.models.filter((m) => byName.has(m.name)).map((m) => ({ ...byName.get(m.name)! })),
          };
        });
        if (JSON.stringify(comp.tiers ?? null) !== JSON.stringify(tiers)) {
          comp.tiers = tiers;
          unitsTiered++;
          compsChanged = true;
        }
        // Re-sync the unit's model_count to the tier span, capped by the datasheet's model cap.
        const span = {
          min: Math.min(...agg.tiers.map((t) => t.reduce((s, r) => s + r.min, 0))),
          max: Math.min(
            Math.max(...agg.tiers.map((t) => t.reduce((s, r) => s + r.max, 0))),
            ds.maxModelCount ?? Number.POSITIVE_INFINITY,
          ),
        };
        if (u) {
          const before = JSON.stringify(u.model_count ?? null);
          if (before !== JSON.stringify(span)) {
            u.model_count = span;
            modelCountResynced++;
            unitsChanged = true;
          }
        }
      }
    }
    // Every composition, matched or not, carries its unit's game modes.
    const modesStamped = stampCompositionGameModes(comps, unitsById);
    if (modesStamped > 0) compsChanged = true;
    if (compsChanged) staged.push({ path: cpath, value: comps });
    if (unitsChanged) staged.push({ path: upath, value: units });
    reportDirs.push({ dir, matched, unitsTiered, rowsAdjusted, modelCountResynced, maxModelCountSynced, modesStamped });
  }
  return { dirs: reportDirs, skipped, notes, staged };
}

export function buildWargearReport(report: WargearReport, write: boolean): string {
  const { dirs } = report;
  const sum = (f: (d: DirWargearResult) => number) => dirs.reduce((a, d) => a + f(d), 0);
  const L: string[] = [];
  L.push(`# MFM wargear — ${write ? "APPLIED" : "DRY RUN"}`);
  L.push("");
  L.push("Dump-primary `default_weapon_ids` + wargear-options. BSData retained only for");
  L.push("dump-absent (repo-only) units. Unresolved weapon names are triaged, never guessed.");
  L.push("");
  L.push("| Dir | Matched | Options | Defaults Δ | Weapon ids Δ | Weapon names Δ | Weapons + | Wargear + | Synth | Unresolved | Fuzzy | Notes | New-in-dump | Repo-only (fallback) |");
  L.push("|---|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|");
  for (const d of dirs.filter((d) => d.matched || d.repoOnlyFallback.length)) {
    L.push(
      `| ${d.dir} | ${d.matched} | ${d.optionsChanged} | ${d.defaultsChanged} | ${d.weaponIdsChanged} | ${d.weaponNamesChanged} | ${d.weaponsAdded} | ${d.wargearAdded} | ${d.synthesizedRows} | ${d.unresolvedNames.length} | ${d.autoResolved.length} | ${d.notes.length} | ${d.newInDump.length} | ${d.repoOnlyFallback.length} |`,
    );
  }
  L.push(
    `| **TOTAL** | **${sum((d) => d.matched)}** | **${sum((d) => d.optionsChanged)}** | **${sum((d) => d.defaultsChanged)}** | **${sum((d) => d.weaponIdsChanged)}** | **${sum((d) => d.weaponNamesChanged)}** | **${sum((d) => d.weaponsAdded)}** | **${sum((d) => d.wargearAdded)}** | **${sum((d) => d.synthesizedRows)}** | **${sum((d) => d.unresolvedNames.length)}** | **${sum((d) => d.autoResolved.length)}** | **${sum((d) => d.notes.length)}** | **${sum((d) => d.newInDump.length)}** | **${sum((d) => d.repoOnlyFallback.length)}** |`,
  );
  L.push("");
  for (const d of dirs) {
    if (
      !d.defaultChanges.length &&
      !d.unresolvedNames.length &&
      !d.notes.length &&
      !d.autoResolved.length
    ) continue;
    L.push(`## ${d.dir}`);
    if (d.defaultChanges.length) {
      L.push("", "**Default loadout changes:**");
      d.defaultChanges.forEach((change) =>
        L.push(
          `- ${change.id} / ${change.model}: ${JSON.stringify(change.from)} → ${JSON.stringify(change.to)}`,
        ),
      );
    }
    if (d.autoResolved.length) {
      L.push("", "**Fuzzy-resolved spelling drift (GW name → repo id, edit-distance ≤1):**");
      d.autoResolved.forEach((a) => L.push(`- \`${a.name}\` → \`${a.to}\` (was \`${a.from}\`)`));
    }
    if (d.unresolvedNames.length) {
      L.push("", "**Unresolved weapon names (no repo id — option/default incomplete):**");
      const byName = new Map<string, Set<string>>();
      for (const u of d.unresolvedNames) (byName.get(u.name) ?? byName.set(u.name, new Set()).get(u.name)!).add(u.id);
      for (const [name, units] of [...byName].sort()) L.push(`- \`${name}\` — ${[...units].sort().join(", ")}`);
    }
    if (d.notes.length) {
      L.push("", "**Notes (cap approximations / alternates):**");
      d.notes.forEach((n) => L.push(`- ${n.id}: ${n.note}`));
    }
    L.push("");
  }
  return L.join("\n") + "\n";
}
