/**
 * Copies a datasheet's wargear rules from the MFM dump into a unit composition's `loadout`, in the
 * dump's own structure: stock (the default unit's widget defaults), templates (one added model's
 * stock row), slots (per-model choice sets), limits (limited choice sets with their breakpoints) and
 * uniform sets (all-model choice sets). Rows are copied, not interpreted; the only translation is
 * naming — dump items become repo item ids through the faction's resolver, dump miniatures become
 * the composition's model names. A datasheet with any unresolvable item or model gets no `loadout`.
 */
import * as fs from "fs";
import * as path from "path";
import { nameToId } from "../converters/id-generator.js";
import type { MfmDump, DatasheetRow } from "./loader.js";
import { isShadowedLegend, unitIdForDatasheet, weaponOwnerId } from "./chapter-reprints.js";
import { CORE_DIR, readJsonArray } from "./repo-files.js";
import { repoDirs } from "./faction-map.js";
import type { StagedWrite } from "./apply.js";
import { addedModels, type AddedModel } from "./added-models.js";
import { datasheetEquipment } from "./equipment.js";
import {
  makeResolver,
  unitScopedResolver,
  candidateDirs,
  homeScore,
  WEAPON_ALIASES,
  type AutoResolution,
} from "./wargear.js";

export interface LoadoutItem { id: string; count: number }
export interface ModelItems { model: string; items: LoadoutItem[] }
export interface LoadoutSlot { model?: string; picks: number; repeats: boolean; alternate: boolean; choices: LoadoutItem[][] }
export interface LoadoutBreakpoint { models: number; choices: number; per_choice?: number }
export interface LoadoutLimit { model?: string; breakpoints: LoadoutBreakpoint[]; choices: LoadoutItem[][] }
export interface LoadoutUniform { model?: string; choices: { items: LoadoutItem[]; substitute: boolean }[] }
/** One app widget: the item an option adds, on its model row, and its input. */
export interface LoadoutOption { model?: string; id: string; input: "checkbox" | "stepper"; default: number }
/** `individual`: the app lists this row's models one by one, each with its own widgets. */
export interface StockRow { model?: string; models: number; items: LoadoutItem[]; individual?: true }
export interface MfmLoadout {
  stock: StockRow[];
  templates: ModelItems[];
  slots: LoadoutSlot[];
  limits: LoadoutLimit[];
  options: LoadoutOption[];
  uniform: LoadoutUniform[];
}

export type LiftResult =
  | { loadout: MfmLoadout }
  | { unresolvedItems: string[]; unresolvedModels: string[] };

/** Sums an item list into one entry per id, sorted by id. */
function items(rows: readonly { id: string; count: number }[]): LoadoutItem[] {
  const out = new Map<string, number>();
  for (const row of rows) if (row.count > 0) out.set(row.id, (out.get(row.id) ?? 0) + row.count);
  return [...out].sort(([a], [b]) => a.localeCompare(b)).map(([id, count]) => ({ id, count }));
}

const byKey = (value: unknown) => JSON.stringify(value);

/**
 * The composition rows that refine a miniature name the dump repeats: the composition names each
 * copy apart ("Veteran Guardsman (Master Vox)", "E-COG with Plasma Torch") instead of repeating it.
 * Copy k maps to the one row starting with `name` that names one of copy k's stock items. `null`
 * unless every copy finds exactly one row and no two copies share a row.
 */
export function refinedRows(name: string, stockByCopy: readonly (readonly string[])[], modelNames: ReadonlySet<string>): string[] | null {
  const rows = [...modelNames].filter((row) => row.startsWith(`${name} `));
  const mapped = stockByCopy.map((stock) => {
    const items = stock.map((item) => item.toLocaleLowerCase());
    const matches = rows.filter((row) => items.some((item) => row.slice(name.length).toLocaleLowerCase().includes(item)));
    return matches.length === 1 ? matches[0] : null;
  });
  if (mapped.some((row) => row === null) || new Set(mapped).size !== mapped.length) return null;
  return mapped as string[];
}

