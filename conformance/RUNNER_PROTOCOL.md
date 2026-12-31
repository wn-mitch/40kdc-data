# Conformance runner protocol

Every language port of `40kdc-data` ships a small **runner** binary that the cross-implementation differ in `tooling/parity/` drives. Runners exist so a single harness can replay the conformance corpus against any pair of implementations and assert byte-equal results — they are not part of the public API of any port.

This document is the protocol contract. Changes to it bump [`SPEC_VERSION`](./SPEC_VERSION).

## Status

The protocol is implemented in TypeScript (`tools/src/runner.ts`), Rust
(`crates/wh40kdc/src/bin/wh40kdc-runner.rs`), Python
(`python/src/wh40kdc/runner.py`, invoked as `python -m wh40kdc.runner`), and Go
(`go/cmd/wh40kdc-runner`); all report the `spec_version` in
[`SPEC_VERSION`](./SPEC_VERSION). The cross-impl differ in `tooling/parity/`
drives any pair of runners against the corpus
(`--pair ts,rust | ts,py | rust,py | ts,go | rust,go | py,go`).

## Wire format

Runners are stdin/stdout processes. The differ launches a runner once and reuses it for an entire corpus run — **no per-case process invocation** (R interpreter startup alone would make that intolerable). Communication is newline-delimited JSON (NDJSON):

- The differ writes one request per line on the runner's stdin.
- The runner writes one response per line on its stdout.
- The runner writes diagnostics on stderr; stdout is reserved for protocol messages only.

Each line is exactly one valid JSON object terminated by `\n`. UTF-8, no BOM. Lines are not pretty-printed.

## Handshake

The first request after launch is always:

```json
{"op":"init","args":{"spec_version":1,"locale":"C","tz":"UTC","seed":0}}
```

The runner responds with:

```json
{"ok":true,"value":{"impl":"ts","spec_version":1,"impl_version":"0.4.2"}}
```

The differ fails the run if `spec_version` doesn't match between the request and the response, or if the runner's reported `impl_version` doesn't match what the differ expected based on the implementation under test. `impl` is one of `"ts"`, `"rust"`, `"py"`, `"go"`, `"r"`.

After a successful init the runner must honor the negotiated `locale`, `tz`, and `seed` for all subsequent requests. Implementations that cannot constrain these (e.g., a library that reads `$LANG` internally) must fail the init.

## Operations

After init, the differ issues operation requests. Every request has shape `{"op":"<name>","args":{…}}` and every response has shape `{"ok":true,"value":…}` or `{"ok":false,"error_kind":"<enum>","error_payload":…}`.

The minimum op set:

### `normalize`

```json
{"op":"normalize","args":{"input":"Khârn the Betrayer"}}
```

Response value is a string. Equivalent to TS `normalizeName(input)` / Rust `normalize_name(input)`.

### `import`

```json
{"op":"import","args":{"format":"newrecruit-wtc-compact","input":"…raw text or JSON-stringified object…"}}
```

`format` is one of `listforge`, `newrecruit-json`, `newrecruit-wtc-compact`, `newrecruit-wtc-full`, `newrecruit-simple`, `rosterizer`, `gw`. The `input` field is always a string — JSON formats carry their payload as a JSON-encoded string, text formats carry the raw text. Response value is the resolved `Roster` shape (matches `expected.roster.json` goldens after stripping `source` and `diagnostics` for non-canonical inputs — see CONFORMANCE.md).

A `tryImport` op also exists for auto-detection cases:

```json
{"op":"try_import","args":{"input":"…raw payload…"}}
```

The response value includes the detected `format` plus the imported roster.

### `export`

```json
{"op":"export","args":{"format":"newrecruit-wtc-compact","roster":{…Roster…}}}
```

`format` is one of `newrecruit-json`, `newrecruit-wtc-compact`, `newrecruit-wtc-full`, `newrecruit-simple`, `roster-json`, `rosterizer`, `atc-2026-compact`, `atc-2026-full`, `yellowscribe`. The last three are **export-only** (no matching `import` format): the ATC 2026 formats reuse the WTC bodies under the ATC 2026 list-submission header, and `yellowscribe` writes a `.ros` roster that also reads stat lines, weapons and abilities from the embedded dataset. Response value is a string — the exported roster in the requested format. The differ asserts string equality across implementations.

### `linked_query`

```json
{"op":"linked_query","args":{"query":"abilities_of","input":{"unitId":"intercessor-squad"}}}
```

The `query` enum covers the read paths on `Dataset`:

