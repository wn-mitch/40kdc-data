import { scenarioContext, type Scenario } from "./scenario.js";
import { listLeverIds, type GridFlags, type ListUnit } from "./list-grid.js";
import {
  Dataset,
  tryImportRoster,
  type AdapterTrial,
  type EngineContext,
  type Roster,
  type RosterFormat,
  type Buff,
  type Phase,
} from "@alpaca-software/40kdc-data";

/** The embedded 40kdc dataset — built once and shared by every pane. */
export const ds: Dataset = Dataset.embedded();

export type TargetMode = "manual" | "dataset" | "roster";

export interface ManualTarget {
  T: number;
  Sv: number;
  invuln: number | null;
  W: number;
  modelCount: number;
  fnp: number | null;
  keywords: string[];
}

export const DEFAULT_TARGET: ManualTarget = {
  T: 4,
  Sv: 3,
  invuln: null,
  W: 2,
  modelCount: 5,
  fnp: null,
  keywords: [],
};

export type PhaseChoice = Extract<Phase, "shooting" | "fight">;
export const PHASE_CHOICES: PhaseChoice[] = ["shooting", "fight"];

/** Which weapon type can fire in a given phase: shooting → ranged, fight → melee. */
export function weaponTypeForPhase(p: PhaseChoice): "ranged" | "melee" {
  return p === "fight" ? "melee" : "ranged";
}

export interface ContextFlags {
  attackerStationary: boolean;
  withinHalfRange: boolean;
  attackerCharged: boolean;
}

export interface ManualBuffToggle {
  id: string;
  label: string;
  build: () => Buff;
}

function manualBuff(label: string, contribution: Buff["contribution"]): Buff {
  return {
    source: { kind: "manual", label },
    applicableWhen: {},
    contribution,
  };
}

export const MANUAL_BUFF_TOGGLES: ManualBuffToggle[] = [
  { id: "cover", label: "Target in cover", build: () => manualBuff("Cover", { type: "cover" }) },
  {
    id: "plus-one-hit",
    label: "+1 to hit",
    build: () => manualBuff("+1 to hit", { type: "hit-mod", value: 1 }),
  },
  {
    id: "plus-one-wound",
    label: "+1 to wound",
    build: () => manualBuff("+1 to wound", { type: "wound-mod", value: 1 }),
  },
  {
    id: "sustained-hits",
    label: "Sustained Hits 1",
    build: () =>
      manualBuff("Sustained Hits 1", {
        type: "extra-keyword",
        keywordRef: { keyword_id: "sustained-hits", parameters: { value: 1 } },
      }),
  },
  {
    id: "lethal-hits",
    label: "Lethal Hits",
    build: () =>
      manualBuff("Lethal Hits", {
        type: "extra-keyword",
        keywordRef: { keyword_id: "lethal-hits" },
      }),
  },
  {
    // AP is signed against the save (negative = more piercing), so "+1 AP" in
    // player terms is an ap-mod of -1.
    id: "plus-one-ap",
    label: "+1 AP",
    build: () => manualBuff("+1 AP", { type: "ap-mod", value: -1 }),
  },
];

export const CONTEXT_FLAG_TOGGLES: { id: keyof ContextFlags; label: string }[] = [
  { id: "attackerStationary", label: "Remained stationary" },
  { id: "withinHalfRange", label: "Within half range" },
  { id: "attackerCharged", label: "Charged this turn" },
];

class SalvoState {
  // Top-level view: the per-unit damage calculator, or the fleet-comparison
  // matrix (attacker set × target-profile set).
  appView = $state<"calculator" | "compare">("calculator");

  // Import
  attackerRoster = $state<Roster | null>(null);
  targetRoster = $state<Roster | null>(null);

  // Attacker. Defaults boot into a representative melee comp: Trajann Valoris leading
  // an Allarus Custodians brick (Guardians of the Throne) charging the Nightbringer.
  selectedUnitId = $state<string | null>("allarus-custodians");
  selectedFactionId = $state<string | null>("adeptus-custodes");
  selectedDetachmentId = $state<string | null>("guardians-of-the-throne");
  /**
   * Other members of the combined unit attached to {@link selectedUnitId} — a
   * leader joined to a bodyguard, or the bodyguard a selected leader joins.
   * A list so 11th's multi-member attachments need no shape change; the UI
   * writes 0 or 1 today.
   */
  attachedUnitIds = $state<string[]>(["trajann-valoris"]);
  /** Models in each member of the combined unit, by unit id; a member absent here has its minimum. */
  memberModelCounts = $state<Record<string, number>>({ "allarus-custodians": 3 });
  /**
   * The weapon and wargear counts an imported list gives each member, by unit id; a member absent
   * here carries its starting loadout. Dropped with the unit, or for a member whose size changes.
   */
  memberListCounts = $state<Record<string, Record<string, number>>>({});
  /** Keywords an imported list gives each member, by unit id (a War Dog selected to gain CHARACTER); dropped with the unit. */
  memberKeywordOverrides = $state<Record<string, string[]>>({});
  /** The attacker list's unit being attacked with (its {@link ListUnit.key}); null once a unit is picked another way. */
  attackerListKey = $state<string | null>(null);
  /**
   * Bumped whenever the attacker's faction or unit changes, so panes holding
   * per-unit edits (weapon counts, line toggles) drop them.
   */
  attackerEpoch = $state(0);
  phase = $state<PhaseChoice>("fight");
  selectedWeaponId = $state<string | null>(null);
  selectedProfileIndex = $state<number>(0);
  modelsFiring = $state<number>(5);

