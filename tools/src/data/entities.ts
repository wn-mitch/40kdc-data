/**
 * Linked views over the richly-connected entity types. Each wraps a raw
 * generated record and resolves its relationships lazily against the owning
 * {@link Dataset}; the full underlying record is always available via `.raw`.
 *
 * @packageDocumentation
 */
import { abilityRefId, abilityRefValue, unitAbilityIds, withRating } from "./ability-refs.js";
import type {
  AbilityDSLEntry,
  Faction,
  Phase,
  Unit,
  WargearOption,
  Weapon,
  WeaponKeyword,
} from "../generated.js";
import type { Buff, BuffSource, EngineContext } from "../cruncher/buffs.js";
import { buffsFromKeyword } from "../cruncher/from-keyword.js";
import {
  isAttackStep,
  effectToBuffs,
  momentGate,
  recipientSnapshotReason,
  type EffectTranslation,
  type TranslationPerspective,
} from "../cruncher/from-dsl.js";
import { bindEventSubject } from "../cruncher/from-dsl-selection.js";
import { resolveRecipientSnapshots } from "../cruncher/recipient-snapshots.js";
import type { Dataset } from "./dataset.js";
import { describeAbility, type AbilityAppliesTo, type AbilityLike } from "../translate/effect.js";
import { unitMatchesAppliesTo } from "../scope.js";

/** A unit, linked to its faction, weapons, and abilities. */
export class UnitView {
  constructor(
    /** The full generated `Unit` record. */
    readonly raw: Unit,
    private readonly ds: Dataset,
  ) {}

  get id(): string {
    return this.raw.id;
  }

  get name(): string {
    return this.raw.name;
  }

  get factionId(): string {
    return this.raw.faction_id;
  }

  get role(): Unit["role"] {
    return this.raw.role;
  }

  get keywords(): readonly string[] {
    return this.raw.keywords ?? [];
  }

  get factionKeywords(): readonly string[] {
    return this.raw.faction_keywords ?? [];
  }

  get modelCount(): Unit["model_count"] {
    return this.raw.model_count;
  }

  get points(): Unit["points"] {
    return this.raw.points;
  }

  /** All stat profiles for this unit (at least one is always present). */
  get profiles(): readonly Unit["profiles"][number][] {
    return this.raw.profiles;
  }

  get profileCount(): number {
    return this.raw.profiles.length;
  }

  /** The unit's faction, or `undefined` if its `faction_id` is unknown. */
  get faction(): FactionView | undefined {
    return this.ds.factions.get(this.raw.faction_id);
  }

  /**
   * Weapons referenced by `weapon_ids`, resolved within the unit's own faction —
   * a bare id shared across factions (e.g. `close-combat-weapon`) resolves to the
   * wielder's own copy (issue #59), falling back to global first-wins only for a
   * genuinely cross-faction id. Unresolved ids are skipped.
   */
  get weapons(): WeaponView[] {
    return resolveAll(
      this.raw.weapon_ids,
      (id) => this.ds.weapons.getInFaction(id, this.raw.faction_id) ?? this.ds.weapons.getAny(id),
    );
  }

  /** Abilities referenced by `ability_ids`; unresolved ids are skipped. */
  get abilities(): AbilityView[] {
    return resolveAll(
      unitAbilityIds(this.raw.ability_ids),
      // Ability ids are unique: a chapter unit's supplement ability resolves like any other.
      (id) => this.ds.abilities.get(id),
    );
  }

  /** The rating this unit's datasheet prints for a rated rule (the D3 of Deadly Demise D3), if any. */
  ratingOf(abilityId: string): string | number | undefined {
    const ref = (this.raw.ability_ids ?? []).find((r) => abilityRefId(r) === abilityId);
    return ref === undefined ? undefined : abilityRefValue(ref);
  }

  /** Wargear options (weapon swaps, add-ons, choices) authored for this unit. */
  get wargearOptions(): WargearOption[] {
    return this.ds.wargearOptionsOf(this.raw);
  }