| `query`                  | `input`                              | result type |
|--------------------------|--------------------------------------|-------------|
| `find_unit`              | `{"query":"<string>"}`               | unit id or null |
| `find_weapon`            | `{"query":"<string>"}`               | weapon id or null |
| `find_faction`           | `{"query":"<string>"}`               | faction id or null |
| `find_ability`           | `{"query":"<string>"}`               | ability id or null |
| `abilities_of`           | `{"unitId":"<id>"}`                  | ordered list of ability ids |
| `weapons_of`             | `{"unitId":"<id>"}`                  | ordered list of weapon ids |
| `wargear_options_of`     | `{"unitId":"<id>"}`                  | ordered list of wargear-option ids |
| `base_loadout`           | `{"unitId":"<id>","modelCount":"<n>"}` | sorted list of `"id:count"` strings |
| `weapon_bounds`          | `{"unitId":"<id>","modelCount":"<n>"}` | sorted list of `"id:min-max"` strings |
| `maximal_loadout`        | `{"unitId":"<id>","modelCount":"<n>"}` | sorted list of `"id:count"` strings |
| `loadout_candidates`     | `{"unitId":"<id>","factionId"?:"<id>","modelCount":"<n>","limit"?:"<n>"}` | ordered list of encoded candidates |
| `phases_of`              | `{"abilityId":"<id>"}`               | ordered list of phase enum values |
| `faction_of`             | `{"unitId":"<id>"}`                  | faction id or null |
| `abilities_of_faction`   | `{"factionId":"<id>"}`               | ordered list of ability ids |
| `weapons_of_faction`     | `{"factionId":"<id>"}`               | ordered list of weapon ids |
| `base_size_of`           | `{"unitId":"<id>"}`                  | encoded base (`round:32`, `oval:75x42`, `flying-base:small:draft`, `hull:draft`) or null |
| `model_bases_of`         | `{"unitId":"<id>"}`                  | ordered list of `"<model name>=<encoded base or none>"` in composition order |
| `logo_url_of_faction`    | `{"factionId":"<id>"}`               | logo URL or null |
| `units_with_keyword`     | `{"keyword":"<string>"}`             | list of unit ids |
| `allies_for`             | `{"factionId":"<id>","detachmentIds":["<id>", …]}` | list of allied-rule ids |
| `ally_units_for`         | `{"ruleId":"<id>"}`                  | list of unit ids the allied rule offers |
| `leaders_attachable_to`  | `{"bodyguardId":"<id>"}`             | list of leader unit ids |
| `bodyguards_attachable_from` | `{"leaderId":"<id>"}`            | list of bodyguard unit ids |
| `reactive_trigger_ability_ids` | `{}`                           | list of ability ids with a reactive trigger |
| `events_with_triggers`   | `{}`                                 | list of game events some ability triggers on |
| `triggers_for_event`     | `{"event":"<event>"}`                | list of ability ids triggered by the event |
| `get_enhancement`        | `{"id":"<id>"}`                      | the resolved enhancement's current id (a renamed id resolves to its new record) or null |
| `units_of_faction`       | `{"factionId":"<id>"}`               | list of unit ids (`units.by_faction`) |
| `detachments_of_faction` | `{"factionId":"<id>"}`               | list of detachment ids (`detachments.by_faction`) |
| `get_unit`               | `{"unitId":"<id>"}`                  | unit id (`units.get_any`) or null |
| `get_detachment`         | `{"detachmentId":"<id>"}`            | detachment id (`detachments.get_any`) or null |
| `find_enhancement`       | `{"query":"<string>"}`               | enhancement id or null |
| `find_detachment`        | `{"query":"<string>"}`               | detachment id or null |

Queries that take `unitId` also accept an optional `"factionId"`: the unit resolves in that faction (a shared chassis diverges per faction), else first-wins.

Every query's `input` may also carry `"gameMode"`: one of `matched-play`, `combat-patrol`, `boarding-actions`, `crusade`, `all`. The query then runs against the dataset's view of that mode; without it, against the `matched-play` view. An unknown mode answers `INVALID_INPUT`. See the game-mode view contract in `CONFORMANCE.md`.

Ordering semantics for each query are documented per-area in `CONFORMANCE.md`. The runner protocol itself is opaque to whether the order is load-bearing — it simply emits whatever the implementation's public API returns.

`base_loadout`, `weapon_bounds`, `maximal_loadout` and `loadout_candidates` answer through the unit's loadout view (`Dataset.loadoutOf`): its MFM loadout rules when its composition has a `loadout`, else its authored wargear options. Under MFM rules, `base_loadout` is the base loadout of the bulk row split (`mfm_unit` `base`), `weapon_bounds` is each item's widest range over every row split a tier allows, `maximal_loadout` is the configuration of the bulk split that adds the most copies over the base (Σ max(0, count − base); the first in search order on a tie), and `loadout_candidates` is `mfm_unit`'s candidate list (limit default 256). Every one returns an empty list when no squad size has `modelCount` models, and `INTERNAL_ERROR` when a row has too many bundles to search.

Without MFM rules, `loadout_candidates` selects every composition tier whose summed model-row range contains `modelCount`, in tier declaration order (or the top-level model rows when there are no tiers). For each applicable tier it enumerates exact row allocations by pure descending recursive enumeration: model-row declaration order, with each row's count visited from its feasible high end down to its low end. Within each row, declared variants precede their compatible option states in canonical provenance order. It emits `"<witness> => <counts>"`; a variant-free witness is the nonzero model rows in declaration order as `<name>×<count>`, separated by `;`, while variant selections retain their variant identity in the witness; counts are ascending `id:count` pairs separated by `,`. Encoded candidates are globally deduplicated by first occurrence and emitted in that deterministic traversal order (witness groups retain their first-seen traversal order). Traversal stops after finding distinct `limit + 1` legal encodings, returning the first `limit` plus the final `"…truncated"` marker; `limit` defaults to 256, and `limit=0` returns the marker iff any legal candidate exists. The limit does not make proof of no solution universally bounded: rejected, duplicate, and no-solution branches may still require exhaustive search. Exact legality is independent of this output traversal and limit and remains exhaustive. A missing composition or model count admitted by no tier returns an empty list.

### `check_unit_legality`

```json
{"op":"check_unit_legality","args":{"unitId":"chaos-terminators","factionId":"world-eaters","modelCount":10,"counts":{"reaper-autocannon":2}}}
```