  // Abilities / buffs
  /**
   * Per-lever overrides of the defaults `Dataset.stackableBuffsFor` returns
   * (`id → on/off`). Absent ids fall back to the lever's `enabled` default:
   * always-on for intrinsic keywords and unconditional abilities, off for
   * stratagems and activatable gates. This single map subsumes the old
   * opt-in-stratagem / opt-out-ability sets.
   */
  buffOverrides = $state<Record<string, boolean>>({});
  manualBuffsActive = $state<Set<string>>(new Set());
  contextFlags = $state<ContextFlags>({
    attackerStationary: false,
    withinHalfRange: false,
    attackerCharged: true,
  });
  /**
   * Distance to the target in inches. Feeds `EngineContext.distanceInches`,
   * which gates range-limited abilities (e.g. Furious Onslaught rerolls within
   * 18"). Null = unset → range gates stay permissive.
   */
  targetDistance = $state<number | null>(null);
  /**
   * Friendly units outside the combined unit whose auras and unit selections
   * may reach it ("nearby" providers the player vouches for).
   */
  supportUnitIds = $state<string[]>([]);
  /** Declared board and game state; unset fields leave their abilities unresolved. */
  scenario = $state<Scenario>({});
  /**
   * Keys of the mortal-wound sources (charges, phase starts) the player counts in the combined
   * total; off by default, since each needs its moment to happen.
   */
  mortalSourcesActive = $state<string[]>([]);

  /**
   * Pick the attacking faction. Everything chosen for the previous faction's
   * army goes with it: detachment, unit, attachment, sizes, support, lever
   * overrides, mortal-wound sources and weapon edits.
   */
  selectFaction(factionId: string | null): void {
    if (factionId === this.selectedFactionId) return;
    this.selectedFactionId = factionId;
    this.selectedDetachmentId = null;
    this.buffOverrides = {};
    this.selectUnit(null);
  }

  /**
   * Pick the attacking unit within the current faction. The attachment, sizes,
   * support units, mortal-wound sources and weapon edits belong to the old unit
   * and are cleared; the detachment and its lever choices stay.
   */
  selectUnit(unitId: string | null): void {
    this.selectedUnitId = unitId;
    this.attachedUnitIds = [];
    this.memberModelCounts = {};
    this.memberListCounts = {};
    this.memberKeywordOverrides = {};
    this.attackerListKey = null;
    this.supportUnitIds = [];
    this.mortalSourcesActive = [];
    this.selectedWeaponId = null;
    this.selectedProfileIndex = 0;
    this.attackerEpoch++;
  }

  /** Set one member's model count (the loadout clamps it to the datasheet range). */
  setMemberModels(unitId: string, models: number): void {
    this.memberModelCounts = { ...this.memberModelCounts, [unitId]: models };
    const { [unitId]: _resized, ...rest } = this.memberListCounts;
    this.memberListCounts = rest;
    this.attackerEpoch++;
  }

  /** Effective on/off for a lever, honouring any user override of its default. */
  isBuffEnabled(id: string, defaultEnabled: boolean): boolean {
    return this.buffOverrides[id] ?? defaultEnabled;
  }

  /** Record an explicit on/off choice for a lever. */
  setBuffEnabled(id: string, enabled: boolean): void {
    this.buffOverrides = { ...this.buffOverrides, [id]: enabled };
  }

