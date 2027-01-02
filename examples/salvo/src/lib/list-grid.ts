/**
 * Two imported lists against each other: each list's units as the calculator would field them,
 * and one grid cell per (attacking unit, defending unit, phase). A cell is the calculator's
 * Combined result for that pairing, read through {@link matchupLines}, so opening it shows the same
 * number. What a list states (sizes, attachments, wargear, detachment, Enhancements) is taken as
 * given; what it leaves out is filled in, and the cell names each fill-in.
 */
import {
  canTakeEnhancement,
  resolveRosterUnit,
  type Dataset,
  type EngineContext,
  type Roster,
  type RosterUnit,
  type StackableBuff,
} from "@alpaca-software/40kdc-data";

import { defenderNeeds, rosterDefenderBuild } from "./defender.js";
import { matchupLines, matchupTotal, outOfRange, usedLine, type AttackerSpec, type DefenderSpec } from "./matchup.js";
import { stageOf } from "./projection-model.js";
import type { ManualTarget } from "./store.svelte.js";

/** One unit of a list as it fights: a Bodyguard with the characters attached to it, or a unit alone. */
export type ListUnit = {
  /** Unique within its list: the first member's entry index. */
  key: string;
  label: string;
  /** Roster entry indexes of the members, the unit the others join first. */
  entries: number[];
  unitId: string;
  factionId: string;
  attachedUnitIds: string[];
  /** Models in each member, by unit id, from the list. */
  modelCounts: Record<string, number>;
  /** Each member's weapon and wargear counts the calculator can use, by unit id; a member absent here carries its starting loadout. */
  counts: Record<string, Record<string, number>>;
  /** Each member's Enhancement, by unit id: turned on when the unit attacks. */
  enhancements: Record<string, string>;
  /** Keywords the list gives each member, by unit id (a War Dog selected to gain CHARACTER). */
  keywordOverrides: Record<string, string[]>;
  /** The list's detachment for this unit: the one its or its leader's Enhancement comes from, else the first of its faction. */
  detachmentId: string | null;
  /** Every detachment the list fields, this unit's first: the unit attacks with all of their rules. */
  detachmentIds: string[];
  /** The defending unit's own Enhancement and wargear, as the target pane reads a list unit. */
  enhancementId: string | null;
  wargear: Record<string, number> | null;
  /** The CHARACTER leading the unit on defence, and its Enhancement. */
  leaderId: string | null;
  leaderEnhancementId: string | null;
  /** The stat block attacks roll against: the unit's first profile at its list size. */
  stats: ManualTarget;
  /** What the list leaves out or Salvo cannot model for this unit, as an attacker and as a target. */
  attackNotes: string[];
  defenceNotes: string[];
};


/**
 * A member's counts from its list entry. The list's own wargear when the datasheet's rules allow
 * it; else the list's with the out-of-the-box items it leaves out added; else none (the calculator
 * falls back to its starting loadout), with a note saying which.
 */
export function listCounts(ds: Dataset, entry: RosterUnit, unitRaw: Parameters<Dataset["loadoutOf"]>[0], name: string): { counts?: Record<string, number>; note?: string } {
  const given = new Map(entry.wargear.flatMap((item) => (item.ref.id ? [[item.ref.id, item.count] as const] : [])));
  if (given.size === 0) return { note: `${name}: the list gives no wargear, so Salvo's starting loadout is used` };
  const min = unitRaw.model_count?.min ?? 1;
  const models = Math.min(unitRaw.model_count?.max ?? min, Math.max(min, entry.model_count));
  const rules = ds.loadoutOf(unitRaw);
  if (rules.check(models, given).length === 0) return { counts: Object.fromEntries(given) };
  const filled = new Map(given);
  for (const [id, n] of rules.base(models) ?? []) if (!filled.has(id)) filled.set(id, n);
  if (filled.size > given.size && rules.check(models, filled).length === 0) {
    return { counts: Object.fromEntries(filled), note: `${name}: out-of-the-box wargear the list leaves out is added` };
  }
  return { note: `${name}: the list's wargear breaks the datasheet's rules, so Salvo's starting loadout is used` };
}