  /**
   * The stat profile at index `i` (default 0). Returns the schema-generated
   * profile object directly so callers can feed it straight to the engine
   * without an intermediate wrapper.
   */
  profileAt(i = 0): Unit["profiles"][number] {
    const profile = this.raw.profiles[i];
    if (profile === undefined) {
      throw new RangeError(
        `UnitView(${this.raw.id}).profileAt(${i}): only ${this.raw.profiles.length} profile(s) defined`,
      );
    }
    return profile;
  }
}

/**
 * An ability, linked to the phases it acts in and the units that have it.
 *
 * Phases are not stored on the ability — they live in `phase-mappings` records.
 *
 * @example
 * units.find("Kharn")!.abilities
 *   .filter(a => a.phases.includes("shooting"));
 */
/**
 * {@link AbilityView.describeBuffs} results by ability record. A translation reads only the
 * record, the rules bundles it names (shared by every game-mode view) and its arguments, so one
 * entry serves every view. Each ability keeps at most {@link TRANSLATIONS_PER_ABILITY} entries.
 */
const TRANSLATIONS = new WeakMap<object, Map<string, EffectTranslation>>();
const TRANSLATIONS_PER_ABILITY = 4096;

/** The cache key of a translation, or undefined when an argument holds a value JSON cannot key. */
function translationKey(source: BuffSource, context: EngineContext | undefined, perspective: string, rating: unknown): string | undefined {
  let keyable = true;
  const key = JSON.stringify([source, context ?? null, perspective, rating ?? null], (_name, value: unknown) => {
    if (value instanceof Map || value instanceof Set || typeof value === "function") keyable = false;
    return value;
  });
  return keyable ? key : undefined;
}

/**
 * Freezes a cached translation, its lists and their entries, so a caller that edits one fails
 * instead of corrupting the cache. It stops there: an entry can point into the ability record.
 */
function freezeTranslation(translation: EffectTranslation): EffectTranslation {
  for (const list of [translation.applied, translation.activatable, translation.unsupported]) {
    for (const entry of list) Object.freeze(entry);
    Object.freeze(list);
  }
  return Object.freeze(translation);
}

export class AbilityView {
  constructor(
    /** The full generated ability record. */
    readonly raw: AbilityDSLEntry,
    private readonly ds: Dataset,
  ) {}

  /** The ability's id (`ability_id` in the raw record). */
  get id(): string {
    return this.raw.ability_id;
  }

  get name(): string {
    return this.raw.name;
  }

  /**
   * Whether this record is a seeded placeholder awaiting DSL authoring
   * (`stub: true`). Its effect is not the ability's real mechanics.
   */
  get isStub(): boolean {
    return this.raw.stub === true;
  }

  /**
   * Whether this record's `game_version.dataslate` is still
   * `"pre-launch-provisional"` (or missing) — meaning its DSL has not been
   * verified against the current 11th-edition dataslate and may reflect older
   * wording or pre-launch drafts.
   */
  get isProvisional(): boolean {
    const dataslate = this.raw.game_version?.dataslate;
    return !dataslate || dataslate === "pre-launch-provisional";
  }

  /**
   * Whether this record is authored (not a stub) and verified against a
   * published dataslate (`!isStub && !isProvisional`). Consumers that render
   * rules sheets can fall back or show a caveat when `isVerified` is `false`.
   */
  get isVerified(): boolean {
    return !this.isStub && !this.isProvisional;
  }

  /**
   * Generated plain-English approximation of this ability's effect + scope,
   * rendered from the DSL by the conformance-pinned describer
   * (`translate/effect.ts`). The dataset carries no rules prose; this is the
   * displayable stand-in.
   */
  describe(): string {
    // The describer reads the effect tree structurally; typed modifiers (a named region's) carry no index signature.
    return describeAbility(this.raw as unknown as AbilityLike);
  }

