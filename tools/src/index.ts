// The linked, typed dataset — the primary entry point.
export * from "./data/index.js";

// Generated types for every entity in the dataset.
export * from "./generated.js";

// Plain-English translation of structured data (scoring-card awards + the
// shared Ability-DSL condition humanizer). Cross-impl pinned by conformance.
export * from "./translate/index.js";

// Describer views permit partial trigger and usage blocks.
export type { AbilityTrigger, AbilityUsage } from "./translate/index.js";

// `ScoringTrigger` is emitted by both ./generated.js (schema-derived) and
// ./translate (hand-authored). They are structurally identical; disambiguate the
// two wildcard re-exports in favour of the generated, schema-canonical type.
export type { ScoringTrigger } from "./generated.js";

// `AbilityScope` likewise: ./translate/effect.ts hand-authors a looser view
// for the describer; prefer the generated, schema-canonical type.
export type { AbilityScope } from "./generated.js";

// Terrain geometry resolver (template-anchored layout → board-space vertices).
// Curated (not wildcard) so its internal type aliases don't clash with the
// generated Footprint/TerrainTemplate/TerrainLayout types. Cross-impl pinned.
export {
  resolveLayout,
  polygonCentroid,
  footprintVertices,
  orientedOffsets,
  TerrainResolveError,
  solveCentroid,
  solveCentroidTriangulated,
  solveCentroidAttached,
  solveCentroidAgainstFixed,
  TerrainSolveError,
  keystoneMeasurements,
  BOARD_INCHES,
  TerrainKeystoneError,
} from "./terrain/index.js";
export type {
  ResolvedPiece,
  ResolvedWall,
  ResolvedVec2,
  BoardEdge,
  FeatureRef,
  Keystone,
  KeystoneMeasurement,
  DimensionLine,
  SolveInput,
  TriangulationLine,
  TriangulateInput,
  AttachLine,
  AttachPiece,
  AttachInput,
  FixedLockLine,
  FixedAnchor,
  MovingAttachPiece,
  SolveAgainstFixedInput,
} from "./terrain/index.js";

// Card-driven secondary-mission scoring: compute VP from asserted awards and
// track per-round, per-player scoring. Mirrored by the Rust `wh40kdc::scoring`
// module and pinned by the `conformance/scoring` corpus.
export * from "./scoring/index.js";

// Damage-projection engine (expected-value math over weapon/unit profiles).
// Mirrored by the Rust `wh40kdc::cruncher` module and pinned by the
// `conformance/cruncher` corpus. Pure functions — universal (Node + browser).
export * from "./cruncher/index.js";

// Fleet comparison (attacker set × target-profile set → expected-kills matrix),
// built on the cruncher. Mirrors `python/src/wh40kdc/compare.py`; the per-cell
// math is pinned against Python by the `conformance/compare` corpus.
export * from "./compare.js";

// One unit's damage with a chosen loadout: which weapons and profiles its models use (the
// Pistol rule, one ordinary melee weapon per model) and what each deals. Shared by the damage
// matrix and interactive tools so one scenario scores the same in both. Pure — Node + browser.
export {
  scoreLoadoutWeapons,
  type LoadoutDamageResult,
  type LoadoutWeapon,
  type ModelLoadoutGroup,
  type PistolChoice,
  type ProfileDamage,
  type ProfileScorer,
  type ProfileScoreRequest,
  type SelectedWeaponProfile,
} from "./stack-damage/loadout-scoring.js";
// Which abilities reach units other than their own (auras, unit selections, filtered targets),
// and whether a unit may take an Enhancement: what an interactive tool needs to offer supporting
// units and Enhancement choices.
export { reachesOtherUnits } from "./abilities-resolver/resolver.js";
export { canTakeEnhancement } from "./data/lever-providers.js";
export { meetsEnhancementGroups, missingRequiredAbilities } from "./data/enhancement-eligibility.js";
export {
  validateCandidateLoadout,
  type CandidateLoadoutLegality,
} from "./stack-damage/legality.js";
export {
  attributeSelectedProfile,
  crunchProfileScorer,
  loadoutHitModifier,
  profileApplicableBuffs,
  profileEngineInput,
  resolveUnitWeapon,
  unitLoadoutDamage,
  type DamageAttribution,
  type UnitLoadoutDamageInput,
} from "./stack-damage/unit-damage.js";
// The weapons a loadout's wargear grants and the printed wargear rules it leaves out, scored
// the way the damage matrix scores them.
export {
  baseWargear,
  bearerOnlyRules,
  combinedWargear,
  equippedBuffs,
  groupsWithGrantedWeapons,
  targetEquippedBuffs,
  loadoutWargearScoring,
  wargearContext,
  withGrantedWeapons,
  type LoadoutWargearScoring,
  type WeaponGrant,
  type WeaponGrants,
} from "./stack-damage/weapon-grants.js";

// Roster-highlighting scope: resolve which units an ability's curated
// `applies_to` keyword filter benefits. Mirrors `wh40kdc::scope` (Rust) and
// `wh40kdc.scope` (Python); pinned by the `conformance/applies-to` corpus.
export * from "./scope.js";

// Schema access + AJV validation lives behind the `./validate` subpath export
// (`@alpaca-software/40kdc-data/validate`), NOT the root barrel: it reads
// schema files from disk at module load (node:fs/node:url), which breaks
// browser bundles. The root barrel stays universal (Node + browser).

// Army-list importer (ListForge → resolved 40kdc roster). Types are curated
// rather than re-exported wholesale to avoid name clashes with generated types
// (e.g. BattleSize, LeaderAttachment).
export {
  importListForge,
  importNewRecruit,
  importRoster,
  tryImportRoster,
  decodeListForge,
  importBattleScribe,
  LISTHAMMER_ORIGIN,
  listhammerListId,
  listhammerListText,
  fetchListhammerList,
} from "./import/index.js";

// Army-list exporter (Roster → text or JSON for any of the supported formats).
export {
  exportRoster,
  EXPORT_FORMATS,
  newRecruitJsonSerializer,
  newRecruitSimpleSerializer,
  newRecruitWtcCompactSerializer,
  newRecruitWtcFullSerializer,
  rosterJsonSerializer,
  rosterizerSerializer,
  atc2026CompactSerializer,
  atc2026FullSerializer,
  yellowscribeSerializer,
  yellowscribeArmy,
} from "./export/index.js";
export type { DatasetSerializer, ExportFormat, RosterSerializer, YellowscribeArmy, YellowscribeUnit } from "./export/index.js";
export type { FormatAdapter } from "./import/index.js";
export type {
  ImportOptions,
  ImportResult,
  ImportFailureReason,
  AdapterTrial,
  ListhammerFetchResult,
  Roster,
  RosterUnit,
  RosterWargear,
  RosterSource,
  RosterFormat,
  RosterPoints,
  RosterLeaderAttachment,
  ResolvedRef,
  Candidate,
  Diagnostics,
  Warning,
  WarningCode,
  ParsedRoster,
  ParsedUnit,
  ParsedWargear,
} from "./import/index.js";