/** A list's units as they fight, characters merged into the unit they join. */
export function listUnits(ds: Dataset, roster: Roster): ListUnit[] {
  const views = roster.units.map((entry) => resolveRosterUnit(entry, ds, roster.faction_id));
  // Each attached character joins the first unit of its Bodyguard's datasheet that it can still join.
  const joined = new Map<number, number[]>();
  const attached = new Set<number>();
  roster.units.forEach((entry, index) => {
    const bodyguardId = entry.leader_attachment?.bodyguard_ref.id;
    if (!bodyguardId || !views[index]) return;
    const host = roster.units.findIndex((other, i) => i !== index && other.ref.id === bodyguardId && views[i] && !attached.has(i) && !other.leader_attachment);
    if (host < 0) return;
    joined.set(host, [...(joined.get(host) ?? []), index]);
    attached.add(index);
  });
  const seen = new Map<string, number>();
  const units: ListUnit[] = [];
  roster.units.forEach((entry, index) => {
    const view = views[index];
    if (!view || attached.has(index)) return;
    const memberEntries = [index, ...(joined.get(index) ?? [])];
    const members = memberEntries.map((i) => ({ entry: roster.units[i]!, view: views[i]!, role: roster.units[i]!.leader_attachment?.role ?? null }));
    const leader = members.find((member) => member.role === "leader");
    const leaderEnhancementId = leader?.entry.enhancement?.id ?? null;
    const build = rosterDefenderBuild(ds, roster, entry, view, leaderEnhancementId);
    const counts: Record<string, Record<string, number>> = {};
    const attackNotes: string[] = [];
    for (const member of members) {
      const result = listCounts(ds, member.entry, member.view.raw, member.view.name);
      if (result.counts) counts[member.view.id] = result.counts;
      if (result.note) attackNotes.push(result.note);
    }
    const defenceNotes = members
      .filter((member) => member.entry !== entry && member !== leader)
      .map((member) => `${member.view.name} is left out of the target: only the first leader is modelled`);
    const p = view.raw.profiles[0];
    const name = view.name;
    const count = (seen.get(name) ?? 0) + 1;
    seen.set(name, count);
    units.push({
      key: String(index),
      label: [name, ...members.slice(1).map((member) => member.view.name)].join(" + "),
      entries: memberEntries,
      unitId: view.id,
      factionId: view.raw.faction_id,
      attachedUnitIds: members.slice(1).map((member) => member.view.id),
      modelCounts: Object.fromEntries(members.map((member) => [member.view.id, member.entry.model_count])),
      counts,
      keywordOverrides: Object.fromEntries(members.flatMap((member) => (member.entry.keyword_overrides?.length ? [[member.view.id, [...member.entry.keyword_overrides]]] : []))),
      enhancements: Object.fromEntries(members.flatMap((member) => (member.entry.enhancement?.id ? [[member.view.id, member.entry.enhancement.id]] : []))),
      detachmentId: build.detachmentId,
      detachmentIds: [...new Set([...(build.detachmentId ? [build.detachmentId] : []), ...rosterDetachmentIds(roster)])],
      enhancementId: build.enhancementId,
      wargear: build.wargear,
      leaderId: leader?.view.id ?? null,
      leaderEnhancementId,
      stats: {
        T: typeof p?.T === "number" ? p.T : 4,
        Sv: typeof p?.Sv === "number" ? p.Sv : 3,
        invuln: typeof p?.invuln_sv === "number" ? p.invuln_sv : null,
        W: typeof p?.W === "number" ? p.W : 1,
        modelCount: entry.model_count,
        fnp: null,
        keywords: [...((view.raw.keywords ?? []) as string[]), ...((view.raw.faction_keywords ?? []) as string[])],
      },
      attackNotes,
      defenceNotes,
    });
  });
  // Two units of one datasheet are told apart by their position in the list.
  const repeated = new Set([...seen].filter(([, n]) => n > 1).map(([name]) => name));
  const numbering = new Map<string, number>();
  for (const unit of units) {
    const name = unit.label.split(" + ")[0]!;
    if (!repeated.has(name)) continue;
    const n = (numbering.get(name) ?? 0) + 1;
    numbering.set(name, n);
    unit.label = unit.label.replace(name, `${name} (${n})`);
  }
  return units;
}