  // Target. Default is "dataset" so the picker is useful before any roster
  // has been imported. After a successful roster import we auto-flip to
  // "roster" unless the user has explicitly picked a mode since the last
  // import (tracked via `targetModeUserOverridden`).
  targetMode = $state<TargetMode>("dataset");
  targetModeUserOverridden = $state<boolean>(false);
  manualTarget = $state<ManualTarget>({ ...DEFAULT_TARGET });
  datasetTargetFactionId = $state<string | null>("necrons");
  datasetTargetUnitId = $state<string | null>("ctan-shard-of-the-nightbringer");
  /** A CHARACTER unit leading the dataset or roster target, by id; the target fights alone when null. */
  targetLeaderId = $state<string | null>(null);
  rosterTargetUnitIndex = $state<number | null>(null);
  /**
   * Selected target-profile preset, if any. A preset is just a named
   * (faction, unit, model-count) bookmark, so picking one drives the existing
   * dataset target mode — the dataset prefill effect and defensiveBuffsFor
   * wiring then apply unchanged. Cleared when the user picks a unit/faction by
   * hand so a stale preset's model-count override doesn't linger.
   */
  targetPresetId = $state<string | null>(null);
  /** The defending army's detachment, Stratagems it uses on the target, and the target's Enhancement. */
  defenderDetachmentId = $state<string | null>(null);
  defenderStratagemIds = $state<string[]>([]);
  defenderEnhancementId = $state<string | null>(null);
  /** The Enhancement of the CHARACTER leading the target. */
  defenderLeaderEnhancementId = $state<string | null>(null);
  /** The target's wargear, with the unit it was chosen for. */
  defenderWargear = $state<{ unitId: string; wargear: Record<string, number> } | null>(null);
  /** Keywords the target's list gives it beyond its datasheet's, with the unit they were given to. */
  defenderKeywordOverrides = $state<{ unitId: string; keywords: string[] } | null>(null);
  /** The defender's on/off choices for the target's optional abilities (lever id → on), with the unit they were chosen for. */
  defenderLevers = $state<{ unitId: string; overrides: Record<string, boolean> } | null>(null);

  // Fleet comparison (the "Compare" view).
  compareFactionId = $state<string | null>("world-eaters");
  /** Selected target-profile ids; empty means "all profiles". */
  compareTargetIds = $state<string[]>([]);
  compareDistance = $state<number>(15);
  comparePhase = $state<PhaseChoice>("shooting");
  /** Compare sub-mode: the unit×target matrix, or per-unit loadout ranking. */
  compareMode = $state<"matrix" | "loadouts" | "lists">("matrix");
  /** The list-vs-list grids: which one is shown, the shared table state, and whether to search Stratagems. */
  listGrid = $state<{
    view: "a-b" | "b-a" | "all";
    phase: PhaseChoice;
    metric: "killed" | "dealt";
    flags: GridFlags;
    searchStratagems: boolean;
  }>({
    view: "a-b",
    phase: "shooting",
    metric: "dealt",
    flags: { distance: 12, withinHalfRange: false, attackerStationary: false, attackerCharged: true },
    searchStratagems: false,
  });
  /** Unit whose loadouts are ranked in "loadouts" sub-mode. */
  compareLoadoutUnitId = $state<string | null>(null);

  /** The dataset unit being attacked, when the target is a dataset or roster unit. */
  get targetUnitId(): string | null {
    if (this.targetMode === "dataset") return this.datasetTargetUnitId;
    if (this.targetMode === "roster") return this.targetRoster?.units[this.rosterTargetUnitIndex ?? -1]?.ref.id ?? null;
    return null;
  }

  /** The wargear chosen for the current target; null (its out-of-the-box loadout) once the target changes. */
  get targetWargear(): Record<string, number> | null {
    return this.defenderWargear && this.defenderWargear.unitId === this.targetUnitId ? this.defenderWargear.wargear : null;
  }

  /** The keywords the list gives the current target; none once the target changes. */
  get targetKeywordOverrides(): string[] {
    return this.defenderKeywordOverrides && this.defenderKeywordOverrides.unitId === this.targetUnitId ? this.defenderKeywordOverrides.keywords : [];
  }

  /** The defender's choices for the current target's optional abilities; none once the target changes. */
  get targetLeverOverrides(): Record<string, boolean> {
    return this.defenderLevers && this.defenderLevers.unitId === this.targetUnitId ? this.defenderLevers.overrides : {};
  }

  /** Turn one of the current target's optional abilities on or off. */
  setTargetLever(id: string, on: boolean): void {
    const unitId = this.targetUnitId;
    if (!unitId) return;
    this.defenderLevers = { unitId, overrides: { ...this.targetLeverOverrides, [id]: on } };
  }

  /**
   * The engine context the projection crunches under: the phase, the attacker's movement and
   * range flags, cover, the distance and the declared scenario. The defender's levers are listed
   * under it too, so a lever behind an answered condition is offered exactly when it can apply.
   */
  get projectionContext(): EngineContext {
    return {
      phase: this.phase,
      attackerStationary: this.contextFlags.attackerStationary,
      withinHalfRange: this.contextFlags.withinHalfRange,
      attackerCharged: this.contextFlags.attackerCharged,
      targetInCover: this.manualBuffsActive.has("cover"),
      attackerAttached: this.attachedUnitIds.length > 0,
      // Drives range-gated abilities (e.g. Furious Onslaught's 18" reroll). Unset
      // → range gates stay permissive.
      ...(this.targetDistance !== null ? { distanceInches: this.targetDistance } : {}),
      ...scenarioContext(this.scenario),
    };
  }