/**
 * The dump's wargear rules for `datasheetId`. `resolve` maps a dump item name to a repo id;
 * `modelRows` counts the unit composition's rows per model name, which the dump's miniatures must match.
 */
export function liftLoadout(
  dump: MfmDump,
  datasheetId: string,
  resolve: (name: string) => string | null,
  modelRows: ReadonlyMap<string, number>,
): LiftResult {
  const modelNames = new Set(modelRows.keys());
  const itemName = dump.byId("wargear_item");
  const miniature = dump.byId("miniature");
  const unresolvedItems = new Set<string>();
  const unresolvedModels = new Set<string>();
  const itemId = (wargearItemId: string): string => {
    const name = dump.enName(itemName.get(wargearItemId)) ?? wargearItemId;
    const id = resolve(name);
    if (!id) unresolvedItems.add(name);
    return id ?? "";
  };
  // A miniature every unit composition caps at 0 (Horrors a split leaves behind) is never in a
  // list, so its wargear rows are not copied.
  const capsByMini = new Map<string, number[]>();
  for (const composition of dump.groupBy("unit_composition", "datasheetId").get(datasheetId) ?? []) {
    for (const row of dump.compositionMiniatures(composition.id)) {
      capsByMini.set(row.miniatureId, [...(capsByMini.get(row.miniatureId) ?? []), row.max]);
    }
  }
  // Equipment drawn as a miniature (the Tidewall defence platform) is wargear, not a model row.
  const equipment = dump.equipmentMiniatureIds();
  const unlisted = (miniatureId: string | null | undefined): boolean =>
    !!miniatureId && (equipment.has(miniatureId) || (capsByMini.get(miniatureId)?.every((max) => max === 0) ?? false));
  const minis = [...miniature.values()]
    .filter((row) => row.datasheetId === datasheetId && !unlisted(row.id))
    .sort((a, b) => (a.displayOrder ?? 0) - (b.displayOrder ?? 0) || a.id.localeCompare(b.id));
  const optionsByGroup = dump.groupBy("wargear_option", "wargearOptionGroupId");
  const groups = dump.groupBy("wargear_option_group", "datasheetId").get(datasheetId) ?? [];
  const stockNames = (miniatureId: string): string[] =>
    groups
      .filter((group) => group.miniatureId === miniatureId)
      .flatMap((group) => optionsByGroup.get(group.id) ?? [])
      .filter((option) => option.defaultValue > 0)
      .flatMap((option) => dump.enName(itemName.get(option.wargearItemId)) ?? []);
  const rowKey = new Map<string, string>();
  for (const row of minis) {
    const name = dump.enName(row) ?? row.id;
    const same = minis.filter((other) => (dump.enName(other) ?? other.id) === name);
    if (same.length === 1) rowKey.set(row.id, name);
    else if (!rowKey.has(row.id)) {
      const refined = (modelRows.get(name) ?? 0) >= same.length ? null : refinedRows(name, same.map((mini) => stockNames(mini.id)), modelNames);
      // Else a name several miniatures share is keyed `name#k`, the k-th of them in display
      // order, matching the k-th same-named row of the composition's models.
      same.forEach((mini, k) => rowKey.set(mini.id, refined?.[k] ?? `${name}#${k + 1}`));
    }
  }
  const modelName = (miniatureId: string | null | undefined): string | undefined => {
    if (!miniatureId) return undefined;
    const key = rowKey.get(miniatureId) ?? dump.enName(miniature.get(miniatureId)) ?? miniatureId;
    const [name, ordinal] = key.split("#");
    if (!modelNames.has(name) || (ordinal !== undefined && Number(ordinal) > (modelRows.get(name) ?? 0))) unresolvedModels.add(key);
    return key;
  };

  // Rows whose miniature the app lists model by model (`isIndividualModels`).
  const individual = new Set(minis.filter((row) => row.isIndividualModels).map((row) => modelName(row.id)!));

  for (const set of dump.groupBy("limited_wargear_choice_set", "datasheetId").get(datasheetId) ?? []) {
    if (set.mandatory) throw new Error(`limited set ${set.id} is mandatory; its meaning is unverified`);
  }
  for (const group of groups) {
    if (group.isStaticWargear) throw new Error(`option group ${group.id} is static wargear; its meaning is unverified`);
  }

  // The default unit's model count per row.
  const defaultComposition = (dump.groupBy("unit_composition", "datasheetId").get(datasheetId) ?? []).find((row) => row.isDefault);
  const defaultModels = new Map<string, number>();
  for (const row of dump.compositionMiniatures(defaultComposition?.id ?? "")) {
    if (unlisted(row.miniatureId)) continue;
    const model = modelName(row.miniatureId);
    if (model) defaultModels.set(model, (defaultModels.get(model) ?? 0) + row.min);
  }

  // Stock: every option with a nonzero default is the default unit's copies of that item.
  const stockRows = new Map<string, { id: string; count: number }[]>();
  const options: LoadoutOption[] = [];
  for (const group of groups) {
    if (unlisted(group.miniatureId)) continue;
    for (const option of optionsByGroup.get(group.id) ?? []) {
      if (option.inputType !== "checkbox" && option.inputType !== "stepper") {
        throw new Error(`option ${option.id} has input ${option.inputType}; its meaning is unverified`);
      }
      const owner = modelName(group.miniatureId);
      options.push({ ...(owner ? { model: owner } : {}), id: itemId(option.wargearItemId), input: option.inputType, default: option.defaultValue });
      if (!(option.defaultValue > 0)) continue;
      const model = modelName(group.miniatureId) ?? "";
      const rows = stockRows.get(model) ?? [];
      rows.push({ id: itemId(option.wargearItemId), count: option.defaultValue });
      stockRows.set(model, rows);
    }
  }

  // Equipment drawn as a miniature is wargear of the datasheet's one model: an unticked checkbox
  // and a slot that takes it or leaves it off.
  const equipmentSlots: LoadoutSlot[] = [];
  const equipmentItems = datasheetEquipment(dump, datasheetId);
  if (equipmentItems.length > 0) {
    if (minis.length !== 1) throw new Error(`${datasheetId}: equipment miniatures on ${minis.length} models; its carrier is unverified`);
    const carrier = modelName(minis[0].id);
    for (const item of equipmentItems) {
      const id = resolve(item.name);
      if (!id) {
        unresolvedItems.add(item.name);
        continue;
      }
      options.push({ ...(carrier ? { model: carrier } : {}), id, input: item.max > 1 ? "stepper" : "checkbox", default: 0 });
      equipmentSlots.push({ ...(carrier ? { model: carrier } : {}), picks: 1, repeats: false, alternate: false, choices: [[], [{ id, count: item.max }]] });
    }
  }

  const optionById = dump.byId("wargear_option");
  const templateOptions = dump.groupBy("base_miniature_loadout_wargear_option", "baseMiniatureLoadoutId");
  const templates: ModelItems[] = [];
  for (const base of dump.groupBy("base_miniature_loadout", "datasheetId").get(datasheetId) ?? []) {
    if (unlisted(base.miniatureId)) continue;
    const model = modelName(base.miniatureId);
    if (!model) continue;
    const rows = (templateOptions.get(base.id) ?? []).flatMap((row) => {
      const option = optionById.get(row.wargearOptionId);
      return option ? [{ id: itemId(option.wargearItemId), count: row.count }] : [];
    });
    templates.push({ model, items: items(rows) });
  }

  const choiceItems = (rows: readonly { wargearItemId: string; count: number | null }[]) =>
    items(rows.map((row) => ({ id: itemId(row.wargearItemId), count: row.count ?? 1 })));

  const loadoutChoices = dump.groupBy("loadout_choice", "loadoutChoiceSetId");
  const loadoutChoiceItems = dump.groupBy("loadout_choice_wargear_item", "loadoutChoiceId");
  const slots: LoadoutSlot[] = [];
  for (const set of dump.groupBy("loadout_choice_set", "datasheetId").get(datasheetId) ?? []) {
    if (unlisted(set.miniatureId)) continue;
    const model = modelName(set.miniatureId);
    slots.push({
      ...(model ? { model } : {}),
      picks: set.limit,
      repeats: set.allowDuplicates,
      alternate: set.alternate,
      choices: (loadoutChoices.get(set.id) ?? []).map((choice) => choiceItems(loadoutChoiceItems.get(choice.id) ?? [])),
    });
  }
  slots.push(...equipmentSlots);

  const limitedChoices = dump.groupBy("limited_wargear_choice", "limitedWargearChoiceSetId");
  const limitedItems = dump.groupBy("limited_wargear_choice_wargear_item", "limitedWargearChoiceId");
  const limitRows = dump.groupBy("wargear_limit", "limitedWargearChoiceSetId");
  const limits: LoadoutLimit[] = [];
  for (const set of dump.groupBy("limited_wargear_choice_set", "datasheetId").get(datasheetId) ?? []) {
    if (unlisted(set.miniatureId)) continue;
    const model = modelName(set.miniatureId);
    const breakpoints = (limitRows.get(set.id) ?? [])
      .map((row) => ({
        models: row.modelCount,
        choices: row.choiceLimit,
        ...(row.duplicateLimit != null ? { per_choice: row.duplicateLimit } : {}),
      }))
      .sort((a, b) => a.models - b.models || a.choices - b.choices);
    if (breakpoints.length === 0) throw new Error(`limited set ${set.id} has no wargear_limit rows`);
    limits.push({
      ...(model ? { model } : {}),
      breakpoints,
      choices: (limitedChoices.get(set.id) ?? []).map((choice) => choiceItems(limitedItems.get(choice.id) ?? [])),
    });
  }

  const uniformChoices = dump.groupBy("all_model_wargear_choice", "allModelWargearChoiceSetId");
  const uniformItems = dump.groupBy("all_model_wargear_choice_wargear_item", "allModelWargearChoiceId");
  const uniform: LoadoutUniform[] = [];
  for (const set of dump.groupBy("all_model_wargear_choice_set", "datasheetId").get(datasheetId) ?? []) {
    if (unlisted(set.miniatureId)) continue;
    const model = modelName(set.miniatureId);
    uniform.push({
      ...(model ? { model } : {}),
      choices: (uniformChoices.get(set.id) ?? []).map((choice) => ({
        items: choiceItems(uniformItems.get(choice.id) ?? []),
        substitute: choice.substitute,
      })),
    });
  }

  if (unresolvedItems.size > 0 || unresolvedModels.size > 0) {
    return { unresolvedItems: [...unresolvedItems].sort(), unresolvedModels: [...unresolvedModels].sort() };
  }
  // Sorted throughout so a re-run over the same dump writes byte-identical data.
  const sortRows = <T>(rows: T[]) => rows.sort((a, b) => byKey(a).localeCompare(byKey(b)));
  for (const slot of slots) sortRows(slot.choices);
  for (const limit of limits) sortRows(limit.choices);
  for (const set of uniform) sortRows(set.choices);
  return {
    loadout: {
      // A row keyed "" is wargear the unit takes once, with no model of its own.
      stock: sortRows([...new Set([...defaultModels.keys(), ...stockRows.keys()])].map((model) => ({
        ...(model ? { model } : {}),
        models: model ? defaultModels.get(model) ?? 0 : 0,
        items: items(stockRows.get(model) ?? []),
        ...(model && individual.has(model) ? { individual: true as const } : {}),
      }))),
      templates: sortRows(templates),
      slots: sortRows(slots),
      limits: sortRows(limits),
      options: sortRows(options),
      uniform: sortRows(uniform),
    },
  };
}