/** The lever that gives `bearerId` the Enhancement, as the package's attacker walk names it. */
export function enhancementLeverId(enhancementId: string, bearerId: string): string {
  return `enhancement:${enhancementId}@${bearerId}`;
}

/** The levers a list turns on for one of its units: each member's Enhancement. */
export function listLeverIds(unit: ListUnit): string[] {
  return Object.entries(unit.enhancements).map(([bearerId, enhancementId]) => enhancementLeverId(enhancementId, bearerId));
}

/** Whether a lever is on for a list unit: the list's Enhancements, else the lever's default. */
export function listLeverOn(unit: ListUnit): (lever: StackableBuff) => boolean {
  const on = new Set(listLeverIds(unit));
  return (lever) => on.has(lever.id) || lever.enabled;
}

/** A list unit as the calculator's picker and the grid name it: its label, its models, and the keywords and Enhancements its list gives it. */
export function describeListUnit(ds: Dataset, unit: ListUnit): string {
  const models = Object.values(unit.modelCounts).reduce((sum, n) => sum + n, 0);
  const given = [
    ...new Set(Object.values(unit.keywordOverrides).flat()),
    ...Object.values(unit.enhancements).map((id) => ds.enhancements.get(id)?.name ?? id),
  ];
  return `${unit.label} (${models} ${models === 1 ? "model" : "models"})${given.length ? ` · ${given.join(", ")}` : ""}`;
}

/** The calculator's attacker choices for a list unit, with its levers at their defaults. */
export function attackerSpec(unit: ListUnit, isEnabled: (lever: StackableBuff) => boolean = listLeverOn(unit)): AttackerSpec {
  return {
    unitId: unit.unitId,
    factionId: unit.factionId,
    detachmentIds: unit.detachmentIds,
    attachedUnitIds: unit.attachedUnitIds,
    supportUnitIds: [],
    modelCounts: unit.modelCounts,
    keywordOverrides: unit.keywordOverrides,
    counts: Object.fromEntries(Object.entries(unit.counts).map(([id, counts]) => [id, new Map(Object.entries(counts))])),
    isEnabled,
  };
}

/** The calculator's target choices for a list unit, with no Stratagem and its optional abilities off. */
export function defenderSpec(unit: ListUnit): DefenderSpec {
  return {
    unitId: unit.unitId,
    stats: unit.stats,
    leaderId: unit.leaderId,
    build: {
      detachmentId: unit.detachmentId,
      stratagemIds: [],
      enhancementId: unit.enhancementId,
      wargear: unit.wargear,
      modelCount: unit.stats.modelCount,
      leverOverrides: {},
      attachedUnitIds: unit.leaderId ? [unit.leaderId] : [],
      leaderEnhancementId: unit.leaderEnhancementId,
      keywordOverrides: unit.keywordOverrides[unit.unitId] ?? [],
    },
  };
}

export type GridFlags = { distance: number | null; withinHalfRange: boolean; attackerStationary: boolean; attackerCharged: boolean };