  /** Game phases this ability acts in, unioned across its phase-mappings. */
  get phases(): Phase[] {
    return this.ds.phasesFor("ability", this.raw.ability_id);
  }

  /** Units that list this ability in their `ability_ids`. */
  get units(): UnitView[] {
    return this.ds.unitsWithAbility(this.raw.ability_id);
  }

  /**
   * The curated `applies_to` keyword filter, or `undefined` when this ability
   * declares no resolvable unit scope. When present, it names which datasheet
   * units the ability benefits — the contract for roster-side highlighting
   * (e.g. a detachment rule that only buffs `POSSESSED` units).
   */
  get appliesTo(): AbilityAppliesTo | undefined {
    return this.raw.applies_to ?? undefined;
  }

  /**
   * Whether this ability's canonical keyword predicate includes `unit`, across
   * its `keywords` + `faction_keywords`. Always `false` when the ability has no
   * `applies_to` (no resolvable scope → no highlight). Pinned by the
   * `conformance/applies-to` corpus.
   */
  affectsUnit(unit: UnitView): boolean {
    return unitMatchesAppliesTo(this.raw.applies_to, unit.raw);
  }

  /**
   * The subset of `candidates` (typically a roster's units) this ability's
   * `applies_to` scope benefits, preserving input order. Empty when the ability
   * declares no scope.
   */
  affectedUnits(candidates: UnitView[]): UnitView[] {
    return candidates.filter((u) => this.affectsUnit(u));
  }

  /**
   * Buff stack this ability contributes against `context`, with provenance
   * tagged via `source` (the caller knows whether this ability is being read
   * as army, detachment, unit, leader, etc.). DSL branches the buff layer
   * can't auto-apply are dropped here; call {@link describeBuffs} if you
   * also want the diagnostics. `perspective` defaults to `"attacker"`; pass
   * `"target"` to translate the ability as a defensive buff (FNP, T/Sv
   * stat-mods, save rerolls, incoming hit penalties).
   */
  getBuffs(
    source: BuffSource,
    context?: EngineContext,
    perspective: TranslationPerspective = "attacker",
    rating?: string | number,
  ): Buff[] {
    return this.describeBuffs(source, context, perspective, rating).applied;
  }

  /**
   * Expand entity-backed ability grants into the referenced reusable bundle.
   * Unresolved, malformed, and cyclic references remain untouched so the DSL
   * translator emits its normal unsupported diagnostic.
   */
  private resolveRulesBundles(effect: unknown, seen = new Set([this.id])): unknown {
    if (Array.isArray(effect)) {
      let copy: unknown[] | undefined;
      for (let i = 0; i < effect.length; i++) {
        const resolved = this.resolveRulesBundles(effect[i], seen);
        if (resolved !== effect[i]) {
          copy ??= [...effect];
          copy[i] = resolved;
        }
      }
      return copy ?? effect;
    }
    if (effect === null || typeof effect !== "object") return effect;

    const node = effect as Record<string, unknown>;
    if (node.type === "ability-grant" && node.modifier !== null && typeof node.modifier === "object") {
      // Expanding a model's grant into a unit effect would erase its recipient.
      const recipient = node.target;
      if (recipient === "this-model" || recipient === "model-in-this-unit" || (recipient !== null && typeof recipient === "object" && "level" in recipient && recipient.level === "model")) return effect;
      const modifier = node.modifier as Record<string, unknown>;
      const abilityId = modifier.ability;
      if (modifier.rules_bundle === true && typeof abilityId === "string" && !seen.has(abilityId)) {
        const target = this.ds.abilities.get(abilityId);
        const targetEffect = target?.raw.effect as unknown;
        if (
          targetEffect !== null &&
          typeof targetEffect === "object" &&
          (targetEffect as Record<string, unknown>).type === "rules-bundle"
        ) {
          const nextSeen = new Set(seen);
          nextSeen.add(abilityId);
          return this.resolveRulesBundles(targetEffect, nextSeen);
        }
      }
    }

    let copy: Record<string, unknown> | undefined;
    for (const [key, value] of Object.entries(node)) {
      const resolved = this.resolveRulesBundles(value, seen);
      if (resolved !== value) {
        copy ??= { ...node };
        copy[key] = resolved;
      }
    }
    return copy ?? effect;
  }