Whole-unit loadout legality (the `roster_legality` corpus), through the unit's loadout view. `unitId` is resolved in `factionId` when supplied (shared chassis diverge per faction), else first-wins. `counts` maps weapon/wargear id → count and is the whole loadout: an item left out has 0 copies. The response `value` is the violation list as **sorted `"code:id"` strings**; an empty array means legal. Under MFM rules the counts are legal when the MFM checker accepts them on any row split a tier allows. Otherwise: `invalid-model-count:<unit>` when no split exists; else `exceeds-max:<item>` / `below-min:<item>` for each item outside its `weapon_bounds` range (an item the unit cannot carry has range 0–0); else `swap-conflict:<unit>`. Without MFM rules the authored-option checker answers (codes: `exceeds-max`, `below-min`, `swap-conflict`, `exceeds-allowance`, `invalid-model-count`).

### `check_mfm_loadout`

```json
{"op":"check_mfm_loadout","args":{"unitId":"paladin-squad","factionId":"grey-knights","models":{"Paladin":4,"Paragon":1},"counts":{"nemesis-force-weapon-paladin-squad":5,"storm-bolter-paladin-squad":3,"psycannon":2}}}
```

Wargear legality against the unit's MFM loadout rules (the `mfm_loadout` corpus). `unitId` resolves as for `check_unit_legality`; the unit's faction-scoped composition supplies `loadout`. `models` maps a loadout model row (a name several rows share is `name#k`) to its model count; `counts` maps item id to copies. Both must map to non-negative integers, else `INVALID_INPUT`. The response `value` is the violation list as `{code, message}` objects in the checker's order (codes: `unknown-item`, `no-assignment`, `too-many-options`); an empty array means legal, and `null` means the unit has no `loadout`.

### `default_mfm_loadout`

```json
{"op":"default_mfm_loadout","args":{"unitId":"paladin-squad","factionId":"grey-knights"}}
```

The default unit of the unit's MFM loadout: `{models, counts}`, each an object of non-negative integers, or `null` when the unit has no `loadout`.

### `mfm_unit`

```json
{"op":"mfm_unit","args":{"unitId":"boyz","factionId":"orks","modelCount":20,"limit":4}}
```

A unit at a total model count under its MFM loadout. `limit` (default 4) caps `candidates`. In place of `unitId`/`factionId`, `mfm_unit`, `mfm_assignment` and `check_mfm_unit` accept `composition`: a fabricated unit composition (`models`, optional `tiers`, `loadout`) read as the unit's own. The response `value` is `null` when the unit has no `loadout`, else `{rows, base, bounds, groups, candidates}`:

- `rows`: each loadout row's model count. The first tier (in declaration order) whose summed range holds `modelCount` fixes each row's range; the default unit's rows are clamped into it, and the difference goes to (or comes from) the row with the most default models that has room, ties to the first in stock order. A row written `name#k`, with `k` a positive decimal integer, takes the range of the k-th composition row of that name; any other name, the sum of all composition rows with exactly that name.
- `base`: `{counts, legal}`. The default unit's copies plus each row's template once per model it gains (less once per model it loses), when the checker accepts that; else the default copies scaled per model when they split evenly and the checker accepts that; else the template-resized copies with `legal: false`.
- `bounds`: each item the unit can carry, `{min, max}` over the legal configurations, or `null` when there are none.
- `groups`: the first assignment of `base.counts` to models (see `mfm_assignment`), or `null`.
- `candidates`: the first `limit` distinct legal configurations in search order, each `"<witness> => <counts>"`. The witness lists each group as `<row>×<models>[<items>]`, then `unit[<items>]` for the unit's own wargear when it has any, joined by `; `; items and counts are ascending `id:count` pairs joined by `,`. More than `limit` configurations appends `"…truncated"`.

When no tier holds `modelCount`, `rows`, `base`, `bounds` and `groups` are `null` and `candidates` is empty. A row with more than 200,000 bundles is not searched: `mfm_unit` and `mfm_assignment` answer `INTERNAL_ERROR` with the row in `detail`.

### `mfm_assignment`

```json
{"op":"mfm_assignment","args":{"unitId":"boyz","factionId":"orks","modelCount":10,"counts":{"choppa-boyz":9,"slugga":9,"shoota-boyz":9,"kustom-choppa-boyz":1,"kombi-skorcha-boyz":1}}}
```

How `counts` sit on the unit's models: `{groups, unit, counts}` for the first legal configuration the search finds with exactly these copies, or `null` (also for an unbuildable size or a unit without `loadout`). `groups` are `{model, count, items}` with rows in code-unit order and, within a row, bundles in bundle order.

### `check_mfm_unit`

```json
{"op":"check_mfm_unit","args":{"unitId":"boyz","factionId":"orks","modelCount":10,"counts":{"choppa-boyz":9}}}
```

`check_mfm_loadout` at the rows `mfm_unit` gives `modelCount`, or `[{code: "invalid-model-count", message}]` when no tier holds it; `null` for a unit without `loadout`.

### `check_roster_legality`

```json
{"op":"check_roster_legality","args":{"factionId":"world-eaters","battleSize":"strike-force","forceDisposition":"purge-the-foe","detachments":[{"id":"berzerker-warband"}],"units":[{"unitId":"daemon-prince-of-khorne","modelCount":1,"isWarlord":true,"enhancementId":null,"leaderBodyguardId":null,"counts":{}}]}}
```