/** The engine context of one pairing, as the calculator's projection context builds it from the same flags. */
export function gridContext(phase: "shooting" | "fight", flags: GridFlags, attacker: ListUnit): EngineContext {
  return {
    phase,
    attackerStationary: flags.attackerStationary,
    withinHalfRange: flags.withinHalfRange,
    attackerCharged: flags.attackerCharged,
    targetInCover: false,
    attackerAttached: attacker.attachedUnitIds.length > 0,
    ...(flags.distance !== null ? { distanceInches: flags.distance } : {}),
  };
}

export type GridCell = {
  /** Expected models destroyed, as the calculator's Combined row shows it, and wounds dealt, capped at
   *  the target's Wounds: the Combined row adds up its weapons, and damage past a dead unit removes nothing. */
  killed: number;
  dealt: number;
  /** The target's models, its leader included, and their Wounds in total. */
  models: number;
  wounds: number;
  /** Whether any weapon the unit uses reaches the target at this distance in this phase. */
  reachable: boolean;
  /** Conditional abilities left off because nothing answers them, attacker's and target's. */
  needs: number;
  /** What was filled in or left out: the cell is exact when empty. */
  notes: string[];
  /** The Stratagem the search picked, when it beat using none. */
  stratagem?: string;
  error?: string;
};

function isStratagem(lever: StackableBuff): boolean {
  return lever.source.kind === "ability" && lever.source.abilityKind === "detachment-stratagem";
}

/**
 * One pairing: `attacker` against `defender` under `context`. With `searchStratagems`, each of the
 * attacker's Stratagem options is tried on its own and the one that destroys the most is kept.
 */
export function gridCell(ds: Dataset, attacker: ListUnit, defender: ListUnit, context: EngineContext, searchStratagems = false): GridCell {
  const target = defenderSpec(defender);
  const base = listLeverOn(attacker);
  const score = (isEnabled = base) => {
    const matchup = matchupLines(ds, attackerSpec(attacker, isEnabled), target, context);
    const total = matchupTotal(ds, matchup, (line) => usedLine(matchup, line));
    return { matchup, killed: stageOf(total.aggregate, "models-killed")?.expected ?? 0, dealt: stageOf(total.aggregate, "damage-dealt")?.expected ?? 0 };
  };
  try {
    let best = score();
    let stratagem: string | undefined;
    if (searchStratagems) {
      for (const lever of best.matchup.levers.buffs.filter(isStratagem)) {
        const tried = score((other) => other.id === lever.id || (base(other) && !isStratagem(other)));
        if (tried.killed > best.killed + 1e-9) {
          best = tried;
          stratagem = lever.label;
        }
      }
    }
    const { matchup } = best;
    const reachable = matchup.lines.some((line) => matchup.selection.value?.firing.has(line.id) && !outOfRange(line, context));
    const targetUnit = ds.units.getAny(defender.unitId);
    let defenceNeeds = 0;
    try {
      defenceNeeds = targetUnit ? defenderNeeds(ds, targetUnit, target.build, context).length : 0;
    } catch {
      defenceNeeds = 0;
    }
    const error = matchup.levers.error ?? matchup.defensive.error ?? matchup.selection.error
      ?? (matchup.selectionValid ? undefined : "the default abilities exceed an allowance");
    // An Enhancement the list gives a member that cannot have it: another detachment's, or one the
    // datasheet cannot take. One with no effect on attacks offers no lever and needs no note.
    const missing = Object.entries(attacker.enhancements).flatMap(([bearerId, enhancementId]) => {
      const enhancement = ds.enhancements.get(enhancementId);
      const bearer = ds.units.getInFaction(bearerId, attacker.factionId) ?? ds.units.getAny(bearerId);
      if (!enhancement || !bearer) return [];
      const why = !attacker.detachmentIds.includes(enhancement.detachment_id)
        ? "is from another detachment"
        : canTakeEnhancement(ds, enhancement, bearer, attacker.keywordOverrides[bearerId]) ? null : "is one it cannot take";
      return why ? [`${bearer.name}: its Enhancement ${enhancement.name} ${why}, so it is not applied`] : [];
    });
    const wounds = matchup.targetW * defender.stats.modelCount + (Number(matchup.leader?.profiles[0]?.W) || 0);
    const notes = [...attacker.attackNotes, ...missing, ...defender.defenceNotes, ...(stratagem ? [`Stratagem chosen by the search: ${stratagem}`] : [])];
    return {
      killed: best.killed,
      dealt: Math.min(best.dealt, wounds),
      models: matchup.targetModels,
      wounds,
      reachable,
      needs: matchup.levers.needs.length + defenceNeeds,
      notes,
      ...(stratagem ? { stratagem } : {}),
      ...(error ? { error } : {}),
    };
  } catch (err) {
    return { killed: 0, dealt: 0, models: defender.stats.modelCount, wounds: defender.stats.W * defender.stats.modelCount, reachable: false, needs: 0, notes: [], error: (err as Error).message };
  }
}