  /**
   * Full DSL→Buff translation, including the `unsupported` list of effect
   * fragments the buff layer can't model. The SPA renders these as warnings
   * so users see which abilities have effects that need a manual toggle.
   */
  describeBuffs(
    source: BuffSource,
    context?: EngineContext,
    perspective: TranslationPerspective = "attacker",
    rating?: string | number,
  ): EffectTranslation {
    const key = translationKey(source, context, perspective, rating);
    if (key === undefined) return this.translate(source, context, perspective, rating);
    let byKey = TRANSLATIONS.get(this.raw);
    if (!byKey) TRANSLATIONS.set(this.raw, (byKey = new Map()));
    let translation = byKey.get(key);
    if (!translation) {
      if (byKey.size >= TRANSLATIONS_PER_ABILITY) byKey.clear();
      translation = freezeTranslation(this.translate(source, context, perspective, rating));
      byKey.set(key, translation);
    }
    return translation;
  }

  /** {@link describeBuffs} without the cache. */
  private translate(
    source: BuffSource,
    context: EngineContext | undefined,
    perspective: TranslationPerspective,
    rating: string | number | undefined,
  ): EffectTranslation {
    const ctx: EngineContext = context ?? { phase: "shooting" };
    // A rated rule ({rating: true}) reads the rating the owning unit prints.
    const resolved = withRating(this.resolveRulesBundles(this.raw.effect), rating);
    const needsSnapshot = recipientSnapshotReason(this.raw.trigger, resolved);
    if (needsSnapshot && (source.kind !== "ability" || source.abilityId !== this.id)) return {
      applied: [], activatable: [],
      unsupported: [{ reason: "recipient snapshot source does not own this ability", effectFragment: this.raw.effect }],
    };
    const snapshot = needsSnapshot
      ? resolveRecipientSnapshots(this.raw.trigger, resolved, source, isAttackStep, ctx, perspective, momentGate)
      : undefined;
    if (snapshot?.reason) return {
      applied: [], activatable: [],
      unsupported: [{ reason: snapshot.reason, effectFragment: this.raw.effect }],
    };
    const bound = this.raw.trigger == null ? resolved : bindEventSubject(this.raw.trigger, resolved, ctx, perspective);
    const moment = snapshot ? snapshot.effect : triggerGated(this.raw.behavior, this.raw.trigger, bound);
    const translation = effectToBuffs(
      moment,
      source,
      ctx,
      perspective,
      { usage: this.raw.usage, duration: this.raw.scope?.duration, trigger: this.raw.trigger },
    );
    // A menu option whose pool the snapshots cannot resolve is refused alone, ahead of the rest.
    const translated = snapshot && snapshot.scoped.length > 0
      ? { ...translation, unsupported: [...snapshot.scoped, ...translation.unsupported] } : translation;
    // An aura (an effect whose target filter reaches units `within` N", e.g. a "within 18\""
    // reroll) gates on distance to the target. Stamp it here rather than in the effect
    // translator so the `effect-translation` corpus (bare effects) is unaffected; the gate is
    // permissive until a caller sets `distanceInches`. Only a single inch range gates.
    const range = auraInches(resolved, ctx.battleRound);
    if (range === undefined) return translated;
    const gate = (b: Buff): Buff => ({
      ...b,
      applicableWhen: { ...b.applicableWhen, maxRangeInches: range },
    });
    return {
      applied: translated.applied.map(gate),
      unsupported: translated.unsupported,
      activatable: translated.activatable.map((a) => ({ ...a, buffs: a.buffs.map(gate) })),
    };
  }
}