  /**
   * Attack with a unit of the imported attacker list as the list fields it: its attached
   * characters, every member's size and wargear, and its detachment.
   */
  useListAttacker(unit: ListUnit): void {
    if (unit.factionId !== this.selectedFactionId) this.selectFaction(unit.factionId);
    this.selectUnit(unit.unitId);
    this.attachedUnitIds = [...unit.attachedUnitIds];
    this.memberModelCounts = { ...unit.modelCounts };
    this.memberListCounts = { ...unit.counts };
    this.memberKeywordOverrides = { ...unit.keywordOverrides };
    this.attackerListKey = unit.key;
    if (unit.detachmentId) this.selectedDetachmentId = unit.detachmentId;
    // The list's Enhancements are on; the combined unit's other Enhancement levers go back to their defaults.
    const kept = Object.entries(this.buffOverrides).filter(([id]) => !id.startsWith("enhancement:"));
    this.buffOverrides = Object.fromEntries([...kept, ...listLeverIds(unit).map((id) => [id, true] as const)]);
  }

  /**
   * Open one list-vs-list pairing in the calculator with the grid's choices: every lever at its
   * default, no manual modifier, scenario or mortal-wound source, and the grid's phase, distance and
   * flags. `swap` makes the target list attack, trading the two imported lists' places.
   */
  openListPairing(attacker: ListUnit, defender: ListUnit, swap: boolean): void {
    if (swap) [this.attackerRoster, this.targetRoster] = [this.targetRoster, this.attackerRoster];
    this.buffOverrides = {};
    this.useListAttacker(attacker);
    this.manualBuffsActive = new Set();
    this.scenario = {};
    const { phase, flags } = this.listGrid;
    this.phase = phase;
    this.contextFlags = { attackerStationary: flags.attackerStationary, withinHalfRange: flags.withinHalfRange, attackerCharged: flags.attackerCharged };
    this.targetDistance = flags.distance;
    this.targetMode = "roster";
    this.rosterTargetUnitIndex = Number(defender.key);
    this.targetLeaderId = defender.leaderId;
    this.defenderLeaderEnhancementId = defender.leaderEnhancementId;
    this.defenderDetachmentId = defender.detachmentId;
    this.defenderEnhancementId = defender.enhancementId;
    this.defenderStratagemIds = [];
    this.defenderWargear = defender.wargear ? { unitId: defender.unitId, wargear: defender.wargear } : null;
    this.defenderLevers = null;
    this.defenderKeywordOverrides = { unitId: defender.unitId, keywords: defender.keywordOverrides[defender.unitId] ?? [] };
    this.manualTarget = { ...defender.stats, keywords: [...defender.stats.keywords] };
    this.appView = "calculator";
  }

  /** Apply a target-profile preset: point the dataset target at its unit. */
  applyTargetPreset(profileId: string): void {
    const profile = ds.targetProfiles.get(profileId);
    if (!profile) return;
    this.targetPresetId = profileId;
    this.datasetTargetFactionId = profile.faction_id;
    this.datasetTargetUnitId = profile.unit_id;
    this.selectTargetMode("dataset");
  }

  /** User-initiated mode change. Records the override so a later import
   *  doesn't yank the tab out from under them. */
  selectTargetMode(mode: TargetMode): void {
    this.targetMode = mode;
    this.targetModeUserOverridden = true;
  }

  /** Called by import-pane after a successful target roster import. Flips to
   *  "roster" if the user hasn't overridden since the last import. Resets the
   *  override flag so a subsequent re-import behaves the same way. */
  onTargetRosterImported(): void {
    if (!this.targetModeUserOverridden) {
      this.targetMode = "roster";
    }
    this.targetModeUserOverridden = false;
  }
}

export const salvo = new SalvoState();

export interface RosterImportResult {
  roster: Roster | null;
  format: RosterFormat | null;
  /** Headline error for the `.error` row; null on success. */
  error: string | null;
  /** Per-adapter dispatch trace, present on failure for the expandable details. */
  trials: AdapterTrial[];
}

/** Auto-detect the pasted format and import. Returns a structured result so the
 * UI can surface the headline failure alongside per-format trial details. */
export function importRosterText(text: string): RosterImportResult {
  if (!text.trim()) {
    return { roster: null, format: null, error: "Paste a list first.", trials: [] };
  }
  const result = tryImportRoster(text, { dataset: ds });
  if (result.ok) {
    return { roster: result.roster, format: result.format, error: null, trials: [] };
  }
  return { roster: null, format: null, error: result.message, trials: result.trials };
}
