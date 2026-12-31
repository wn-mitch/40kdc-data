import { scenarioContext, type Scenario } from "./scenario.js";
import { listLeverIds, listUnits, rosterDetachmentIds, type GridFlags, type ListUnit } from "./list-grid.js";
import type { SharedMatchup } from "./share-link.js";
import {
  Dataset,
  detachmentCapForBattleSize,
  resolveRosterUnit,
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

/** A Strike Force army's detachment-point budget, Salvo's default battle size. */
export const STRIKE_FORCE_DP = detachmentCapForBattleSize("strike-force") ?? 3;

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
  /** On a phone, which half of the calculator is on screen: the inputs or the result. */
  mobileView = $state<"setup" | "result">("setup");

  // Import
  attackerRoster = $state<Roster | null>(null);
  targetRoster = $state<Roster | null>(null);

  // Attacker. Defaults boot into a representative melee comp: Trajann Valoris leading
  // an Allarus Custodians brick (Guardians of the Throne) charging the Nightbringer.
  selectedUnitId = $state<string | null>("allarus-custodians");
  selectedFactionId = $state<string | null>("adeptus-custodes");
  /** The attacking army's detachments, in list order; their detachment points fit {@link detachmentCap}. */
  selectedDetachmentIds = $state<string[]>(["guardians-of-the-throne"]);
  /** The army's detachment-point budget: an imported list's battle size, else Strike Force. */
  detachmentCap = $state<number>(STRIKE_FORCE_DP);
  /**
   * Other members of the combined unit attached to {@link selectedUnitId} — a
   * leader joined to a bodyguard, or the bodyguard a selected leader joins.
   * A list so 11th's multi-member attachments need no shape change; the UI
   * writes 0 or 1 today.
   */
  attachedUnitIds = $state<string[]>(["trajann-valoris"]);
  /** Models in each member of the combined unit, by unit id; a member absent here has its minimum. */
  memberModelCounts = $state<Record<string, number>>({ "allarus-custodians": 3 });
  phase = $state<PhaseChoice>("fight");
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
   * Each member's edited equipment counts (member id → weapon id → models carrying it); a member
   * absent here carries its loadout's defaults.
   */
  weaponCounts = $state<Record<string, Record<string, number>>>({});
  /** Weapon lines the player included in or left out of the combined total, by line id. */
  lineInclusion = $state<Record<string, boolean>>({});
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
    this.selectedDetachmentIds = [];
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
    this.clearWeaponEdits();
  }

  /** Drop the weapon count and line edits, which belong to the old unit or size. */
  private clearWeaponEdits(): void {
    this.weaponCounts = {};
    this.lineInclusion = {};
  }

  /** The detachment points `detachmentId` costs; a record that names no cost counts 1. */
  detachmentPoints(detachmentId: string): number {
    const detachment =
      (this.selectedFactionId ? ds.detachments.getInFaction(detachmentId, this.selectedFactionId) : undefined) ??
      ds.detachments.getAny(detachmentId);
    return detachment?.detachment_points ?? 1;
  }

  /** Detachment points the selected detachments spend. */
  get detachmentPointsSpent(): number {
    return this.selectedDetachmentIds.reduce((sum, id) => sum + this.detachmentPoints(id), 0);
  }

  /** Whether adding `detachmentId` keeps the army within its detachment-point budget. */
  canAddDetachment(detachmentId: string): boolean {
    return !this.selectedDetachmentIds.includes(detachmentId) &&
      this.detachmentPointsSpent + this.detachmentPoints(detachmentId) <= this.detachmentCap;
  }

  /** Add or remove one of the army's detachments; an addition past the budget is refused. */
  setDetachment(detachmentId: string, on: boolean): void {
    if (!on) {
      this.selectedDetachmentIds = this.selectedDetachmentIds.filter((id) => id !== detachmentId);
    } else if (this.canAddDetachment(detachmentId)) {
      this.selectedDetachmentIds = [...this.selectedDetachmentIds, detachmentId];
    }
  }

  /** Set one member's model count (the loadout clamps it to the datasheet range). */
  setMemberModels(unitId: string, models: number): void {
    this.memberModelCounts = { ...this.memberModelCounts, [unitId]: models };
    const { [unitId]: _resized, ...rest } = this.memberListCounts;
    this.memberListCounts = rest;
    this.clearWeaponEdits();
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
  // has been imported; importing a target list switches to it.
  targetMode = $state<TargetMode>("dataset");
  manualTarget = $state<ManualTarget>({ ...DEFAULT_TARGET });
  datasetTargetFactionId = $state<string | null>("necrons");
  datasetTargetUnitId = $state<string | null>("ctan-shard-of-the-nightbringer");
  /** A CHARACTER unit leading the dataset or roster target, by id; the target fights alone when null. */
  targetLeaderId = $state<string | null>(null);
  rosterTargetUnitIndex = $state<number | null>(null);
  /** The combined projection's headline, for the phone result dock; null without one. */
  result = $state<{ dealt: number; killed: number; wipe?: number; leader?: number } | null>(null);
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
    // Every detachment the list fields, so a multi-detachment army keeps all of its rules.
    if (unit.detachmentIds.length) this.selectedDetachmentIds = [...unit.detachmentIds];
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

  /**
   * The current target's printed stat block: the dataset unit at its minimum size (or its preset's),
   * or the imported list's unit at its listed size. Null for a manual target.
   */
  datasheetTarget(): ManualTarget | null {
    let unit: ReturnType<typeof ds.units.getAny>;
    let modelCount: number | undefined;
    if (this.targetMode === "dataset" && this.datasetTargetUnitId) {
      unit = ds.units.getAny(this.datasetTargetUnitId);
      const preset = this.targetPresetId ? ds.targetProfiles.get(this.targetPresetId) : undefined;
      if (unit && preset && preset.unit_id === unit.id && preset.faction_id === unit.raw.faction_id) {
        modelCount = preset.model_count_override ?? undefined;
      }
      modelCount ??= unit?.raw.model_count?.min ?? 1;
    } else if (this.targetMode === "roster" && this.rosterTargetUnitIndex !== null) {
      const entry = this.targetRoster?.units[this.rosterTargetUnitIndex];
      unit = entry ? resolveRosterUnit(entry, ds) : undefined;
      modelCount = entry?.model_count;
    }
    const p = unit?.raw.profiles[0];
    if (!unit || !p) return null;
    return {
      T: typeof p.T === "number" ? p.T : 4,
      Sv: typeof p.Sv === "number" ? p.Sv : 3,
      invuln: typeof p.invuln_sv === "number" ? p.invuln_sv : null,
      W: typeof p.W === "number" ? p.W : 1,
      modelCount: modelCount ?? 1,
      fnp: null,
      keywords: [...((unit.raw.keywords ?? []) as string[]), ...((unit.raw.faction_keywords ?? []) as string[])],
    };
  }

  /** Put the target's stat block back to its datasheet. */
  resetTargetStats(): void {
    const sheet = this.datasheetTarget();
    if (sheet) this.manualTarget = sheet;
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

  selectTargetMode(mode: TargetMode): void {
    this.targetMode = mode;
  }

  /**
   * Load an imported attacker list: its faction, every detachment it fields (within its
   * battle size's detachment-point budget), and its first unit with that unit's attachment.
   */
  loadAttackerRoster(roster: Roster): void {
    this.attackerRoster = roster;
    this.selectFaction(roster.faction_id);
    this.detachmentCap = roster.points.detachment_cap ?? STRIKE_FORCE_DP;
    this.selectedDetachmentIds = rosterDetachmentIds(roster);
    const first = listUnits(ds, roster)[0];
    if (first) this.useListAttacker(first);
  }

  /** The matchup on screen, for a share link. */
  toShared(): SharedMatchup {
    const rosterUnit = this.targetMode === "roster" ? this.targetRoster?.units[this.rosterTargetUnitIndex ?? -1] : undefined;
    const rosterView = rosterUnit ? resolveRosterUnit(rosterUnit, ds) : undefined;
    const fromList = rosterView !== undefined;
    return {
      v: 1,
      attacker: {
        factionId: this.selectedFactionId,
        detachmentIds: [...this.selectedDetachmentIds],
        detachmentCap: this.detachmentCap,
        unitId: this.selectedUnitId,
        attachedUnitIds: [...this.attachedUnitIds],
        memberModelCounts: { ...this.memberModelCounts },
        phase: this.phase,
        weaponCounts: this.weaponCounts,
        lineInclusion: this.lineInclusion,
        buffOverrides: this.buffOverrides,
        manualBuffs: [...this.manualBuffsActive],
        contextFlags: this.contextFlags,
        targetDistance: this.targetDistance,
        supportUnitIds: [...this.supportUnitIds],
        scenario: this.scenario,
        mortalSources: [...this.mortalSourcesActive],
      },
      target: {
        mode: this.targetMode === "manual" ? "manual" : "dataset",
        factionId: fromList ? rosterView.raw.faction_id : this.datasetTargetFactionId,
        unitId: fromList ? rosterView.id : this.targetMode === "dataset" ? this.datasetTargetUnitId : null,
        presetId: fromList ? null : this.targetPresetId,
        stats: { ...this.manualTarget, keywords: [...this.manualTarget.keywords] },
        detachmentId: this.defenderDetachmentId,
        stratagemIds: [...this.defenderStratagemIds],
        enhancementId: this.defenderEnhancementId,
        wargear: this.targetWargear,
        levers: this.targetLeverOverrides,
      },
    };
  }

  /**
   * Restore a shared matchup. Call before the panes mount, then {@link restoreTargetStats} once
   * their first effects have run: picking the dataset target refills its stats from the datasheet.
   */
  applyShared(shared: SharedMatchup): void {
    const a = shared.attacker;
    this.selectedFactionId = a.factionId;
    this.selectedDetachmentIds = a.detachmentIds;
    this.detachmentCap = a.detachmentCap;
    this.selectedUnitId = a.unitId;
    this.attachedUnitIds = a.attachedUnitIds;
    this.memberModelCounts = a.memberModelCounts;
    this.phase = a.phase;
    this.weaponCounts = a.weaponCounts;
    this.lineInclusion = a.lineInclusion;
    this.buffOverrides = a.buffOverrides;
    this.manualBuffsActive = new Set(a.manualBuffs);
    this.contextFlags = a.contextFlags;
    this.targetDistance = a.targetDistance;
    this.supportUnitIds = a.supportUnitIds;
    this.scenario = a.scenario;
    this.mortalSourcesActive = a.mortalSources;
    const t = shared.target;
    this.targetMode = t.mode;
    this.datasetTargetFactionId = t.factionId;
    this.datasetTargetUnitId = t.unitId;
    this.targetPresetId = t.presetId;
    this.manualTarget = t.stats;
    this.defenderDetachmentId = t.detachmentId;
    this.defenderStratagemIds = t.stratagemIds;
    this.defenderEnhancementId = t.enhancementId;
    this.defenderWargear = t.unitId && t.wargear ? { unitId: t.unitId, wargear: t.wargear } : null;
    this.defenderLevers = t.unitId ? { unitId: t.unitId, overrides: t.levers } : null;
  }

  /** Put back the shared target's stats (its model count, Feel No Pain), which mounting refilled. */
  restoreTargetStats(shared: SharedMatchup): void {
    this.manualTarget = shared.target.stats;
  }

  /** Load an imported target list: switch to it, on its first unit, defended by its first detachment. */
  loadTargetRoster(roster: Roster): void {
    this.targetRoster = roster;
    this.targetMode = "roster";
    const first = roster.units.findIndex((unit) => unit.ref.resolved && unit.ref.id);
    this.rosterTargetUnitIndex = first >= 0 ? first : null;
    this.defenderDetachmentId = rosterDetachmentIds(roster)[0] ?? null;
    this.defenderStratagemIds = [];
    this.defenderEnhancementId = null;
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