/** The one inch range every aura-filtered effect target in `effect` reaches, if there is exactly one. */
export function auraInches(effect: unknown, battleRound?: number): number | undefined {
  const found = new Set<number>();
  const walk = (node: unknown): void => {
    if (Array.isArray(node)) return node.forEach(walk);
    if (node === null || typeof node !== "object") return;
    const rec = node as Record<string, unknown>;
    const target = rec.target;
    if (target !== null && typeof target === "object" && "within" in target) {
      const within = target.within;
      // A range from a Stratagem's named target is not one from this ability's unit.
      const fromNamedTarget = within !== null && typeof within === "object" && "of" in within && within.of !== null && typeof within.of === "object" && "stratagem_target" in within.of;
      if (within !== null && typeof within === "object" && "range" in within && !fromNamedTarget) {
        let range = within.range;
        if (range !== null && typeof range === "object" && "per_battle_round" in range) {
          const tiers = range.per_battle_round;
          range = Array.isArray(tiers) && battleRound !== undefined && Number.isInteger(battleRound) && battleRound > 0
            ? tiers[Math.min(battleRound, tiers.length) - 1]
            : undefined;
        }
        if (range !== null && typeof range === "object" && "inches" in range && typeof range.inches === "number") found.add(range.inches);
      }
    }
    if (rec.type === "ability-grant" && (target === "this-model" || target === "model-in-this-unit" || (target !== null && typeof target === "object" && "level" in target && target.level === "model"))) return;
    Object.values(rec).forEach(walk);
  };
  walk(effect);
  return found.size === 1 ? [...found][0] : undefined;
}

/**
 * A reactive ability's effect gated on its trigger, the way a `timing-is` condition gates it:
 * the moment is one the player opts into, so a triggered buff is an activatable lever
 * (`<ability>@<event>`) rather than always on. Several triggers are alternatives. A trigger on
 * an attack step is met by every attack, and an activated ability (a stratagem) is already
 * opt-in, so neither is gated.
 */
export function triggerGated(behavior: unknown, trigger: unknown, effect: unknown): unknown {
  if (behavior !== "reactive") return effect;
  const triggers = Array.isArray(trigger) ? trigger : [trigger];
  // An ability firing on an attack step applies to every attack; its trigger condition is
  // already how the authored data gates such abilities (in the effect), so nothing is added.
  if (triggers.some(isAttackStep)) return effect;
  return momentGate(trigger, effect);
}


/** A weapon, linked to the units that carry it. */
export class WeaponView {
  constructor(
    /** The full generated `Weapon` record. */
    readonly raw: Weapon,
    private readonly ds: Dataset,
  ) {}

  get id(): string {
    return this.raw.id;
  }

  get name(): string {
    return this.raw.name;
  }

  get type(): string {
    return this.raw.type;
  }

  /** All stat profiles for this weapon (at least one is always present). */
  get profiles(): readonly Weapon["profiles"][number][] {
    return this.raw.profiles;
  }

  get profileCount(): number {
    return this.raw.profiles.length;
  }

  /** Units that list this weapon in their `weapon_ids`. */
  get units(): UnitView[] {
    return this.ds.unitsWithWeapon(this.raw.id);
  }

  /** The stat profile at index `i` (default 0). */
  profileAt(i = 0): Weapon["profiles"][number] {
    const profile = this.raw.profiles[i];
    if (profile === undefined) {
      throw new RangeError(
        `WeaponView(${this.raw.id}).profileAt(${i}): only ${this.raw.profiles.length} profile(s) defined`,
      );
    }
    return profile;
  }