export interface LoadoutLiftReport {
  dirs: { dir: string; matched: number; lifted: number; skipped: { unitId: string; items: string[]; models: string[] }[] }[];
  staged: StagedWrite[];
}

interface CompositionRecord {
  unit_id: string;
  models: { name: string }[];
  added_models?: AddedModel[];
  loadout?: MfmLoadout;
}

/**
 * Writes {@link liftLoadout} onto each dump-backed unit's `unit-compositions.json` record, matching
 * datasheets to repo units the same way the wargear pass does (home faction first) and resolving
 * items with the same resolver, so the ids match the unit's existing loadout data.
 */
export function runLoadoutLift(dump: MfmDump, onlyDir?: string): LoadoutLiftReport {
  const dirs = repoDirs();
  const byDir = new Map<string, DatasheetRow[]>();
  for (const ds of dump.table("datasheet")) {
    if (isShadowedLegend(dump, ds)) continue;
    for (const dir of candidateDirs(dump, ds)) {
      if (!dirs.has(dir)) continue;
      (byDir.get(dir) ?? byDir.set(dir, []).get(dir)!).push(ds);
    }
  }
  const report: LoadoutLiftReport = { dirs: [], staged: [] };
  for (const dir of [...dirs].sort()) {
    if (onlyDir && dir !== onlyDir) continue;
    const compositionPath = path.join(CORE_DIR, dir, "unit-compositions.json");
    if (!fs.existsSync(compositionPath)) continue;
    const compositions = readJsonArray<CompositionRecord>(compositionPath);
    const byUnit = new Map(compositions.map((record) => [record.unit_id, record]));

    const validIds = new Set<string>();
    for (const file of ["weapons.json", "wargear.json"]) {
      const filePath = path.join(CORE_DIR, dir, file);
      if (fs.existsSync(filePath)) for (const record of readJsonArray<{ id?: string }>(filePath)) if (record.id) validIds.add(record.id);
    }
    const sharedWargear = path.join(CORE_DIR, "wargear.json");
    if (fs.existsSync(sharedWargear)) for (const record of readJsonArray<{ id?: string }>(sharedWargear)) if (record.id) validIds.add(record.id);
    const profileNames = new Map<string, Set<string>>();
    for (const unit of readJsonArray<{ id: string; weapon_ids?: string[]; profiles?: { name?: string }[] }>(path.join(CORE_DIR, dir, "units.json"))) {
      for (const id of unit.weapon_ids ?? []) validIds.add(id);
      profileNames.set(unit.id, new Set((unit.profiles ?? []).flatMap((profile) => profile.name ?? [])));
    }
    const audit: AutoResolution[] = [];
    const resolve = makeResolver(validIds, audit, WEAPON_ALIASES[dir] ?? {});

    const matchedUnits = new Set<string>();
    const dirReport = { dir, matched: 0, lifted: 0, skipped: [] as LoadoutLiftReport["dirs"][number]["skipped"] };
    let changed = false;
    const datasheets = (byDir.get(dir) ?? []).slice().sort((a, b) => homeScore(dump, a, dir) - homeScore(dump, b, dir));
    for (const ds of datasheets) {
      const name = dump.enName(ds);
      if (!name) continue;
      const unitId = unitIdForDatasheet(dump, ds);
      if (!unitId) continue;
      const record = byUnit.get(unitId);
      if (!record || matchedUnits.has(unitId)) continue;
      matchedUnits.add(unitId);
      dirReport.matched++;
      const before = byKey([record.loadout ?? null, record.added_models ?? null]);
      const unitResolve = unitScopedResolver(validIds, audit, dir, unitId, resolve, weaponOwnerId(dump, unitId));
      const added = addedModels(dump, ds.id!, unitResolve, profileNames.get(unitId) ?? new Set());
      if ("models" in added && added.models.length > 0) record.added_models = added.models;
      else delete record.added_models;
      const result = liftLoadout(dump, ds.id!, unitResolve, record.models.reduce((rows, model) => rows.set(model.name, (rows.get(model.name) ?? 0) + 1), new Map<string, number>()));
      if ("loadout" in result) {
        record.loadout = result.loadout;
        dirReport.lifted++;
      } else {
        delete record.loadout;
        dirReport.skipped.push({ unitId, items: result.unresolvedItems, models: result.unresolvedModels });
      }
      if ("unresolvedItems" in added) dirReport.skipped.push({ unitId, items: added.unresolvedItems, models: [] });
      if (byKey([record.loadout ?? null, record.added_models ?? null]) !== before) changed = true;
    }
    if (changed) report.staged.push({ path: compositionPath, value: compositions });
    report.dirs.push(dirReport);
  }
  return report;
}