Whole-army legality over a compact roster spec (the `roster_validation` corpus). Points and detachment-point costs are looked up from the dataset (not caller-supplied). Each unit carries `unitId`, `modelCount`, `isWarlord`, `enhancementId` (or null), `leaderBodyguardId` (or null), `counts` (weapon/wargear id → count, fed to the per-unit loadout check), and optionally `keywordOverrides` (keywords the list gives the unit, such as a chosen Mark of Chaos). A unit's `max_model_count` caps its size: a larger `modelCount` is `invalid-model-count`. The response `value` is **sorted `"<scope>|<severity>|<code>:<id>"` strings**: `scope` is `army` for army-wide violations or `u<index>` (0-based into `units`) for unit-scoped ones; `severity` is `error` or `warn`. A roster is **legal iff it has no `error` entries** (a warn-only result is legal). Codes — per-unit loadout (as above, all `error`); army-construction `error`: `enhancement-wrong-detachment`, `enhancement-on-non-character` (a unit that is not a CHARACTER given an enhancement that is neither `upgrade_tag` nor `equipable_by_non_character`), `enhancement-on-epic-hero` (an EPIC HERO given an Enhancement without `equipable_by_epic_hero`, Upgrades included), `enhancement-on-excluded-model` (every model row of the unit's composition is `excluded_from_enhancements`), `enhancement-keyword-mismatch`, `enhancement-missing-ability` (the bearer's datasheet lacks a core ability the enhancement's `required_ability_ids` names), `enhancement-missing-wargear` (the bearer's `counts` lack a weapon the enhancement's `required_wargear_ids` names), `enhancement-bearer-cannot-be-warlord` (the Warlord carries an enhancement with `bearer_cannot_be_warlord`), `enhancement-excluded-keyword`, `enhancement-over-max-targets`, `leader-attachment-illegal` (also when every applicable conditional group listing the bodyguard fails a gate: its `required_detachment_id` is not selected, its `excluded_detachment_id` is, or the leader and bodyguard do not both carry its `required_shared_keyword`; an enhancement's `attachment_bodyguard_ids` grant is not gated), `leader-must-attach`, `points-over-limit`, `detachment-points-over`, `detachment-tag-conflict`, `detachment-restriction-required`, `detachment-restriction-excluded`, `no-warlord`, `multiple-warlords`, `warlord-not-mandated` (a selected detachment's `mandatory_warlord_datasheet_ids` names none of the chosen Warlords; skipped when there is no Warlord), `cannot-be-warlord` (unit-scoped: every model row of the Warlord's unit composition is `cannot_be_warlord`, unless a selected detachment's mandatory or granted Warlord datasheets name it), `warlord-not-character` (unit-scoped: the Warlord's unit is not a CHARACTER and no model row is `can_be_non_character_warlord`), `warlord-not-supreme-commander` (id = the army's Supreme Commander unit ids sorted and joined with `+`: the army includes units with an `is_supreme_commander` model row, not barred by `cannot_be_warlord`, and none of them is the Warlord; skipped when there is no Warlord), `detachment-excluded-datasheet` (unit-scoped: the unit is in a selected detachment's `excluded_datasheet_ids`), `unit-excluded-from-faction` (unit-scoped: the unit's `excluded_faction_keywords` names one of the army faction's keywords), `unit-limit-exceeded` (id = the unit id: more units share a datasheet than the battle size's unit limit — incursion 2, strike-force 3, doubled for BATTLELINE (including conditional Battleline) and DEDICATED TRANSPORT units, 1 for every EPIC HERO), `enhancement-limit-exceeded` (id `roster`: more distinct Enhancements than the battle size allows — incursion 2, strike-force 4; an enhancement with `counts_toward_enhancement_limit: false` is not counted), `keyword-limit-exceeded` (id = the cap's keywords sorted and joined with `+`: a faction `keyword_limits` entry's count exceeds its `max` — in `units` mode (default) the number of units carrying all its keywords, in `alternatives` mode the number of its keywords carried by any unit; units with an exempt faction keyword never count — or a selected detachment's `keyword_limit_overrides` max for the same keyword set, the largest when several apply), `ally-pool-not-offered` / `ally-cannot-be-warlord` / `ally-cannot-take-enhancements` (unit-scoped) and `ally-points-over-limit` (id = the rule id) for the army faction's own units listed by an `exclusive` allied rule drawn from it (the rule's army and detachment gates, points cap, and Warlord/Enhancement locks; a selected detachment's mandatory or granted Warlord datasheets lift the Warlord lock), `unit-minimum-unmet`; points use a unit's `detachment_pricing` tiers when one names a selected detachment; and `warn` (advisory — provisional 11e Force-Disposition data): `disposition-not-picked`, `disposition-invalid`.

### `candidate_affordability`

```json
{"op":"candidate_affordability","args":{"factionId":"world-eaters","battleSize":"strike-force","pointsLimitOverride":null,"units":[{"unitId":"chaos-terminators","modelCount":5}],"candidateUnitIds":["jakhals","chaos-terminators"]}}
```

Cheapest-next-copy pricing + affordability for a set of candidate units (the `affordability` corpus). The points limit is `pointsLimitOverride` when set, else the battle-size default; `remaining = limit − Σ baseUnitPoints(current, ordinal) − Σ enhancement cost`. For each candidate, `nextCopyCost` is the ordinal-aware cheapest entry cost (the minimum over its points tiers of `baseUnitPoints(unit, tier.models, nextOrdinal)`, where `nextOrdinal` counts existing copies of that datasheet + 1), and `affordable = nextCopyCost ≤ remaining`. `candidateUnitIds` defaults to every unit in `factionId` when omitted. The response `value` is `[{ "unitId", "nextCopyCost", "affordable" }]` sorted ascending by `(nextCopyCost, unitId)`.

### `validate`

```json
{"op":"validate","args":{"target":"unit","value":{…raw entity…}}}
```

Response value is a list of error objects: `[{"path":"/profiles/0/Sv","code":"RANGE_VIOLATION"}]`. The empty list means "valid." Error message strings are intentionally not part of the protocol.

`code` is drawn from a closed enum:

- `REQUIRED_MISSING` — a schema-required property is absent, either listed in `required` or required by a present property through `dependentRequired`. `path` is the parent path plus `/` plus the missing property name.
- `TYPE_MISMATCH` — value's JSON type doesn't satisfy the schema's `type` keyword.
- `ENUM_VIOLATION` — value isn't in the schema's `enum`.
- `PATTERN_MISMATCH` — string doesn't match the schema's `pattern` or `format` keyword.
- `RANGE_VIOLATION` — number outside the schema's `minimum` / `maximum` / `exclusiveMinimum` / `exclusiveMaximum`, string/array outside `minLength` / `maxLength` / `minItems` / `maxItems`, or object outside `minProperties` / `maxProperties`.
- `ADDITIONAL_PROPERTY` — object has a property not allowed by `additionalProperties: false`. `path` is the object's path, not the extra property's.
- `UNIQUE_VIOLATION` — array with `uniqueItems: true` has a duplicate.
- `SCHEMA_VIOLATION` — any other failing keyword: the value matches a `not` schema, matches more than one `oneOf` branch, or is an array with no item matching `contains` (or outside `minContains` / `maxContains`), or meets a `false` schema. `path` is the value's path.

A failing `anyOf`, a `oneOf` no branch matches, and the taken `then`/`else` branch of an `if` have no code of their own: each failing branch reports its own errors at their own paths. An item's failure inside a `contains` subschema is not reported; the `contains` failure is. An input the schema rejects always yields at least one error.

Adding a new code is a semantic change to the spec and bumps `SPEC_VERSION`. `target` is one of `unit`, `weapon`, `faction`, `ability`, `wargear`, `wargear-option`, `stratagem`, `secondary-card`; more schemas can be added as needed.

### `crunch`

```json
{"op":"crunch","args":{
  "attacker":{"weaponId":"bolt-rifle","profileIndex":0},
  "modelsFiring":5,
  "target":{"unitId":"intercessor-squad","profileIndex":0},
  "context":{"phase":"shooting","attackerStationary":false,"withinHalfRange":false},
  "buffs":[]
}}
```

Response value is the engine output with the `stages` array. The differ compares per-stage floats with tolerance `5e-4` (see CONFORMANCE.md for the reduction-order invariant).

### `compare`

```json
{"op":"compare","args":{"attacker":{"factionId":"world-eaters","unitId":"forgefiend","weaponId":"hades-autocannon","profileIndex":0},"targetProfileId":"meq-intercessors","distance":15,"phase":"shooting","modelsFiring":1}}
```

One fleet-comparison cell (the `compare` corpus). The target profile resolves to its unit, the target's defensive abilities stack, `withinHalfRange` is `distance <= range / 2`, and the attack crunches. `phase` is `shooting` or `fight`; `modelsFiring` defaults to 1. Response value is `{expectedKills, reaches, withinHalfRange, modelCount}`. `expectedKills` compares with `±5e-4`, the rest exactly. A malformed argument answers `INVALID_INPUT`; an unknown unit, weapon or profile answers `UNKNOWN_ENTITY`. The Rust runner answers `UNKNOWN_OP` (the crate does not ship `defensiveBuffsFor`).

### `loadout`

```json
{"op":"loadout","args":{"lines":[{"weaponId":"hades-autocannon","count":2}],"targetProfileId":"meq-intercessors","distance":15,"phase":"shooting"}}
```

One loadout against a target profile (the `loadout` corpus). Each line is `{weaponId, count, profileIndex?}`. Post-Feel-No-Pain damage is summed across lines, then converted to models killed once. Response value is `{damage, kills}`, each compared with `±5e-4`. Errors as for `compare`; the Rust runner answers `UNKNOWN_OP`.

### `attribution`

```json
{"op":"attribution","args":{
  "attacker":{"weaponId":"bolt-rifle","profileIndex":0},
  "modelsFiring":5,
  "target":{"unitId":"intercessor-squad","profileIndex":0},
  "context":{"phase":"shooting","attackerStationary":false,"withinHalfRange":false},
  "buffs":[],
  "epsilon":1e-6
}}
```

Same input envelope as `crunch`, plus an optional `epsilon` (default `1e-6`)
below which lifts and residuals collapse to zero. Response value is the array of
`AttributedStage`s — the per-stage leave-one-out decomposition documented in
[`CONFORMANCE.md`](../CONFORMANCE.md#attributioncasesjson). Floats compare with
`±5e-4` per value (`expected`, `baseline`, `residual`, each `lifts[].delta`);
`lifts` order is load-bearing (groups appear in first-seen order from the input
`buffs` array). `BuffSource` values inside `lifts[].source` use the serde
kind-tagged discriminated union (`"manual"` / `"ability"` / `"weapon-keyword"`
with camelCase fields).

### `allocate`

```json
{"op":"allocate","args":{
  "attacker":{"weaponId":"bolt-rifle","profileIndex":0},
  "modelsFiring":5,
  "target":{"unitId":"intercessor-squad","profileIndex":0},
  "context":{"phase":"shooting","attackerStationary":false,"withinHalfRange":false},
  "buffs":[]
}}
```

Same input envelope as `crunch`, plus an optional
`"zeroing":{"uses":1,"per":"unit"}` (`per` is `"unit"` or `"model"`) for a
defence that changes an attack's Damage to 0; a non-object `zeroing` answers
`INVALID_INPUT`. Without it, the `damage-zeroing` buffs in `buffs` supply the
defence. Response value is
`{damageDealt, modelsDestroyed, modelsDestroyedDistribution}`: the expected
wounds removed, the expected models destroyed, and the probability of each
number of models destroyed from `0` to the target's model count. A quantity
the allocation needs as a whole number (Attacks, Damage, Wounds, model counts,
zeroing uses) that resolves to a fraction, an unknown `per`, an event table
past the exact bound, or a crunch that prices a single re-rolled die answers
`CRUNCH_ERROR`. Floats compare with `±5e-4` per value; the distribution's
length is exact.

### `translate_scoring`

```json
{"op":"translate_scoring","args":{"cardId":"death-trap"}}
```

Looks up the `secondary-card` with id `cardId` in the embedded dataset and
humanizes its scoring `awards` into plain English. Response value is
`{"awards": ["<line>", …]}` — one ASCII string per award, **in the card's
`awards` array order** (the order is load-bearing). Equivalent to TS
`describeScoringCard(card)` / Rust `describe_scoring_card(&card)`. The differ
compares the value structurally (exact string equality, no tolerance). An
unknown `cardId` returns `error_kind: "UNKNOWN_ENTITY"`. Only `card_type:
"primary"` cards are exercised by the corpus today (the secondary deck isn't
revealed yet, but the op works for any card present in the dataset).

### `translate_effect`

```json
{"op":"translate_effect","args":{"effect":{"type":"feel-no-pain","target":"this-unit","modifier":{"threshold":5}},"scope":{"duration":"phase"}}}
```

Humanizes an Ability-DSL `effect` tree (plus optional `scope`, `usage`,
`trigger` and `applies_to`) into the generated plain-English approximation —
the dataset's "ability.print()". The `effect` is embedded in the request
verbatim (no dataset lookup, so parity is independent of duplicate-ability-id
resolution); the other fields may each be omitted or `null`. An optional `optional: true`
(the ability record's `optional`) marks the ability as the player's choice: its
text gains a leading `You can: ` unless it already opens with "You can ".
An optional `ability_id` (the record's own id) lets a Stratagem's restriction on
its own use read as itself: a `permission` with `activity: "use-stratagem"`,
`allow: false` and a `stratagem` equal to `ability_id` renders "you cannot use
this Stratagem".
Response value is `{"text": "<multi-line ASCII string>"}` — container nodes
render block-style with two-space indentation and an ASCII `-> ` arrow, a usage
limit or trigger opens the sentence, the scope's duration is woven into it, and
a present `applies_to` filter renders as a trailing `Applies to: …` line
(`all_of` reads as an AND set, `any_of` as "at least one of", `none_of` and
`not_all_of` as exclusions; a filter with no keywords renders no line).
Equivalent to TS `describeAbility({effect, scope, usage, trigger, applies_to,
optional, ability_id})` / Rust `describe_ability_parts_with_optional`. The
differ compares the value structurally (exact string equality). A non-object
`effect` returns `error_kind: "INVALID_INPUT"`.

### `match_applies_to`

```json
{"op":"match_applies_to","args":{"applies_to":{"all_of":["POSSESSED"]},"units":[{"id":"eightbound","keywords":["Possessed"],"faction_keywords":["World Eaters"]}]}}
```

Resolves the roster-highlighting scope of a curated `applies_to` keyword filter
against a set of units, the data-free contract a list builder replicates to tint
the units a detachment rule benefits. For each unit, the filter matches iff
every present clause holds against the **union of its `keywords` and
`faction_keywords`**: the unit carries every `all_of` keyword, at least one
`any_of` keyword, no `none_of` keyword, and not every `not_all_of` keyword.
Keywords compare uppercased, with a curly apostrophe read as a straight one. An
empty `any_of` or `not_all_of` list matches nothing; an empty `all_of` or
`none_of` list constrains nothing. `applies_to` may be `null` (no resolvable
scope → matches nothing) or `{}` (no constraints → matches every unit). Response value is
`{"matchedIds": [<id>, …]}`, the matching unit ids **in input order**. Equivalent
to filtering with TS `unitMatchesAppliesTo` / Rust `unit_matches_applies_to` /
Python `unit_matches_applies_to`. The differ compares structurally (exact, order
preserved). A non-array `units` returns `error_kind: "INVALID_INPUT"`.

### `describe_buffs`

```json
{"op":"describe_buffs","args":{"buffs":[{"source":{"kind":"manual","label":"x"},"contribution":{"type":"hit-mod","value":1}}]}}
```

Describes a list of `Buff`s in player terms. Response value is
`{"descriptions": ["+1 to hit"], "summary": "+1 to hit"}`: `descriptions` holds
one string per buff in input order (TS `describeContribution(buff.contribution)` /
Rust `describe_contribution` / Python `describe_contribution` / Go
`DescribeContribution`); `summary` is each distinct description once, in order,
joined with `", "`, and `""` for an empty list (TS `summarizeBuffs` / Rust and
Python `summarize_buffs` / Go `SummarizeBuffs`). The differ compares the value
structurally (exact string equality). A missing or non-array `buffs` returns
`error_kind: "INVALID_INPUT"`.

### `score_event`

```json
{"op":"score_event","args":{"cardId":"battlefield-dominance","approach":"tactical","asserted":[{"index":0},{"index":1,"count":3}],"roundCap":15}}
```

Scores one asserted set of a card's `awards` under `approach` (`"fixed"` or
`"tactical"`). `asserted` references awards by `index` into the card's full
`awards` array (approach affects only the cap, never which indices are valid);
`count` defaults to 1 and matters only for `vp_per` awards. Response value is
`{"turn": <int>, "cap": <int|null>, "banked": <int>, "primaryBanked"?: <int>}`:
`turn` is the asserted total (exclusive-group "highest only", `vp_per × count`
clamped to `per_max`, cumulative rows summed); `cap` is the per-score ceiling
(tactical = 5, fixed = max printed `vp_max` or **`null` when uncapped** — there
is no JSON `Infinity`); `banked = min(turn, cap)`. `primaryBanked = min(turn,
roundCap)` is present only when `roundCap` is supplied (primary scoring has no
tactical 5-cap). Equivalent to TS `scoreTurn`/`scoreCap`/`scoreSecondaryEvent`/
`scorePrimaryEvent` / Rust `score_turn`/`score_cap`/`score_secondary_event`/
`score_primary_event`. Unknown `cardId` → `UNKNOWN_ENTITY`; an out-of-range
`asserted.index` → `INVALID_INPUT`.

### `score_state`

```json
{"op":"score_state","args":{"approach":"tactical","ops":[{"kind":"set-primary","round":1,"vp":30,"roundCap":15,"gameCap":45},{"kind":"draw","cardId":"no-prisoners"},{"kind":"score-secondary","cardId":"no-prisoners","round":2,"asserted":[{"index":0,"count":3}]},{"kind":"remove-score","index":0}]}}
```

Replays `ops` over a fresh `PlayerGame` and returns its state plus derived
totals: `{"rounds":[{"primary":<int>,"secondary":<int>}, …5],"handIds":[<string>,
…],"log":[{"cardId":<string>,"round":<int>,"vp":<int>}, …],"primary":<int>,
"secondary":<int>,"total":<int>}`. Op kinds: `draw` (`cardId`); `score-secondary`
(`cardId`, `round`, `asserted`, `roundCap?`, `gameCap?`) banks `min(turn, cap)`,
clamped by the optional per-round and per-game secondary ceilings, logs it,
discards from hand; `score-primary` (`cardId`, `round`, `asserted`, `roundCap?`, `gameCap?`)
stores the round's raw `scoreTurn` through the cap clamp; `set-primary` (`round`,
`vp`, `roundCap?`, `gameCap?`) clamps `vp` to the round cap **and** the remaining
per-game room; `remove-score` (`index`) reverses a logged scoring. `total` is
`min(100, primary + secondary)`. **Op order is load-bearing.** Unknown `cardId`
→ `UNKNOWN_ENTITY`; malformed op → `INVALID_INPUT`.

### `wtc_result`

```json
{"op":"wtc_result","args":{"a":100,"b":49}}
```

Maps two grand totals onto the WTC 20-point result. Response value is
`{"a": <int>, "b": <int>}` summing to 20. Equal totals → 10-10; margin 0-5 →
10-10; then one band per 5 VP (`10 ± ceil((diff−5)/5)`), capped at 20-0 for a
51+ differential. Equivalent to TS `wtcResult(a, b)` / Rust `wtc_result(a, b)`.

### `resolve_terrain`

```json
{"op":"resolve_terrain","args":{"layout":{…TerrainLayout…},"templates":[{…TerrainTemplate…}, …]}}
```

Resolves a template-anchored terrain layout to absolute board-space geometry
(board inches, y-down). `layout` is a `terrain-layout` document; `templates` is
the catalog its piece `template` references resolve against (passed inline so
the op is dataset-independent). Response value is `{"pieces": [...]}`. Every
resolved piece contains `id`, `name`, `piece_type`, `floor`, and `vertices`.
Feature templates additionally propagate `has_roof` and `terrain_category` when
present, plus `walls` as board-space polylines with their optional `thickness`.

Pieces are emitted in `layout.pieces` order; an area piece that instances a
template carrying composed `features` emits those features immediately after it,
in template-declaration order. A composed feature's resolved ID is namespaced by
its parent piece ID (`<parent>--<feature>`) so separate instances cannot collide.
Vertices and wall points are rounded to 4 dp; the differ compares coordinates
with float tolerance (`5e-4`) and all other fields exactly. Equivalent to TS
`resolveLayout(layout, templates)` / Rust `resolve_layout(&layout, &templates)`.
A layout that references a missing template, or a piece with neither `footprint`
nor `template`, returns `error_kind: "INVALID_INPUT"`.

The transform contract (mirror → rotate → translate about the footprint
centroid; clockwise rotation in the y-down frame) is specified in CONFORMANCE.md
under the `terrain-resolver` per-area invariants.

### `keystones`

```json
{"op":"keystones","args":{"layout":{…TerrainLayout…},"templates":[{…TerrainTemplate…}, …],"board":{"width":60,"height":44}}}
```

Derives the printed distance of every authored measurement keystone in the
layout (a keystone on a piece is `{"edge": "left"|"right"|"top"|"bottom",
"ref": {"kind":"vertex","index":<int>} | {"kind":"face","side":
"min-x"|"max-x"|"min-y"|"max-y"}}`). `board` is optional and defaults to the
40kdc standard 60 × 44 inches. Response value is `{"measurements":
[{"piece_index": <int>, "piece_id": <string|null>, "edge": <edge>, "ref":
<ref>, "distance": <num>}, …]}`, in `layout.pieces` order then per-piece
keystone order.

The layout resolves through `resolve_terrain`'s pinned transform first; near
edges (`left`/`top`) read the feature's board coordinate directly, far edges
(`right`/`bottom`) read the remaining extent. Distances are rounded to 4 dp
and compared with the `5e-4` float tolerance; identity fields exactly.
Equivalent to TS `keystoneMeasurements(layout, templates, board)` / Rust
`keystone_measurements(&layout, &templates, board)`. A vertex index out of
range or a face whose axis disagrees with the edge returns `error_kind:
"INVALID_INPUT"`, as do resolver failures.

### `share_encode`

```json
{"op":"share_encode","args":{"list":{…ShareList…}}}
```

Encodes a `ShareList` into a `share-v1` compact share token (registry-indexed
varints, base64url; see `tools/docs/share-token.md`). Response value is the
token **string** — the differ asserts byte-for-byte string equality across
implementations. A `ShareList` is `{name, factionId, detachmentIds, battleSize,
disposition, units}` where each unit is `{datasheetId, modelCount, isWarlord,
enhancementId, allyFactionId, allyRuleId, attachedToOrdinal, grants, loadout}`
and `loadout` is an array of `[wargearId, count]` pairs. An id absent from the
embedded share registry returns `error_kind: "INVALID_INPUT"`. Equivalent to TS
`encodeShareToken(list)` / Rust `encode_share_token(&list)` / Python
`encode_share_token(list)`.

### `share_decode`

```json
{"op":"share_decode","args":{"token":"AQESU3Ry…"}}
```

Decodes a `share-v1` token against the embedded registry. Response value is the
decode result — `{"ok":true,"list":{…ShareList…}}` or
`{"ok":false,"reason":"malformed"|"stale-registry"}`. A malformed or stale token
is a normal result, **not** a protocol error (so the inner `ok` is part of the
compared value). `stale-registry` means the token references a slot this
package's registry doesn't have (a token written by a newer registry);
`malformed` covers truncation, a bad format byte, or non-base64url input. The
differ compares the value structurally. Equivalent to TS
`decodeShareToken(token)` / Rust `decode_share_token(token)` / Python
`decode_share_token(token)`.

### `shutdown`

```json
{"op":"shutdown"}
```

Runner responds with `{"ok":true,"value":null}` and exits with code 0. The differ uses this for clean teardown; SIGKILL is the fallback if shutdown hangs.

## Error envelope

Every error response uses this shape:

```json
{"ok":false,"error_kind":"INVALID_INPUT","error_payload":{"detail":"…free-form, never compared…"}}
```

`error_kind` is a closed enum:

- `INVALID_INPUT` — malformed args for the requested op.
- `UNKNOWN_OP` — op name not recognized by this runner version.
- `UNKNOWN_ENTITY` — requested unit/weapon/ability/faction id not present in the embedded dataset.
- `IMPORT_FAILED` — adapter could not parse the input (importer-level failure, distinct from dataset-resolution failure).
- `EXPORT_FAILED` — serializer error.
- `VALIDATION_ERROR` — schema validator itself failed (the validator threw, not "input was invalid" — that returns `ok:true` with an error list).
- `CRUNCH_ERROR` — engine refused to run (e.g., target has no save profile).
- `INTERNAL_ERROR` — a bug in the runner that should never fire.

Adding a new `error_kind` is a semantic change to the spec and bumps `SPEC_VERSION`. Cross-implementation tests assert on `error_kind`, never on `error_payload`.

## Batching

The differ may pipeline requests — it does not wait for a response before sending the next request. Runners must handle this: parse stdin line by line, respond in order, never reorder responses. Implementations whose host language doesn't allow line-buffered stdout (R, looking at you) must explicitly flush after each response.

## Determinism

After init, runners must produce identical responses for identical requests across runs. Concretely:

- No reliance on system time, hostname, PID, or environment variables not surfaced through the `init` envelope.
- Iteration order over hash-based collections must be stable (use ordered maps or sort before emitting).
- Any randomness (currently only property-fuzz inputs from the differ side) is seeded via the `init` envelope's `seed`.

## Open questions

- Whether `crunch` should take an inline weapon/unit shape (full struct) in addition to id references. Today the corpus only uses id references; if Python's downstream users want to run crunch on synthetic entities, the op signature would need a discriminated union.
- Whether `import` should also accept a typed `Roster` shape as input (i.e., re-import from a structured roster, not a serialized string). The use case isn't clear yet.
- Streaming protocol (length-prefixed framing) versus NDJSON for the larger payloads (full roster exports). NDJSON works as long as no payload contains a literal newline outside a JSON string, which is guaranteed by JSON's grammar. Defer the switch until a concrete problem appears.