/** One of the four grids: a list's units attacking the other's in one phase. */
export type Grid = { title: string; attackers: ListUnit[]; defenders: ListUnit[]; cells: GridCell[][] };

export type GridMetric = "killed" | "dealt";

/** The share of the target a cell removes, which colours it: models destroyed of its models, or wounds dealt of its Wounds. */
export function cellShare(cell: GridCell, metric: GridMetric): number {
  if (!cell.reachable || cell.error) return 0;
  const [value, of] = metric === "killed" ? [cell.killed, cell.models] : [cell.dealt, cell.wounds];
  return of > 0 ? Math.min(1, value / of) : 0;
}

/** A list's name in the grid: its faction's, told apart by A and B when both lists share one. */
export function listNames(ds: Dataset, a: Roster, b: Roster): [string, string] {
  const name = (roster: Roster) => (roster.faction_id ? ds.factions.get(roster.faction_id)?.name : undefined) ?? roster.name;
  const [first, second] = [name(a), name(b)];
  return first === second ? [`${first} (A)`, `${second} (B)`] : [first, second];
}

/** A cell as text: its value, "—" when no weapon reaches, "error" when it could not be crunched. */
export function cellText(cell: GridCell, metric: GridMetric): string {
  if (cell.error) return "error";
  if (!cell.reachable) return "—";
  return (metric === "killed" ? cell.killed : cell.dealt).toFixed(2);
}

const csvField = (text: string) => (/[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text);

/** The grids as CSV, each under its title and separated by a blank line. */
export function gridsToCsv(grids: readonly Grid[], metric: GridMetric): string {
  return grids.map((grid) => [
    csvField(grid.title),
    ["Attacker", ...grid.defenders.map((unit) => unit.label)].map(csvField).join(","),
    ...grid.attackers.map((unit, row) => [unit.label, ...grid.cells[row]!.map((cell) => cellText(cell, metric))].map(csvField).join(",")),
  ].join("\n")).join("\n\n") + "\n";
}

const mdField = (text: string) => text.replace(/\|/g, "\\|");

/** The grids as Markdown tables, each under a heading. */
export function gridsToMarkdown(grids: readonly Grid[], metric: GridMetric): string {
  return grids.map((grid) => [
    `### ${grid.title}`,
    "",
    `| Attacker | ${grid.defenders.map((unit) => mdField(unit.label)).join(" | ")} |`,
    `| --- | ${grid.defenders.map(() => "---:").join(" | ")} |`,
    ...grid.attackers.map((unit, row) => `| ${mdField(unit.label)} | ${grid.cells[row]!.map((cell) => cellText(cell, metric)).join(" | ")} |`),
  ].join("\n")).join("\n\n") + "\n";
}

/** The resolved detachments of an imported list, in list order. */
export function rosterDetachmentIds(roster: Roster): string[] {
  return roster.detachments.flatMap((detachment) => (detachment.ref.resolved && detachment.ref.id ? [detachment.ref.id] : []));
}