  /**
   * Catalog views for each keyword referenced by profile `i`, paired with the
   * reference-site parameters. Unresolved keyword ids are skipped.
   */
  keywordsAt(
    i = 0,
  ): { keyword: WeaponKeywordView; parameters: Record<string, unknown> | undefined }[] {
    const profile = this.profileAt(i);
    const refs = profile.keywords ?? [];
    const out: { keyword: WeaponKeywordView; parameters: Record<string, unknown> | undefined }[] = [];
    for (const ref of refs) {
      const view = this.ds.weaponKeywords.get(ref.keyword_id);
      if (!view) continue;
      out.push({
        keyword: view,
        parameters: ref.parameters as Record<string, unknown> | undefined,
      });
    }
    return out;
  }

  /**
   * Buffs contributed by profile `i`'s intrinsic keywords against `context` —
   * the natural "what does this profile bring on its own?" call the engine
   * makes automatically before adding ability/manual buffs.
   */
  profileBuffs(i: number | undefined, context: EngineContext): Buff[] {
    const index = i ?? 0;
    const out: Buff[] = [];
    for (const { keyword, parameters } of this.keywordsAt(index)) {
      out.push(
        ...buffsFromKeyword({
          keywordId: keyword.id,
          weaponId: this.raw.id,
          effect: keyword.raw.effect,
          ...(parameters !== undefined ? { parameters } : {}),
          context,
        }),
      );
    }
    return out;
  }
}

/**
 * A weapon-keyword catalog entry, linked to the weapons whose profiles
 * reference it. Exposes the keyword's mechanical effect as a buff stack
 * via {@link getBuffs}.
 */
export class WeaponKeywordView {
  constructor(
    /** The full generated `WeaponKeyword` record. */
    readonly raw: WeaponKeyword,
    private readonly ds: Dataset,
  ) {}

  get id(): string {
    return this.raw.id;
  }

  get name(): string {
    return this.raw.name;
  }

  /** Weapons whose profiles reference this keyword id. */
  get weapons(): WeaponView[] {
    return this.ds.weaponsWithKeyword(this.raw.id);
  }

  /**
   * Buff contributions from this catalog entry, for one reference site:
   * pass the keyword's `parameters` (e.g. `{ value: 1 }` for Sustained Hits 1)
   * along with the `weaponId` that's carrying it (used as the buff source)
   * and the engine `context` (e.g. attacker stationary?).
   */
  getBuffs(
    parameters: Record<string, unknown> | undefined,
    weaponId: string,
    context: EngineContext,
  ): Buff[] {
    return buffsFromKeyword({
      keywordId: this.raw.id,
      weaponId,
      effect: this.raw.effect,
      ...(parameters !== undefined ? { parameters } : {}),
      context,
    });
  }
}

/** A faction, linked to its units and the records scoped to it. */
export class FactionView {
  constructor(
    /** The full generated `Faction` record. */
    readonly raw: Faction,
    private readonly ds: Dataset,
  ) {}

  get id(): string {
    return this.raw.id;
  }

  get name(): string {
    return this.raw.name;
  }

  /** URL to the faction's logo/emblem image, or `undefined` if unset. */
  get logoUrl(): string | undefined {
    return this.raw.logo_url;
  }

  /** Units whose `faction_id` is this faction (may be empty for successors). */
  get units(): UnitView[] {
    return this.ds.units.byFaction(this.raw.id);
  }

  /** Faction-scoped abilities (abilities whose `faction_id` is this faction). */
  get abilities(): AbilityView[] {
    return this.ds.abilities.byFaction(this.raw.id);
  }

  /** Distinct weapons carried by this faction's units. */
  get weapons(): WeaponView[] {
    const seen = new Set<string>();
    const out: WeaponView[] = [];
    for (const unit of this.units) {
      for (const weapon of unit.weapons) {
        if (seen.has(weapon.id)) continue;
        seen.add(weapon.id);
        out.push(weapon);
      }
    }
    return out;
  }
}

/** Resolve a list of ids, dropping any that don't resolve. */
function resolveAll<V>(ids: string[] | undefined, get: (id: string) => V | undefined): V[] {
  const out: V[] = [];
  for (const id of ids ?? []) {
    const v = get(id);
    if (v !== undefined) out.push(v);
  }
  return out;
}
