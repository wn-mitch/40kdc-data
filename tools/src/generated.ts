/* Generated from crates/wh40kdc/schemas/bundled.schema.json by 'npm run codegen:types'. DO NOT EDIT BY HAND. */

/**
 * Kebab-case identifier
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "entity-id".
 */
export type EntityId = string;
/**
 * Game edition, e.g. '10th' or '11'
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "edition".
 */
export type Edition = string;
/**
 * Dataslate version: a quarterly tag (e.g. '2025-q3') or a named kebab-case slug for non-quarterly slates (e.g. 'pre-launch-provisional')
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "dataslate-version".
 */
export type DataslateVersion = string;
/**
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "keyword".
 */
export type Keyword = string;
/**
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "keyword-list".
 */
export type KeywordList = Keyword[];
/**
 * A count, amount or value: a number, a dice expression (D3, 2D6, D6+1), one value per battle size, the result of a bound roll, or a count of something on the battlefield, the rating the unit prints for this rule, or one of the target unit's characteristics, or the amount a resource spend of this ability bound ("the number of YP you spent").
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "quantity".
 */
export type Quantity =
  | number
  | DiceExpression
  | BattleSizeValue
  | RollReference
  | CountOf
  | UnitRating
  | UnitCharacteristic
  | SpentReference;
/**
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "dice-expression".
 */
export type DiceExpression = string;
/**
 * What a count or a scaling block counts. models-embarked-in-bearer: passengers only. embarked-models-oc: the summed Objective Control of the passengers. models-equipped-with: models in the bearer's unit equipped with `wargear`. battle-round: the current battle round number. enemy-units-hit: the enemy units hit by one or more of the attacks of the triggering attack sequence ("those attacks").
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "scaling-source".
 */
export type ScalingSource =
  | "enemy-models-in-range"
  | "friendly-models-in-range"
  | "models-in-bearer-unit"
  | "models-in-or-embarked-in-bearer"
  | "models-embarked-in-bearer"
  | "embarked-models-oc"
  | "models-equipped-with"
  | "enemy-units-in-range"
  | "wounds-lost"
  | "battle-round"
  | "enemy-units-hit";
/**
 * A single non-tiered distance reference.
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "non-tiered-range-ref".
 */
export type NonTieredRangeRef =
  | {
      inches: number;
    }
  | {
      dice: DiceExpression;
    }
  | ("engagement" | "aura" | "weapon" | "half-weapon" | "detection" | "objective-control")
  | {
      aura_of: EntityId;
    };
/**
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "stat".
 */
export type Stat =
  | "M"
  | "T"
  | "Sv"
  | "W"
  | "Ld"
  | "OC"
  | "A"
  | "WS"
  | "BS"
  | "S"
  | "AP"
  | "D"
  | "Range"
  | "detection-range"
  | "psyker-level";
/**
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "comparison".
 */
export type Comparison = "gt" | "gte" | "lt" | "lte" | "eq";
/**
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "snapshot".
 */
export type Snapshot = "now" | "phase-start" | "turn-start" | "opponent-previous-turn-end";
/**
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "period".
 */
export type Period = "phase" | "turn" | "battle-round" | "battle";
/**
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "movement-kind".
 */
export type MovementKind =
  | "normal"
  | "advance"
  | "remain-stationary"
  | "fall-back"
  | "charge"
  | "pile-in"
  | "consolidation"
  | "ingress"
  | "surge"
  | "scout"
  | "disembark"
  | "embark"
  | "pulse-jet";
/**
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "test-kind".
 */
export type TestKind = "battle-shock" | "leadership" | "hazard" | "desperate-escape" | "psychic";
/**
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "attack-type".
 */
export type AttackType = "ranged" | "melee" | "psychic" | "mortal";
/**
 * A stat that can be a fixed number or a dice expression
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "stat-value".
 */
export type StatValue = number | DiceExpression;
/**
 * GitHub handle or '40kdc-community'
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "contributor-ref".
 */
export type ContributorRef = string;
/**
 * Known external source identities. More than one id per namespace and cross-entity fan-out are valid.
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "external-reference-list".
 */
export type ExternalReferenceList = ExternalReference[];
/**
 * The five official game phases. Unchanged between 10th and 11th edition — 11e reorders Pile In timing within the Fight phase but adds no top-level phase.
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "phase".
 */
export type Phase = "command" | "movement" | "shooting" | "charge" | "fight";
/**
 * @minItems 1
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "phase-list".
 */
export type PhaseList = [Phase, ...Phase[]];
/**
 * Type of game element that is the source of an enrichment entry
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "source-type".
 */
export type SourceType = "ability" | "stratagem" | "enhancement" | "detachment-rule" | "faction-rule";
/**
 * Which player's turn this applies during
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "player-turn".
 */
export type PlayerTurn = "your-turn" | "opponent-turn" | "either";
/**
 * The event families a trigger fires on and a `happened` condition looks back at. Each family takes typed parameters in the trigger's `filter` (which move, which roll, which Stratagem) and names who acted (`subject`) and what it was aimed at (`object`), so an event name never packs a subject or object. move-started fires as a unit starts a move (before it is made); move-ended as it finishes one.
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "game-event".
 */
export type GameEvent =
  | "army-selected"
  | "battle-started"
  | "battle-formations-declared"
  | "deployment-ended"
  | "round-started"
  | "round-ended"
  | "turn-started"
  | "turn-ended"
  | "phase-started"
  | "phase-ended"
  | "step-started"
  | "selected"
  | "targets-selected"
  | "move-started"
  | "move-ended"
  | "set-up"
  | "disembarked"
  | "before-roll"
  | "after-roll"
  | "damage-allocated"
  | "attacks-resolved"
  | "destroyed"
  | "model-destroyed"
  | "used"
  | "state-changed"
  | "designation-changed"
  | "designation-resolved"
  | "marker-removed"
  | "objective-gained"
  | "resource-gained"
  | "resource-spent";
/**
 * 11e battle size, which sets the army's points limit and detachment-point budget: 'incursion' = 1000 pts / 2 detachment points; 'strike-force' = 2000 pts / 3 detachment points.
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "battle-size".
 */
export type BattleSize = "incursion" | "strike-force";
/**
 * One of the five confirmed 11e launch Force Dispositions. Shared by force-disposition entities and the mission-matchup matrix.
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "force-disposition-id".
 */
export type ForceDispositionId =
  | "take-and-hold"
  | "disruption"
  | "purge-the-foe"
  | "priority-assets"
  | "reconnaissance";
/**
 * The game mode an army-construction entity is legal or authored for, parallel to the game_version edition axis. 'matched-play' is the competitive default: when an entity omits `game_modes`, treat it as matched-play only. 'combat-patrol', 'boarding-actions', and 'crusade' are non-competitive modes; of these only combat-patrol currently has an ingest source and coverage measurement (the others are schema-homed for hand-authoring).
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "game-mode-id".
 */
export type GameModeId = "matched-play" | "combat-patrol" | "boarding-actions" | "crusade";
/**
 * Game modes this entity is legal or authored for. Absent implies ['matched-play'] (the competitive default), so existing matched-play entities need not carry the field.
 *
 * @minItems 1
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "game-modes".
 */
export type GameModes = [GameModeId, ...GameModeId[]];
/**
 * A terrain piece's 2D footprint in local inches (y-down): an axis-aligned rectangle with its min corner at the local origin, a right triangle with the right angle at the local origin and legs along +x/+y, or an explicit polygon (>= 3 points). The placement resolver re-centers the footprint on its polygon area centroid, so the local-origin convention does not affect where the piece lands — only its shape matters.
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "footprint".
 */
export type Footprint =
  | {
      type: "rectangle";
      width: number;
      height: number;
    }
  | {
      type: "right-triangle";
      width: number;
      height: number;
    }
  | {
      type: "polygon";
      /**
       * @minItems 3
       */
      points: [Vec2, Vec2, Vec2, ...Vec2[]];
    };
/**
 * An 11e terrain-area keyword. Confirmed launch set; extend as further keywords publish on dataslate.
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "terrain-area-keyword".
 */
export type TerrainAreaKeyword = "obscuring" | "hidden" | "plunging-fire";
/**
 * Which player a unit, objective or resource belongs to.
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "owner".
 */
export type Owner = "friendly" | "enemy" | "any";
/**
 * Core-rules states a unit is in. Each state's opposite is the state under `not` (unengaged is not engaged). in-strategic-reserves: in Strategic Reserves, which the rules also call Reserves. in-cult-ambush: in the Genestealer Cults' Cult Ambush, a type of Strategic Reserves, so a unit in Cult Ambush is also in-strategic-reserves. destroyed: the unit has been destroyed ("Select one friendly destroyed X unit"); only a rule that returns a destroyed unit selects it.
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "unit-state".
 */
export type UnitState =
  | "engaged"
  | "battle-shocked"
  | "embarked"
  | "in-strategic-reserves"
  | "in-cult-ambush"
  | "on-battlefield"
  | "hidden"
  | "fights-first"
  | "benefit-of-cover"
  | "destroyed";
/**
 * Not units that have every listed keyword ("excluding MONSTER CHARACTER units" excludes only units that are both).
 */
export type KeywordList1 = Keyword[];
/**
 * Only units that have at least one of these keywords that the unit this filter is matched for also has: the subject of the condition or the unit a `within` is measured for ("friendly BLOODTHIRSTER units with which it shares the KHORNE, TZEENTCH, NURGLE or SLAANESH keyword").
 */
export type KeywordList2 = Keyword[];
/**
 * Which unit a predicate or trigger talks about. A fixed role, a filter for 'any unit that…', or a unit bound by an earlier trigger or selection.
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "unit-ref".
 */
export type UnitRef =
  | (
      | "this-unit"
      | "this-model"
      | "model-in-this-unit"
      | "attacker"
      | "defender"
      | "event-subject"
      | "event-object"
      | "stratagem-target"
      | "selected-unit"
      | "recipient"
      | "bearer-transport"
      | "ability-unit"
    )
  | UnitFilter
  | {
      event_var: string;
      /**
       * The bound event's object (the unit it was aimed at) instead of its actor.
       */
      role?: "object";
    }
  | {
      selection_var: string;
    }
  | {
      stratagem_target: EntityId;
    };
/**
 * One reference for every distance. A per_battle_round table is indexed from battle round 1; each later round uses the next entry and the final entry continues for all subsequent rounds. Tier entries are non-tiered range refs, so nested tables are forbidden.
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "range-ref".
 */
export type RangeRef =
  | NonTieredRangeRef
  | {
      /**
       * @minItems 1
       */
      per_battle_round: [NonTieredRangeRef, ...NonTieredRangeRef[]];
    };
/**
 * Something a distance is measured to: a unit, an objective marker, a named marker, a battlefield edge or the centre of the battlefield.
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "place-ref".
 */
export type PlaceRef =
  | UnitRef
  | {
      objective: ObjectiveFilter;
    }
  | {
      marker: string;
    }
  | ("battlefield-edge" | "battlefield-centre")
  | RegionRef;
/**
 * A designation (a tag an effect applies: spotted, observer, afflicted, riled-up). Kebab-case id; the describer prints the rules' term from its label table and integrity rejects ids outside the registry. Upper-case legacy spellings are accepted until the record repair normalises them. warlord is the list-building designation: the model chosen as Warlord when mustering. A unit carries it when it contains the Warlord model; a rule may test it but never apply it.
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "designation-id".
 */
export type DesignationId = string;
/**
 * Models with any of these keywords are left out of the check.
 */
export type KeywordList3 = Keyword[];
/**
 * A region of the battlefield.
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "region-ref".
 */
export type RegionRef =
  | {
      territory:
        | "your-territory"
        | "enemy-territory"
        | "no-mans-land"
        | "your-deployment-zone"
        | "enemy-deployment-zone"
        | "attacker-territory";
    }
  | {
      terrain_area: {
        designated?: DesignationId;
        footprint?: string;
      };
    }
  | {
      rule_region: {
        region_id: EntityId;
        owner_faction?: EntityId;
      };
    };
/**
 * A predicate, or and/or/not over predicates. Every predicate sits on one axis (clock, army, identity, composition, state, history, position, board, attack, visibility, designation, resource) and names the unit it tests with `subject` (a unit-ref, default this-unit). Negation is only the `not` operator.
 */
export type AbilityDSLCondition = SimpleCondition | CompoundCondition;
/**
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "simple-condition".
 */
export type SimpleCondition =
  | PhaseIsCondition
  | PlayerTurnIsCondition
  | BattleRoundCondition
  | RuleActiveCondition
  | MatchesCondition
  | ChosenKeywordCondition
  | SameUnitCondition
  | AttachmentCondition
  | StrengthCondition
  | ModelCountCondition
  | ModelProfileCondition
  | WoundsCondition
  | LoadoutCondition
  | EquippedWeaponCountCondition
  | NamedWeaponCondition
  | UnitWargearCondition
  | UnitStateCondition
  | EligibleCondition
  | HappenedCondition
  | HappenedCompareCondition
  | WithinCondition
  | InRegionCondition
  | ClosestCondition
  | ControlsCondition
  | AttackIsCondition
  | AttackCompareCondition
  | RollResultCondition
  | RollTotalCondition
  | VisibleCondition
  | DesignatedCondition
  | ResourceCondition
  | OperationMarkersCondition
  | EngagementFrontsCondition
  | DestroyedWhileOnObjectiveCondition
  | DestroyedInTaggedTerrainCondition
  | BattleSizeCondition
  | GameModeCondition
  | ArmyFactionCondition
  | ArmyIncludesCondition
  | MovedOverCondition
  | GuidedCondition
  | DeploymentWindowCondition
  | ArmyStateCondition
  | OathStateCondition;
/**
 * One catalog-backed keyword selector or a nonempty set of selectors. Inclusion matches any; exclusion rejects any.
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "weapon-keyword-selection".
 */
export type WeaponKeywordSelection = WeaponKeywordSelector | [WeaponKeywordSelector, ...WeaponKeywordSelector[]];
/**
 * @minItems 1
 */
export type KeywordList4 = [Keyword, ...Keyword[]];
/**
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "weapon-ref".
 */
export type WeaponRef =
  | {
      weapon_var: string;
    }
  | {
      selected_by: {
        ability: EntityId;
      };
    };
/**
 * What the event was aimed at: a unit, or (for actions) an objective or terrain area.
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "event-target".
 */
export type EventTarget =
  | UnitRef
  | {
      objective: ObjectiveFilter;
    }
  | {
      terrain_area: {
        territory?: "your-territory" | "enemy-territory" | "no-mans-land";
      };
    };
/**
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "roll-kind".
 */
export type RollKind =
  | (
      | "hit"
      | "wound"
      | "save"
      | "damage"
      | "charge"
      | "advance"
      | "battle-shock"
      | "leadership"
      | "hazard"
      | "psychic"
      | "desperate-escape"
      | "dark-pact"
      | "blessings-of-khorne"
      | "manoeuvre"
      | "channelling"
      | "deadly-demise"
      | "attacks"
      | "normal"
      | "surge"
      | "resource-die"
    )
  | AbilityRoll;
/**
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "roll-outcome".
 */
export type RollOutcome = "success" | "failure" | "critical";
/**
 * How far back a history condition looks. event: during the triggering event (this attack, this move).
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "history-window".
 */
export type HistoryWindow = "phase" | "turn" | "battle-round" | "battle" | "previous-turn" | "event";
/**
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "compound-condition".
 */
export type CompoundCondition =
  | {
      operator: "and" | "or";
      /**
       * @minItems 1
       */
      operands: [ConditionNode, ...ConditionNode[]];
    }
  | {
      operator: "not";
      /**
       * @minItems 1
       * @maxItems 1
       */
      operands: [ConditionNode];
    };
/**
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "condition-node".
 */
export type ConditionNode = SimpleCondition | CompoundCondition;
/**
 * A predicate, or and/or/not over predicates. Every predicate sits on one axis (clock, army, identity, composition, state, history, position, board, attack, visibility, designation, resource) and names the unit it tests with `subject` (a unit-ref, default this-unit). Negation is only the `not` operator.
 */
export type AbilityDSLCondition1 = SimpleCondition | CompoundCondition;
/**
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "roll-selector".
 */
export type RollSelector = ("any" | "all") | RollKind;
/**
 * A move type's named mode: a Fall Back's ordered retreat or desperate escape, a rapid, combat, assault, emergency or shock disembarkation.
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "move-mode".
 */
export type MoveMode =
  | "ordered-retreat"
  | "desperate-escape"
  | "ongoing"
  | "engaging"
  | "objective"
  | "rapid"
  | "tactical"
  | "combat"
  | "emergency"
  | "assault"
  | "shock";
/**
 * Which player a unit, objective or resource belongs to.
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "definite-owner".
 */
export type DefiniteOwner = "friendly" | "enemy" | "any";
/**
 * A donor unit carries all of these keywords.
 *
 * @minItems 1
 */
export type KeywordList5 = [Keyword, ...Keyword[]];
/**
 * A receiver unit carries all of these keywords.
 *
 * @minItems 1
 */
export type KeywordList6 = [Keyword, ...Keyword[]];
/**
 * Army gate: every model in the army must carry at least one of these keywords for the rule to apply (e.g. ['Chaos Knights', 'Heretic Astartes'] for Daemonic Pact). Empty = no army-level gate (the rule is then gated only by `detachment_ids`, whose detachments are themselves faction-locked).
 */
export type KeywordList7 = Keyword[];
/**
 * A unit qualifies for this pool when it carries any of these keywords (e.g. ['Legiones Daemonica'], ['Damned'], ['Vanguard Invader']). Empty = the whole `source_faction_id` is the pool.
 */
export type KeywordList8 = Keyword[];
/**
 * Additional filter: a unit must carry ALL of these to be included via this rule (e.g. the matching god ['Khorne'] for a per-god Daemon pool).
 */
export type KeywordList9 = Keyword[];
/**
 * A unit carrying ANY of these cannot be included via this rule (e.g. Brood Brothers bans 'Aircraft', 'Epic Hero', 'Ogryn', ...).
 */
export type KeywordList10 = Keyword[];
/**
 * Per-keyword Battleline ratio constraint: for each keyword listed, the number of non-BATTLELINE units with that keyword included via this rule cannot exceed the number of BATTLELINE units with that keyword included via this rule (e.g. Daemonic Pact's per-god ['Khorne','Tzeentch','Nurgle','Slaanesh']).
 */
export type KeywordList11 = Keyword[];
/**
 * A zone footprint, expressed as an axis-aligned rectangle or an explicit polygon. Vertices/extent are relative to the owning element's position.
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "zone-shape".
 */
export type ZoneShape =
  | {
      type: "rectangle";
      width: number;
      height: number;
    }
  | {
      type: "polygon";
      /**
       * @minItems 3
       */
      points: [Vec2, Vec2, Vec2, ...Vec2[]];
    };
/**
 * Which player a zone or territory belongs to.
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "side".
 */
export type Side = "attacker" | "defender";
/**
 * Game modes this detachment is legal or authored for; absent implies matched-play.
 *
 * @minItems 1
 */
export type GameModes1 = [GameModeId, ...GameModeId[]];
/**
 * Game modes this enhancement is legal or authored for; absent implies matched-play.
 *
 * @minItems 1
 */
export type GameModes2 = [GameModeId, ...GameModeId[]];
/**
 * Units carrying any of these faction keywords do not count toward the cap (e.g. YNNARI for the Asuryani Yvraine cap).
 */
export type KeywordList12 = Keyword[];
/**
 * A predicate, or and/or/not over predicates. Every predicate sits on one axis (clock, army, identity, composition, state, history, position, board, attack, visibility, designation, resource) and names the unit it tests with `subject` (a unit-ref, default this-unit). Negation is only the `not` operator.
 */
export type AbilityDSLCondition2 = SimpleCondition | CompoundCondition;
/**
 * A predicate, or and/or/not over predicates. Every predicate sits on one axis (clock, army, identity, composition, state, history, position, board, attack, visibility, designation, resource) and names the unit it tests with `subject` (a unit-ref, default this-unit). Negation is only the `not` operator.
 */
export type AbilityDSLCondition3 = SimpleCondition | CompoundCondition;
/**
 * Effect applied when the action completes (e.g. terrain-area-tag, objective-tag, or unit-tag to mark transient state).
 */
export type AbilityEffect =
  | SingleEffect
  | StanceSelectEffect
  | StanceSelectionCapacityEffect
  | ChoiceEffect
  | SequenceEffect
  | RulesBundleEffect
  | AbilityPart
  | DiceGatedEffect
  | DiceTableEffect
  | ConditionalEffect
  | DicePoolAllocationEffect
  | SelectUnitsEffect
  | ForEachUnitEffect
  | AuraEffect
  | DesignateTargetEffect
  | RiskRewardEffect
  | IssueOrdersEffect
  | ResourceActionMenuEffect
  | NamedRegionStateEffect
  | PersistentDesignationEffect
  | NoEffectEffect
  | RollEffect
  | SelectObjectiveEffect
  | OathModifierEffect
  | RitualMenuEffect
  | MoveTypeEffect;
/**
 * One effect: a type, the unit-ref it applies to (`target`), and that effect's closed `modifier`.
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "single-effect".
 */
export type SingleEffect =
  | StatModifierEffect
  | IgnoreModifiersEffect
  | RollModifierEffect
  | ReRollEffect
  | RollResultEffect
  | EndAttackSequenceEffect
  | AbilityGrantEffect
  | KeywordGrantEffect
  | WeaponAbilityGrantEffect
  | WeaponGrantEffect
  | AbilityModifierEffect
  | AbilityActivateEffect
  | PermissionEffect
  | TargetingEffect
  | CountsAsEffect
  | RuleStateEffect
  | MortalWoundsEffect
  | DamageReductionEffect
  | FeelNoPainEffect
  | InvulnerableSaveEffect
  | HealEffect
  | ReturnModelsEffect
  | DestroyModelsEffect
  | ActOnDeathEffect
  | SplitUnitEffect
  | AddUnitEffect
  | DestructionRuleEffect
  | MoveEffect
  | MoveModifierEffect
  | SetUpEffect
  | MarkerEffect
  | TransportCapacityEffect
  | TestEffect
  | StateChangeEffect
  | CpGainEffect
  | CostModifierEffect
  | ResourceGainEffect
  | ResourceGainCapEffect
  | ResourceSpendEffect
  | ResourceDieEffect
  | ObjectiveStickyEffect
  | RegionExtendEffect
  | DesignateEffect
  | ArmyRuleEffect
  | TestExemptionEffect
  | DatasheetSwapEffect
  | CharacteristicResolutionEffect
  | BorrowWeaponsEffect
  | SelectWeaponEffect
  | WeaponAbilityRangeEffect
  | OrdersModifierEffect
  | OrderShareEffect
  | ReservesScheduleEffect;
/**
 * How long an effect, a part or a designation lasts; resolution lasts only while resolving this activation; while-leading ends when the bearer stops leading; after-resolving ends after this activation resolves. The remaining values are phase, turn, battle-round, battle, explicit phase edges, attack-sequence, permanent, and domain-specific expiry windows.
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "scope-duration".
 */
export type ScopeDuration =
  | "phase"
  | "turn"
  | "battle-round"
  | "battle"
  | "until-next-command-phase"
  | "until-next-movement-phase"
  | "until-next-battle-round"
  | "until-start-next-turn"
  | "one-use"
  | "permanent"
  | "attack-sequence"
  | "resolution"
  | "while-leading"
  | "after-resolving"
  | "until-next-shooting-phase"
  | "until-end-of-your-next-turn"
  | "until-end-of-opponent-next-turn"
  | "until-end-of-next-turn"
  | "until-this-unit-has-shot"
  | "control-lost"
  | "until-end-of-your-next-fight-phase"
  | "until-end-of-your-next-shooting-phase"
  | "until-end-of-your-next-movement-phase"
  | "until-end-of-opponent-next-movement-phase"
  | "until-start-of-opponent-next-command-phase";
/**
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "effect-node".
 */
export type EffectNode =
  | SingleEffect
  | StanceSelectEffect
  | StanceSelectionCapacityEffect
  | ChoiceEffect
  | SequenceEffect
  | RulesBundleEffect
  | AbilityPart
  | DiceGatedEffect
  | DiceTableEffect
  | ConditionalEffect
  | DicePoolAllocationEffect
  | SelectUnitsEffect
  | ForEachUnitEffect
  | AuraEffect
  | DesignateTargetEffect
  | RiskRewardEffect
  | IssueOrdersEffect
  | ResourceActionMenuEffect
  | NamedRegionStateEffect
  | PersistentDesignationEffect
  | NoEffectEffect
  | RollEffect
  | SelectObjectiveEffect
  | OathModifierEffect
  | RitualMenuEffect
  | MoveTypeEffect;
/**
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "dice-gated-effect".
 */
export type DiceGatedEffect = {
  [k: string]: unknown;
} & {
  type: "dice-gated";
  dice?: DiceExpression;
  /**
   * Fixed threshold, model characteristic, or a value read from the battle round to compare against
   */
  threshold?: number | ("leadership" | "toughness" | "save") | BattleRoundThreshold;
  comparison?: "gt" | "gte" | "lt" | "lte" | "eq";
  on_success?: EffectNode | null;
  on_fail?: EffectNode | null;
  /**
   * Marks this gate as the RIDER half of a roll-with-rider composition: a `sequence` whose first step is this gate and whose second step is the unconditional primary. The gate's effect fires on the roll and the primary resolves regardless, so the sequence renders with a mandatory "Regardless of the result" clause. Structurally identical to a real gate (a `dice-gated` with `on_success` and no `on_fail`), which is why the distinction is declared rather than inferred.
   */
  rider?: boolean;
  /**
   * Perform the named actual 2D6 test using the subject's current Leadership and normal applicable modifiers and reroll permissions. A Battle-shock failure inflicts Battle-shock as well as resolving on_fail; a Leadership test does not.
   */
  test?: {
    kind: "battle-shock" | "leadership" | "hazard" | "desperate-escape" | "psychic";
    subject: UnitRef;
    /**
     * @minItems 1
     */
    modifiers?: [
      {
        condition: AbilityDSLCondition1;
        value: number;
      },
      ...{
        condition: AbilityDSLCondition1;
        value: number;
      }[]
    ];
  };
  from?: RollReference1;
  /**
   * With `from`: succeeds when the bound roll's unused dice form this pair, triple or run; those dice are then used up.
   */
  requirement?:
    | DiceRequirement
    | {
        /**
         * @minItems 2
         */
        any_of: [DiceRequirement, DiceRequirement, ...DiceRequirement[]];
      };
  /**
   * Which roll this is (a Psychic test), so modifiers and re-rolls to that roll apply.
   */
  kind?:
    | (
        | "hit"
        | "wound"
        | "save"
        | "damage"
        | "charge"
        | "advance"
        | "battle-shock"
        | "leadership"
        | "hazard"
        | "psychic"
        | "desperate-escape"
        | "dark-pact"
        | "blessings-of-khorne"
        | "manoeuvre"
        | "channelling"
        | "deadly-demise"
        | "attacks"
        | "normal"
        | "surge"
        | "resource-die"
      )
    | AbilityRoll;
};
/**
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "dice-requirement-spec".
 */
export type DiceRequirementSpec =
  | DiceRequirement
  | {
      /**
       * @minItems 2
       */
      any_of: [DiceRequirement, DiceRequirement, ...DiceRequirement[]];
    };
/**
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "event-or-selection-reference".
 */
export type EventOrSelectionReference = EventBoundReference2 | SelectionReference;
/**
 * For reactive abilities: the game event(s) this ability fires on, plus structured guards. One trigger object, OR an array of trigger objects — the ability fires on ANY listed trigger (models multi-event reactions like 'set up OR ends a move'). See `$defs/trigger`.
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "ability-trigger".
 */
export type AbilityTrigger = Trigger | [Trigger, ...Trigger[]];
/**
 * A predicate, or and/or/not over predicates. Every predicate sits on one axis (clock, army, identity, composition, state, history, position, board, attack, visibility, designation, resource) and names the unit it tests with `subject` (a unit-ref, default this-unit). Negation is only the `not` operator.
 */
export type AbilityDSLCondition4 = SimpleCondition | CompoundCondition;
/**
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "roll-effect".
 */
export type RollEffect = {
  [k: string]: unknown;
} & {
  type: "roll";
  dice: DiceExpression;
  /**
   * Roll as many of `dice` (one die, such as D6) as this characteristic of `of` (as many D6 as the selected model's Toughness).
   */
  count_stat?: {
    stat: ("M" | "T" | "W" | "OC" | "A") &
      (
        | "M"
        | "T"
        | "Sv"
        | "W"
        | "Ld"
        | "OC"
        | "A"
        | "WS"
        | "BS"
        | "S"
        | "AP"
        | "D"
        | "Range"
        | "detection-range"
        | "psyker-level"
      );
    of: UnitRef;
  };
  /**
   * Roll as many of `dice` (one die, such as D6) as a count from the battle's history: of mortal-wounds-suffered, the mortal wounds `subject` suffered in `window` ("a number of dice equal to the number of mortal wounds your unit suffered this phase").
   */
  count_history?: {
    of: "mortal-wounds-suffered";
    subject: UnitRef;
    window: "phase";
  };
  extra_dice_pool?: string;
  kind?: RollKind;
  roll_var: string;
  effect: EffectNode;
};
/**
 * A predicate, or and/or/not over predicates. Every predicate sits on one axis (clock, army, identity, composition, state, history, position, board, attack, visibility, designation, resource) and names the unit it tests with `subject` (a unit-ref, default this-unit). Negation is only the `not` operator.
 */
export type AbilityDSLCondition5 = SimpleCondition | CompoundCondition;
/**
 * A predicate, or and/or/not over predicates. Every predicate sits on one axis (clock, army, identity, composition, state, history, position, board, attack, visibility, designation, resource) and names the unit it tests with `subject` (a unit-ref, default this-unit). Negation is only the `not` operator.
 */
export type AbilityDSLCondition6 = SimpleCondition | CompoundCondition;
/**
 * A predicate, or and/or/not over predicates. Every predicate sits on one axis (clock, army, identity, composition, state, history, position, board, attack, visibility, designation, resource) and names the unit it tests with `subject` (a unit-ref, default this-unit). Negation is only the `not` operator.
 */
export type AbilityDSLCondition7 = SimpleCondition | CompoundCondition;
/**
 * A predicate, or and/or/not over predicates. Every predicate sits on one axis (clock, army, identity, composition, state, history, position, board, attack, visibility, designation, resource) and names the unit it tests with `subject` (a unit-ref, default this-unit). Negation is only the `not` operator.
 */
export type AbilityDSLCondition8 = SimpleCondition | CompoundCondition;
/**
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "transport-occupancy-subject-kind".
 */
export type TransportOccupancySubjectKind = "unit-models" | "single-model";
/**
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "transport-eligibility".
 */
export type TransportEligibility = {
  requires_capacity_keyword?: Keyword;
  embark_as_keyword?: Keyword;
} & TransportEligibility1;
export type TransportEligibility1 = {
  [k: string]: unknown;
};
/**
 * A predicate, or and/or/not over predicates. Every predicate sits on one axis (clock, army, identity, composition, state, history, position, board, attack, visibility, designation, resource) and names the unit it tests with `subject` (a unit-ref, default this-unit). Negation is only the `not` operator.
 */
export type AbilityDSLCondition9 = SimpleCondition | CompoundCondition;
/**
 * AND set: the target must carry every keyword listed here.
 */
export type KeywordList13 = Keyword[];
/**
 * OR set: the target must carry at least one keyword listed here. Use for rules that target a unit with one of several keywords (e.g. Crushing Impact's MONSTER/VEHICLE, Explosives' EXPLOSIVES/GRENADES). Mirrors the `army_keywords_any` OR-gate on allied-rule.schema.json.
 */
export type KeywordList14 = Keyword[];
/**
 * A predicate, or and/or/not over predicates. Every predicate sits on one axis (clock, army, identity, composition, state, history, position, board, attack, visibility, designation, resource) and names the unit it tests with `subject` (a unit-ref, default this-unit). Negation is only the `not` operator.
 */
export type AbilityDSLCondition10 = SimpleCondition | CompoundCondition;
/**
 * Game modes this stratagem is legal or authored for; absent implies matched-play.
 *
 * @minItems 1
 */
export type GameModes3 = [GameModeId, ...GameModeId[]];
/**
 * A multiset of items: each repo weapon or wargear id with its copy count.
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "items".
 */
export type Items = {
  id: EntityId;
  count: number;
}[];
/**
 * Game modes this unit composition is legal or authored for; absent implies matched-play.
 *
 * @minItems 1
 */
export type GameModes4 = [GameModeId, ...GameModeId[]];
export type AbilityEffect1 =
  | SingleEffect
  | StanceSelectEffect
  | StanceSelectionCapacityEffect
  | ChoiceEffect
  | SequenceEffect
  | RulesBundleEffect
  | AbilityPart
  | DiceGatedEffect
  | DiceTableEffect
  | ConditionalEffect
  | DicePoolAllocationEffect
  | SelectUnitsEffect
  | ForEachUnitEffect
  | AuraEffect
  | DesignateTargetEffect
  | RiskRewardEffect
  | IssueOrdersEffect
  | ResourceActionMenuEffect
  | NamedRegionStateEffect
  | PersistentDesignationEffect
  | NoEffectEffect
  | RollEffect
  | SelectObjectiveEffect
  | OathModifierEffect
  | RitualMenuEffect
  | MoveTypeEffect;
export type UnitAbilityRef = {
  [k: string]: unknown;
};
/**
 * Game modes this unit is legal or authored for; absent implies matched-play.
 *
 * @minItems 1
 */
export type GameModes5 = [GameModeId, ...GameModeId[]];
/**
 * Game modes this wargear option is legal or authored for; absent implies matched-play.
 *
 * @minItems 1
 */
export type GameModes6 = [GameModeId, ...GameModeId[]];
/**
 * The profile can target a unit carrying at least one listed keyword.
 *
 * @minItems 1
 */
export type KeywordList15 = [Keyword, ...Keyword[]];
/**
 * The profile cannot target a unit carrying any listed keyword.
 */
export type KeywordList16 = Keyword[];
/**
 * Game modes this weapon is legal or authored for; absent implies matched-play.
 *
 * @minItems 1
 */
export type GameModes7 = [GameModeId, ...GameModeId[]];
/**
 * How often the ability may be used: one limit, or several that all apply (once per battle per model AND one model per battle round).
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "ability-usage".
 */
export type AbilityUsage = AbilityUsageLimit | [AbilityUsageLimit, AbilityUsageLimit, ...AbilityUsageLimit[]];
/**
 * A predicate, or and/or/not over predicates. Every predicate sits on one axis (clock, army, identity, composition, state, history, position, board, attack, visibility, designation, resource) and names the unit it tests with `subject` (a unit-ref, default this-unit). Negation is only the `not` operator.
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "condition".
 */
export type AbilityDSLCondition11 = SimpleCondition | CompoundCondition;
/**
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "rule-state-core-rule-slug".
 */
export type RuleStateCoreRuleSlug =
  | "benefit-of-cover"
  | "fall-back"
  | "ordered-retreat"
  | "advance"
  | "charge"
  | "fire-overwatch"
  | "overwatch-against-bearer"
  | "desperate-escape"
  | "attacking-ends-hidden"
  | "take-to-the-skies"
  | "engaged-shooting-hit-penalty"
  | "charge-bonus"
  | "hidden"
  | "orders-end-on-battle-shock"
  | "reserves-destruction";
/**
 * When present, only units carrying every listed keyword may use the marker to set up; absent means any friendly unit.
 *
 * @minItems 1
 */
export type KeywordList17 = [Keyword, ...Keyword[]];
/**
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "effect".
 */
export type AbilityEffect2 =
  | SingleEffect
  | StanceSelectEffect
  | StanceSelectionCapacityEffect
  | ChoiceEffect
  | SequenceEffect
  | RulesBundleEffect
  | AbilityPart
  | DiceGatedEffect
  | DiceTableEffect
  | ConditionalEffect
  | DicePoolAllocationEffect
  | SelectUnitsEffect
  | ForEachUnitEffect
  | AuraEffect
  | DesignateTargetEffect
  | RiskRewardEffect
  | IssueOrdersEffect
  | ResourceActionMenuEffect
  | NamedRegionStateEffect
  | PersistentDesignationEffect
  | NoEffectEffect
  | RollEffect
  | SelectObjectiveEffect
  | OathModifierEffect
  | RitualMenuEffect
  | MoveTypeEffect;

/**
 * Auto-generated by tools/src/bundle-schemas.ts. Single self-contained schema for Rust codegen — do not edit by hand.
 */
export interface KdcBundledSchemas {
  [k: string]: unknown;
}
/**
 * Stable reference to one option within its containing ability.
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "stance-option-ref".
 */
export interface StanceOptionRef {
  ability_id: EntityId;
  option_id: EntityId;
}
/**
 * Stable reference to a named ability definition owned by its containing ability.
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "named-ability-ref".
 */
export interface NamedAbilityRef {
  ability_id: EntityId;
  definition_id: EntityId;
}
/**
 * A closed static keyword predicate. Absent or null is handled by the containing contract; an empty object matches every keyword set.
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "keyword-predicate".
 */
export interface KeywordPredicate {
  all_of?: KeywordList;
  any_of?: KeywordList;
  none_of?: KeywordList;
  not_all_of?: KeywordList;
}
/**
 * Inclusive lower and/or upper cardinality bounds. Semantic integrity rejects statically known min > max.
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "count-bounds".
 */
export interface CountBounds {
  min?: Quantity;
  max?: Quantity;
}
/**
 * One value per battle size (Incursion, Strike Force, Onslaught), plus an optional value for a Combat Patrol battle. Accepted wherever a count, amount or cap is: the value that applies is the one for the battle being played.
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "battle-size-value".
 */
export interface BattleSizeValue {
  /**
   * The value when playing a Combat Patrol battle.
   */
  "combat-patrol"?: number;
  incursion: number;
  "strike-force": number;
  onslaught: number;
}
/**
 * The result of a roll an enclosing `roll` step bound: its total, or (with successes_on) how many of its dice rolled that value or higher, or (with comparison lte) that value or lower ("for each 1").
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "roll-reference".
 */
export interface RollReference {
  roll_var: string;
  successes_on?: number;
  /**
   * Count the dice that rolled successes_on or lower, not higher.
   */
  comparison?: "lte";
}
/**
 * A number equal to how many of `count_of` there are (models in this unit with `keyword`, models equipped with `wargear`, the battle round number, your markers labelled `marker` on the battlefield).
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "count-of".
 */
export interface CountOf {
  count_of: ScalingSource | "markers";
  keyword?: Keyword;
  wargear?: EntityId;
  /**
   * Reach used by count sources that count models or units within a named range.
   */
  within?:
    | NonTieredRangeRef
    | {
        /**
         * @minItems 1
         */
        per_battle_round: [NonTieredRangeRef, ...NonTieredRangeRef[]];
      };
  /**
   * Kebab-case identifier
   */
  marker?: string;
}
/**
 * The rating the unit's datasheet prints for this rule (the D3 of Deadly Demise D3, the 5 of Feel No Pain 5+): the value of the unit's ability_ids entry for the ability that carries this effect.
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "unit-rating".
 */
export interface UnitRating {
  rating: true;
}
/**
 * The value of a characteristic of the effect's target unit (a pool that becomes the unit's Psyker Level).
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "unit-characteristic".
 */
export interface UnitCharacteristic {
  characteristic: Stat;
}
/**
 * The amount a resource-spend of this ability bound with bind_as spent during this use (0 when it spent none). With per N: one for every N of it, rounded down ("for every 2YP you just spent").
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "spent-reference".
 */
export interface SpentReference {
  /**
   * Kebab-case identifier
   */
  spent: string;
  per?: number;
}
/**
 * A stable identifier assigned to the same entity by an external data source.
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "external-reference".
 */
export interface ExternalReference {
  /**
   * Open source namespace, such as 'mfm', 'bsdata', or 'game-datacards'.
   */
  namespace: string;
  /**
   * Identifier exactly as assigned by the external source.
   */
  id: string;
}
/**
 * A 2D point in board inches. Origin at a board corner; JSON uses y-down (downstream renderers may flip to y-up).
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "vec2".
 */
export interface Vec2 {
  x: number;
  y: number;
}
/**
 * A wall polyline: an open path of 2+ vertices with optional thickness, in the same local frame as the footprint.
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "wall".
 */
export interface Wall {
  /**
   * @minItems 2
   */
  points: [Vec2, Vec2, ...Vec2[]];
  /**
   * Wall thickness in inches. Omit for thin walls.
   */
  thickness?: number;
}
/**
 * A model's base. 'round' carries 'diameter'; 'oval' carries 'width'+'length'. 'flying-base' (with 'size': small/large), 'hull', and 'unique' are categories the GW base-size guide gives without standard millimetre dimensions; entries carrying such a category, or any millimetre value not taken from an authoritative source, set 'draft': true to mark them for later hand-authoring.
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "base-size".
 */
export interface BaseSize {
  shape: "round" | "oval" | "flying-base" | "hull" | "unique";
  diameter?: number;
  width?: number;
  length?: number;
  /**
   * Flying-base size class, when 'shape' is 'flying-base'.
   */
  size?: "small" | "large";
  /**
   * True when the entry is provisional/guessed (e.g. a category without authoritative dimensions) and should be revisited.
   */
  draft?: boolean;
}
/**
 * Any unit (or model, with level: model) matching every listed property. Reads as 'a unit that…'.
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "unit-filter".
 */
export interface UnitFilter {
  owner?: Owner;
  all_of?: KeywordList;
  any_of?: KeywordList;
  none_of?: KeywordList;
  not_all_of?: KeywordList1;
  shares_any_of?: KeywordList2;
  /**
   * Only units matching at least one of these filters, as well as every other listed property ("LEGIO CYBERNETICA or ADEPTUS MECHANICUS VEHICLE unit"; "PSYKER or Battle-shocked unit"). Each alternative keeps its own keywords, exclusions and states; their keywords are never pooled into one requirement.
   *
   * @minItems 2
   */
  any_of_filters?: [UnitFilter, UnitFilter, ...UnitFilter[]];
  /**
   * The unit carries this designation (a tag an effect applied). warlord: the unit contains the Warlord model.
   */
  designated?: string;
  state?: UnitState;
  /**
   * Only units in none of these states ("unengaged", "not Battle-shocked").
   *
   * @minItems 1
   */
  not_states?: [UnitState, ...UnitState[]];
  /**
   * model: the filter matches individual models. Default unit.
   */
  level?: "unit" | "model";
  /**
   * Exact model-profile names; alternatives. This predicate applies only to individual models.
   *
   * @minItems 1
   */
  model_names?: [string, ...string[]];
  /**
   * Exact owning-faction unit identities; this predicate applies only to whole units.
   *
   * @minItems 1
   */
  unit_ids?: [EntityId, ...EntityId[]];
  /**
   * Actual attachment membership role, not a capability keyword.
   */
  attachment_role?: "bodyguard" | "leader";
  /**
   * Only units visible to the named observer.
   */
  visible?: {
    to: UnitRef;
  };
  /**
   * Only units within (wholly within, if set) this range of `of` (default the unit with the ability): aura recipients.
   */
  within?: {
    range: RangeRef;
    of?: PlaceRef;
    wholly?: true;
  };
  /**
   * Which unit a predicate or trigger talks about. A fixed role, a filter for 'any unit that…', or a unit bound by an earlier trigger or selection.
   */
  excluding?:
    | (
        | "this-unit"
        | "this-model"
        | "model-in-this-unit"
        | "attacker"
        | "defender"
        | "event-subject"
        | "event-object"
        | "stratagem-target"
        | "selected-unit"
        | "recipient"
        | "bearer-transport"
        | "ability-unit"
      )
    | UnitFilter
    | {
        event_var: string;
        /**
         * The bound event's object (the unit it was aimed at) instead of its actor.
         */
        role?: "object";
      }
    | {
        selection_var: string;
      }
    | {
        stratagem_target: EntityId;
      };
  /**
   * Which unit a predicate or trigger talks about. A fixed role, a filter for 'any unit that…', or a unit bound by an earlier trigger or selection.
   */
  designated_by?:
    | (
        | "this-unit"
        | "this-model"
        | "model-in-this-unit"
        | "attacker"
        | "defender"
        | "event-subject"
        | "event-object"
        | "stratagem-target"
        | "selected-unit"
        | "recipient"
        | "bearer-transport"
        | "ability-unit"
      )
    | UnitFilter
    | {
        event_var: string;
        /**
         * The bound event's object (the unit it was aimed at) instead of its actor.
         */
        role?: "object";
      }
    | {
        selection_var: string;
      }
    | {
        stratagem_target: EntityId;
      };
  /**
   * A designation (a tag an effect applies: spotted, observer, afflicted, riled-up). Kebab-case id; the describer prints the rules' term from its label table and integrity rejects ids outside the registry. Upper-case legacy spellings are accepted until the record repair normalises them. warlord is the list-building designation: the model chosen as Warlord when mustering. A unit carries it when it contains the Warlord model; a rule may test it but never apply it.
   */
  not_designated?: string;
  /**
   * Which unit a predicate or trigger talks about. A fixed role, a filter for 'any unit that…', or a unit bound by an earlier trigger or selection.
   */
  embarked_in?:
    | (
        | "this-unit"
        | "this-model"
        | "model-in-this-unit"
        | "attacker"
        | "defender"
        | "event-subject"
        | "event-object"
        | "stratagem-target"
        | "selected-unit"
        | "recipient"
        | "bearer-transport"
        | "ability-unit"
      )
    | UnitFilter
    | {
        event_var: string;
        /**
         * The bound event's object (the unit it was aimed at) instead of its actor.
         */
        role?: "object";
      }
    | {
        selection_var: string;
      }
    | {
        stratagem_target: EntityId;
      };
  /**
   * Which unit a predicate or trigger talks about. A fixed role, a filter for 'any unit that…', or a unit bound by an earlier trigger or selection.
   */
  member_of?:
    | (
        | "this-unit"
        | "this-model"
        | "model-in-this-unit"
        | "attacker"
        | "defender"
        | "event-subject"
        | "event-object"
        | "stratagem-target"
        | "selected-unit"
        | "recipient"
        | "bearer-transport"
        | "ability-unit"
      )
    | UnitFilter
    | {
        event_var: string;
        /**
         * The bound event's object (the unit it was aimed at) instead of its actor.
         */
        role?: "object";
      }
    | {
        selection_var: string;
      }
    | {
        stratagem_target: EntityId;
      };
  /**
   * Which unit a predicate or trigger talks about. A fixed role, a filter for 'any unit that…', or a unit bound by an earlier trigger or selection.
   */
  engaged_with?:
    | (
        | "this-unit"
        | "this-model"
        | "model-in-this-unit"
        | "attacker"
        | "defender"
        | "event-subject"
        | "event-object"
        | "stratagem-target"
        | "selected-unit"
        | "recipient"
        | "bearer-transport"
        | "ability-unit"
      )
    | UnitFilter
    | {
        event_var: string;
        /**
         * The bound event's object (the unit it was aimed at) instead of its actor.
         */
        role?: "object";
      }
    | {
        selection_var: string;
      }
    | {
        stratagem_target: EntityId;
      };
  /**
   * Which unit a predicate or trigger talks about. A fixed role, a filter for 'any unit that…', or a unit bound by an earlier trigger or selection.
   */
  not_engaged_with?:
    | (
        | "this-unit"
        | "this-model"
        | "model-in-this-unit"
        | "attacker"
        | "defender"
        | "event-subject"
        | "event-object"
        | "stratagem-target"
        | "selected-unit"
        | "recipient"
        | "bearer-transport"
        | "ability-unit"
      )
    | UnitFilter
    | {
        event_var: string;
        /**
         * The bound event's object (the unit it was aimed at) instead of its actor.
         */
        role?: "object";
      }
    | {
        selection_var: string;
      }
    | {
        stratagem_target: EntityId;
      };
  /**
   * Units with every listed ability.
   *
   * @minItems 1
   */
  has_ability?: [EntityId, ...EntityId[]];
  /**
   * has_ability holds when every model in the unit, except models with any keyword in none_of, has each listed ability ("every model (excluding CHARACTER models) in that unit has this ability"). Without it, has_ability reads the unit.
   */
  has_ability_models?: {
    none_of: KeywordList3;
  };
  /**
   * Units with none of the listed abilities.
   *
   * @minItems 1
   */
  lacks_ability?: [EntityId, ...EntityId[]];
}
/**
 * Which objectives. Every listed property must hold.
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "objective-filter".
 */
export interface ObjectiveFilter {
  role?: "central" | "expansion" | "home" | "non-home";
  /**
   * The friendly or the enemy home objective.
   */
  home_of?: "friendly" | "enemy";
  territory?: "your-territory" | "enemy-territory" | "no-mans-land" | "your-deployment-zone" | "enemy-deployment-zone";
  /**
   * The objective is not in this territory ("not in your opponent's deployment zone").
   */
  outside_territory?:
    | "your-territory"
    | "enemy-territory"
    | "no-mans-land"
    | "your-deployment-zone"
    | "enemy-deployment-zone";
  controlled_by?: Owner;
  designated?: DesignationId;
  /**
   * Kebab-case identifier
   */
  name?: string;
  /**
   * The objective marker a select-objective step bound.
   */
  selection_var?: string;
  /**
   * Only objective markers within this range of `of` (default the model with the ability).
   */
  within?: {
    range: RangeRef;
    of?: PlaceRef;
  };
  /**
   * Which unit a predicate or trigger talks about. A fixed role, a filter for 'any unit that…', or a unit bound by an earlier trigger or selection.
   */
  visible_to?:
    | (
        | "this-unit"
        | "this-model"
        | "model-in-this-unit"
        | "attacker"
        | "defender"
        | "event-subject"
        | "event-object"
        | "stratagem-target"
        | "selected-unit"
        | "recipient"
        | "bearer-transport"
        | "ability-unit"
      )
    | UnitFilter
    | {
        event_var: string;
        /**
         * The bound event's object (the unit it was aimed at) instead of its actor.
         */
        role?: "object";
      }
    | {
        selection_var: string;
      }
    | {
        stratagem_target: EntityId;
      };
  /**
   * Which unit a predicate or trigger talks about. A fixed role, a filter for 'any unit that…', or a unit bound by an earlier trigger or selection.
   */
  controlled_by_unit?:
    | (
        | "this-unit"
        | "this-model"
        | "model-in-this-unit"
        | "attacker"
        | "defender"
        | "event-subject"
        | "event-object"
        | "stratagem-target"
        | "selected-unit"
        | "recipient"
        | "bearer-transport"
        | "ability-unit"
      )
    | UnitFilter
    | {
        event_var: string;
        /**
         * The bound event's object (the unit it was aimed at) instead of its actor.
         */
        role?: "object";
      }
    | {
        selection_var: string;
      }
    | {
        stratagem_target: EntityId;
      };
  /**
   * When controlled_by_unit's control is read, if not when the rule was triggered: previous-phase-end is the end of the phase before the current one ("an objective your unit was controlling at the end of the previous phase"). Only with controlled_by_unit.
   */
  controlled_at?: "previous-phase-end";
  occupied_by?: UnitFilter1;
  clear_of?: UnitFilter2;
}
/**
 * Only objective markers with one or more units matching this filter within range of them ("that has a friendly unit with this ability within range of it").
 */
export interface UnitFilter1 {
  owner?: Owner;
  all_of?: KeywordList;
  any_of?: KeywordList;
  none_of?: KeywordList;
  not_all_of?: KeywordList1;
  shares_any_of?: KeywordList2;
  /**
   * Only units matching at least one of these filters, as well as every other listed property ("LEGIO CYBERNETICA or ADEPTUS MECHANICUS VEHICLE unit"; "PSYKER or Battle-shocked unit"). Each alternative keeps its own keywords, exclusions and states; their keywords are never pooled into one requirement.
   *
   * @minItems 2
   */
  any_of_filters?: [UnitFilter, UnitFilter, ...UnitFilter[]];
  /**
   * The unit carries this designation (a tag an effect applied). warlord: the unit contains the Warlord model.
   */
  designated?: string;
  state?: UnitState;
  /**
   * Only units in none of these states ("unengaged", "not Battle-shocked").
   *
   * @minItems 1
   */
  not_states?: [UnitState, ...UnitState[]];
  /**
   * model: the filter matches individual models. Default unit.
   */
  level?: "unit" | "model";
  /**
   * Exact model-profile names; alternatives. This predicate applies only to individual models.
   *
   * @minItems 1
   */
  model_names?: [string, ...string[]];
  /**
   * Exact owning-faction unit identities; this predicate applies only to whole units.
   *
   * @minItems 1
   */
  unit_ids?: [EntityId, ...EntityId[]];
  /**
   * Actual attachment membership role, not a capability keyword.
   */
  attachment_role?: "bodyguard" | "leader";
  /**
   * Only units visible to the named observer.
   */
  visible?: {
    to: UnitRef;
  };
  /**
   * Only units within (wholly within, if set) this range of `of` (default the unit with the ability): aura recipients.
   */
  within?: {
    range: RangeRef;
    of?: PlaceRef;
    wholly?: true;
  };
  /**
   * Which unit a predicate or trigger talks about. A fixed role, a filter for 'any unit that…', or a unit bound by an earlier trigger or selection.
   */
  excluding?:
    | (
        | "this-unit"
        | "this-model"
        | "model-in-this-unit"
        | "attacker"
        | "defender"
        | "event-subject"
        | "event-object"
        | "stratagem-target"
        | "selected-unit"
        | "recipient"
        | "bearer-transport"
        | "ability-unit"
      )
    | UnitFilter
    | {
        event_var: string;
        /**
         * The bound event's object (the unit it was aimed at) instead of its actor.
         */
        role?: "object";
      }
    | {
        selection_var: string;
      }
    | {
        stratagem_target: EntityId;
      };
  /**
   * Which unit a predicate or trigger talks about. A fixed role, a filter for 'any unit that…', or a unit bound by an earlier trigger or selection.
   */
  designated_by?:
    | (
        | "this-unit"
        | "this-model"
        | "model-in-this-unit"
        | "attacker"
        | "defender"
        | "event-subject"
        | "event-object"
        | "stratagem-target"
        | "selected-unit"
        | "recipient"
        | "bearer-transport"
        | "ability-unit"
      )
    | UnitFilter
    | {
        event_var: string;
        /**
         * The bound event's object (the unit it was aimed at) instead of its actor.
         */
        role?: "object";
      }
    | {
        selection_var: string;
      }
    | {
        stratagem_target: EntityId;
      };
  /**
   * A designation (a tag an effect applies: spotted, observer, afflicted, riled-up). Kebab-case id; the describer prints the rules' term from its label table and integrity rejects ids outside the registry. Upper-case legacy spellings are accepted until the record repair normalises them. warlord is the list-building designation: the model chosen as Warlord when mustering. A unit carries it when it contains the Warlord model; a rule may test it but never apply it.
   */
  not_designated?: string;
  /**
   * Which unit a predicate or trigger talks about. A fixed role, a filter for 'any unit that…', or a unit bound by an earlier trigger or selection.
   */
  embarked_in?:
    | (
        | "this-unit"
        | "this-model"
        | "model-in-this-unit"
        | "attacker"
        | "defender"
        | "event-subject"
        | "event-object"
        | "stratagem-target"
        | "selected-unit"
        | "recipient"
        | "bearer-transport"
        | "ability-unit"
      )
    | UnitFilter
    | {
        event_var: string;
        /**
         * The bound event's object (the unit it was aimed at) instead of its actor.
         */
        role?: "object";
      }
    | {
        selection_var: string;
      }
    | {
        stratagem_target: EntityId;
      };
  /**
   * Which unit a predicate or trigger talks about. A fixed role, a filter for 'any unit that…', or a unit bound by an earlier trigger or selection.
   */
  member_of?:
    | (
        | "this-unit"
        | "this-model"
        | "model-in-this-unit"
        | "attacker"
        | "defender"
        | "event-subject"
        | "event-object"
        | "stratagem-target"
        | "selected-unit"
        | "recipient"
        | "bearer-transport"
        | "ability-unit"
      )
    | UnitFilter
    | {
        event_var: string;
        /**
         * The bound event's object (the unit it was aimed at) instead of its actor.
         */
        role?: "object";
      }
    | {
        selection_var: string;
      }
    | {
        stratagem_target: EntityId;
      };
  /**
   * Which unit a predicate or trigger talks about. A fixed role, a filter for 'any unit that…', or a unit bound by an earlier trigger or selection.
   */
  engaged_with?:
    | (
        | "this-unit"
        | "this-model"
        | "model-in-this-unit"
        | "attacker"
        | "defender"
        | "event-subject"
        | "event-object"
        | "stratagem-target"
        | "selected-unit"
        | "recipient"
        | "bearer-transport"
        | "ability-unit"
      )
    | UnitFilter
    | {
        event_var: string;
        /**
         * The bound event's object (the unit it was aimed at) instead of its actor.
         */
        role?: "object";
      }
    | {
        selection_var: string;
      }
    | {
        stratagem_target: EntityId;
      };
  /**
   * Which unit a predicate or trigger talks about. A fixed role, a filter for 'any unit that…', or a unit bound by an earlier trigger or selection.
   */
  not_engaged_with?:
    | (
        | "this-unit"
        | "this-model"
        | "model-in-this-unit"
        | "attacker"
        | "defender"
        | "event-subject"
        | "event-object"
        | "stratagem-target"
        | "selected-unit"
        | "recipient"
        | "bearer-transport"
        | "ability-unit"
      )
    | UnitFilter
    | {
        event_var: string;
        /**
         * The bound event's object (the unit it was aimed at) instead of its actor.
         */
        role?: "object";
      }
    | {
        selection_var: string;
      }
    | {
        stratagem_target: EntityId;
      };
  /**
   * Units with every listed ability.
   *
   * @minItems 1
   */
  has_ability?: [EntityId, ...EntityId[]];
  /**
   * has_ability holds when every model in the unit, except models with any keyword in none_of, has each listed ability ("every model (excluding CHARACTER models) in that unit has this ability"). Without it, has_ability reads the unit.
   */
  has_ability_models?: {
    none_of: KeywordList3;
  };
  /**
   * Units with none of the listed abilities.
   *
   * @minItems 1
   */
  lacks_ability?: [EntityId, ...EntityId[]];
}
/**
 * Only objective markers with no unit matching this filter within range of them ("has no enemy units (excluding AIRCRAFT units) within range of it").
 */
export interface UnitFilter2 {
  owner?: Owner;
  all_of?: KeywordList;
  any_of?: KeywordList;
  none_of?: KeywordList;
  not_all_of?: KeywordList1;
  shares_any_of?: KeywordList2;
  /**
   * Only units matching at least one of these filters, as well as every other listed property ("LEGIO CYBERNETICA or ADEPTUS MECHANICUS VEHICLE unit"; "PSYKER or Battle-shocked unit"). Each alternative keeps its own keywords, exclusions and states; their keywords are never pooled into one requirement.
   *
   * @minItems 2
   */
  any_of_filters?: [UnitFilter, UnitFilter, ...UnitFilter[]];
  /**
   * The unit carries this designation (a tag an effect applied). warlord: the unit contains the Warlord model.
   */
  designated?: string;
  state?: UnitState;
  /**
   * Only units in none of these states ("unengaged", "not Battle-shocked").
   *
   * @minItems 1
   */
  not_states?: [UnitState, ...UnitState[]];
  /**
   * model: the filter matches individual models. Default unit.
   */
  level?: "unit" | "model";
  /**
   * Exact model-profile names; alternatives. This predicate applies only to individual models.
   *
   * @minItems 1
   */
  model_names?: [string, ...string[]];
  /**
   * Exact owning-faction unit identities; this predicate applies only to whole units.
   *
   * @minItems 1
   */
  unit_ids?: [EntityId, ...EntityId[]];
  /**
   * Actual attachment membership role, not a capability keyword.
   */
  attachment_role?: "bodyguard" | "leader";
  /**
   * Only units visible to the named observer.
   */
  visible?: {
    to: UnitRef;
  };
  /**
   * Only units within (wholly within, if set) this range of `of` (default the unit with the ability): aura recipients.
   */
  within?: {
    range: RangeRef;
    of?: PlaceRef;
    wholly?: true;
  };
  /**
   * Which unit a predicate or trigger talks about. A fixed role, a filter for 'any unit that…', or a unit bound by an earlier trigger or selection.
   */
  excluding?:
    | (
        | "this-unit"
        | "this-model"
        | "model-in-this-unit"
        | "attacker"
        | "defender"
        | "event-subject"
        | "event-object"
        | "stratagem-target"
        | "selected-unit"
        | "recipient"
        | "bearer-transport"
        | "ability-unit"
      )
    | UnitFilter
    | {
        event_var: string;
        /**
         * The bound event's object (the unit it was aimed at) instead of its actor.
         */
        role?: "object";
      }
    | {
        selection_var: string;
      }
    | {
        stratagem_target: EntityId;
      };
  /**
   * Which unit a predicate or trigger talks about. A fixed role, a filter for 'any unit that…', or a unit bound by an earlier trigger or selection.
   */
  designated_by?:
    | (
        | "this-unit"
        | "this-model"
        | "model-in-this-unit"
        | "attacker"
        | "defender"
        | "event-subject"
        | "event-object"
        | "stratagem-target"
        | "selected-unit"
        | "recipient"
        | "bearer-transport"
        | "ability-unit"
      )
    | UnitFilter
    | {
        event_var: string;
        /**
         * The bound event's object (the unit it was aimed at) instead of its actor.
         */
        role?: "object";
      }
    | {
        selection_var: string;
      }
    | {
        stratagem_target: EntityId;
      };
  /**
   * A designation (a tag an effect applies: spotted, observer, afflicted, riled-up). Kebab-case id; the describer prints the rules' term from its label table and integrity rejects ids outside the registry. Upper-case legacy spellings are accepted until the record repair normalises them. warlord is the list-building designation: the model chosen as Warlord when mustering. A unit carries it when it contains the Warlord model; a rule may test it but never apply it.
   */
  not_designated?: string;
  /**
   * Which unit a predicate or trigger talks about. A fixed role, a filter for 'any unit that…', or a unit bound by an earlier trigger or selection.
   */
  embarked_in?:
    | (
        | "this-unit"
        | "this-model"
        | "model-in-this-unit"
        | "attacker"
        | "defender"
        | "event-subject"
        | "event-object"
        | "stratagem-target"
        | "selected-unit"
        | "recipient"
        | "bearer-transport"
        | "ability-unit"
      )
    | UnitFilter
    | {
        event_var: string;
        /**
         * The bound event's object (the unit it was aimed at) instead of its actor.
         */
        role?: "object";
      }
    | {
        selection_var: string;
      }
    | {
        stratagem_target: EntityId;
      };
  /**
   * Which unit a predicate or trigger talks about. A fixed role, a filter for 'any unit that…', or a unit bound by an earlier trigger or selection.
   */
  member_of?:
    | (
        | "this-unit"
        | "this-model"
        | "model-in-this-unit"
        | "attacker"
        | "defender"
        | "event-subject"
        | "event-object"
        | "stratagem-target"
        | "selected-unit"
        | "recipient"
        | "bearer-transport"
        | "ability-unit"
      )
    | UnitFilter
    | {
        event_var: string;
        /**
         * The bound event's object (the unit it was aimed at) instead of its actor.
         */
        role?: "object";
      }
    | {
        selection_var: string;
      }
    | {
        stratagem_target: EntityId;
      };
  /**
   * Which unit a predicate or trigger talks about. A fixed role, a filter for 'any unit that…', or a unit bound by an earlier trigger or selection.
   */
  engaged_with?:
    | (
        | "this-unit"
        | "this-model"
        | "model-in-this-unit"
        | "attacker"
        | "defender"
        | "event-subject"
        | "event-object"
        | "stratagem-target"
        | "selected-unit"
        | "recipient"
        | "bearer-transport"
        | "ability-unit"
      )
    | UnitFilter
    | {
        event_var: string;
        /**
         * The bound event's object (the unit it was aimed at) instead of its actor.
         */
        role?: "object";
      }
    | {
        selection_var: string;
      }
    | {
        stratagem_target: EntityId;
      };
  /**
   * Which unit a predicate or trigger talks about. A fixed role, a filter for 'any unit that…', or a unit bound by an earlier trigger or selection.
   */
  not_engaged_with?:
    | (
        | "this-unit"
        | "this-model"
        | "model-in-this-unit"
        | "attacker"
        | "defender"
        | "event-subject"
        | "event-object"
        | "stratagem-target"
        | "selected-unit"
        | "recipient"
        | "bearer-transport"
        | "ability-unit"
      )
    | UnitFilter
    | {
        event_var: string;
        /**
         * The bound event's object (the unit it was aimed at) instead of its actor.
         */
        role?: "object";
      }
    | {
        selection_var: string;
      }
    | {
        stratagem_target: EntityId;
      };
  /**
   * Units with every listed ability.
   *
   * @minItems 1
   */
  has_ability?: [EntityId, ...EntityId[]];
  /**
   * has_ability holds when every model in the unit, except models with any keyword in none_of, has each listed ability ("every model (excluding CHARACTER models) in that unit has this ability"). Without it, has_ability reads the unit.
   */
  has_ability_models?: {
    none_of: KeywordList3;
  };
  /**
   * Units with none of the listed abilities.
   *
   * @minItems 1
   */
  lacks_ability?: [EntityId, ...EntityId[]];
}
/**
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "selection-limit".
 */
export interface SelectionLimit {
  count: number;
  period: Period;
}
/**
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "unit-selector".
 */
export interface UnitSelector {
  filter: UnitFilter;
  count?: CountBounds;
  limit?: SelectionLimit;
  bind_as?: string;
  eligibility?: AbilityDSLCondition;
}
/**
 * [clock] It is this phase, and with step, this step of it (battle-shock: the Command phase's Battle-shock step; reinforcements: the Movement phase's Reinforcements step).
 */
export interface PhaseIsCondition {
  type: "phase-is";
  parameters: {
    phase: Phase;
    step?: "battle-shock" | "reinforcements";
  };
}
/**
 * [clock] It is this player's turn.
 */
export interface PlayerTurnIsCondition {
  type: "player-turn-is";
  parameters: {
    turn: "your-turn" | "opponent-turn";
  };
}
/**
 * [clock] The battle round is within [min, max].
 */
export interface BattleRoundCondition {
  type: "battle-round";
  parameters: {
    min?: number;
    max?: number;
  };
}
/**
 * [army] This army or detachment rule is active now (a doctrine, Waaagh!, a pact).
 */
export interface RuleActiveCondition {
  type: "rule-active";
  parameters: {
    rule: EntityId | StanceOptionRef | NamedAbilityRef;
  };
}
/**
 * [identity/state/position] The subject matches one closed unit-filter predicate. The filter carries ordinary ownership, keyword, ability, state, range, visibility and attachment predicates.
 */
export interface MatchesCondition {
  type: "matches";
  parameters: {
    subject?: UnitRef;
    filter: UnitFilter;
  };
}
/**
 * [identity] The subject carries the keyword this ability had the player pick.
 */
export interface ChosenKeywordCondition {
  type: "has-keyword";
  parameters: {
    subject?: UnitRef;
    chosen_by: EntityId;
  };
}
/**
 * [identity] The subject is the same unit as `as` (not(same-unit) is 'another unit').
 */
export interface SameUnitCondition {
  type: "same-unit";
  parameters: {
    subject?: UnitRef;
    as: UnitRef;
  };
}
/**
 * [composition] leading: the subject model is leading a unit (matching `with`, if given). led: the subject unit is led by a Leader matching `with`. attached: the subject is part of an attached unit.
 */
export interface AttachmentCondition {
  type: "attachment";
  parameters: {
    subject?: UnitRef;
    role: "leading" | "led" | "attached";
    with?: UnitFilter;
  };
}
/**
 * [composition] The subject is below its Starting Strength, or below Half-strength.
 */
export interface StrengthCondition {
  type: "strength";
  parameters: {
    subject?: UnitRef;
    below: "starting" | "half";
    /**
     * With below half: the unit is at or below half its Starting Strength ("at half-strength/below half-strength"), not strictly below it.
     */
    at_or_below?: true;
  };
}
/**
 * [composition] The subject has this many models (with `keyword`, if given).
 */
export interface ModelCountCondition {
  type: "model-count";
  parameters: {
    [k: string]: unknown;
  };
}
/**
 * [composition] The subject model uses this datasheet model profile (Szarekh, not a Triarchal Menhir).
 */
export interface ModelProfileCondition {
  type: "model-profile";
  parameters: {
    subject?: UnitRef;
    profile: EntityId;
  };
}
/**
 * [composition] lost: the subject has lost wounds. remaining_max: it has at most this many left ({rating: true}: the unit's printed rating, as core Damaged X reads it). damaged: it is in its datasheet's Damaged bracket.
 */
export interface WoundsCondition {
  type: "wounds";
  parameters: {
    [k: string]: unknown;
  };
}
/**
 * [composition] Each model (with model_keyword, if given) carries identical weapons of this kind.
 */
export interface LoadoutCondition {
  type: "loadout";
  parameters: {
    subject?: UnitRef;
    model_keyword?: Keyword;
    uniform: "ranged" | "melee";
  };
}
/**
 * [composition] The subject's models carry, between them, a number of weapons within count that match the shared weapons scope (for example, exactly 2 melee weapons besides a named weapon, or at least 1 Torrent or Melta weapon).
 */
export interface EquippedWeaponCountCondition {
  type: "equipped-weapon-count";
  parameters: {
    subject: UnitRef;
    weapons: WeaponScope;
    count: CountBounds;
  };
}
/**
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "weapon-scope".
 */
export interface WeaponScope {
  type?: "ranged" | "melee";
  name?: string;
  keyword?: WeaponKeywordSelection;
  ref?: WeaponRef;
  exclude_name?: string;
  exclude_keyword?: WeaponKeywordSelection;
}
/**
 * A catalog-backed weapon keyword selector. Parameters may omit a rating when matching any rating.
 */
export interface WeaponKeywordSelector {
  keyword_id: EntityId;
  parameters?: {
    value?: Quantity;
    target_keyword?: Keyword;
    threshold?: number;
    required_target_keywords_any?: KeywordList4;
    excluded_target_keywords?: KeywordList;
  };
}
/**
 * [composition] This model (subject this-model) carries exactly count weapons with the printed name `name`. With subject this-unit and models, count bounds how many models in this unit each carry count such weapons (state carry), or each carry fewer than count (state lack).
 */
export interface NamedWeaponCondition {
  type: "named-weapon";
  parameters: {
    subject: UnitRef;
    name: string;
    count: number;
    models?: {
      count: CountBounds1;
      state: "carry" | "lack";
    };
  };
}
/**
 * Inclusive lower and/or upper cardinality bounds. Semantic integrity rejects statically known min > max.
 */
export interface CountBounds1 {
  min?: Quantity;
  max?: Quantity;
}
/**
 * [composition] This unit has the wargear item `wargear` (a wargear record, not a weapon). With models, count bounds how many models in this unit carry the item (state carry) or lack it (state lack).
 */
export interface UnitWargearCondition {
  type: "unit-wargear";
  parameters: {
    subject: UnitRef;
    wargear: EntityId;
    models?: {
      count: CountBounds2;
      state: "carry" | "lack";
    };
  };
}
/**
 * Inclusive lower and/or upper cardinality bounds. Semantic integrity rejects statically known min > max.
 */
export interface CountBounds2 {
  min?: Quantity;
  max?: Quantity;
}
/**
 * [state] The subject is in this core-rules state. `with` narrows engaged to one unit; `at` reads the state at an earlier point.
 */
export interface UnitStateCondition {
  type: "unit-state";
  parameters:
    | {
        [k: string]: unknown;
      }
    | {
        at: "phase-start" | "turn-start";
        [k: string]: unknown;
      };
}
/**
 * [state] The subject is eligible to do this. be-selected: eligible for `source_ability`'s selection.
 */
export interface EligibleCondition {
  type: "eligible";
  parameters: {
    subject?: UnitRef;
    to: "shoot" | "declare-charge" | "fight" | "start-action" | "be-selected" | "embark-within";
    source_ability?: {
      ability_id: EntityId;
      /**
       * A definite player: friendly or enemy (an owner other than any).
       */
      owner?: "friendly" | "enemy" | "any";
    };
    at?: "now" | "phase-start" | "turn-start" | "opponent-previous-turn-end";
    /**
     * Which unit a predicate or trigger talks about. A fixed role, a filter for 'any unit that…', or a unit bound by an earlier trigger or selection.
     */
    transport?:
      | (
          | "this-unit"
          | "this-model"
          | "model-in-this-unit"
          | "attacker"
          | "defender"
          | "event-subject"
          | "event-object"
          | "stratagem-target"
          | "selected-unit"
          | "recipient"
          | "bearer-transport"
          | "ability-unit"
        )
      | UnitFilter
      | {
          event_var: string;
          /**
           * The bound event's object (the unit it was aimed at) instead of its actor.
           */
          role?: "object";
        }
      | {
          selection_var: string;
        }
      | {
          stratagem_target: EntityId;
        };
  };
}
/**
 * [history] An event happened within `window`: the subject did it, to the object, matching the filter, within the optional inclusive `count` bounds (default 1).
 */
export interface HappenedCondition {
  type: "happened";
  parameters: {
    event: GameEvent;
    subject?: UnitRef;
    object?: EventTarget;
    filter?: EventFilter;
    window: HistoryWindow;
    count?: CountBounds;
    proximity?: {
      of?: UnitRef;
      range: RangeRef;
    };
  };
}
/**
 * Narrows an event family: which selection, move, roll or rule. Only the properties that make sense for the family are used.
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "event-filter".
 */
export interface EventFilter {
  /**
   * selected: what the unit was selected to do. attack means shoot or fight.
   */
  to?: "move" | "shoot" | "fight" | "attack" | "disembark" | "observe" | "declare-charge";
  /**
   * targets-selected / attacks-resolved / used: which kind of targeting, attack or rule.
   */
  kind?:
    | "attack"
    | "shoot"
    | "fight"
    | "charge"
    | "stratagem"
    | "ability"
    | "action"
    | "manoeuvre"
    | "order"
    | "ritual"
    | "dark-pact"
    | "act-of-faith"
    | "doctrine"
    | "contract";
  /**
   * used ability: which ability definitions the event may be a use of (unit is a datasheet ability; enhancement is an Enhancement ability).
   *
   * @minItems 1
   */
  source?: ["unit" | "enhancement", ...("unit" | "enhancement")[]];
  /**
   * used ability: the exact once-per-battle cadence of the ability definition.
   */
  usage?: {
    frequency: "n-per-battle";
    count: 1;
  };
  /**
   * Kebab-case identifier
   */
  id?: string;
  /**
   * @minItems 1
   */
  move_types?: [
    (
      | "normal"
      | "advance"
      | "remain-stationary"
      | "fall-back"
      | "charge"
      | "pile-in"
      | "consolidation"
      | "ingress"
      | "surge"
      | "scout"
      | "disembark"
      | "embark"
    ),
    ...(
      | "normal"
      | "advance"
      | "remain-stationary"
      | "fall-back"
      | "charge"
      | "pile-in"
      | "consolidation"
      | "ingress"
      | "surge"
      | "scout"
      | "disembark"
      | "embark"
    )[]
  ];
  /**
   * A move type's named mode (a Fall Back's desperate escape, a combat disembark).
   */
  mode?:
    | "ordered-retreat"
    | "desperate-escape"
    | "ongoing"
    | "engaging"
    | "objective"
    | "rapid"
    | "tactical"
    | "combat"
    | "emergency"
    | "assault"
    | "shock";
  roll?: RollKind;
  result?: RollOutcome;
  /**
   * after-roll: only a die whose face, before any modifier, is from to to (inclusive).
   */
  unmodified?: {
    from: number;
    to: number;
  };
  from?: "strategic-reserves" | "deep-strike" | "cult-ambush" | "transport";
  /**
   * disembarked: the Transport the unit disembarked from; this-unit is "from this TRANSPORT", a unit filter the Transports it may be (a TRANSPORT within 6 inches of this model).
   */
  transport?: "this-unit" | UnitFilter;
  through?: "terrain" | "tall-terrain";
  attack_type?: "ranged" | "melee" | "psychic" | "mortal";
  /**
   * targets-selected: the subject selected the object as the target of every one of its attacks, not just some ("does not select your unit as the target of all of its attacks" is this, negated).
   */
  all_attacks?: true;
  weapons?: WeaponScope;
  /**
   * Which unit a predicate or trigger talks about. A fixed role, a filter for 'any unit that…', or a unit bound by an earlier trigger or selection.
   */
  by?:
    | (
        | "this-unit"
        | "this-model"
        | "model-in-this-unit"
        | "attacker"
        | "defender"
        | "event-subject"
        | "event-object"
        | "stratagem-target"
        | "selected-unit"
        | "recipient"
        | "bearer-transport"
        | "ability-unit"
      )
    | UnitFilter
    | {
        event_var: string;
        /**
         * The bound event's object (the unit it was aimed at) instead of its actor.
         */
        role?: "object";
      }
    | {
        selection_var: string;
      }
    | {
        stratagem_target: EntityId;
      };
  /**
   * destroyed: resolve before the model is removed (before-removal), before its Deadly Demise roll is made, which is also before it is removed (before-deadly-demise), after the attacking unit has finished making its attacks (after-attacks), or once the units embarked within the destroyed model have made their emergency disembark moves (after-emergency-disembark); disembarked: resolve once the unit has been set up (after-set-up); move-ended: resolve before the markers the move ended near are removed (before-marker-removal).
   */
  timing?:
    | "before-removal"
    | "after-attacks"
    | "after-set-up"
    | "after-emergency-disembark"
    | "before-deadly-demise"
    | "before-marker-removal";
  /**
   * model-destroyed: the destroyed model is the last model in its unit that matches the object filter ("the last Guardian Defender model in this unit").
   */
  last?: true;
  /**
   * resource-gained: what the gain was the result of ("gains a CP as the result of an ability").
   */
  via?: "ability";
  /**
   * The five official game phases. Unchanged between 10th and 11th edition — 11e reorders Pile In timing within the Fight phase but adds no top-level phase.
   */
  phase?: "command" | "movement" | "shooting" | "charge" | "fight";
  /**
   * Only the first time this happens in the window.
   */
  first?: true;
  step?: "battle-shock" | "reinforcements";
  state?: UnitState;
  /**
   * state-changed: the unit becomes Below Half-strength (below-half) or falls below its Starting Strength (below-starting), in place of a state.
   */
  strength?: "below-half" | "below-starting";
  tag?: DesignationId;
  pool?: string;
  marker?: string;
  /**
   * used: any ability whose name carries this keyword in brackets (BONDSMAN for every '(Bondsman)' ability), instead of one `id`.
   */
  ability_keyword?: string;
  /**
   * The exact ability or Stratagem definition used by the event a trigger bound with binds_event_variable; it is not a per-model instance or keyword-family match.
   */
  same_rule_as?: {
    event_var: string;
  };
  caused_by?: EventBoundReference;
  causes?: EventBoundReference1;
}
/**
 * The dice a named ability rolls (Reanimation Protocols' roll), not every roll the unit makes.
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "ability-roll".
 */
export interface AbilityRoll {
  of_ability: EntityId;
}
/**
 * The exact bound event that caused this event. Actor equality alone never establishes this causal relation.
 */
export interface EventBoundReference {
  event_var: string;
}
/**
 * The exact bound event caused by this event. Actor equality alone never establishes this causal relation.
 */
export interface EventBoundReference1 {
  event_var: string;
}
/**
 * [history] Compares how many times two events happened (mission cards).
 */
export interface HappenedCompareCondition {
  type: "happened-compare";
  parameters: {
    left: {
      event: GameEvent;
      subject?: UnitRef;
      object?: EventTarget;
      filter?: EventFilter;
      window: HistoryWindow;
    };
    comparison: Comparison;
    right:
      | {
          event: GameEvent;
          subject?: UnitRef;
          object?: EventTarget;
          filter?: EventFilter;
          window: HistoryWindow;
        }
      | {
          value: number;
        }
      | {
          pool: string;
        };
  };
}
/**
 * [position] The subject is within `range` of `of`. `models` quantifies the subject's models (`every` requires all); `count` bounds how many subject models are within range. `wholly` requires the subject footprint to be inside the range. `at` reads the position at an earlier point: the start of the phase, or of the move that triggered the ability.
 */
export interface WithinCondition {
  type: "within";
  parameters:
    | {
        at: "phase-start" | "move-start";
        [k: string]: unknown;
      }
    | {
        [k: string]: unknown;
      };
}
/**
 * [position] The subject is inside a region (wholly, if set).
 */
export interface InRegionCondition {
  type: "in-region";
  parameters: {
    subject?: UnitRef;
    region: RegionRef;
    wholly?: true;
    models?: "any" | "every";
  };
}
/**
 * [position] The subject is the closest of `among` to `to` (default the attacker), within `range` if given.
 */
export interface ClosestCondition {
  type: "closest";
  parameters: {
    subject?: UnitRef;
    among: "eligible-targets" | UnitFilter;
    to?: UnitRef;
    range?: RangeRef;
  };
}
/**
 * [board] A player controls objectives matching the filter. `count` supplies inclusive bounds; `compare` compares the controlling player's count with the named owner's count over the same objective filter; `proportion` compares controlled matching markers with a fraction of all matching markers.
 */
export interface ControlsCondition {
  type: "controls";
  parameters?: {
    /**
     * A definite player: friendly or enemy (an owner other than any).
     */
    by?: "friendly" | "enemy" | "any";
    objective?: ObjectiveFilter;
    count?: CountBounds;
    compare?: {
      /**
       * A definite player: friendly or enemy (an owner other than any).
       */
      owner: "friendly" | "enemy" | "any";
      comparison: Comparison;
    };
    proportion?: {
      comparison: Comparison;
      fraction: number;
    };
  };
}
/**
 * [attack] The attack being resolved matches every filter.
 */
export interface AttackIsCondition {
  type: "attack-is";
  parameters: {
    attack_type?: AttackType;
    shooting_type?: "normal" | "assault" | "close-quarters" | "indirect" | "snap";
    fight_type?: "normal" | "overrun";
    weapons?: WeaponScope;
    all_target_same_unit?: true;
  };
}
/**
 * [attack] Compares a stat of one side of the attack with a stat of the other, or with a value.
 */
export interface AttackCompareCondition {
  type: "attack-compare";
  parameters: {
    left: {
      of: "attacker" | "defender";
      stat: Stat;
      reduce?: "max" | "min";
    };
    comparison: Comparison;
    right:
      | {
          of: "attacker" | "defender";
          stat: Stat;
          reduce?: "max" | "min";
        }
      | {
          value: number;
        };
  };
}
/**
 * [attack] A roll came out this way.
 */
export interface RollResultCondition {
  type: "roll-result";
  parameters: {
    roll: RollKind;
    result: RollOutcome;
    source?: EventBoundReference2;
  };
}
/**
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "event-bound-reference".
 */
export interface EventBoundReference2 {
  event_var: string;
}
/**
 * [roll] The total of a roll an enclosing step bound (`roll_var`: a ritual-menu's test, a roll step) is at least min ("if the Psychic test result for this Ritual was 10+").
 */
export interface RollTotalCondition {
  type: "roll-total";
  parameters: {
    roll_var: string;
    min: number;
  };
}
/**
 * [visibility] The subject is visible (fully visible, if set) to `to` (default the attacker). With blocked_by, the view is instead blocked by that unit.
 */
export interface VisibleCondition {
  type: "visible";
  parameters: {
    [k: string]: unknown;
  };
}
/**
 * [designation] The subject carries this designation. With the optional inclusive `count` bounds, counts how many units or objectives carry it. A unit subject is tested here only with `at` (its designation as it was then); otherwise it is a `matches` filter.
 */
export interface DesignatedCondition {
  type: "designated";
  parameters:
    | {
        subject: {
          [k: string]: unknown;
        };
        [k: string]: unknown;
      }
    | {
        [k: string]: unknown;
      };
}
/**
 * [resource] A resource pool holds at least / at most this much. below_max: fewer uses than its maximum have been spent. gained turn: count bounds the amount of the pool gained this turn instead of the amount held. holder opponent: count bounds what the opponent holds.
 */
export interface ResourceCondition {
  type: "resource";
  parameters: {
    pool: string;
    count?: CountBounds;
    below_max?: true;
    source_ability?: {
      ability_id: EntityId;
      /**
       * A definite player: friendly or enemy (an owner other than any).
       */
      owner?: "friendly" | "enemy" | "any";
    };
    at?: Snapshot;
    /**
     * count bounds how much of the pool you gained this turn ("you gained fewer than 3YP this turn"), not how much it holds.
     */
    gained?: "turn";
    /**
     * count bounds what your opponent holds of a pool both players hold ("if your opponent has one or more Flux tokens"). Absent, the pool is yours.
     */
    holder?: "opponent";
  };
}
/**
 * [board] Mission: operation markers on the battlefield.
 */
export interface OperationMarkersCondition {
  type: "operation-markers";
  parameters?: {
    /**
     * A definite player: friendly or enemy (an owner other than any).
     */
    side?: "friendly" | "enemy" | "any";
    count?: CountBounds;
    friendly_unit_in_same_terrain_area?: true;
    no_enemy_in_terrain_area?: true;
    within?: {
      of: PlaceRef;
      range: RangeRef;
    };
  };
}
/**
 * [board] Mission: you are engaged on at least the required `count.min` fronts.
 */
export interface EngagementFrontsCondition {
  type: "engagement-fronts";
  parameters: {
    count: CountBounds;
  };
}
/**
 * [board] Mission: enemy units destroyed on, or by a unit on, an objective.
 */
export interface DestroyedWhileOnObjectiveCondition {
  type: "destroyed-while-on-objective";
  parameters?: {
    count?: CountBounds;
    objective_role?: "central" | "expansion";
    destroyer_on_objective?: true;
    victim_on_objective?: true;
    victim_started_turn_on_objective?: true;
  };
}
/**
 * [board] Mission: enemy units destroyed in (or that started the turn in) designated terrain.
 */
export interface DestroyedInTaggedTerrainCondition {
  type: "destroyed-in-tagged-terrain";
  parameters?: {
    count?: CountBounds;
    tag?: string;
    at_start_of_turn?: true;
  };
}
/**
 * [clock] The battle is being played at this battle size.
 */
export interface BattleSizeCondition {
  type: "battle-size";
  parameters: {
    size: "incursion" | "strike-force" | "onslaught";
  };
}
/**
 * [clock] The battle is being played in one of these game modes ("When playing a Combat Patrol battle").
 */
export interface GameModeCondition {
  type: "game-mode";
  parameters: {
    /**
     * @minItems 1
     */
    modes: [GameModeId, ...GameModeId[]];
  };
}
/**
 * [army] Your Army Faction is this faction.
 */
export interface ArmyFactionCondition {
  type: "army-faction";
  parameters: {
    faction: EntityId;
  };
}
/**
 * [army] Your army includes at least `min` (default 1) units matching `filter`; with every: true, every unit (or model, with filter level: model) in your army matches it.
 */
export interface ArmyIncludesCondition {
  type: "army-includes";
  parameters: {
    filter: UnitFilter;
    min?: number;
    every?: true;
  };
}
/**
 * [history] The subject (default the unit being checked) was moved over by `by` during that move (window event) or in the window.
 */
export interface MovedOverCondition {
  type: "moved-over";
  parameters: {
    subject?: UnitRef;
    by: UnitRef;
    window?: HistoryWindow;
  };
}
/**
 * [designation] The subject (default this unit) is Guided: it has For the Greater Good, is not an Observer, and is targeting one or more Spotted units.
 */
export interface GuidedCondition {
  type: "guided";
  parameters: {
    subject?: UnitRef;
  };
}
/**
 * [clock] It is the deployment step, before the battle starts ("during deployment").
 */
export interface DeploymentWindowCondition {
  type: "deployment-window";
  parameters: {
    during: "deployment";
  };
}
/**
 * [army] The named army state currently holds for the referenced side.
 */
export interface ArmyStateCondition {
  type: "army-state";
  parameters: {
    /**
     * A definite player: friendly or enemy (an owner other than any).
     */
    owner: "friendly" | "enemy" | "any";
    state: "honoured";
  };
}
/**
 * [army] The referenced containing ability's current oath is fulfilled.
 */
export interface OathStateCondition {
  type: "oath-state";
  parameters: {
    ability: EntityId;
    state: "fulfilled";
  };
}
/**
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "objective-selector".
 */
export interface ObjectiveSelector {
  filter: ObjectiveFilter;
  count?: CountBounds;
  limit?: SelectionLimit;
  bind_as?: string;
  eligibility?: AbilityDSLCondition1;
}
/**
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "weapon-keyword-ref".
 */
export interface WeaponKeywordRef {
  keyword_id: EntityId;
  parameters?: {
    value?: Quantity;
    target_keyword?: Keyword;
    threshold?: number;
    required_target_keywords_any?: KeywordList4;
    excluded_target_keywords?: KeywordList;
  };
}
/**
 * A catalog-backed weapon keyword selector. Parameters may omit a rating when matching any rating.
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "weapon-keyword-selector".
 */
export interface WeaponKeywordRef1 {
  keyword_id: EntityId;
  parameters?: {
    value?: Quantity;
    target_keyword?: Keyword;
    threshold?: number;
    required_target_keywords_any?: KeywordList4;
    excluded_target_keywords?: KeywordList;
  };
}
/**
 * Set up within `range` of `of` (wholly within, if set).
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "placement-near".
 */
export interface PlacementNear {
  of: PlaceRef;
  range: RangeRef;
  wholly?: true;
}
/**
 * Set up more than `range` away from `of` (enemy models: {owner: enemy}).
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "placement-away".
 */
export interface PlacementAway {
  of: PlaceRef;
  range: RangeRef;
}
/**
 * Set up inside a region (wholly inside, if set).
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "placement-region".
 */
export interface PlacementRegion {
  region: RegionRef;
  wholly?: true;
}
/**
 * Where a move must end: as close as possible to the closest unit matching `of`, or to the closest objective matching `of.objective` (`{objective: {}}` is any objective marker; `{objective: {selection_var}}` is the objective a select-objective bound). per: model applies the end to each model of the unit. instead_of: closest-enemy-unit names the enemy unit the move need not end closer to. optional (only with instead_of): the unit can choose this end instead, so either end is legal ("can end that move as close as possible to the closest objective marker instead of the closest enemy unit"). waives: closest-enemy-model lets the unit end without being closer to the closest enemy model when it does end as close as possible to `of` (either end is legal); it is a unit-only form.
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "ends-nearest".
 */
export interface EndsNearest {
  of:
    | UnitRef
    | {
        objective: ObjectiveFilter;
      };
  per?: "unit" | "model";
  instead_of?: "closest-enemy-unit";
  optional?: true;
  waives?: "closest-enemy-model";
}
/**
 * A roll threshold read from the battle round when the roll is made ("if the result is greater than the current battle round number").
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "battle-round-threshold".
 */
export interface BattleRoundThreshold {
  /**
   * The current battle round number plus this: 1 is a result greater than the current battle round number.
   */
  battle_round_plus: 1;
}
/**
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "game-version-ref".
 */
export interface GameVersionReference {
  edition: Edition;
  dataslate: DataslateVersion;
  [k: string]: unknown;
}
/**
 * The combined points cap for units included via an allied rule at one battle size.
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "allied-points-limit".
 */
export interface AlliedPointsLimit {
  /**
   * Battle size this cap applies at. Includes 'onslaught' (3000 pts), which ally rules reference even though the core roster battle-size enum lists only incursion/strike-force.
   */
  battle_size: "incursion" | "strike-force" | "onslaught";
  /**
   * Maximum combined points of units included via the rule at this battle size.
   */
  max_points: number;
}
/**
 * Per-keyword cap on how many units carrying `keyword` may be included via an allied rule at one battle size.
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "allied-keyword-limit".
 */
export interface AlliedKeywordLimit {
  /**
   * Keyword the cap counts (matched case-insensitively against a unit's keywords union faction_keywords, e.g. 'Titanic', 'Armiger', 'Character').
   */
  keyword: string;
  /**
   * Battle size this cap applies at.
   */
  battle_size: "incursion" | "strike-force" | "onslaught";
  /**
   * Maximum number of units carrying `keyword` includable via the rule at this battle size.
   */
  max_count: number;
  /**
   * Units that do not count towards this cap: for each included unit carrying every `donor_keywords`, one included unit carrying every `receiver_keywords` is not counted (e.g. one INQUISITORIAL AGENTS unit per INQUISITOR unit does not count towards RETINUE).
   */
  exemptions?: AlliedKeywordLimitExemption[];
}
/**
 * A donor/receiver pair exempting receiver units from an allied keyword cap, one receiver per donor unit.
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "allied-keyword-limit-exemption".
 */
export interface AlliedKeywordLimitExemption {
  donor_keywords: KeywordList5;
  receiver_keywords: KeywordList6;
}
/**
 * A community-authored model of an allied-detachment / 'soup' rule: the named exception by which units lacking the army's chosen Faction keyword may still be included (e.g. Daemonic Pact, Brood Brothers, Iconoclast Fiefdom's Damned access). One rule = one allied source pool; a faction that allies in several pools (the Chaos cult pattern: a Chaos Knights pool plus a matching-god Daemons pool) carries one rule per pool. The rule is gated by three optional, AND-combined conditions: the army's faction (`host_faction_ids`), an army-wide keyword condition (`army_keywords_any`) and a selected detachment (`detachment_ids`).
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "allied-rule".
 */
export interface AlliedRule {
  id: EntityId;
  name: string;
  /**
   * Short panel/category heading a list builder groups this pool under (e.g. 'Daemons', 'Imperial Agents', 'Titanic Allies'). Defaults to `name` when omitted.
   */
  label?: string;
  army_keywords_any?: KeywordList7;
  /**
   * Host gate: the factions whose armies may take this pool (the MFM dump's host faction keywords, mapped to faction ids). When non-empty, only an army of a listed faction is offered the rule, even if another of its faction keywords appears in `army_keywords_any` (a Deathwatch army carries ADEPTUS ASTARTES but is not a host of the generic Agents of the Imperium pool). Empty/absent = no host gate.
   */
  host_faction_ids?: EntityId[];
  /**
   * Detachment gate: the rule applies only when at least one listed detachment is selected. Empty/absent = no detachment gate. Replaces the former single detachment_id (GW pools may gate on several detachments).
   */
  detachment_ids?: EntityId[];
  /**
   * Faction the ally pool is drawn from, when scoping by faction is needed to disambiguate units whose id is shared across factions. Optional hint; `source_keywords` is the primary filter.
   */
  source_faction_id?: EntityId | null;
  source_keywords?: KeywordList8;
  /**
   * Explicit datasheet allowlist: when non-empty, a unit qualifies only if its id is listed (AND-combined with source_keywords/required_keywords/excluded_keywords/roles). GW soup pools enumerate by datasheet; this is the primary unit selector for generated rules. Empty/absent = no datasheet-level restriction.
   */
  source_datasheet_ids?: EntityId[];
  required_keywords?: KeywordList9;
  excluded_keywords?: KeywordList10;
  /**
   * Optional battlefield-role filter (matched against a unit's `role`). Empty = no role restriction.
   */
  roles?: string[];
  /**
   * Absolute points cap on the combined cost of units included via this rule, per battle size. Empty = no points cap. A rule lists at most one entry per battle size.
   */
  points_limits?: AlliedPointsLimit[];
  /**
   * Per-keyword, per-battle-size cap on how many units carrying `keyword` may be included via this rule (e.g. Imperial Knights' Titanic 1 / Armiger 3; Agents of the Imperium's Character/Retinue/Requisitioned counts). Advisory construction cap.
   */
  keyword_limits?: AlliedKeywordLimit[];
  /**
   * True when the rule's `keyword_limits` are alternatives: the units included via the rule may carry only one of the limited keywords, whose cap then applies (e.g. Imperial Knights allies: one TITANIC model or up to three ARMIGER models, never both; Titan pools: one Titan of any class).
   */
  keyword_limits_exclusive?: boolean;
  /**
   * True when units included via this rule have their Faction keywords replaced with the army's (e.g. Renegades: legion units taken by a Heretic Astartes army become HERETIC ASTARTES).
   */
  replaces_faction_keywords?: boolean;
  /**
   * Optional cap on the number of units included via this rule, independent of points. null = no unit-count cap.
   */
  max_units?: number | null;
  /**
   * True when the pool's units are not part of the source faction's own roster: an army of `source_faction_id` may take them only through this rule (its detachment gate, caps and locks), never as ordinary picks. Models a sibling-faction pool printed in the host's own codex, e.g. World Eaters' Blood Legions daemons, available only under Khorne Daemonkin.
   */
  exclusive?: boolean;
  /**
   * True when units included via this rule cannot be the army's Warlord (e.g. Daemonic Pact, Star Children's Blessings).
   */
  cannot_be_warlord?: boolean;
  /**
   * True when units included via this rule cannot be given Enhancements (e.g. Daemonic Pact).
   */
  cannot_take_enhancements?: boolean;
  /**
   * Host-Warlord requirement: a model carrying this keyword must be the army's Warlord (e.g. Brood Brothers requires a 'Genestealer Cults' Warlord). null = no such requirement.
   */
  warlord_required_keyword?: Keyword | null;
  /**
   * Datasheet allowlist for which units included via this rule may be the army Warlord (the specific characters GW permits). Non-empty = only these may be Warlord among the pool's units; pair with cannot_be_warlord:false. Empty/absent = no per-datasheet warlord allowlist.
   */
  warlord_datasheet_ids?: EntityId[];
  /**
   * Abilities that included units lose under this rule (e.g. Astra Militarum units lose 'voice-of-command' under Brood Brothers). A display/effect hint, not a construction constraint.
   */
  removes_ability_ids?: EntityId[];
  battleline_ratio_keywords?: KeywordList11;
  game_version: GameVersionReference;
  notes?: string;
}
/**
 * A deployment map: per-side deployment zones, objective positions, and (11e) per-side territory polygons. Pattern geometry carries forward unchanged from 10th edition; downstream tooling (e.g. bevy-deploy-helper) consumes this as the canonical encoding.
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "deployment-pattern".
 */
export interface DeploymentPattern {
  id: EntityId;
  name: string;
  /**
   * Mission pack or source the pattern originates from (e.g. 'leviathan').
   */
  source?: string;
  description?: string;
  /**
   * Per-side deployment zones.
   *
   * @minItems 1
   */
  zones: [
    {
      player: Side;
      name?: string;
      shape: ZoneShape;
      position: Vec2;
      /**
       * Hex render color for the zone overlay.
       */
      color?: string;
    },
    ...{
      player: Side;
      name?: string;
      shape: ZoneShape;
      position: Vec2;
      /**
       * Hex render color for the zone overlay.
       */
      color?: string;
    }[]
  ];
  /**
   * 11e per-side territory polygons, mirroring the deployment-zone shape (e.g. the band between a deployment zone and the midline). Empty until authored.
   */
  territories?: {
    player: Side;
    shape: ZoneShape;
    position: Vec2;
  }[];
  /**
   * Objective-marker positions on the board.
   */
  objectives?: Vec2[];
  /**
   * Ids of recommended terrain-layout entities (resolved once terrain-layout data is authored).
   */
  recommended_terrain_layout_ids?: EntityId[];
  game_version: GameVersionReference;
}
/**
 * A construction keyword a detachment grants to units matching a keyword filter. Blanket by default (every matching unit gains it); when `max_selected` is set, the keyword is instead granted to up to that many matching units of the player's choice (e.g. Houndpack Lance: 'select three WAR DOG units; they gain CHARACTER').
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "granted-keyword".
 */
export interface GrantedKeyword {
  keyword: Keyword;
  to_keywords: KeywordList;
  /**
   * When present, the grant is not blanket: the player selects up to this many matching units to receive `keyword` (e.g. 3 WAR DOG units gain CHARACTER under Houndpack Lance). Absent = every matching unit gains it.
   */
  max_selected?: number;
}
/**
 * A minimum number of units carrying a keyword that the detachment requires.
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "unit-minimum".
 */
export interface UnitMinimum {
  keyword: Keyword;
  min: number;
}
/**
 * A detachment option within a faction, providing a detachment rule, enhancements, and stratagems.
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "detachment".
 */
export interface Detachment {
  id: EntityId;
  external_refs?: ExternalReferenceList;
  name: string;
  faction_id: EntityId;
  /**
   * Deprecated single-rule link, kept for back-compat (and referenced by allied-rule). A detachment may have more than one rule ability — prefer `detachment_rule_ids`.
   */
  detachment_rule_id?: EntityId | null;
  /**
   * ability_ids of every detachment-rule ability this detachment provides (a detachment rule may have multiple named parts). These match the enrichment `abilities.json` / raw-text-store ids, so the downstream lookup `store[ability_id]` resolves. Empty/absent until linked by author:reconcile.
   */
  detachment_rule_ids?: EntityId[];
  /**
   * 11e: the detachment-point cost (1–3) charged against the army's detachment-point budget. null when not yet assigned.
   */
  detachment_points?: number | null;
  /**
   * 11e: ids of the Force Disposition entities this detachment grants. Empty until assigned.
   */
  force_dispositions?: EntityId[];
  /**
   * 11e: detachment-type tags (e.g. 'dynasty', 'kabal'). A roster may include at most one detachment per shared tag — the 'you can only take one of X type of detachment' rule. Empty when the detachment carries no UNIQUE tag.
   */
  tags?: string[];
  enhancement_ids?: EntityId[];
  stratagem_ids?: EntityId[];
  restrictions?: {
    required_keywords?: KeywordList;
    excluded_keywords?: KeywordList;
    notes?: string;
  } | null;
  /**
   * Construction keywords this detachment grants to matching units while it is selected (e.g. Houndpack Lance grants 'Battleline' to 'War Dog' units). A unit carrying any keyword in a grant's `to_keywords` gains that grant's `keyword` for army-construction purposes (datasheet-count caps, battlefield role). Empty/absent when the detachment grants no construction keywords. Distinct from combat keywords, which live in the ability DSL.
   */
  granted_keywords?: GrantedKeyword[];
  /**
   * Minimum unit counts the detachment requires while selected (e.g. Houndpack Lance: 'your army must include three or more WAR DOG units'). Each entry requires at least `min` units carrying `keyword`. Empty/absent when the detachment imposes no minimum.
   */
  unit_minimums?: UnitMinimum[];
  /**
   * While this detachment is selected, the army's Warlord must be one of these datasheets (e.g. Devoted of Ynnead: Yvraine or The Yncarne). The requirement also makes them eligible to be Warlord when an allied rule would otherwise bar it. Empty/absent when the detachment imposes no Warlord requirement.
   */
  mandatory_warlord_datasheet_ids?: EntityId[];
  /**
   * Datasheets this detachment allows to be the army's Warlord while it is selected, even when the allied rule they were included under bars it (e.g. Ghosts of the Webway: a Troupe Master, Shadowseer or Death Jester). A permission, not a requirement. Empty/absent when the detachment grants none.
   */
  granted_warlord_datasheet_ids?: EntityId[];
  /**
   * Replacement caps for the army faction's `keyword_limits` while this detachment is selected (e.g. Ghosts of the Webway: up to three TROUPE MASTER units instead of one). An entry applies to the faction cap with the identical `keywords` set. Empty/absent when the detachment changes no cap.
   */
  keyword_limit_overrides?: {
    keywords: KeywordList;
    max: number;
  }[];
  /**
   * Datasheets an army cannot include while this detachment is selected (e.g. Shadow Legion bars named Greater Daemons such as Skarbrand). Empty/absent when the detachment bars none.
   */
  excluded_datasheet_ids?: EntityId[];
  game_version: GameVersionReference;
  game_modes?: GameModes1;
}
/**
 * A purchasable upgrade for a character unit, provided by a detachment.
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "enhancement".
 */
export interface Enhancement {
  id: EntityId;
  external_refs?: ExternalReferenceList;
  name: string;
  detachment_id: EntityId;
  cost: number;
  /**
   * True when the cost is carried over provisionally (e.g. seeded from a prior edition during migration) and not yet confirmed against the current dataslate.
   */
  points_provisional?: boolean;
  /**
   * 11e: when true, this enhancement applies to up to `max_targets` non-character units while counting as a single Enhancement choice.
   */
  upgrade_tag?: boolean;
  /**
   * Number of units this enhancement may be applied to. Only meaningful when `upgrade_tag` is true; defaults to 1.
   */
  max_targets?: number;
  /**
   * False when taking this enhancement does not count toward the battle size's Enhancement limit.
   */
  counts_toward_enhancement_limit?: boolean;
  /**
   * True when a unit that is not a CHARACTER may be given this enhancement. An `upgrade_tag` enhancement is always equipable by a non-CHARACTER unit.
   */
  equipable_by_non_character?: boolean;
  /**
   * True when an EPIC HERO may be given this enhancement. Without it, no EPIC HERO may take it.
   */
  equipable_by_epic_hero?: boolean;
  /**
   * True when the unit given this enhancement cannot be the army's Warlord.
   */
  bearer_cannot_be_warlord?: boolean;
  /**
   * Weapon ids the bearer's unit must carry in its chosen loadout to be given this enhancement. Every listed id is required.
   *
   * @minItems 1
   */
  required_wargear_ids?: [EntityId, ...EntityId[]];
  keyword_restrictions?: KeywordList;
  /**
   * Alternative bearer eligibility groups. Every keyword in one group is required (AND), while satisfying any group is sufficient (OR). When present, this supersedes the legacy flat `keyword_restrictions` field.
   *
   * @minItems 1
   */
  keyword_restriction_groups?: [[Keyword, ...Keyword[]], ...[Keyword, ...Keyword[]][]];
  /**
   * Datasheet-scoped bearer eligibility groups: a bearer whose unit is `unit_id` and carries every listed keyword is eligible. Each group is a further alternative (OR) to the keyword groups in `keyword_restrictions` / `keyword_restriction_groups`. A datasheet group admits only that datasheet, never another unit that carries the datasheet's name as a keyword. `exclusion_keywords` still applies.
   *
   * @minItems 1
   */
  datasheet_restriction_groups?: [
    {
      unit_id: EntityId;
      /**
       * @minItems 1
       */
      keywords?: [Keyword, ...Keyword[]];
    },
    ...{
      unit_id: EntityId;
      /**
       * @minItems 1
       */
      keywords?: [Keyword, ...Keyword[]];
    }[]
  ];
  exclusion_keywords?: KeywordList | null;
  /**
   * Core abilities (data/core/unit-keywords.json ids) the bearer's datasheet must have ("HERETIC ASTARTES model with the Deep Strike ability only"). Every listed ability is required, on top of the keyword and datasheet groups.
   *
   * @minItems 1
   */
  required_ability_ids?: [EntityId, ...EntityId[]];
  /**
   * Additional bodyguard units the bearer may attach to because it carries this enhancement.
   *
   * @minItems 1
   */
  attachment_bodyguard_ids?: [EntityId, ...EntityId[]];
  ability_id?: EntityId | null;
  is_unique?: boolean;
  game_version: GameVersionReference;
  game_modes?: GameModes2;
}
/**
 * A playable faction or sub-faction.
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "faction".
 */
export interface Faction {
  id: EntityId;
  external_refs?: ExternalReferenceList;
  name: string;
  parent_faction_id?: EntityId | null;
  game_version: GameVersionReference;
  keywords?: KeywordList;
  aliases?: string[];
  /**
   * References to the faction-wide abilities in display order
   *
   * @minItems 1
   */
  faction_rule_ids: [EntityId, ...EntityId[]];
  /**
   * Army-wide caps on units carrying a keyword set, for an army of this faction (e.g. Genestealer Cults: at most one PATRIARCH; Asuryani: at most one TROUPE MASTER). A unit counts toward an entry when it carries every keyword in `keywords` (its keywords, faction keywords or name; see `mode` for alternatives) and none of `exempt_faction_keywords`. A selected detachment's `keyword_limit_overrides` entry with the same `keywords` replaces `max`.
   */
  keyword_limits?: {
    keywords: KeywordList;
    max: number;
    /**
     * How the cap counts. `units` (default): the number of units carrying every keyword in `keywords` (one datasheet's identity, e.g. PATRIARCH, or EPIC HERO + YVRAINE). `alternatives`: each keyword is an alternative carried by a different datasheet, and the cap is the number of distinct alternatives present in the army (e.g. COMMANDER FARSIGHT / ETHEREAL with max 1: an army has Farsight or Ethereals, not both).
     */
    mode?: "units" | "alternatives";
    exempt_faction_keywords?: KeywordList12;
  }[];
  /**
   * Army-construction constraints evaluated against faction keywords. `faction-keyword-cohesion` limits how many distinct additional faction keywords an army built from this faction may include — the Space Marine Chapters rule, where a second Faction keyword names the unit's Chapter and only one Chapter may be fielded.
   */
  army_construction_rules?: {
    type: "faction-keyword-cohesion";
    base_faction_keyword: Keyword;
    /**
     * Which secondary Faction keyword the constraint counts (e.g. `chapter`).
     */
    additional_keyword_source: string;
    /**
     * Maximum number of distinct additional faction keywords an army may include.
     */
    max_distinct: number;
  }[];
  /**
   * URL to the faction's logo/emblem image.
   */
  logo_url?: string;
}
/**
 * A 11e strategic-intent tag granted by detachments. Players compare dispositions at game start to determine the shared mission; asymmetric primary objectives result.
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "force-disposition".
 */
export interface ForceDisposition {
  /**
   * One of the five confirmed launch Force Dispositions.
   */
  id: "take-and-hold" | "disruption" | "purge-the-foe" | "priority-assets" | "reconnaissance";
  name: string;
  /**
   * Community-authored description of the disposition's effect (original prose only — no reproduced rules text).
   */
  text?: string;
  game_version: GameVersionReference;
}
/**
 * A 40k game mode — one axis of army-construction scope, parallel to the game_version edition axis. Army-construction entities carry an optional `game_modes` array of these ids; an absent array means the entity belongs to matched-play only. `is_competitive` marks which modes count toward the dataset's headline competitive-coverage metric.
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "game-mode".
 */
export interface GameMode {
  /**
   * The game mode an army-construction entity is legal or authored for, parallel to the game_version edition axis. 'matched-play' is the competitive default: when an entity omits `game_modes`, treat it as matched-play only. 'combat-patrol', 'boarding-actions', and 'crusade' are non-competitive modes; of these only combat-patrol currently has an ingest source and coverage measurement (the others are schema-homed for hand-authoring).
   */
  id: "matched-play" | "combat-patrol" | "boarding-actions" | "crusade";
  name: string;
  /**
   * Community-authored summary of the mode (original prose only — no reproduced rules text).
   */
  description?: string;
  /**
   * Whether this mode counts toward the dataset's headline competitive-coverage metric. Only matched-play is competitive; non-competitive modes are tracked on their own coverage dimension.
   */
  is_competitive: boolean;
  game_version: GameVersionReference;
}
/**
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "game-version".
 */
export interface GameVersion {
  edition: Edition;
  dataslate: DataslateVersion;
  effective_date: string;
  label?: string;
  supersedes?: DataslateVersion | null;
}
/**
 * A model's 2D collision footprint as an explicit polygon, used in place of a circular/oval base for vehicles and other hull-based models. Points are authored in local inches (y-down); a consumer re-centers the polygon on its area centroid before placement, so the local origin does not affect where the model lands — only its shape matters (mirrors the terrain-template footprint convention). A hull shape is faction-agnostic and reusable: one outline (e.g. a Rhino chassis) is authored once and referenced by `hull_shape_id` from every model that shares that hull, across factions. This entity stores geometry only — never an image, image URL, or any source-asset metadata.
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "hull-shape".
 */
export interface HullShape {
  id: EntityId;
  name: string;
  /**
   * Polygon vertices in local inches (y-down), in order around the outline. A hull is always a polygon (never a rectangle/right-triangle), so the points are given directly rather than via the shared `footprint` oneOf.
   *
   * @minItems 3
   */
  points: [Vec2, Vec2, Vec2, ...Vec2[]];
  /**
   * Cached axis-aligned bounding-box width in inches (max x − min x). Derived from `points`; recorded so consumers can size/scale without recomputing.
   */
  bounds_width_in: number;
  /**
   * Cached axis-aligned bounding-box height in inches (max y − min y). Derived from `points`.
   */
  bounds_height_in: number;
  game_version: GameVersionReference;
}
/**
 * A keyword a unit takes from a set of alternatives when its army is mustered (a Mark of Chaos, a Daemonic Allegiance, a detachment's CHARACTER pick). Each option is a unit's conditional_keywords entry whose choice_group is this group's id; a unit takes at most one option of a group.
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "keyword-choice-group".
 */
export interface KeywordChoiceGroup {
  id: EntityId;
  name: string;
  /**
   * The detachment whose army makes the choice; null when any army that includes the unit makes it.
   */
  detachment_id: EntityId | null;
  /**
   * Whether every unit with options in this group must take one.
   */
  mandatory: boolean;
  /**
   * The fewest units in the army that must take an option of this group; null for no minimum.
   */
  min_units: number | null;
  /**
   * The most units in the army that can take an option of this group; null for no maximum.
   */
  max_units: number | null;
  game_version: GameVersionReference;
}
/**
 * Defines which character units can attach to which bodyguard units.
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "leader-attachment".
 */
export interface LeaderAttachment {
  leader_id: EntityId;
  eligible_bodyguard_ids: EntityId[];
  /**
   * Optional keyword-based eligibility: any unit whose keyword set (keywords ∪ faction_keywords, case-insensitive) contains ALL of these is also an eligible bodyguard, in addition to eligible_bodyguard_ids. Models rules like an Inquisitor leading any IMPERIUM BATTLELINE INFANTRY unit.
   *
   * @minItems 1
   */
  eligible_bodyguard_keywords?: [string, ...string[]];
  /**
   * Attachment eligibility and role that apply only when their conditions hold: every required roster unit and no excluded roster unit is present, the required detachment is selected and the excluded one is not, and the leader and bodyguard share the required keyword.
   *
   * @minItems 1
   */
  conditional_groups?: [
    {
      role: "leader" | "support";
      /**
       * @minItems 1
       */
      eligible_bodyguard_ids: [EntityId, ...EntityId[]];
      /**
       * @minItems 1
       */
      required_roster_unit_ids?: [EntityId, ...EntityId[]];
      /**
       * @minItems 1
       */
      excluded_roster_unit_ids?: [EntityId, ...EntityId[]];
      /**
       * Kebab-case identifier
       */
      required_detachment_id?: string;
      /**
       * Kebab-case identifier
       */
      excluded_detachment_id?: string;
      /**
       * The attachment holds only when both the leader and the bodyguard carry this keyword in the roster (e.g. the same Mark of Chaos).
       */
      required_shared_keyword?: string;
    },
    ...{
      role: "leader" | "support";
      /**
       * @minItems 1
       */
      eligible_bodyguard_ids: [EntityId, ...EntityId[]];
      /**
       * @minItems 1
       */
      required_roster_unit_ids?: [EntityId, ...EntityId[]];
      /**
       * @minItems 1
       */
      excluded_roster_unit_ids?: [EntityId, ...EntityId[]];
      /**
       * Kebab-case identifier
       */
      required_detachment_id?: string;
      /**
       * Kebab-case identifier
       */
      excluded_detachment_id?: string;
      /**
       * The attachment holds only when both the leader and the bodyguard carry this keyword in the roster (e.g. the same Mark of Chaos).
       */
      required_shared_keyword?: string;
    }[]
  ];
  game_version: GameVersionReference;
}
/**
 * One cell of the 11e Force Disposition matrix: given the player's own Force Disposition and their opponent's, the mission that player plays. Mirrors a single row on a physical Force Disposition card. The (disposition, opponent_disposition) pair is the conceptual key; compound uniqueness across entries is a data convention, not enforced by this schema.
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "mission-matchup".
 */
export interface MissionMatchup {
  id: EntityId;
  /**
   * The player's own Force Disposition.
   */
  disposition: "take-and-hold" | "disruption" | "purge-the-foe" | "priority-assets" | "reconnaissance";
  /**
   * The opponent's Force Disposition.
   */
  opponent_disposition: "take-and-hold" | "disruption" | "purge-the-foe" | "priority-assets" | "reconnaissance";
  /**
   * Kebab-case identifier
   */
  mission_id: string;
  game_version: GameVersionReference;
}
/**
 * An 11e primary mission (the objective a player scores). Its structured scoring rules live in the same-id primary record in data/core/mission-cards.json and the package's mission-card collection. Which mission a player plays is selected by the Force Disposition matchup matrix (see mission-matchup), keyed on the player's own disposition and their opponent's. Victory points are capped per game and per battle round.
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "mission".
 */
export interface Mission {
  id: EntityId;
  name: string;
  /**
   * Mission pack or source the mission originates from.
   */
  source?: string;
  /**
   * Community-authored mission/objective summary (original prose only — no reproduced rules text).
   */
  description?: string;
  /**
   * Maximum primary VP scorable across the whole game. 11e default is 45.
   */
  vp_per_game_cap?: number;
  /**
   * Maximum primary VP scorable in a single battle round. 11e default is 15.
   */
  vp_per_round_cap?: number;
  /**
   * Maximum secondary VP scorable across the whole game. 11e default is 45.
   */
  secondary_vp_per_game_cap?: number;
  /**
   * Maximum secondary VP scorable in a single battle round. 11e default is 15.
   */
  secondary_vp_per_round_cap?: number;
  /**
   * Ids of the deployment-pattern entities (maps) this mission can be played on. Empty until the per-mission maps are confirmed.
   */
  deployment_pattern_ids?: EntityId[];
  game_version: GameVersionReference;
}
/**
 * When a VP award is evaluated. A bare `phase` is the legacy shorthand for 'during this phase'; richer triggers add `timing` (the moment within a phase/turn/game), `player_turn`, and a `battle_round` window. A card's section headers map onto these: 'ANY BATTLE ROUND' omits `battle_round`; 'SECOND BATTLE ROUND ONWARDS' is { min: 2 }; 'END OF THE BATTLE' is timing: end-of-battle.
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "scoring-trigger".
 */
export interface ScoringTrigger {
  /**
   * The five official game phases. Unchanged between 10th and 11th edition — 11e reorders Pile In timing within the Fight phase but adds no top-level phase.
   */
  phase?: "command" | "movement" | "shooting" | "charge" | "fight";
  /**
   * The moment the award is checked. 'End of your turn' = end-of-turn; 'End of your Command phase' = end-of-phase with phase: command; 'End of the battle' = end-of-battle.
   */
  timing?: "start-of-turn" | "end-of-turn" | "start-of-phase" | "end-of-phase" | "end-of-battle";
  player_turn?: PlayerTurn;
  /**
   * Battle-round window in which the trigger is active. Absent means any battle round (1-5). 'Second battle round onwards' is { min: 2 }.
   */
  battle_round?: {
    min?: number;
    max?: number;
  };
  /**
   * The moment the award is checked in the fifth (final) battle round, replacing `timing` and `phase` for that round only. An award checked at the end of your Command phase, except at the end of your turn in the fifth battle round, is timing: end-of-phase, phase: command, final_round_timing: end-of-turn. Absent means `timing` holds in every round of the window. Requires `timing`.
   */
  final_round_timing?: "end-of-turn";
}
/**
 * A draw-time predicate over an army list (not runtime board state, so deliberately NOT the Ability DSL condition). Used to gate when_drawn operations such as redraws. Example: a card that is void unless the opponent fields a large unit (10e 'Cull the Horde' redrew when the opponent had no unit of 14+ models) is { subject: 'opponent', quantifier: 'none', unit_filter: { model_count_min: 14 } } with operation 'redraw'.
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "army-composition-predicate".
 */
export interface ArmyCompositionPredicate {
  /**
   * Whose army list the predicate inspects.
   */
  subject: "self" | "opponent";
  /**
   * Whether the army must contain ('any') or lack ('none') a unit matching unit_filter for the predicate to hold.
   */
  quantifier: "any" | "none";
  /**
   * Criteria a unit in the army must satisfy to match. All present criteria must hold (logical AND).
   */
  unit_filter: {
    model_count_min?: number;
    model_count_max?: number;
    wounds_min?: number;
    keywords?: KeywordList;
  };
}
/**
 * An 11e mission card. The deck-level rule (draw 2 per turn, keep unscored cards) is separate and not modelled here. This is the per-card shape: an optional on-draw deck operation, an optional player action, and zero or more VP-award blocks. Primary mission cards reuse this shape via card_type. Mechanic blocks reference the Ability DSL; prose is community-authored (no reproduced rules text).
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "secondary-card".
 */
export interface SecondaryCard {
  id: EntityId;
  name: string;
  /**
   * Whether this is a secondary card or a primary mission card (which reuses this shape).
   */
  card_type?: "secondary" | "primary";
  /**
   * Finer classification within the deck (e.g. a category or tactical/fixed split). Free-form — not enum-locked until 11e categories are confirmed.
   */
  subtype?: string;
  /**
   * Optional deck operation performed when this card is drawn (e.g. redraw, swap). Distinct from combat effects — deck operations have no combat target, so they are not modelled via the Ability DSL effect language. If `condition` is present, the operation fires only when the predicate holds.
   */
  when_drawn?: {
    /**
     * The deck manipulation this card triggers on draw.
     */
    operation: "reshuffle" | "replace" | "redraw" | "draw-extra" | "swap";
    /**
     * Other cards this operation references, by id.
     */
    card_ids?: EntityId[];
    condition?: ArmyCompositionPredicate1;
    /**
     * Battle-round window in which the draw operation is eligible (e.g. { max: 1 } means 'only when drawn in the first battle round'). Absent means the operation fires regardless of round.
     */
    battle_round?: {
      min?: number;
      max?: number;
    };
  };
  /**
   * Optional player actions the card enables. Most cards have a single action; a few (e.g. Observe Enemy, with separate Baited-removal and Spotted actions) have two distinct actions on the same card.
   *
   * @minItems 1
   */
  actions?: [
    {
      /**
       * Optional kebab-case identifier used to reference this action from `action-completed` conditions in `awards[].when`.
       */
      action_id?: string;
      /**
       * The five official game phases. Unchanged between 10th and 11th edition — 11e reorders Pile In timing within the Fight phase but adds no top-level phase.
       */
      starts?: "command" | "movement" | "shooting" | "charge" | "fight";
      /**
       * Non-phase moment the action happens, for card rules that are not started in a phase (Locate and Deny's start-of-battle marker placement, Punishment's start-of-turn condemnation, Consecrate's end-of-turn objective selection). Mutually informative with `starts` — a card action uses one or the other.
       */
      timing?: "start-of-battle" | "start-of-turn" | "end-of-turn";
      /**
       * Battle-round window in which the action can be started. Absent means any battle round. 'From the second battle round onwards' (Triangulate, Extract Intelligence) is { min: 2 }.
       */
      battle_round?: {
        min?: number;
        max?: number;
      };
      player_turn?: PlayerTurn;
      units?: AbilityDSLCondition2;
      /**
       * Maximum number of times the action may be performed (per turn unless `use_limit_scope` says otherwise).
       */
      use_limit?: number;
      /**
       * Whether `use_limit` is enforced per turn or once per game (e.g. Recover the Relics / Find and Deny 'Overwhelming Force' is once per game).
       */
      use_limit_scope?: "per-turn" | "per-game";
      completes?: AbilityDSLCondition3;
      effect?: AbilityEffect;
      restrictions?: AbilityDSLCondition9;
    },
    ...{
      /**
       * Optional kebab-case identifier used to reference this action from `action-completed` conditions in `awards[].when`.
       */
      action_id?: string;
      /**
       * The five official game phases. Unchanged between 10th and 11th edition — 11e reorders Pile In timing within the Fight phase but adds no top-level phase.
       */
      starts?: "command" | "movement" | "shooting" | "charge" | "fight";
      /**
       * Non-phase moment the action happens, for card rules that are not started in a phase (Locate and Deny's start-of-battle marker placement, Punishment's start-of-turn condemnation, Consecrate's end-of-turn objective selection). Mutually informative with `starts` — a card action uses one or the other.
       */
      timing?: "start-of-battle" | "start-of-turn" | "end-of-turn";
      /**
       * Battle-round window in which the action can be started. Absent means any battle round. 'From the second battle round onwards' (Triangulate, Extract Intelligence) is { min: 2 }.
       */
      battle_round?: {
        min?: number;
        max?: number;
      };
      player_turn?: PlayerTurn;
      units?: AbilityDSLCondition2;
      /**
       * Maximum number of times the action may be performed (per turn unless `use_limit_scope` says otherwise).
       */
      use_limit?: number;
      /**
       * Whether `use_limit` is enforced per turn or once per game (e.g. Recover the Relics / Find and Deny 'Overwhelming Force' is once per game).
       */
      use_limit_scope?: "per-turn" | "per-game";
      completes?: AbilityDSLCondition3;
      effect?: AbilityEffect;
      restrictions?: AbilityDSLCondition9;
    }[]
  ];
  /**
   * VP-award blocks: each scores when `trigger` fires and the optional `when` condition holds. An award scores either a flat `vp` or a count-scaled `vp_per` (VP per instance of the thing named by `per`). Awards accrue independently and sum; a card's '+ ... CUMULATIVE' rows are modelled as separate awards flagged `cumulative` for faithful round-trip. Awards sharing the same `exclusive_group` value within a card resolve as the highest-scoring single award fires (the card's literal 'OR' rows between tier breakpoints, e.g. Record-Breaking Mission's 3-Fronts vs 4-Fronts).
   *
   * @minItems 1
   */
  awards?: [
    (
      | {
          [k: string]: unknown;
        }
      | {
          [k: string]: unknown;
        }
    ),
    ...(
      | {
          [k: string]: unknown;
        }
      | {
          [k: string]: unknown;
        }
    )[]
  ];
  /**
   * Community-authored card description (original prose only — no reproduced rules text).
   */
  text?: string;
  game_version: GameVersionReference;
}
/**
 * Draw-time army-composition predicate gating the operation (e.g. redraw when the opponent lacks a qualifying unit).
 */
export interface ArmyCompositionPredicate1 {
  /**
   * Whose army list the predicate inspects.
   */
  subject: "self" | "opponent";
  /**
   * Whether the army must contain ('any') or lack ('none') a unit matching unit_filter for the predicate to hold.
   */
  quantifier: "any" | "none";
  /**
   * Criteria a unit in the army must satisfy to match. All present criteria must hold (logical AND).
   */
  unit_filter: {
    model_count_min?: number;
    model_count_max?: number;
    wounds_min?: number;
    keywords?: KeywordList;
  };
}
/**
 * [characteristic] Change a characteristic of the target's models or their weapons. incoming: the change applies to attacks made against the target.
 */
export interface StatModifierEffect {
  type: "stat-modifier";
  target: UnitRef;
  modifier: {
    /**
     * The modifier does not stack with any other negative modifier to the same roll or characteristic (negative-modifiers), or with the named ability's own modifier.
     */
    not_cumulative?:
      | "negative-modifiers"
      | {
          ability: EntityId;
        };
    stat: Stat;
    operation: "add" | "subtract" | "set" | "improve" | "worsen" | "multiply" | "halve";
    value?: Quantity;
    incoming?: true;
    minimum?: number;
    maximum?: number;
    weapons?: WeaponScope;
  };
  scaling?: Scaling;
}
/**
 * Scales a numeric modifier field (`field`, default `value`): it applies once per `per` of `of` (rounding `round`, default down), optionally capped at `max_value`. E.g. '+2 to the Attacks characteristic for every 5 enemy models within 6"' -> modifier.value 2 with scaling { per: 5, of: 'enemy-models-in-range', within: { inches: 6 } }.
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "scaling".
 */
export interface Scaling {
  per: number;
  of: ScalingSource;
  round?: "down" | "up";
  max_value?: number;
  /**
   * The modifier field the scaling multiplies (default value): count for re-roll/return-models, modifier for a test's penalty.
   */
  field?: "value" | "count" | "amount" | "distance" | "modifier" | "max_models";
  /**
   * Only models with this keyword are counted.
   */
  keyword?: string;
  /**
   * Kebab-case identifier
   */
  wargear?: string;
  /**
   * When the count is taken. live (absent): at each use of the effect. on-apply: once, when the rule applies, and fixed for the rule's duration (a count in a rule that starts at a moment and lasts).
   */
  evaluated?: "live" | "on-apply";
  within?: RangeRef;
  /**
   * A designation (a tag an effect applies: spotted, observer, afflicted, riled-up). Kebab-case id; the describer prints the rules' term from its label table and integrity rejects ids outside the registry. Upper-case legacy spellings are accepted until the record repair normalises them. warlord is the list-building designation: the model chosen as Warlord when mustering. A unit carries it when it contains the Warlord model; a rule may test it but never apply it.
   */
  designated?: string;
}
/**
 * [characteristic] Ignore modifiers to characteristics or rolls (all of them, or only worsening ones).
 */
export interface IgnoreModifiersEffect {
  type: "ignore-modifiers";
  target: UnitRef;
  modifier: {
    what: "characteristics" | "rolls";
    /**
     * @minItems 1
     */
    stats?: [Stat, ...Stat[]];
    /**
     * @minItems 1
     */
    rolls?: [RollSelector, ...RollSelector[]];
    /**
     * Rolls left out of an "any roll" list (rolls ["all"]): their modifiers still apply ("excluding modifiers to saving throws").
     *
     * @minItems 1
     */
    except_rolls?: [RollKind, ...RollKind[]];
    only?: "worsening" | "improving";
    /**
     * The player picks which of these modifiers to ignore and can keep any of them ("can ignore any or all modifiers to …"). Absent: every named modifier is ignored.
     */
    choice?: "any-or-all";
    incoming?: true;
    weapons?: WeaponScope;
  };
  scaling?: Scaling;
}
/**
 * [roll] Add to or subtract from a roll, or halve it. cap bounds a stacking modifier; value_from takes the value from an earlier step's roll. halve takes no value, cap or value_from.
 */
export interface RollModifierEffect {
  type: "roll-modifier";
  target: UnitRef;
  modifier: {
    /**
     * The modifier does not stack with any other negative modifier to the same roll or characteristic (negative-modifiers), or with the named ability's own modifier.
     */
    not_cumulative?:
      | "negative-modifiers"
      | {
          ability: EntityId;
        };
    roll: RollSelector;
    operation: "add" | "subtract" | "halve";
    value?: Quantity;
    cap?: number;
    value_from?: "previous-roll";
    incoming?: true;
    weapons?: WeaponScope;
  };
  scaling?: Scaling;
}
/**
 * [roll] Re-roll a roll: only 1s, every failure, or any result; count caps how many. mandatory: the rule re-rolls (it does not only permit one).
 */
export interface ReRollEffect {
  type: "re-roll";
  target: UnitRef;
  modifier: {
    [k: string]: unknown;
  };
  scaling?: Scaling;
}
/**
 * [roll] Fix a roll's result (pass, fail or a value; unmodified: it counts as that unmodified result), make it succeed only on an unmodified N+, fail on an unmodified N or less, or make it critical on N+ or on any success, or cap it: at_most changes a result greater than N after modifiers to N.
 */
export interface RollResultEffect {
  type: "roll-result";
  target: UnitRef;
  modifier: {
    [k: string]: unknown;
  };
  scaling?: Scaling;
}
/**
 * [roll] The attack sequence ends for that attack.
 */
export interface EndAttackSequenceEffect {
  type: "end-attack-sequence";
  target: UnitRef;
  modifier?: {};
  scaling?: Scaling;
}
/**
 * [ability] Give the target a named ability: a core ability or an ability record, or (definition) an ability printed with the grant. value is its rating (Scouts 6", Firing Deck 2).
 */
export interface AbilityGrantEffect {
  type: "ability-grant";
  target: UnitRef;
  modifier: {
    [k: string]: unknown;
  };
  scaling?: Scaling;
}
/**
 * [ability] Give the target unit keywords, optionally replacing others.
 */
export interface KeywordGrantEffect {
  type: "keyword-grant";
  target: UnitRef;
  modifier: {
    keywords: KeywordList;
    replaces?: KeywordList;
  };
  scaling?: Scaling;
}
/**
 * [ability] Give the target's weapons weapon abilities. if_present: increment raises an ability the weapon already has by the granted rating.
 */
export interface WeaponAbilityGrantEffect {
  type: "weapon-ability-grant";
  target: UnitRef;
  modifier: {
    /**
     * @minItems 1
     */
    removes?: [WeaponKeywordSelector, ...WeaponKeywordSelector[]];
    if_present?: "increment";
    incoming?: true;
    weapons?: WeaponScope;
    /**
     * @minItems 1
     */
    keywords?: [WeaponKeywordRef, ...WeaponKeywordRef[]];
  };
  scaling?: Scaling;
}
/**
 * [ability] Equip the target with a weapon.
 */
export interface WeaponGrantEffect {
  type: "weapon-grant";
  target: UnitRef;
  modifier: {
    weapon_id: EntityId;
    count?: number;
  };
  scaling?: Scaling;
}
/**
 * [ability] Change one named ability: its uses, range, targets, recipients, selections, how many can apply at once, duration, start round, threshold or options, the amount it resolves with, the number of mortal wounds a bound use inflicts when it inflicts any (mortal-wounds), or how many times one unit can be affected by it (received).
 */
export interface AbilityModifierEffect {
  type: "ability-modifier";
  target: UnitRef;
  modifier: {
    ability:
      | EntityId
      | StanceOptionRef1
      | NamedAbilityRef1
      | {
          affecting: UnitFilter;
        }
      | {
          event: "used";
          event_var: string;
        }
      | {
          keyword: string;
        };
    aspect:
      | "uses"
      | "range"
      | "targets"
      | "recipients"
      | "selections"
      | "selection"
      | "concurrent"
      | "duration"
      | "start-round"
      | "end-round"
      | "threshold"
      | "options"
      | "amount"
      | "received"
      | "mortal-wounds";
    operation: "add" | "subtract" | "set" | "lift-limit";
    value?: number | string;
    cap?: number;
    recipients?: UnitFilter;
    selection?: UnitSelector;
    recipient_duration?: ScopeDuration;
    add_option?: {
      /**
       * Kebab-case identifier
       */
      id?: string;
      name: string;
      eligible?: KeywordPredicate1;
      effect: EffectNode;
    };
    /**
     * The changed allowance still applies at most count times per period (two uses, but only one per battle round).
     */
    cap_per?: {
      count: number;
      period: "phase" | "turn" | "battle-round";
    };
    /**
     * The extra use cannot be made in the same phase (turn) as the use that triggered it.
     */
    not_same?: "phase" | "turn";
    /**
     * This unit's use does not count toward the shared (once per phase per army) limit for other units.
     */
    consumes_shared_use?: false;
  };
  scaling?: Scaling;
}
/**
 * Stable reference to one option within its containing ability.
 */
export interface StanceOptionRef1 {
  ability_id: EntityId;
  option_id: EntityId;
}
/**
 * Stable reference to a named ability definition owned by its containing ability.
 */
export interface NamedAbilityRef1 {
  ability_id: EntityId;
  definition_id: EntityId;
}
/**
 * The only friendly units the added Order can be issued to ("This Order can only be issued to K units").
 */
export interface KeywordPredicate1 {
  all_of?: KeywordList;
  any_of?: KeywordList;
  none_of?: KeywordList;
  not_all_of?: KeywordList;
}
/**
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "stance-select-effect".
 */
export interface StanceSelectEffect {
  type: "stance-select";
  mode: "re-selectable" | "consumable";
  additive?: true;
  /**
   * @minItems 2
   */
  options: [
    {
      id: string;
      name: string;
      effect: EffectNode;
    },
    {
      id: string;
      name: string;
      effect: EffectNode;
    },
    ...{
      id: string;
      name: string;
      effect: EffectNode;
    }[]
  ];
  min_choices?: number;
  max_choices?: number;
  /**
   * The id of the option in force from the start of the battle, before any selection ("At the start of the battle, that unit enters Aegis Protocol").
   */
  initial?: string;
  /**
   * The pick may instead be rolled ("or randomly select two … by rolling two D6"): count dice, each result applying the option whose id faces lists at that number (faces[0] is a 1). A rolled option already active has no additional effect.
   */
  or_random?: {
    dice: "D3" | "D6";
    count: number;
    /**
     * @minItems 3
     * @maxItems 6
     */
    faces:
      | [string, string, string]
      | [string, string, string, string]
      | [string, string, string, string, string]
      | [string, string, string, string, string, string];
  };
}
/**
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "stance-selection-capacity-effect".
 */
export interface StanceSelectionCapacityEffect {
  type: "stance-selection-capacity";
  modifier: {
    option?: {
      ability_id: EntityId;
      option_id: EntityId;
    };
    /**
     * @minItems 1
     */
    options?: [
      {
        ability_id: EntityId;
        option_id: EntityId;
      },
      ...{
        ability_id: EntityId;
        option_id: EntityId;
      }[]
    ];
    additional_selections: number;
    allocation: "choose-one-option" | "fixed-option";
    ability_id: EntityId;
  };
}
/**
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "choice-effect".
 */
export interface ChoiceEffect {
  type: "choice";
  /**
   * @minItems 2
   */
  options: [EffectNode, EffectNode, ...EffectNode[]];
  /**
   * Kebab-case identifier
   */
  id?: string;
  choice_label?: string;
  choice_prompt?: string;
  /**
   * Minimum number of distinct options selected at this activation; defaults to one.
   */
  min_choices?: number;
  /**
   * Maximum number of distinct options selected at this activation; defaults to one.
   */
  max_choices?: number;
  /**
   * Who picks the option: the opponent ("your opponent must decide whether that unit will take cover or stand firm"). Absent, the player using the ability picks.
   */
  chosen_by?: "opponent";
  /**
   * Index into `options` of the Stratagem's secondary effect: picking that option costs the Stratagem's `secondary_effect_extra_cp` on top of its CP cost. Absent, every option costs the Stratagem's CP cost alone.
   */
  secondary_option?: number;
}
/**
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "sequence-effect".
 */
export interface SequenceEffect {
  type: "sequence";
  /**
   * @minItems 1
   */
  steps: [EffectNode, ...EffectNode[]];
}
/**
 * A reusable named ability's complete effect bundle. Other abilities grant it through an ability-grant effect whose modifier.ability names the containing ability.
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "rules-bundle-effect".
 */
export interface RulesBundleEffect {
  type: "rules-bundle";
  /**
   * @minItems 1
   */
  steps: [EffectNode, ...EffectNode[]];
}
/**
 * One part of a compound ability: an effect with its own moment (trigger), usage limit, cost or choice, shown as one bullet of the ability it belongs to. The ability's own trigger is its firing moment; a part's trigger is the moment of that part alone, in the same trigger shape. `name` is only for a part the rules name (a psychic power, a named rule in a bundle).
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "ability-part".
 */
export interface AbilityPart {
  type: "ability-part";
  /**
   * The part's own name, only when the rules give it one.
   */
  name?: string;
  kind?: "psychic";
  level?: number;
  effect: EffectNode;
  /**
   * Whether the controlling player may decline this part.
   */
  optional?: boolean;
  /**
   * A prerequisite cost: the part's effect applies only after this complete cost is paid. An optional part may be declined without paying it.
   */
  cost?:
    | SingleEffect
    | StanceSelectEffect
    | StanceSelectionCapacityEffect
    | ChoiceEffect
    | SequenceEffect
    | RulesBundleEffect
    | AbilityPart
    | DiceGatedEffect
    | DiceTableEffect
    | ConditionalEffect
    | DicePoolAllocationEffect
    | SelectUnitsEffect
    | ForEachUnitEffect
    | AuraEffect
    | DesignateTargetEffect
    | RiskRewardEffect
    | IssueOrdersEffect
    | ResourceActionMenuEffect
    | NamedRegionStateEffect
    | PersistentDesignationEffect
    | NoEffectEffect
    | RollEffect
    | SelectObjectiveEffect
    | OathModifierEffect
    | RitualMenuEffect
    | MoveTypeEffect;
  /**
   * Expiration of this sub-effect, independently of sibling rules in an enclosing bundle.
   */
  duration?:
    | "phase"
    | "turn"
    | "battle-round"
    | "battle"
    | "until-next-command-phase"
    | "until-next-movement-phase"
    | "until-next-battle-round"
    | "until-start-next-turn"
    | "one-use"
    | "permanent"
    | "attack-sequence"
    | "resolution"
    | "while-leading"
    | "after-resolving"
    | "until-next-shooting-phase"
    | "until-end-of-your-next-turn"
    | "until-end-of-opponent-next-turn"
    | "until-end-of-next-turn"
    | "until-this-unit-has-shot"
    | "control-lost"
    | "until-end-of-your-next-fight-phase"
    | "until-end-of-your-next-shooting-phase"
    | "until-end-of-your-next-movement-phase"
    | "until-end-of-opponent-next-movement-phase"
    | "until-start-of-opponent-next-command-phase";
  /**
   * The moment this part fires on, in the ability trigger's shape. When the part sits inside an activated effect, it applies only for the enclosing effect's duration.
   */
  trigger?: Trigger | [Trigger, ...Trigger[]];
  /**
   * How often this part may be used, when the limit is the part's and not the whole ability's.
   */
  usage?: AbilityUsageLimit | [AbilityUsageLimit, AbilityUsageLimit, ...AbilityUsageLimit[]];
}
/**
 * The result of a roll an enclosing `roll` step bound: its total, or (with successes_on) how many of its dice rolled that value or higher, or (with comparison lte) that value or lower ("for each 1").
 */
export interface RollReference1 {
  roll_var: string;
  successes_on?: number;
  /**
   * Count the dice that rolled successes_on or lower, not higher.
   */
  comparison?: "lte";
}
/**
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "dice-requirement".
 */
export interface DiceRequirement {
  type: "pair" | "triple" | "single" | "run";
  min_value: number;
}
/**
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "dice-table-effect".
 */
export interface DiceTableEffect {
  type: "dice-table";
  /**
   * One closed die whose faces are covered exactly once by outcomes.
   */
  dice: "D3" | "D6";
  /**
   * Roll this many dice and resolve each one on the table.
   */
  count?: number;
  /**
   * Each outcome applies at most once; a repeated result is re-rolled.
   */
  distinct?: true;
  /**
   * @minItems 2
   */
  outcomes: [
    {
      /**
       * @minItems 1
       */
      results: [number, ...number[]];
      effect: EffectNode;
    },
    {
      /**
       * @minItems 1
       */
      results: [number, ...number[]];
      effect: EffectNode;
    },
    ...{
      /**
       * @minItems 1
       */
      results: [number, ...number[]];
      effect: EffectNode;
    }[]
  ];
}
/**
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "conditional-effect".
 */
export interface ConditionalEffect {
  type: "conditional";
  condition: AbilityDSLCondition1;
  effect: EffectNode;
}
/**
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "dice-pool-allocation-effect".
 */
export interface DicePoolAllocationEffect {
  type: "dice-pool-allocation";
  pool: {
    count: number;
    die: DiceExpression;
  };
  max_activations: number;
  /**
   * @minItems 1
   */
  options: [
    {
      id: EntityId;
      name: string;
      requirement: DiceRequirementSpec;
      effect: EffectNode;
    },
    ...{
      id: EntityId;
      name: string;
      requirement: DiceRequirementSpec;
      effect: EffectNode;
    }[]
  ];
}
/**
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "select-units-effect".
 */
export interface SelectUnitsEffect {
  type: "select-units";
  selector: UnitSelector;
  effect: EffectNode;
}
/**
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "for-each-unit-effect".
 */
export interface ForEachUnitEffect {
  type: "for-each-unit";
  selector: UnitSelector;
  effect: EffectNode;
  /**
   * A count, amount or value: a number, a dice expression (D3, 2D6, D6+1), one value per battle size, the result of a bound roll, or a count of something on the battlefield, the rating the unit prints for this rule, or one of the target unit's characteristics, or the amount a resource spend of this ability bound ("the number of YP you spent").
   */
  max_affected?:
    | number
    | DiceExpression
    | BattleSizeValue
    | RollReference
    | CountOf
    | UnitRating
    | UnitCharacteristic
    | SpentReference;
}
/**
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "aura-effect".
 */
export interface AuraEffect {
  type: "aura";
  target: "enemy-within-aura" | "friendly-within-aura";
  modifier: {
    range?: RangeRef;
    /**
     * One reference for every distance. A per_battle_round table is indexed from battle round 1; each later round uses the next entry and the final entry continues for all subsequent rounds. Tier entries are non-tiered range refs, so nested tables are forbidden.
     */
    range_bonus?:
      | NonTieredRangeRef
      | {
          /**
           * @minItems 1
           */
          per_battle_round: [NonTieredRangeRef, ...NonTieredRangeRef[]];
        };
    of?: string;
    effect?: EffectNode;
    eligible?: UnitFilter;
    emitter_filter?: UnitFilter;
    recipient_filter?: UnitFilter;
    /**
     * One reference for every distance. A per_battle_round table is indexed from battle round 1; each later round uses the next entry and the final entry continues for all subsequent rounds. Tier entries are non-tiered range refs, so nested tables are forbidden.
     */
    range_cap?:
      | NonTieredRangeRef
      | {
          /**
           * @minItems 1
           */
          per_battle_round: [NonTieredRangeRef, ...NonTieredRangeRef[]];
        };
    /**
     * The unit must be wholly within the range (no part of it outside), not merely within it (any part inside).
     */
    wholly?: true;
  };
}
/**
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "designate-target-effect".
 */
export interface DesignateTargetEffect {
  type: "designate-target";
  designation: string;
  select:
    | {
        [k: string]: unknown;
      }
    | {
        kind?: "unit";
        [k: string]: unknown;
      };
  /**
   * What the designation does: one entry, or one entry per `to` when it does more than one thing to the designated unit ("that enemy unit cannot have the Benefit of Cover, and each time a friendly unit makes an attack that targets that unit, …"). Each entry of a list names a different `to`; a list never holds bound-unit-attacks-reference.
   */
  applies:
    | DesignationApplies
    | [
        DesignationApplies & {
          to?: "target" | "attackers-of-target" | "bearer-attacks-target";
          [k: string]: unknown;
        },
        DesignationApplies & {
          to?: "target" | "attackers-of-target" | "bearer-attacks-target";
          [k: string]: unknown;
        }
      ]
    | [
        DesignationApplies & {
          to?: "target" | "attackers-of-target" | "bearer-attacks-target";
          [k: string]: unknown;
        },
        DesignationApplies & {
          to?: "target" | "attackers-of-target" | "bearer-attacks-target";
          [k: string]: unknown;
        },
        DesignationApplies & {
          to?: "target" | "attackers-of-target" | "bearer-attacks-target";
          [k: string]: unknown;
        }
      ];
  duration?: ScopeDuration;
}
/**
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "designation-applies".
 */
export interface DesignationApplies {
  to: "target" | "attackers-of-target" | "bearer-attacks-target" | "bound-unit-attacks-reference";
  effect: EffectNode;
  attacker_filter?: UnitFilter;
  /**
   * The units whose attacks against the designated unit this entry covers: a Stratagem target ({stratagem_target: name}, "each time a model in your WRAITH CONSTRUCT unit makes an attack"), or any one of several ("each time one of your ARMIGER models makes an attack", with attacker_filter naming the keywords each attacking model has).
   */
  attacker?: UnitRef | [UnitRef, UnitRef, ...UnitRef[]];
  attacker_unit_filter?: UnitFilter;
  beneficiary?: EventOrSelectionReference;
  reference?: SelectionReference;
}
/**
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "selection-reference".
 */
export interface SelectionReference {
  selection_var: string;
}
/**
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "risk-reward-effect".
 */
export interface RiskRewardEffect {
  type: "risk-reward";
  reward: EffectNode;
  risk: {
    test: string;
    on_fail: EffectNode;
  };
}
/**
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "issue-orders-effect".
 */
export interface IssueOrdersEffect {
  type: "issue-orders";
  count?: number;
  /**
   * One reference for every distance. A per_battle_round table is indexed from battle round 1; each later round uses the next entry and the final entry continues for all subsequent rounds. Tier entries are non-tiered range refs, so nested tables are forbidden.
   */
  range?:
    | NonTieredRangeRef
    | {
        /**
         * @minItems 1
         */
        per_battle_round: [NonTieredRangeRef, ...NonTieredRangeRef[]];
      };
  eligible?: KeywordPredicate2;
  /**
   * Which unit a predicate or trigger talks about. A fixed role, a filter for 'any unit that…', or a unit bound by an earlier trigger or selection.
   */
  recipient?:
    | (
        | "this-unit"
        | "this-model"
        | "model-in-this-unit"
        | "attacker"
        | "defender"
        | "event-subject"
        | "event-object"
        | "stratagem-target"
        | "selected-unit"
        | "recipient"
        | "bearer-transport"
        | "ability-unit"
      )
    | UnitFilter
    | {
        event_var: string;
        /**
         * The bound event's object (the unit it was aimed at) instead of its actor.
         */
        role?: "object";
      }
    | {
        selection_var: string;
      }
    | {
        stratagem_target: EntityId;
      };
  /**
   * The Order does not count toward the Orders the officer can issue this turn.
   */
  counts_toward_limit?: false;
  issuer?: KeywordPredicate3;
  /**
   * Units in any of these states cannot be issued an Order.
   *
   * @minItems 1
   */
  ineligible_states?: ["battle-shocked", ..."battle-shocked"[]];
  /**
   * An Order stops affecting a unit that enters any of these states.
   *
   * @minItems 1
   */
  ends_on?: ["battle-shocked", ..."battle-shocked"[]];
  /**
   * A unit is affected by at most one Order at a time; an Order issued to it later replaces the current one.
   */
  one_at_a_time?: true;
  benefit?: KeywordPredicate4;
  /**
   * @minItems 1
   */
  options?: [
    {
      /**
       * Stable id other rules reference this Order by ("affected by the Take Aim! Order").
       */
      id?: string;
      name: string;
      effect: EffectNode;
      eligible?: KeywordPredicate5;
    },
    ...{
      /**
       * Stable id other rules reference this Order by ("affected by the Take Aim! Order").
       */
      id?: string;
      name: string;
      effect: EffectNode;
      eligible?: KeywordPredicate5;
    }[]
  ];
  /**
   * Kebab-case identifier
   */
  menu_from?: string;
  /**
   * Only these Orders of the `menu_from` menu, by option id, can be issued.
   *
   * @minItems 1
   */
  only_options?: [EntityId, ...EntityId[]];
  /**
   * The Orders are issued as if it were this phase ("as if it were your Command phase").
   */
  as_if_phase?: "command";
  /**
   * Issue again the Order the triggering use just issued, rather than a pick from a menu.
   */
  same_order?: true;
  /**
   * The unit the triggering use's Order already went to cannot receive it again ("to another unit").
   */
  exclude?: "event-object";
}
/**
 * Which friendly units may receive an Order, by keyword.
 */
export interface KeywordPredicate2 {
  all_of?: KeywordList;
  any_of?: KeywordList;
  none_of?: KeywordList;
  not_all_of?: KeywordList;
}
/**
 * Which models with this ability issue Orders, by keyword; each one's datasheet sets how many Orders it issues and which units may receive them.
 */
export interface KeywordPredicate3 {
  all_of?: KeywordList;
  any_of?: KeywordList;
  none_of?: KeywordList;
  not_all_of?: KeywordList;
}
/**
 * Only models with these keywords gain the benefit of an Order issued to their unit.
 */
export interface KeywordPredicate4 {
  all_of?: KeywordList;
  any_of?: KeywordList;
  none_of?: KeywordList;
  not_all_of?: KeywordList;
}
/**
 * Only units with these keywords can be issued this Order ("This Order can only be issued to ARMOURED SKIRMISHER units").
 */
export interface KeywordPredicate5 {
  all_of?: KeywordList;
  any_of?: KeywordList;
  none_of?: KeywordList;
  not_all_of?: KeywordList;
}
/**
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "resource-action-menu-effect".
 */
export interface ResourceActionMenuEffect {
  type: "resource-action-menu";
  menu_id: string;
  pool_id: string;
  shared_usage?: {
    unit_max_manoeuvres_per_phase?: number;
    default_manoeuvre_max_per_phase?: number;
  };
  capacity?: {
    amount: number;
    resource_label: string;
    ability_noun: string;
    refresh: "battle-round" | "turn" | "phase" | "battle";
  };
  /**
   * @minItems 1
   */
  actions: [
    {
      id: string;
      label: string;
      when: ResourceActionMenuTrigger | [ResourceActionMenuTrigger, ...ResourceActionMenuTrigger[]];
      cost: {
        pool_id: string;
        amount: number;
        resource_label?: string;
      };
      eligibility?: {
        filter?: UnitFilter;
        count?: CountBounds;
        /**
         * @minItems 1
         */
        requires?: [AbilityDSLCondition1, ...AbilityDSLCondition1[]];
      };
      usage?: {
        repeatable_if_different_unit?: boolean;
      };
      /**
       * How long an effect, a part or a designation lasts; resolution lasts only while resolving this activation; while-leading ends when the bearer stops leading; after-resolving ends after this activation resolves. The remaining values are phase, turn, battle-round, battle, explicit phase edges, attack-sequence, permanent, and domain-specific expiry windows.
       */
      duration?:
        | "phase"
        | "turn"
        | "battle-round"
        | "battle"
        | "until-next-command-phase"
        | "until-next-movement-phase"
        | "until-next-battle-round"
        | "until-start-next-turn"
        | "one-use"
        | "permanent"
        | "attack-sequence"
        | "resolution"
        | "while-leading"
        | "after-resolving"
        | "until-next-shooting-phase"
        | "until-end-of-your-next-turn"
        | "until-end-of-opponent-next-turn"
        | "until-end-of-next-turn"
        | "until-this-unit-has-shot"
        | "control-lost"
        | "until-end-of-your-next-fight-phase"
        | "until-end-of-your-next-shooting-phase"
        | "until-end-of-your-next-movement-phase"
        | "until-end-of-opponent-next-movement-phase"
        | "until-start-of-opponent-next-command-phase";
      effect: EffectNode;
    },
    ...{
      id: string;
      label: string;
      when: ResourceActionMenuTrigger | [ResourceActionMenuTrigger, ...ResourceActionMenuTrigger[]];
      cost: {
        pool_id: string;
        amount: number;
        resource_label?: string;
      };
      eligibility?: {
        filter?: UnitFilter;
        count?: CountBounds;
        /**
         * @minItems 1
         */
        requires?: [AbilityDSLCondition1, ...AbilityDSLCondition1[]];
      };
      usage?: {
        repeatable_if_different_unit?: boolean;
      };
      /**
       * How long an effect, a part or a designation lasts; resolution lasts only while resolving this activation; while-leading ends when the bearer stops leading; after-resolving ends after this activation resolves. The remaining values are phase, turn, battle-round, battle, explicit phase edges, attack-sequence, permanent, and domain-specific expiry windows.
       */
      duration?:
        | "phase"
        | "turn"
        | "battle-round"
        | "battle"
        | "until-next-command-phase"
        | "until-next-movement-phase"
        | "until-next-battle-round"
        | "until-start-next-turn"
        | "one-use"
        | "permanent"
        | "attack-sequence"
        | "resolution"
        | "while-leading"
        | "after-resolving"
        | "until-next-shooting-phase"
        | "until-end-of-your-next-turn"
        | "until-end-of-opponent-next-turn"
        | "until-end-of-next-turn"
        | "until-this-unit-has-shot"
        | "control-lost"
        | "until-end-of-your-next-fight-phase"
        | "until-end-of-your-next-shooting-phase"
        | "until-end-of-your-next-movement-phase"
        | "until-end-of-opponent-next-movement-phase"
        | "until-start-of-opponent-next-command-phase";
      effect: EffectNode;
    }[]
  ];
}
/**
 * A single reactive trigger: an event family (`event`), who acted (`subject`, default this-unit; clock events have none), what the action was aimed at (`object`), which one (`filter`: the move, roll, Stratagem or ability), a spatial gate (`proximity`), an extra gate (`condition`, where phase and turn go), `optional` for 'you can' reactions, a CP `cost`, and the `window` a granted reaction stays open.
 */
export interface ResourceActionMenuTrigger {
  event: GameEvent;
  subject?: UnitRef;
  object?: UnitRef;
  filter?: EventFilter;
  /**
   * The event happened within range of `of` (default this-unit).
   */
  proximity?: {
    of?: UnitRef;
    range: RangeRef;
  };
  condition?: AbilityDSLCondition1;
  optional?: boolean;
  cost?: {
    cp?: number;
  };
  window?: string;
  binds_event_variable?: string;
  /**
   * Binds the generated Miracle die identity from a resource-generation trigger; consumers refer only as {die_var: ID}.
   */
  binds_die_variable?: string;
  /**
   * Binds the total of the triggering roll (a Dark Pact's Leadership test) for a roll-total condition in the same reactive action. Internal only; never rendered.
   */
  binds_roll_variable?: string;
  /**
   * Binds the controller-selected Miracle die among those used in the triggering Act of Faith; consumers refer only as {die_var: ID}.
   */
  binds_selected_die_variable?: string;
  /**
   * The ability whose selection fired a `targets-selected {kind: ability}` trigger. Required there and allowed nowhere else.
   */
  source_ability?: {
    ability_id: EntityId;
    /**
     * A definite player: friendly or enemy (an owner other than any).
     */
    owner: "friendly" | "enemy" | "any";
    /**
     * All keywords required on the unit using the named source ability, not on the selected target.
     *
     * @minItems 1
     */
    keywords: [string, ...string[]];
  };
}
/**
 * A named battlefield region: who produces it, what it does to units inside it, and when.
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "named-region-state-effect".
 */
export interface NamedRegionStateEffect {
  type: "named-region-state";
  target?: UnitRef;
  modifier: NamedRegionState;
}
/**
 * A named region an army rule produces and, with a consumer, what it does for units inside it. Without a consumer it only declares the region, for other rules to name through rule_region; branch_precedence then has no branches to order.
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "named-region-state".
 */
export interface NamedRegionState {
  region_ref: NamedRegionRef;
  producer: NamedRegionProducer;
  consumer?: NamedRegionConsumer;
  branch_precedence?: "qualified-replaces-default";
}
/**
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "named-region-ref".
 */
export interface NamedRegionRef {
  region_id: string;
  owner_faction: string;
}
/**
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "named-region-producer".
 */
export interface NamedRegionProducer {
  region_ref: NamedRegionRef;
  mode: "complete" | "extension";
  parent_ref: NamedRegionRef | null;
  baseline: NamedRegionBaseline[];
  phase_extensions: NamedRegionPhaseExtension[];
  additive_extensions: {
    kind: "unit-proximity";
    filter: UnitFilter;
    range: RangeRef;
  }[];
}
/**
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "named-region-baseline".
 */
export interface NamedRegionBaseline {
  region: RegionRef;
  duration: ScopeDuration;
}
/**
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "named-region-phase-extension".
 */
export interface NamedRegionPhaseExtension {
  region: RegionRef;
  condition: AbilityDSLCondition1;
  trigger: AbilityTrigger;
  duration: ScopeDuration;
  evaluation: "snapshot-once";
}
/**
 * A single reactive trigger: an event family (`event`), who acted (`subject`, default this-unit; clock events have none), what the action was aimed at (`object`), which one (`filter`: the move, roll, Stratagem or ability), a spatial gate (`proximity`), an extra gate (`condition`, where phase and turn go), `optional` for 'you can' reactions, a CP `cost`, and the `window` a granted reaction stays open.
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "trigger".
 */
export interface Trigger {
  event: GameEvent;
  subject?: UnitRef;
  object?: UnitRef;
  filter?: EventFilter;
  /**
   * The event happened within range of `of` (default this-unit).
   */
  proximity?: {
    of?: UnitRef;
    range: RangeRef;
  };
  condition?: AbilityDSLCondition1;
  optional?: boolean;
  cost?: {
    cp?: number;
  };
  window?: string;
  binds_event_variable?: string;
  /**
   * Binds the generated Miracle die identity from a resource-generation trigger; consumers refer only as {die_var: ID}.
   */
  binds_die_variable?: string;
  /**
   * Binds the total of the triggering roll (a Dark Pact's Leadership test) for a roll-total condition in the same reactive action. Internal only; never rendered.
   */
  binds_roll_variable?: string;
  /**
   * Binds the controller-selected Miracle die among those used in the triggering Act of Faith; consumers refer only as {die_var: ID}.
   */
  binds_selected_die_variable?: string;
  /**
   * The ability whose selection fired a `targets-selected {kind: ability}` trigger. Required there and allowed nowhere else.
   */
  source_ability?: {
    ability_id: EntityId;
    /**
     * A definite player: friendly or enemy (an owner other than any).
     */
    owner: "friendly" | "enemy" | "any";
    /**
     * All keywords required on the unit using the named source ability, not on the selected target.
     *
     * @minItems 1
     */
    keywords: [string, ...string[]];
  };
}
/**
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "named-region-consumer".
 */
export interface NamedRegionConsumer {
  state_ref: NamedRegionRef;
  membership: NamedRegionMembership;
  qualified_condition: AbilityDSLCondition1;
  default_branch: NamedRegionBranch;
  qualified_branch: NamedRegionBranch;
  attack_condition?: AbilityDSLCondition4;
  beneficiary_filter: UnitFilter;
}
/**
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "named-region-membership".
 */
export interface NamedRegionMembership {
  unit_scope: "model" | "whole-unit";
  relation: string;
}
/**
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "named-region-branch".
 */
export interface NamedRegionBranch {
  effect: AbilityPart;
}
/**
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "persistent-designation-effect".
 */
export interface PersistentDesignationEffect {
  type: "persistent-designation";
  operation?: "establish" | "replace";
  designation: string;
  select: {
    kind: "unit" | "objective";
    selector: UnitSelector | ObjectiveSelector;
  };
  consumer?: {
    relation: "attacks-selected-unit" | "within-selected-marker";
    /**
     * Which unit a predicate or trigger talks about. A fixed role, a filter for 'any unit that…', or a unit bound by an earlier trigger or selection.
     */
    beneficiary:
      | (
          | "this-unit"
          | "this-model"
          | "model-in-this-unit"
          | "attacker"
          | "defender"
          | "event-subject"
          | "event-object"
          | "stratagem-target"
          | "selected-unit"
          | "recipient"
          | "bearer-transport"
          | "ability-unit"
        )
      | UnitFilter
      | {
          event_var: string;
          /**
           * The bound event's object (the unit it was aimed at) instead of its actor.
           */
          role?: "object";
        }
      | {
          selection_var: string;
        }
      | {
          stratagem_target: EntityId;
        };
    reference?: SelectionReference;
    effect: EffectNode;
  };
  duration: ScopeDuration;
  lifecycle?: {
    replace: {
      event: "on-unit-destroyed";
      reference: UnitRef;
      optional: boolean;
    };
    exclusivity: "one-active-per-bearer-unit";
  };
  selection_policy: "one-time" | "replace-on-destroyed";
  allow_while_embarked?: boolean;
}
/**
 * Resolve no effect; does not create attacks, damage, selections, or secondary events.
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "no-effect-effect".
 */
export interface NoEffectEffect {
  type: "no-effect";
}
/**
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "select-objective-effect".
 */
export interface SelectObjectiveEffect {
  type: "select-objective";
  selector: ObjectiveSelector;
  effect: EffectNode;
}
/**
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "oath-modifier-effect".
 */
export interface OathModifierEffect {
  type: "oath-modifier";
  target: UnitRef;
  modifier: OathModifier;
}
/**
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "oath-modifier".
 */
export interface OathModifier {
  ability: EntityId;
  aspect: "selection" | "quality-persistence" | "deed-reward";
  /**
   * @minItems 1
   */
  domains?: ["deed" | "quality", ...("deed" | "quality")[]];
  exclude_previously_selected?: true;
  duplicate_roll?: "choose-unselected";
  stop_when?: "all-domains-exhausted";
  from?: "fulfilled";
  duration?: ScopeDuration;
  applies_to?: "additional";
  operation?: "replace";
  selection_method?: "any" | "chosen" | "random";
  effect?: EffectNode;
}
/**
 * Rituals attempted with a Psychic test. Each attempt picks one Ritual (ritual_limit: each Ritual once per turn across the army) and takes the test: roll `dice` (and optionally `extra_die`), bound as `roll_var`; when any two of its dice show the same result (perils on double) the perils effect resolves. If the attempting model (this-model) is not destroyed and the total of all the test's dice equals or exceeds the Ritual's warp_charge, the model manifests that Ritual and its effect resolves. Inside a Ritual's effect, a roll-total condition on roll_var reads the test result.
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "ritual-menu-effect".
 */
export interface RitualMenuEffect {
  type: "ritual-menu";
  test: {
    dice: DiceExpression;
    kind?: RollKind;
    /**
     * One more die the player can add to the test ("Optionally, you can roll one additional D6"); its result counts toward the total.
     */
    extra_die?: {
      dice: DiceExpression;
      optional?: true;
    };
    roll_var: string;
    /**
     * What happens when the test's dice match ("if one or more doubles or triples were rolled": a triple holds a double).
     */
    perils?: {
      on: "double";
      effect: EffectNode;
    };
  };
  /**
   * How often each Ritual can be attempted ("select one Ritual no model from your army has attempted to manifest this turn").
   */
  ritual_limit: {
    frequency: "once-per-turn";
    per: "army";
  };
  /**
   * @minItems 1
   */
  rituals: [
    {
      id: EntityId;
      name: string;
      /**
       * The test result the Ritual needs: the total of the test's dice must equal or exceed it.
       */
      warp_charge: number;
      effect: EffectNode;
    },
    ...{
      id: EntityId;
      name: string;
      /**
       * The test result the Ritual needs: the total of the test's dice must equal or exceed it.
       */
      warp_charge: number;
      effect: EffectNode;
    }[]
  ];
}
/**
 * Define a move type other rules let a unit make (Special Move Types): a named mode of a core move (an Assault or Shock Disembark of the core Disembark move) or a move of its own (Pulse Jet). It states what the core move leaves open: the set-up distance or maximum distance, what the moving unit must satisfy beyond the rule allowing the move (eligible_if), and what applies before, while and after it moves. Its effects name the moving unit as this-unit and the Transport it disembarks from as bearer-transport.
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "move-type-effect".
 */
export interface MoveTypeEffect {
  type: "move-type";
  /**
   * The move type's printed name.
   */
  name: string;
  /**
   * The move this type is, or extends: disembark for a disembark mode.
   */
  move_type:
    | "normal"
    | "advance"
    | "remain-stationary"
    | "fall-back"
    | "charge"
    | "pile-in"
    | "consolidation"
    | "ingress"
    | "surge"
    | "scout"
    | "disembark"
    | "embark"
    | "pulse-jet";
  /**
   * A move type's named mode: a Fall Back's ordered retreat or desperate escape, a rapid, combat, assault, emergency or shock disembarkation.
   */
  mode?:
    | "ordered-retreat"
    | "desperate-escape"
    | "ongoing"
    | "engaging"
    | "objective"
    | "rapid"
    | "tactical"
    | "combat"
    | "emergency"
    | "assault"
    | "shock";
  /**
   * One reference for every distance. A per_battle_round table is indexed from battle round 1; each later round uses the next entry and the final entry continues for all subsequent rounds. Tier entries are non-tiered range refs, so nested tables are forbidden.
   */
  setup_distance?:
    | NonTieredRangeRef
    | {
        /**
         * @minItems 1
         */
        per_battle_round: [NonTieredRangeRef, ...NonTieredRangeRef[]];
      };
  /**
   * A count, amount or value: a number, a dice expression (D3, 2D6, D6+1), one value per battle size, the result of a bound roll, or a count of something on the battlefield, the rating the unit prints for this rule, or one of the target unit's characteristics, or the amount a resource spend of this ability bound ("the number of YP you spent").
   */
  distance?:
    | number
    | DiceExpression
    | BattleSizeValue
    | RollReference
    | CountOf
    | UnitRating
    | UnitCharacteristic
    | SpentReference;
  eligible_if?: AbilityDSLCondition5;
  /**
   * What resolves before the unit moves.
   */
  before?:
    | SingleEffect
    | StanceSelectEffect
    | StanceSelectionCapacityEffect
    | ChoiceEffect
    | SequenceEffect
    | RulesBundleEffect
    | AbilityPart
    | DiceGatedEffect
    | DiceTableEffect
    | ConditionalEffect
    | DicePoolAllocationEffect
    | SelectUnitsEffect
    | ForEachUnitEffect
    | AuraEffect
    | DesignateTargetEffect
    | RiskRewardEffect
    | IssueOrdersEffect
    | ResourceActionMenuEffect
    | NamedRegionStateEffect
    | PersistentDesignationEffect
    | NoEffectEffect
    | RollEffect
    | SelectObjectiveEffect
    | OathModifierEffect
    | RitualMenuEffect
    | MoveTypeEffect;
  /**
   * How the unit moves: move-modifier effects on this-unit.
   */
  while?:
    | SingleEffect
    | StanceSelectEffect
    | StanceSelectionCapacityEffect
    | ChoiceEffect
    | SequenceEffect
    | RulesBundleEffect
    | AbilityPart
    | DiceGatedEffect
    | DiceTableEffect
    | ConditionalEffect
    | DicePoolAllocationEffect
    | SelectUnitsEffect
    | ForEachUnitEffect
    | AuraEffect
    | DesignateTargetEffect
    | RiskRewardEffect
    | IssueOrdersEffect
    | ResourceActionMenuEffect
    | NamedRegionStateEffect
    | PersistentDesignationEffect
    | NoEffectEffect
    | RollEffect
    | SelectObjectiveEffect
    | OathModifierEffect
    | RitualMenuEffect
    | MoveTypeEffect;
  /**
   * What applies once the unit has moved; a part's duration says how long.
   */
  after?:
    | SingleEffect
    | StanceSelectEffect
    | StanceSelectionCapacityEffect
    | ChoiceEffect
    | SequenceEffect
    | RulesBundleEffect
    | AbilityPart
    | DiceGatedEffect
    | DiceTableEffect
    | ConditionalEffect
    | DicePoolAllocationEffect
    | SelectUnitsEffect
    | ForEachUnitEffect
    | AuraEffect
    | DesignateTargetEffect
    | RiskRewardEffect
    | IssueOrdersEffect
    | ResourceActionMenuEffect
    | NamedRegionStateEffect
    | PersistentDesignationEffect
    | NoEffectEffect
    | RollEffect
    | SelectObjectiveEffect
    | OathModifierEffect
    | RitualMenuEffect
    | MoveTypeEffect;
}
/**
 * One usage limit: once per turn/phase/battle round, N per battle, with an optional per-army/unit/model granularity. Once per battle is frequency n-per-battle, count 1 (scope.duration one-use is retired); count_from takes the count from the unit's loadout.
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "ability-usage-limit".
 */
export interface AbilityUsageLimit {
  frequency:
    | "once-per-turn"
    | "once-per-phase"
    | "once-per-battle-round"
    | "once-per-command-phase"
    | "once-per-opponent-turn"
    | "n-per-battle"
    | "first-this-battle"
    | "first-time-this-phase"
    | "first-time-this-turn";
  count?: number;
  per?: "army" | "unit" | "model";
  /**
   * How many uses an n-per-battle limit allows, read from the unit instead of a fixed count: equipped-wargear is one use for each copy of the wargear that carries this ability the unit is equipped with.
   */
  count_from?: "equipped-wargear";
}
/**
 * [ability] Make a named ability resolve now, or make options of it active: option (one), options (two or more together) or all_options (every one). select: which option is picked now (by a fresh roll, by the player, or by event: the option the triggering use of another ability selected, "the selected combat doctrine is active for this unit" after a Strategic Acumen use; excluding: army-active, never the option active for your army; count: how many, from: only among these; option_var: the pick is made once and bound under this name, so every unit a surrounding aura or loop applies it to shares it). exclusive: the activated options replace any already active; without it they join them. ignore_consumed: the option may be picked even if a once-per-battle selection already used it. immediate: the one option resolves once, now, instead of becoming active. override: the activation resolves with this amount instead of its own.
 */
export interface AbilityActivateEffect {
  type: "ability-activate";
  target: UnitRef;
  modifier: {
    ability: EntityId;
    procedure?: "oath";
    option?: string;
    /**
     * The named option resolves once, now, for the target ("Your unit immediately Regenerates"), instead of becoming active. Requires option.
     */
    immediate?: true;
    /**
     * @minItems 2
     */
    options?: [string, string, ...string[]];
    all_options?: true;
    exclusive?: true;
    select?: {
      by: "roll" | "player" | "event";
      count?: number;
      /**
       * The pick cannot be the option active for your army. It reads a selection made once and fixed for the battle (a faction rule's option picked at the start of the first battle round); an army option that can change mid-battle has no meaning here.
       */
      excluding?: "army-active";
      /**
       * @minItems 2
       */
      from?: [string, string, ...string[]];
      option_var?: string;
    };
    ignore_consumed?: true;
    override?: {
      amount: Quantity;
    };
  };
  scaling?: Scaling;
}
/**
 * [permission] Allow or forbid an activity. after: in a turn in which the unit made that move; despite: something that would normally block it (destroyed: a just-destroyed unit can still be targeted with a Stratagem); as_if: as if in that phase or using that shooting type; next: the unit must be the next one selected; reach: an extended distance.
 */
export interface PermissionEffect {
  type: "permission";
  target: UnitRef;
  modifier: {
    activity:
      | "shoot"
      | "declare-charge"
      | "fight"
      | "start-action"
      | "embark"
      | "disembark"
      | "fall-back"
      | "advance"
      | "use-stratagem"
      | "issue-order"
      | "attempt-ritual"
      | "use-enhancement"
      | "move"
      | "observe";
    allow: boolean;
    /**
     * @minItems 1
     */
    after?: [
      "advance" | "fall-back" | "disembark" | "normal" | "charge" | "remain-stationary" | "set-up",
      ...("advance" | "fall-back" | "disembark" | "normal" | "charge" | "remain-stationary" | "set-up")[]
    ];
    /**
     * @minItems 1
     */
    despite?: [
      (
        | "engaged"
        | "battle-shocked"
        | "shot-this-phase"
        | "fought-this-phase"
        | "disembarked-this-turn"
        | "stratagem-used-this-phase"
        | "performing-action"
        | "advanced"
        | "fell-back"
        | "destroyed"
        | "transport-advanced"
        | "embarked"
      ),
      ...(
        | "engaged"
        | "battle-shocked"
        | "shot-this-phase"
        | "fought-this-phase"
        | "disembarked-this-turn"
        | "stratagem-used-this-phase"
        | "performing-action"
        | "advanced"
        | "fell-back"
        | "destroyed"
        | "transport-advanced"
        | "embarked"
      )[]
    ];
    into?: UnitRef;
    as_if?: "shooting-phase" | "snap-shooting" | "fight-phase" | "movement-phase" | "charge-phase" | "command-phase";
    next?: true;
    /**
     * One reference for every distance. A per_battle_round table is indexed from battle round 1; each later round uses the next entry and the final entry continues for all subsequent rounds. Tier entries are non-tiered range refs, so nested tables are forbidden.
     */
    reach?:
      | NonTieredRangeRef
      | {
          /**
           * @minItems 1
           */
          per_battle_round: [NonTieredRangeRef, ...NonTieredRangeRef[]];
        };
    stratagem?: EntityId;
    /**
     * Doing so counts as having made this move this turn (a disembark counting as a Normal move).
     */
    counts_as_move?:
      | "normal"
      | "advance"
      | "remain-stationary"
      | "fall-back"
      | "charge"
      | "pile-in"
      | "consolidation"
      | "ingress"
      | "surge"
      | "scout"
      | "disembark"
      | "embark"
      | "pulse-jet";
    /**
     * The counts_as_move status holds only until the end of the phase the subject used the permission in ("counts as having made a Normal move that phase"); absent, it holds for the turn. Needs counts_as_move.
     */
    counts_as_until?: "end-of-phase";
    /**
     * If the subject uses this permission, it cannot do these activities for the rest of the turn ("if it does, it cannot declare a charge in the same turn"). Only with allow true.
     *
     * @minItems 1
     */
    then_cannot?: [
      (
        | "shoot"
        | "declare-charge"
        | "fight"
        | "start-action"
        | "embark"
        | "disembark"
        | "fall-back"
        | "advance"
        | "use-stratagem"
        | "issue-order"
        | "attempt-ritual"
        | "use-enhancement"
        | "move"
        | "observe"
      ),
      ...(
        | "shoot"
        | "declare-charge"
        | "fight"
        | "start-action"
        | "embark"
        | "disembark"
        | "fall-back"
        | "advance"
        | "use-stratagem"
        | "issue-order"
        | "attempt-ritual"
        | "use-enhancement"
        | "move"
        | "observe"
      )[]
    ];
    /**
     * This use of the Stratagem does not count toward its once-per-phase limit for other units.
     */
    consumes_shared_use?: false;
    /**
     * A shoot permission that allows only these weapons: any one of them.
     *
     * @minItems 1
     */
    weapons?: [WeaponScope, ...WeaponScope[]];
  };
  scaling?: Scaling;
}
/**
 * [permission] Who may, may not or must target whom, under which limit.
 */
export interface TargetingEffect {
  type: "targeting";
  target: UnitRef;
  modifier: {
    by?: UnitRef;
    /**
     * reselect: the target, having already selected targets of kind, can select new ones for that same action (not a new declaration).
     */
    may: "target" | "cannot-target" | "must-target" | "redirect" | "reselect";
    target?: UnitRef | "every-eligible";
    range?: RangeRef;
    kind?: "attack" | "shoot" | "fight" | "charge" | "stratagem" | "ability";
    stratagem?: EntityId;
    /**
     * Kebab-case identifier
     */
    ability?: string;
    only_if_none?: UnitFilter;
    /**
     * Which unit a predicate or trigger talks about. A fixed role, a filter for 'any unit that…', or a unit bound by an earlier trigger or selection.
     */
    to?:
      | (
          | "this-unit"
          | "this-model"
          | "model-in-this-unit"
          | "attacker"
          | "defender"
          | "event-subject"
          | "event-object"
          | "stratagem-target"
          | "selected-unit"
          | "recipient"
          | "bearer-transport"
          | "ability-unit"
        )
      | UnitFilter
      | {
          event_var: string;
          /**
           * The bound event's object (the unit it was aimed at) instead of its actor.
           */
          role?: "object";
        }
      | {
          selection_var: string;
        }
      | {
          stratagem_target: EntityId;
        };
    /**
     * redirect: only if `to` is an eligible target.
     */
    if_eligible?: true;
    /**
     * cannot-target with Stratagems: Core Stratagems can still target it.
     */
    except?: "core-stratagems";
    weapons?: WeaponScope;
    target_condition?: AbilityDSLCondition6;
    /**
     * Which unit a predicate or trigger talks about. A fixed role, a filter for 'any unit that…', or a unit bound by an earlier trigger or selection.
     */
    not_engaged_with?:
      | (
          | "this-unit"
          | "this-model"
          | "model-in-this-unit"
          | "attacker"
          | "defender"
          | "event-subject"
          | "event-object"
          | "stratagem-target"
          | "selected-unit"
          | "recipient"
          | "bearer-transport"
          | "ability-unit"
        )
      | UnitFilter
      | {
          event_var: string;
          /**
           * The bound event's object (the unit it was aimed at) instead of its actor.
           */
          role?: "object";
        }
      | {
          selection_var: string;
        }
      | {
          stratagem_target: EntityId;
        };
  };
  scaling?: Scaling;
}
/**
 * [permission] The target counts as being within a range of something, or inside a region.
 */
export interface CountsAsEffect {
  type: "counts-as";
  target: UnitRef;
  modifier: {
    [k: string]: unknown;
  };
  scaling?: Scaling;
}
/**
 * [permission] Switch a named rule on or off for the target.
 */
export interface RuleStateEffect {
  type: "rule-state";
  target: UnitRef;
  modifier: {
    direction: "granted" | "suppressed" | "exchanged";
    rule_kind: "core-rule" | "keyword" | "ability" | "faction-rule";
    rule:
      | string
      | NamedAbilityRef
      | StanceOptionRef
      | {
          ability_keyword: string;
        };
    exchange_with?: NamedAbilityRef;
    except_from?: "this-ability";
    /**
     * A granted faction rule the holder can use whatever your Army Faction is ("even though your Army Faction is not X"): the rule's own Army Faction requirement does not apply to it.
     */
    any_army_faction?: true;
    attacks?: EventBoundReference3;
    /**
     * Kebab-case identifier
     */
    sub_rule?: string;
    /**
     * What the section no longer does to the target: mortal-wounds, it inflicts no mortal wounds on it.
     */
    aspect?: "mortal-wounds";
  };
  scaling?: Scaling;
}
/**
 * Only the attacks of the event a trigger bound with binds_event_variable: the attacks a shooting selection goes on to make, or the attacks of a shooting just resolved. With attacking-ends-hidden suppressed, those attacks never count toward the Hidden rule's ranged-attack clause; the effect's duration does not limit this.
 */
export interface EventBoundReference3 {
  event_var: string;
}
/**
 * [protection] The target suffers mortal wounds: a count, or a count per success on a roll per model.
 */
export interface MortalWoundsEffect {
  type: "mortal-wounds";
  target: UnitRef;
  modifier: {
    count: Quantity;
    /**
     * No more than this many mortal wounds in total ("to a maximum of 6 mortal wounds").
     */
    max?: number;
    per?: "model" | "success";
    roll?: {
      [k: string]: unknown;
    };
    range?: RangeRef;
    psychic?: true;
  };
  scaling?: Scaling;
}
/**
 * [protection] Reduce the Damage of attacks allocated to the target.
 */
export interface DamageReductionEffect {
  type: "damage-reduction";
  target: UnitRef;
  modifier: {
    reduction: number | ("half" | "to-zero" | "to-one");
    weapons?: WeaponScope;
  };
  scaling?: Scaling;
}
/**
 * [protection] The target has a Feel No Pain save.
 */
export interface FeelNoPainEffect {
  type: "feel-no-pain";
  target: UnitRef;
  modifier: {
    threshold: number | UnitRating;
    /**
     * What the Feel No Pain covers: every wound (all), mortal wounds, Psychic Attacks, both (psychic-and-mortal), attacks with an unmodified Damage characteristic of 1 (damage-1-unmodified), or a list of two or more kinds (devastating-wounds: Critical Wounds caused by attacks with [DEVASTATING WOUNDS]).
     */
    against?:
      | ("all" | "mortal" | "psychic" | "psychic-and-mortal" | "damage-1-unmodified")
      | [
          "mortal" | "psychic" | "devastating-wounds",
          "mortal" | "psychic" | "devastating-wounds",
          ...("mortal" | "psychic" | "devastating-wounds")[]
        ];
  };
  scaling?: Scaling;
}
/**
 * [protection] The target has an invulnerable save of at least this.
 */
export interface InvulnerableSaveEffect {
  type: "invulnerable-save";
  target: UnitRef;
  modifier: {
    invuln_sv: number;
    weapons?: WeaponScope;
  };
  scaling?: Scaling;
}
/**
 * [models] Models in the target regain lost wounds.
 */
export interface HealEffect {
  type: "heal";
  target: UnitRef;
  modifier: {
    amount: Quantity | "full";
    /**
     * model: each model in the target regains the amount; one-model: one model in the target does; unit (or absent): the target unit does.
     */
    per?: "model" | "unit" | "one-model";
  };
  scaling?: Scaling;
}
/**
 * [models] Return destroyed models to the target unit; model eligibility belongs to the typed target filter. detach: the returned model is set up as its own unit (leaving the attached unit) with Starting Strength starting_strength.
 */
export interface ReturnModelsEffect {
  type: "return-models";
  target: UnitRef;
  modifier: {
    count: Quantity | "all";
    /**
     * Wounds the model has when it is set up: a number or dice expression, full (all of its wounds) or half-starting (half of its starting number of wounds).
     */
    wounds_remaining?: Quantity | "full" | "half-starting";
    placement?:
      | (
          | "closest-to-destruction"
          | "closest-to-original"
          | "coherency"
          | "unengaged"
          | "wholly-within"
          | "within"
          | "strategic-reserves"
          | "cult-ambush"
          | "anywhere"
          | "connected-sections"
          | "deployment-zone"
          | "on-terrain"
        )
      | [
          (
            | "closest-to-destruction"
            | "closest-to-original"
            | "coherency"
            | "unengaged"
            | "wholly-within"
            | "within"
            | "strategic-reserves"
            | "cult-ambush"
            | "anywhere"
            | "connected-sections"
            | "deployment-zone"
            | "on-terrain"
          ),
          ...(
            | "closest-to-destruction"
            | "closest-to-original"
            | "coherency"
            | "unengaged"
            | "wholly-within"
            | "within"
            | "strategic-reserves"
            | "cult-ambush"
            | "anywhere"
            | "connected-sections"
            | "deployment-zone"
            | "on-terrain"
          )[]
        ];
    range?: RangeRef;
    detach?: true;
    starting_strength?: number;
    /**
     * @minItems 1
     */
    near?: [PlacementNear, ...PlacementNear[]];
    /**
     * @minItems 1
     */
    away_from?: [PlacementAway, ...PlacementAway[]];
    in_region?: PlacementRegion;
  };
  scaling?: Scaling;
}
/**
 * [models] Destroy models in the target.
 */
export interface DestroyModelsEffect {
  type: "destroy-models";
  target: UnitRef;
  modifier: {
    count: Quantity | "all";
    remove_from_play?: true;
    ignore_death_triggers?: true;
    /**
     * The destroyed unit's controlling player picks which models ("one model in that unit is destroyed (chosen by its controlling player)"). Absent, the player using the ability picks.
     */
    chosen_by?: "controlling-player";
  };
  scaling?: Scaling;
}
/**
 * [models] A destroyed model can fight or shoot before it is removed.
 */
export interface ActOnDeathEffect {
  type: "act-on-death";
  target: UnitRef;
  modifier: {
    /**
     * What the destroyed model can do: fight, shoot, or either (shoot-or-fight).
     */
    act: "fight" | "shoot" | "shoot-or-fight";
    resolution?: string;
    removal?: string;
    gate?: DeathGate;
    eligibility?: AbilityDSLCondition1;
  };
  scaling?: Scaling;
}
/**
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "death-gate".
 */
export interface DeathGate {
  dice: DiceExpression;
  comparison: Comparison;
  threshold: Quantity | BattleRoundThreshold;
  modifiers: {
    condition: AbilityDSLCondition1;
    value: Quantity;
  }[];
}
/**
 * [models] Split the target unit: into units of these sizes, one unit per model, one unit per listed model keyword, or equal_units units as equal in size as possible. starting_strength: each resulting unit's Starting Strength.
 */
export interface SplitUnitEffect {
  type: "split-unit";
  target: UnitRef;
  modifier: {
    [k: string]: unknown;
  };
  scaling?: Scaling;
}
/**
 * [models] Add a unit to your army: a copy of a destroyed unit, or a named datasheet, with model_count models and Starting Strength starting_strength; join: the new models join that unit instead of forming a new one.
 */
export interface AddUnitEffect {
  type: "add-unit";
  target: UnitRef;
  modifier: {
    [k: string]: unknown;
  };
  scaling?: Scaling;
}
/**
 * [models] The target unit counts as destroyed only once another model or unit is also destroyed.
 */
export interface DestructionRuleEffect {
  type: "destruction-rule";
  target: UnitRef;
  modifier: {
    also: UnitRef;
  };
  scaling?: Scaling;
}
/**
 * [move] The target makes a move now. A surge move carries its core limit (21.02).
 */
export interface MoveEffect {
  type: "move";
  target: UnitRef;
  modifier: {
    move_type:
      | "normal"
      | "advance"
      | "remain-stationary"
      | "fall-back"
      | "charge"
      | "pile-in"
      | "consolidation"
      | "ingress"
      | "surge"
      | "scout"
      | "disembark"
      | "embark"
      | "pulse-jet";
    distance?: Quantity;
    /**
     * The move is made as if it were your Movement phase, outside it.
     */
    as_if?: "movement-phase";
    /**
     * @minItems 1
     */
    passthrough?: [
      (
        | (
            | "all-terrain"
            | "models"
            | "non-titanic-models"
            | "terrain-le-4"
            | "tall-terrain"
            | "friendly-vehicles"
            | "friendly-monsters"
            | "terrain"
            | "models-excluding-monster-vehicle"
            | "models-excluding-titanic"
            | "enemy-models-excluding-monster-vehicle"
            | "enemy-models"
          )
        | {
            kind: "models" | "terrain";
            owner?: Owner;
            all_of?: KeywordList;
            excluding?: KeywordList;
            height?: "up-to-4" | "over-4";
          }
      ),
      ...(
        | (
            | "all-terrain"
            | "models"
            | "non-titanic-models"
            | "terrain-le-4"
            | "tall-terrain"
            | "friendly-vehicles"
            | "friendly-monsters"
            | "terrain"
            | "models-excluding-monster-vehicle"
            | "models-excluding-titanic"
            | "enemy-models-excluding-monster-vehicle"
            | "enemy-models"
          )
        | {
            kind: "models" | "terrain";
            owner?: Owner;
            all_of?: KeywordList;
            excluding?: KeywordList;
            height?: "up-to-4" | "over-4";
          }
      )[]
    ];
    mode?: MoveMode;
    /**
     * One reference for every distance. A per_battle_round table is indexed from battle round 1; each later round uses the next entry and the final entry continues for all subsequent rounds. Tier entries are non-tiered range refs, so nested tables are forbidden.
     */
    reach?:
      | NonTieredRangeRef
      | {
          /**
           * @minItems 1
           */
          per_battle_round: [NonTieredRangeRef, ...NonTieredRangeRef[]];
        };
    allow_engagement?: true;
    /**
     * allow_engagement is bound to the enemy unit the move ends nearest (ends_nearest.of): models may end within Engagement Range of that unit. Needs ends_nearest.
     */
    engaged_with?: "nearest-move-end";
    /**
     * The move counts as this kind of move for rules that check what the unit did this turn.
     */
    counts_as_move?:
      | "normal"
      | "advance"
      | "remain-stationary"
      | "fall-back"
      | "charge"
      | "pile-in"
      | "consolidation"
      | "ingress"
      | "surge"
      | "scout"
      | "disembark"
      | "embark"
      | "pulse-jet";
    ends_within?: {
      range: RangeRef;
      of?: PlaceRef;
      wholly?: true;
    };
    ends_when?: AbilityDSLCondition7;
    /**
     * For this move only, its models move as if they had these keywords ("move as if they have the FLY keyword").
     *
     * @minItems 1
     */
    as_if_keywords?: ["FLY", ..."FLY"[]];
    keeps_eligible?: true;
    ends_nearest?: EndsNearest1;
    /**
     * The target must make the move ("must make an ingress move"); absent, the move is optional.
     */
    mandatory?: true;
  };
  scaling?: Scaling;
}
/**
 * Where the move must end: as close as possible to the closest unit matching `of` (the move's own end rule).
 */
export interface EndsNearest1 {
  of:
    | UnitRef
    | {
        objective: ObjectiveFilter;
      };
  per?: "unit" | "model";
  instead_of?: "closest-enemy-unit";
  optional?: true;
  waives?: "closest-enemy-model";
}
/**
 * [move] Change how the target's moves work.
 */
export interface MoveModifierEffect {
  type: "move-modifier";
  target: UnitRef;
  modifier: {
    /**
     * @minItems 1
     */
    applies_to_moves?: [
      (
        | "normal"
        | "advance"
        | "remain-stationary"
        | "fall-back"
        | "charge"
        | "pile-in"
        | "consolidation"
        | "ingress"
        | "surge"
        | "scout"
        | "disembark"
        | "embark"
        | "pulse-jet"
      ),
      ...(
        | "normal"
        | "advance"
        | "remain-stationary"
        | "fall-back"
        | "charge"
        | "pile-in"
        | "consolidation"
        | "ingress"
        | "surge"
        | "scout"
        | "disembark"
        | "embark"
        | "pulse-jet"
      )[]
    ];
    /**
     * @minItems 1
     */
    passthrough?: [
      (
        | (
            | "all-terrain"
            | "models"
            | "non-titanic-models"
            | "terrain-le-4"
            | "tall-terrain"
            | "friendly-vehicles"
            | "friendly-monsters"
            | "terrain"
            | "models-excluding-monster-vehicle"
            | "models-excluding-titanic"
            | "enemy-models-excluding-monster-vehicle"
            | "enemy-models"
          )
        | {
            kind: "models" | "terrain";
            owner?: Owner;
            all_of?: KeywordList;
            excluding?: KeywordList;
            height?: "up-to-4" | "over-4";
          }
      ),
      ...(
        | (
            | "all-terrain"
            | "models"
            | "non-titanic-models"
            | "terrain-le-4"
            | "tall-terrain"
            | "friendly-vehicles"
            | "friendly-monsters"
            | "terrain"
            | "models-excluding-monster-vehicle"
            | "models-excluding-titanic"
            | "enemy-models-excluding-monster-vehicle"
            | "enemy-models"
          )
        | {
            kind: "models" | "terrain";
            owner?: Owner;
            all_of?: KeywordList;
            excluding?: KeywordList;
            height?: "up-to-4" | "over-4";
          }
      )[]
    ];
    ignore_vertical?: true;
    no_end_in_engagement?: true;
    /**
     * A distance bonus for the selected move; a negative integer shortens it ("-2\" from that pile-in move"). Numeric strings are not accepted.
     */
    distance_bonus?: Quantity | number;
    /**
     * unlimited: the selected Advance has no maximum distance. A number or a dice expression: the selected moves can go up to that many inches ("that unit can move up to 4\"", "up to D3+3\""). An explicit distance ceiling, not an additional move.
     */
    maximum?: "unlimited" | number | string;
    /**
     * Advance without an Advance roll, adding this many inches to Move instead (fixed-6 is the core rule's 6").
     */
    advance?: "fixed-6" | "fixed-8";
    end_on_terrain?: true;
    ends_nearest?: EndsNearest2;
    ends_when?: AbilityDSLCondition8;
    /**
     * Only with ends_when: the ends_when condition replaces the usual end threshold ("instead of more than 8\"") rather than adding to it. Without this flag the condition adds to the usual rules.
     */
    ends_when_replaces?: true;
    /**
     * The unit can select a mode of its move (applies_to_moves) it otherwise could not: modes "any" is every mode of that move, a list names the modes. ignore_before_moving: the selection disregards the move's Before Moving restrictions ("regardless of that consolidation move's Before Moving restrictions").
     */
    mode_choice?: {
      modes: "any" | [MoveMode, ...MoveMode[]];
      ignore_before_moving?: true;
    };
    /**
     * An Advance with no roll (advance) that does not stack with the named ability's own Move bonus ("this is not cumulative with the REAVERS' Matchless Swiftness ability").
     */
    not_cumulative?: {
      ability: EntityId;
    };
  };
  scaling?: Scaling;
}
/**
 * Where each move in applies_to_moves must end: as close as possible to the closest unit matching `of`. Does not change the move's distance.
 */
export interface EndsNearest2 {
  of:
    | UnitRef
    | {
        objective: ObjectiveFilter;
      };
  per?: "unit" | "model";
  instead_of?: "closest-enemy-unit";
  optional?: true;
  waives?: "closest-enemy-model";
}
/**
 * [placement] Set the target up: onto the battlefield or into Strategic Reserves, with the placement limits the rule prints. allow: false forbids that set-up instead. mandatory: it must be set up this way. arrives: it arrives in your next Movement phase. allow_first_round: it can be set up this way even in the first battle round (with arrives, that arrival). wounds_remaining: the wounds a model set (back) up has; detach: it is set up as its own unit, no longer part of its attached unit; starting_strength: the Starting Strength of the unit it is set up as. from destroyed: a destroyed unit is returned and set up (with to: strategic-reserves, placed into Strategic Reserves).
 */
export interface SetUpEffect {
  type: "set-up";
  target: UnitRef;
  modifier: {
    allow?: boolean;
    to: "battlefield" | "strategic-reserves";
    from?: "strategic-reserves" | "transport" | "battlefield" | "destroyed";
    /**
     * deep-strike: set up using the Deep Strike rules. cult-ambush: set up using a Cult Ambush marker (by default touching it, and the marker is then removed).
     */
    via?: "deep-strike" | "cult-ambush";
    marker_range?: {
      range: RangeRef;
      wholly?: true;
    };
    subject?: UnitRef | "models-on-this-model";
    min_enemy_distance?: RangeRef;
    within_edge?: RangeRef;
    /**
     * @minItems 1
     */
    turns?: [number, ...number[]];
    round_offset?: number;
    min_distance_from?: {
      of?: UnitRef;
      range: RangeRef;
    };
    placement?:
      | (
          | "closest-to-destruction"
          | "closest-to-original"
          | "coherency"
          | "unengaged"
          | "wholly-within"
          | "within"
          | "strategic-reserves"
          | "cult-ambush"
          | "anywhere"
          | "connected-sections"
          | "deployment-zone"
          | "on-terrain"
        )
      | [
          (
            | "closest-to-destruction"
            | "closest-to-original"
            | "coherency"
            | "unengaged"
            | "wholly-within"
            | "within"
            | "strategic-reserves"
            | "cult-ambush"
            | "anywhere"
            | "connected-sections"
            | "deployment-zone"
            | "on-terrain"
          ),
          ...(
            | "closest-to-destruction"
            | "closest-to-original"
            | "coherency"
            | "unengaged"
            | "wholly-within"
            | "within"
            | "strategic-reserves"
            | "cult-ambush"
            | "anywhere"
            | "connected-sections"
            | "deployment-zone"
            | "on-terrain"
          )[]
        ];
    sections?: number;
    ignore_limits?: true;
    mode?: MoveMode;
    allow_engagement?: true;
    mandatory?: true;
    /**
     * Being set up this way counts as having made this move this turn.
     */
    counts_as_move?:
      | "normal"
      | "advance"
      | "remain-stationary"
      | "fall-back"
      | "charge"
      | "pile-in"
      | "consolidation"
      | "ingress"
      | "surge"
      | "scout"
      | "disembark"
      | "embark"
      | "pulse-jet";
    arrives?: "next-movement-phase";
    allow_first_round?: true;
    /**
     * Wounds the model has when it is set up: a number or dice expression, full (all of its wounds) or half-starting (half of its starting number of wounds).
     */
    wounds_remaining?: Quantity | "full" | "half-starting";
    detach?: true;
    starting_strength?: number;
    /**
     * @minItems 1
     */
    near?: [PlacementNear, ...PlacementNear[]];
    /**
     * @minItems 1
     */
    away_from?: [PlacementAway, ...PlacementAway[]];
    in_region?: PlacementRegion;
  };
  scaling?: Scaling;
}
/**
 * [placement] Place, relocate or remove a marker.
 */
export interface MarkerEffect {
  type: "marker";
  target: UnitRef;
  modifier: {
    label: string;
    /**
     * Place: the diameter of the circular marker in millimetres ("a 40mm circular Tunnel Marker"). Distances measured to the marker are measured to its edge.
     */
    size_mm?: number;
    /**
     * remove: the marker the record's condition names ("that Tunnel Marker is removed from the battlefield").
     */
    operation?: "place" | "relocate" | "remove";
    /**
     * One reference for every distance. A per_battle_round table is indexed from battle round 1; each later round uses the next entry and the final entry continues for all subsequent rounds. Tier entries are non-tiered range refs, so nested tables are forbidden.
     */
    min_enemy_distance?:
      | NonTieredRangeRef
      | {
          /**
           * @minItems 1
           */
          per_battle_round: [NonTieredRangeRef, ...NonTieredRangeRef[]];
        };
    /**
     * Place: (wholly) within range of each named place ("within 1\" of that unit"). distance on a place has no stated reference point; near names one.
     *
     * @minItems 1
     */
    near?: [PlacementNear, ...PlacementNear[]];
    placement?: string;
    distance?: RangeRef;
    consume?: "on-use" | "never";
    /**
     * Relocate: only a marker that has not been moved this turn.
     */
    not_moved_this_turn?: true;
  };
  scaling?: Scaling;
}
/**
 * [placement] How models count against a Transport's capacity: grouped models, fixed spaces per model, an equivalent model, or the Transport's own capacity with per-model spaces.
 */
export interface TransportCapacityEffect {
  type: "transport-capacity";
  target: UnitRef;
  modifier:
    | {
        occupancy_kind: "grouped-models";
        subject_kind: TransportOccupancySubjectKind;
        model_keyword?: Keyword;
        transport_eligibility?: TransportEligibility;
        models_per_group: number;
        spaces_per_group: number;
        rounding: "up" | "down";
      }
    | {
        occupancy_kind: "fixed-model-spaces";
        subject_kind: TransportOccupancySubjectKind;
        model_keyword?: Keyword;
        transport_eligibility?: TransportEligibility;
        spaces_per_model: number;
      }
    | {
        [k: string]: unknown;
      }
    | {
        capacity: number;
        eligible?: UnitFilter;
        /**
         * @minItems 1
         */
        space_per_model?: [
          {
            all_of?: KeywordList;
            any_of?: KeywordList;
            slots: number;
          },
          ...{
            all_of?: KeywordList;
            any_of?: KeywordList;
            slots: number;
          }[]
        ];
      };
  scaling?: Scaling;
}
/**
 * [test] Force the target to take a test (count or per: several rolls).
 */
export interface TestEffect {
  type: "test";
  target: UnitRef;
  modifier: {
    test: "battle-shock" | "leadership" | "hazard" | "desperate-escape" | "psychic";
    modifier?: number;
    count?: number;
    per?: string;
  };
  scaling?: Scaling;
}
/**
 * [test] Set or clear a state on the target.
 */
export interface StateChangeEffect {
  type: "state-change";
  target: UnitRef;
  modifier: {
    state: "battle-shocked";
    set: boolean;
  };
  scaling?: Scaling;
}
/**
 * [resource] Gain (or lose) CP.
 */
export interface CpGainEffect {
  type: "cp-gain";
  target: UnitRef;
  modifier: {
    amount: number;
  };
  scaling?: Scaling;
}
/**
 * [resource] Change what a Stratagem, manoeuvre or ability costs.
 */
export interface CostModifierEffect {
  type: "cost-modifier";
  target: UnitRef;
  modifier: {
    of: "stratagem" | "manoeuvre" | "ability";
    id?: EntityId;
    operation: "increase" | "decrease" | "set" | "multiply" | "waive";
    amount?: number;
    applies_to?: "targeting-this-unit" | "used-by-this-unit" | "the-triggering-use" | "any";
  };
  scaling?: Scaling;
}
/**
 * [resource] Add to a resource pool.
 */
export interface ResourceGainEffect {
  type: "resource-gain";
  target: UnitRef;
  modifier: {
    pool: string;
    amount:
      | Quantity
      | ("variable" | "any")
      | {
          pool: string;
        }
      | {
          difference_to: number;
        };
    /**
     * The pool becomes the amount instead of gaining it ('you must pledge a number'); amount any is a number the player picks.
     */
    set?: true;
    label?: string;
  };
  scaling?: Scaling;
}
/**
 * [resource] You cannot gain more than max of a pool from one source this ability causes (source failed-battle-shock: the failed Battle-shock tests it causes).
 */
export interface ResourceGainCapEffect {
  type: "resource-gain-cap";
  target: UnitRef;
  modifier: {
    pool: string;
    max: number;
    source: "failed-battle-shock";
  };
}
/**
 * [resource] Spend from a resource pool only when it has sufficient balance; the spend fails as a whole rather than producing a negative or clamped pool. face: spend dice showing this value; requirement: spend dice forming this pair, triple or run.
 */
export interface ResourceSpendEffect {
  type: "resource-spend";
  target: UnitRef;
  modifier: {
    pool: string;
    /**
     * A fixed amount; all of the pool; one-or-more or any (the player chooses how many: at least one, or any number including none); {up_to} (none up to that many); or by-table.
     */
    amount:
      | Quantity
      | ("all" | "one-or-more" | "by-table" | "any")
      | {
          up_to: number;
          /**
           * The least the player can choose, if not 0 ("spend 1-3 Pain tokens").
           */
          at_least?: number;
        };
    label?: string;
    face?: number;
    requirement?: DiceRequirementSpec;
    /**
     * With amount by-table: the amount for a unit of one of unit_ids at that Starting Strength (attached CHARACTER models not counted). table_of names the unit; a unit no row matches cannot pay.
     *
     * @minItems 1
     */
    amount_table?: [
      {
        /**
         * @minItems 1
         */
        unit_ids: [EntityId, ...EntityId[]];
        starting_strength: number;
        amount: number;
      },
      ...{
        /**
         * @minItems 1
         */
        unit_ids: [EntityId, ...EntityId[]];
        starting_strength: number;
        amount: number;
      }[]
    ];
    /**
     * Which unit a predicate or trigger talks about. A fixed role, a filter for 'any unit that…', or a unit bound by an earlier trigger or selection.
     */
    table_of?:
      | (
          | "this-unit"
          | "this-model"
          | "model-in-this-unit"
          | "attacker"
          | "defender"
          | "event-subject"
          | "event-object"
          | "stratagem-target"
          | "selected-unit"
          | "recipient"
          | "bearer-transport"
          | "ability-unit"
        )
      | UnitFilter
      | {
          event_var: string;
          /**
           * The bound event's object (the unit it was aimed at) instead of its actor.
           */
          role?: "object";
        }
      | {
          selection_var: string;
        }
      | {
          stratagem_target: EntityId;
        };
    /**
     * Kebab-case identifier
     */
    bind_as?: string;
  };
  scaling?: Scaling;
}
/**
 * [resource] Add a die to a pool, or substitute a pooled die for a roll.
 */
export interface ResourceDieEffect {
  type: "resource-die";
  target: UnitRef;
  modifier: {
    pool: string;
    operation: "add" | "substitute";
    value?: number | ("rolled" | "highest" | "roll-result");
    count?: Quantity;
    count_per_pool?: string;
    consumes_pool?: true;
    /**
     * @minItems 1
     */
    rolls?: [RollSelector, ...RollSelector[]];
  };
  scaling?: Scaling;
}
/**
 * [designation] An objective the target controls stays under your control until the opponent's control is greater at the end of a phase.
 */
export interface ObjectiveStickyEffect {
  type: "objective-sticky";
  target: UnitRef;
  modifier?: {
    objective?: ObjectiveFilter1;
  };
  scaling?: Scaling;
}
/**
 * Which objectives. Every listed property must hold.
 */
export interface ObjectiveFilter1 {
  role?: "central" | "expansion" | "home" | "non-home";
  /**
   * The friendly or the enemy home objective.
   */
  home_of?: "friendly" | "enemy";
  territory?: "your-territory" | "enemy-territory" | "no-mans-land" | "your-deployment-zone" | "enemy-deployment-zone";
  /**
   * The objective is not in this territory ("not in your opponent's deployment zone").
   */
  outside_territory?:
    | "your-territory"
    | "enemy-territory"
    | "no-mans-land"
    | "your-deployment-zone"
    | "enemy-deployment-zone";
  controlled_by?: Owner;
  designated?: DesignationId;
  /**
   * Kebab-case identifier
   */
  name?: string;
  /**
   * The objective marker a select-objective step bound.
   */
  selection_var?: string;
  /**
   * Only objective markers within this range of `of` (default the model with the ability).
   */
  within?: {
    range: RangeRef;
    of?: PlaceRef;
  };
  /**
   * Which unit a predicate or trigger talks about. A fixed role, a filter for 'any unit that…', or a unit bound by an earlier trigger or selection.
   */
  visible_to?:
    | (
        | "this-unit"
        | "this-model"
        | "model-in-this-unit"
        | "attacker"
        | "defender"
        | "event-subject"
        | "event-object"
        | "stratagem-target"
        | "selected-unit"
        | "recipient"
        | "bearer-transport"
        | "ability-unit"
      )
    | UnitFilter
    | {
        event_var: string;
        /**
         * The bound event's object (the unit it was aimed at) instead of its actor.
         */
        role?: "object";
      }
    | {
        selection_var: string;
      }
    | {
        stratagem_target: EntityId;
      };
  /**
   * Which unit a predicate or trigger talks about. A fixed role, a filter for 'any unit that…', or a unit bound by an earlier trigger or selection.
   */
  controlled_by_unit?:
    | (
        | "this-unit"
        | "this-model"
        | "model-in-this-unit"
        | "attacker"
        | "defender"
        | "event-subject"
        | "event-object"
        | "stratagem-target"
        | "selected-unit"
        | "recipient"
        | "bearer-transport"
        | "ability-unit"
      )
    | UnitFilter
    | {
        event_var: string;
        /**
         * The bound event's object (the unit it was aimed at) instead of its actor.
         */
        role?: "object";
      }
    | {
        selection_var: string;
      }
    | {
        stratagem_target: EntityId;
      };
  /**
   * When controlled_by_unit's control is read, if not when the rule was triggered: previous-phase-end is the end of the phase before the current one ("an objective your unit was controlling at the end of the previous phase"). Only with controlled_by_unit.
   */
  controlled_at?: "previous-phase-end";
  occupied_by?: UnitFilter1;
  clear_of?: UnitFilter2;
}
/**
 * [board] An area of the battlefield is within a region an army rule defines ("the selected areas of the battlefield are within your army's Shadow of Chaos") for the effect's duration: one territory, several territories, or the area within a range of the objective markers a filter names.
 */
export interface RegionExtendEffect {
  type: "region-extend";
  target: UnitRef;
  modifier: {
    region: NamedRegionRef;
    area:
      | {
          territory:
            | "no-mans-land"
            | "enemy-deployment-zone"
            | "your-deployment-zone"
            | "enemy-territory"
            | "your-territory";
        }
      | {
          /**
           * @minItems 2
           */
          territories: [
            "no-mans-land" | "enemy-deployment-zone" | "your-deployment-zone" | "enemy-territory" | "your-territory",
            "no-mans-land" | "enemy-deployment-zone" | "your-deployment-zone" | "enemy-territory" | "your-territory",
            ...(
              | "no-mans-land"
              | "enemy-deployment-zone"
              | "your-deployment-zone"
              | "enemy-territory"
              | "your-territory"
            )[]
          ];
        }
      | {
          objective_range: {
            objective: ObjectiveFilter;
            inches: number;
          };
        };
  };
  scaling?: Scaling;
}
/**
 * [designation] Tag a unit, objective or terrain area (or clear the tag).
 */
export interface DesignateEffect {
  type: "designate";
  target: UnitRef;
  modifier: {
    subject?:
      | UnitRef
      | {
          objective: ObjectiveFilter;
        }
      | {
          terrain_area: {
            [k: string]: unknown;
          };
        };
    tag: DesignationId;
    clear?: true;
    /**
     * Which unit a predicate or trigger talks about. A fixed role, a filter for 'any unit that…', or a unit bound by an earlier trigger or selection.
     */
    by?:
      | (
          | "this-unit"
          | "this-model"
          | "model-in-this-unit"
          | "attacker"
          | "defender"
          | "event-subject"
          | "event-object"
          | "stratagem-target"
          | "selected-unit"
          | "recipient"
          | "bearer-transport"
          | "ability-unit"
        )
      | UnitFilter
      | {
          event_var: string;
          /**
           * The bound event's object (the unit it was aimed at) instead of its actor.
           */
          role?: "object";
        }
      | {
          selection_var: string;
        }
      | {
          stratagem_target: EntityId;
        };
    clears_on?: ScopeDuration;
  };
  scaling?: Scaling;
}
/**
 * [army] A rule that applies when mustering the army. warlord-allowed: the target can be your Warlord although another rule forbids it.
 */
export interface ArmyRuleEffect {
  type: "army-rule";
  target: UnitRef;
  modifier: {
    rule:
      | "warlord-required"
      | "warlord-forbidden"
      | "warlord-allowed"
      | "unique"
      | "enhancement-forbidden"
      | "enhancement-slot"
      | "attachment"
      | "composition"
      | "faction-forbidden"
      | "single-chapter"
      | "detachment-forbidden"
      | "detachment-tag-exclusive"
      | "enhancement-source"
      | "limit-exemption";
    with?: UnitFilter;
    /**
     * composition/unique: units of any of these datasheets (unit ids); with `with`, units matching both.
     *
     * @minItems 1
     */
    datasheets?: [EntityId, ...EntityId[]];
    max?: number | BattleSizeValue;
    /**
     * What max counts (default units).
     */
    measure?: "units" | "models" | "points";
    per?: UnitFilter3;
    /**
     * Limits the rule's units are left out of: retinue-limit (composition: the Retinue cap), enhancement-limit (limit-exemption: the army's Enhancement cap), strategic-reserves-points (limit-exemption: the points cap for Strategic Reserves).
     *
     * @minItems 1
     */
    exempt_from?: [
      "retinue-limit" | "enhancement-limit" | "strategic-reserves-points",
      ...("retinue-limit" | "enhancement-limit" | "strategic-reserves-points")[]
    ];
    attach_as?: UnitFilter4;
    can_lead?: UnitFilter5;
    detachment?: EntityId;
    tag?: string;
    led_by?: string;
    mandatory?: true;
    faction?: EntityId;
    enhancement_kind?: string;
  };
  scaling?: Scaling;
}
/**
 * Any unit (or model, with level: model) matching every listed property. Reads as 'a unit that…'.
 */
export interface UnitFilter3 {
  owner?: Owner;
  all_of?: KeywordList;
  any_of?: KeywordList;
  none_of?: KeywordList;
  not_all_of?: KeywordList1;
  shares_any_of?: KeywordList2;
  /**
   * Only units matching at least one of these filters, as well as every other listed property ("LEGIO CYBERNETICA or ADEPTUS MECHANICUS VEHICLE unit"; "PSYKER or Battle-shocked unit"). Each alternative keeps its own keywords, exclusions and states; their keywords are never pooled into one requirement.
   *
   * @minItems 2
   */
  any_of_filters?: [UnitFilter, UnitFilter, ...UnitFilter[]];
  /**
   * The unit carries this designation (a tag an effect applied). warlord: the unit contains the Warlord model.
   */
  designated?: string;
  state?: UnitState;
  /**
   * Only units in none of these states ("unengaged", "not Battle-shocked").
   *
   * @minItems 1
   */
  not_states?: [UnitState, ...UnitState[]];
  /**
   * model: the filter matches individual models. Default unit.
   */
  level?: "unit" | "model";
  /**
   * Exact model-profile names; alternatives. This predicate applies only to individual models.
   *
   * @minItems 1
   */
  model_names?: [string, ...string[]];
  /**
   * Exact owning-faction unit identities; this predicate applies only to whole units.
   *
   * @minItems 1
   */
  unit_ids?: [EntityId, ...EntityId[]];
  /**
   * Actual attachment membership role, not a capability keyword.
   */
  attachment_role?: "bodyguard" | "leader";
  /**
   * Only units visible to the named observer.
   */
  visible?: {
    to: UnitRef;
  };
  /**
   * Only units within (wholly within, if set) this range of `of` (default the unit with the ability): aura recipients.
   */
  within?: {
    range: RangeRef;
    of?: PlaceRef;
    wholly?: true;
  };
  /**
   * Which unit a predicate or trigger talks about. A fixed role, a filter for 'any unit that…', or a unit bound by an earlier trigger or selection.
   */
  excluding?:
    | (
        | "this-unit"
        | "this-model"
        | "model-in-this-unit"
        | "attacker"
        | "defender"
        | "event-subject"
        | "event-object"
        | "stratagem-target"
        | "selected-unit"
        | "recipient"
        | "bearer-transport"
        | "ability-unit"
      )
    | UnitFilter
    | {
        event_var: string;
        /**
         * The bound event's object (the unit it was aimed at) instead of its actor.
         */
        role?: "object";
      }
    | {
        selection_var: string;
      }
    | {
        stratagem_target: EntityId;
      };
  /**
   * Which unit a predicate or trigger talks about. A fixed role, a filter for 'any unit that…', or a unit bound by an earlier trigger or selection.
   */
  designated_by?:
    | (
        | "this-unit"
        | "this-model"
        | "model-in-this-unit"
        | "attacker"
        | "defender"
        | "event-subject"
        | "event-object"
        | "stratagem-target"
        | "selected-unit"
        | "recipient"
        | "bearer-transport"
        | "ability-unit"
      )
    | UnitFilter
    | {
        event_var: string;
        /**
         * The bound event's object (the unit it was aimed at) instead of its actor.
         */
        role?: "object";
      }
    | {
        selection_var: string;
      }
    | {
        stratagem_target: EntityId;
      };
  /**
   * A designation (a tag an effect applies: spotted, observer, afflicted, riled-up). Kebab-case id; the describer prints the rules' term from its label table and integrity rejects ids outside the registry. Upper-case legacy spellings are accepted until the record repair normalises them. warlord is the list-building designation: the model chosen as Warlord when mustering. A unit carries it when it contains the Warlord model; a rule may test it but never apply it.
   */
  not_designated?: string;
  /**
   * Which unit a predicate or trigger talks about. A fixed role, a filter for 'any unit that…', or a unit bound by an earlier trigger or selection.
   */
  embarked_in?:
    | (
        | "this-unit"
        | "this-model"
        | "model-in-this-unit"
        | "attacker"
        | "defender"
        | "event-subject"
        | "event-object"
        | "stratagem-target"
        | "selected-unit"
        | "recipient"
        | "bearer-transport"
        | "ability-unit"
      )
    | UnitFilter
    | {
        event_var: string;
        /**
         * The bound event's object (the unit it was aimed at) instead of its actor.
         */
        role?: "object";
      }
    | {
        selection_var: string;
      }
    | {
        stratagem_target: EntityId;
      };
  /**
   * Which unit a predicate or trigger talks about. A fixed role, a filter for 'any unit that…', or a unit bound by an earlier trigger or selection.
   */
  member_of?:
    | (
        | "this-unit"
        | "this-model"
        | "model-in-this-unit"
        | "attacker"
        | "defender"
        | "event-subject"
        | "event-object"
        | "stratagem-target"
        | "selected-unit"
        | "recipient"
        | "bearer-transport"
        | "ability-unit"
      )
    | UnitFilter
    | {
        event_var: string;
        /**
         * The bound event's object (the unit it was aimed at) instead of its actor.
         */
        role?: "object";
      }
    | {
        selection_var: string;
      }
    | {
        stratagem_target: EntityId;
      };
  /**
   * Which unit a predicate or trigger talks about. A fixed role, a filter for 'any unit that…', or a unit bound by an earlier trigger or selection.
   */
  engaged_with?:
    | (
        | "this-unit"
        | "this-model"
        | "model-in-this-unit"
        | "attacker"
        | "defender"
        | "event-subject"
        | "event-object"
        | "stratagem-target"
        | "selected-unit"
        | "recipient"
        | "bearer-transport"
        | "ability-unit"
      )
    | UnitFilter
    | {
        event_var: string;
        /**
         * The bound event's object (the unit it was aimed at) instead of its actor.
         */
        role?: "object";
      }
    | {
        selection_var: string;
      }
    | {
        stratagem_target: EntityId;
      };
  /**
   * Which unit a predicate or trigger talks about. A fixed role, a filter for 'any unit that…', or a unit bound by an earlier trigger or selection.
   */
  not_engaged_with?:
    | (
        | "this-unit"
        | "this-model"
        | "model-in-this-unit"
        | "attacker"
        | "defender"
        | "event-subject"
        | "event-object"
        | "stratagem-target"
        | "selected-unit"
        | "recipient"
        | "bearer-transport"
        | "ability-unit"
      )
    | UnitFilter
    | {
        event_var: string;
        /**
         * The bound event's object (the unit it was aimed at) instead of its actor.
         */
        role?: "object";
      }
    | {
        selection_var: string;
      }
    | {
        stratagem_target: EntityId;
      };
  /**
   * Units with every listed ability.
   *
   * @minItems 1
   */
  has_ability?: [EntityId, ...EntityId[]];
  /**
   * has_ability holds when every model in the unit, except models with any keyword in none_of, has each listed ability ("every model (excluding CHARACTER models) in that unit has this ability"). Without it, has_ability reads the unit.
   */
  has_ability_models?: {
    none_of: KeywordList3;
  };
  /**
   * Units with none of the listed abilities.
   *
   * @minItems 1
   */
  lacks_ability?: [EntityId, ...EntityId[]];
}
/**
 * Any unit (or model, with level: model) matching every listed property. Reads as 'a unit that…'.
 */
export interface UnitFilter4 {
  owner?: Owner;
  all_of?: KeywordList;
  any_of?: KeywordList;
  none_of?: KeywordList;
  not_all_of?: KeywordList1;
  shares_any_of?: KeywordList2;
  /**
   * Only units matching at least one of these filters, as well as every other listed property ("LEGIO CYBERNETICA or ADEPTUS MECHANICUS VEHICLE unit"; "PSYKER or Battle-shocked unit"). Each alternative keeps its own keywords, exclusions and states; their keywords are never pooled into one requirement.
   *
   * @minItems 2
   */
  any_of_filters?: [UnitFilter, UnitFilter, ...UnitFilter[]];
  /**
   * The unit carries this designation (a tag an effect applied). warlord: the unit contains the Warlord model.
   */
  designated?: string;
  state?: UnitState;
  /**
   * Only units in none of these states ("unengaged", "not Battle-shocked").
   *
   * @minItems 1
   */
  not_states?: [UnitState, ...UnitState[]];
  /**
   * model: the filter matches individual models. Default unit.
   */
  level?: "unit" | "model";
  /**
   * Exact model-profile names; alternatives. This predicate applies only to individual models.
   *
   * @minItems 1
   */
  model_names?: [string, ...string[]];
  /**
   * Exact owning-faction unit identities; this predicate applies only to whole units.
   *
   * @minItems 1
   */
  unit_ids?: [EntityId, ...EntityId[]];
  /**
   * Actual attachment membership role, not a capability keyword.
   */
  attachment_role?: "bodyguard" | "leader";
  /**
   * Only units visible to the named observer.
   */
  visible?: {
    to: UnitRef;
  };
  /**
   * Only units within (wholly within, if set) this range of `of` (default the unit with the ability): aura recipients.
   */
  within?: {
    range: RangeRef;
    of?: PlaceRef;
    wholly?: true;
  };
  /**
   * Which unit a predicate or trigger talks about. A fixed role, a filter for 'any unit that…', or a unit bound by an earlier trigger or selection.
   */
  excluding?:
    | (
        | "this-unit"
        | "this-model"
        | "model-in-this-unit"
        | "attacker"
        | "defender"
        | "event-subject"
        | "event-object"
        | "stratagem-target"
        | "selected-unit"
        | "recipient"
        | "bearer-transport"
        | "ability-unit"
      )
    | UnitFilter
    | {
        event_var: string;
        /**
         * The bound event's object (the unit it was aimed at) instead of its actor.
         */
        role?: "object";
      }
    | {
        selection_var: string;
      }
    | {
        stratagem_target: EntityId;
      };
  /**
   * Which unit a predicate or trigger talks about. A fixed role, a filter for 'any unit that…', or a unit bound by an earlier trigger or selection.
   */
  designated_by?:
    | (
        | "this-unit"
        | "this-model"
        | "model-in-this-unit"
        | "attacker"
        | "defender"
        | "event-subject"
        | "event-object"
        | "stratagem-target"
        | "selected-unit"
        | "recipient"
        | "bearer-transport"
        | "ability-unit"
      )
    | UnitFilter
    | {
        event_var: string;
        /**
         * The bound event's object (the unit it was aimed at) instead of its actor.
         */
        role?: "object";
      }
    | {
        selection_var: string;
      }
    | {
        stratagem_target: EntityId;
      };
  /**
   * A designation (a tag an effect applies: spotted, observer, afflicted, riled-up). Kebab-case id; the describer prints the rules' term from its label table and integrity rejects ids outside the registry. Upper-case legacy spellings are accepted until the record repair normalises them. warlord is the list-building designation: the model chosen as Warlord when mustering. A unit carries it when it contains the Warlord model; a rule may test it but never apply it.
   */
  not_designated?: string;
  /**
   * Which unit a predicate or trigger talks about. A fixed role, a filter for 'any unit that…', or a unit bound by an earlier trigger or selection.
   */
  embarked_in?:
    | (
        | "this-unit"
        | "this-model"
        | "model-in-this-unit"
        | "attacker"
        | "defender"
        | "event-subject"
        | "event-object"
        | "stratagem-target"
        | "selected-unit"
        | "recipient"
        | "bearer-transport"
        | "ability-unit"
      )
    | UnitFilter
    | {
        event_var: string;
        /**
         * The bound event's object (the unit it was aimed at) instead of its actor.
         */
        role?: "object";
      }
    | {
        selection_var: string;
      }
    | {
        stratagem_target: EntityId;
      };
  /**
   * Which unit a predicate or trigger talks about. A fixed role, a filter for 'any unit that…', or a unit bound by an earlier trigger or selection.
   */
  member_of?:
    | (
        | "this-unit"
        | "this-model"
        | "model-in-this-unit"
        | "attacker"
        | "defender"
        | "event-subject"
        | "event-object"
        | "stratagem-target"
        | "selected-unit"
        | "recipient"
        | "bearer-transport"
        | "ability-unit"
      )
    | UnitFilter
    | {
        event_var: string;
        /**
         * The bound event's object (the unit it was aimed at) instead of its actor.
         */
        role?: "object";
      }
    | {
        selection_var: string;
      }
    | {
        stratagem_target: EntityId;
      };
  /**
   * Which unit a predicate or trigger talks about. A fixed role, a filter for 'any unit that…', or a unit bound by an earlier trigger or selection.
   */
  engaged_with?:
    | (
        | "this-unit"
        | "this-model"
        | "model-in-this-unit"
        | "attacker"
        | "defender"
        | "event-subject"
        | "event-object"
        | "stratagem-target"
        | "selected-unit"
        | "recipient"
        | "bearer-transport"
        | "ability-unit"
      )
    | UnitFilter
    | {
        event_var: string;
        /**
         * The bound event's object (the unit it was aimed at) instead of its actor.
         */
        role?: "object";
      }
    | {
        selection_var: string;
      }
    | {
        stratagem_target: EntityId;
      };
  /**
   * Which unit a predicate or trigger talks about. A fixed role, a filter for 'any unit that…', or a unit bound by an earlier trigger or selection.
   */
  not_engaged_with?:
    | (
        | "this-unit"
        | "this-model"
        | "model-in-this-unit"
        | "attacker"
        | "defender"
        | "event-subject"
        | "event-object"
        | "stratagem-target"
        | "selected-unit"
        | "recipient"
        | "bearer-transport"
        | "ability-unit"
      )
    | UnitFilter
    | {
        event_var: string;
        /**
         * The bound event's object (the unit it was aimed at) instead of its actor.
         */
        role?: "object";
      }
    | {
        selection_var: string;
      }
    | {
        stratagem_target: EntityId;
      };
  /**
   * Units with every listed ability.
   *
   * @minItems 1
   */
  has_ability?: [EntityId, ...EntityId[]];
  /**
   * has_ability holds when every model in the unit, except models with any keyword in none_of, has each listed ability ("every model (excluding CHARACTER models) in that unit has this ability"). Without it, has_ability reads the unit.
   */
  has_ability_models?: {
    none_of: KeywordList3;
  };
  /**
   * Units with none of the listed abilities.
   *
   * @minItems 1
   */
  lacks_ability?: [EntityId, ...EntityId[]];
}
/**
 * Any unit (or model, with level: model) matching every listed property. Reads as 'a unit that…'.
 */
export interface UnitFilter5 {
  owner?: Owner;
  all_of?: KeywordList;
  any_of?: KeywordList;
  none_of?: KeywordList;
  not_all_of?: KeywordList1;
  shares_any_of?: KeywordList2;
  /**
   * Only units matching at least one of these filters, as well as every other listed property ("LEGIO CYBERNETICA or ADEPTUS MECHANICUS VEHICLE unit"; "PSYKER or Battle-shocked unit"). Each alternative keeps its own keywords, exclusions and states; their keywords are never pooled into one requirement.
   *
   * @minItems 2
   */
  any_of_filters?: [UnitFilter, UnitFilter, ...UnitFilter[]];
  /**
   * The unit carries this designation (a tag an effect applied). warlord: the unit contains the Warlord model.
   */
  designated?: string;
  state?: UnitState;
  /**
   * Only units in none of these states ("unengaged", "not Battle-shocked").
   *
   * @minItems 1
   */
  not_states?: [UnitState, ...UnitState[]];
  /**
   * model: the filter matches individual models. Default unit.
   */
  level?: "unit" | "model";
  /**
   * Exact model-profile names; alternatives. This predicate applies only to individual models.
   *
   * @minItems 1
   */
  model_names?: [string, ...string[]];
  /**
   * Exact owning-faction unit identities; this predicate applies only to whole units.
   *
   * @minItems 1
   */
  unit_ids?: [EntityId, ...EntityId[]];
  /**
   * Actual attachment membership role, not a capability keyword.
   */
  attachment_role?: "bodyguard" | "leader";
  /**
   * Only units visible to the named observer.
   */
  visible?: {
    to: UnitRef;
  };
  /**
   * Only units within (wholly within, if set) this range of `of` (default the unit with the ability): aura recipients.
   */
  within?: {
    range: RangeRef;
    of?: PlaceRef;
    wholly?: true;
  };
  /**
   * Which unit a predicate or trigger talks about. A fixed role, a filter for 'any unit that…', or a unit bound by an earlier trigger or selection.
   */
  excluding?:
    | (
        | "this-unit"
        | "this-model"
        | "model-in-this-unit"
        | "attacker"
        | "defender"
        | "event-subject"
        | "event-object"
        | "stratagem-target"
        | "selected-unit"
        | "recipient"
        | "bearer-transport"
        | "ability-unit"
      )
    | UnitFilter
    | {
        event_var: string;
        /**
         * The bound event's object (the unit it was aimed at) instead of its actor.
         */
        role?: "object";
      }
    | {
        selection_var: string;
      }
    | {
        stratagem_target: EntityId;
      };
  /**
   * Which unit a predicate or trigger talks about. A fixed role, a filter for 'any unit that…', or a unit bound by an earlier trigger or selection.
   */
  designated_by?:
    | (
        | "this-unit"
        | "this-model"
        | "model-in-this-unit"
        | "attacker"
        | "defender"
        | "event-subject"
        | "event-object"
        | "stratagem-target"
        | "selected-unit"
        | "recipient"
        | "bearer-transport"
        | "ability-unit"
      )
    | UnitFilter
    | {
        event_var: string;
        /**
         * The bound event's object (the unit it was aimed at) instead of its actor.
         */
        role?: "object";
      }
    | {
        selection_var: string;
      }
    | {
        stratagem_target: EntityId;
      };
  /**
   * A designation (a tag an effect applies: spotted, observer, afflicted, riled-up). Kebab-case id; the describer prints the rules' term from its label table and integrity rejects ids outside the registry. Upper-case legacy spellings are accepted until the record repair normalises them. warlord is the list-building designation: the model chosen as Warlord when mustering. A unit carries it when it contains the Warlord model; a rule may test it but never apply it.
   */
  not_designated?: string;
  /**
   * Which unit a predicate or trigger talks about. A fixed role, a filter for 'any unit that…', or a unit bound by an earlier trigger or selection.
   */
  embarked_in?:
    | (
        | "this-unit"
        | "this-model"
        | "model-in-this-unit"
        | "attacker"
        | "defender"
        | "event-subject"
        | "event-object"
        | "stratagem-target"
        | "selected-unit"
        | "recipient"
        | "bearer-transport"
        | "ability-unit"
      )
    | UnitFilter
    | {
        event_var: string;
        /**
         * The bound event's object (the unit it was aimed at) instead of its actor.
         */
        role?: "object";
      }
    | {
        selection_var: string;
      }
    | {
        stratagem_target: EntityId;
      };
  /**
   * Which unit a predicate or trigger talks about. A fixed role, a filter for 'any unit that…', or a unit bound by an earlier trigger or selection.
   */
  member_of?:
    | (
        | "this-unit"
        | "this-model"
        | "model-in-this-unit"
        | "attacker"
        | "defender"
        | "event-subject"
        | "event-object"
        | "stratagem-target"
        | "selected-unit"
        | "recipient"
        | "bearer-transport"
        | "ability-unit"
      )
    | UnitFilter
    | {
        event_var: string;
        /**
         * The bound event's object (the unit it was aimed at) instead of its actor.
         */
        role?: "object";
      }
    | {
        selection_var: string;
      }
    | {
        stratagem_target: EntityId;
      };
  /**
   * Which unit a predicate or trigger talks about. A fixed role, a filter for 'any unit that…', or a unit bound by an earlier trigger or selection.
   */
  engaged_with?:
    | (
        | "this-unit"
        | "this-model"
        | "model-in-this-unit"
        | "attacker"
        | "defender"
        | "event-subject"
        | "event-object"
        | "stratagem-target"
        | "selected-unit"
        | "recipient"
        | "bearer-transport"
        | "ability-unit"
      )
    | UnitFilter
    | {
        event_var: string;
        /**
         * The bound event's object (the unit it was aimed at) instead of its actor.
         */
        role?: "object";
      }
    | {
        selection_var: string;
      }
    | {
        stratagem_target: EntityId;
      };
  /**
   * Which unit a predicate or trigger talks about. A fixed role, a filter for 'any unit that…', or a unit bound by an earlier trigger or selection.
   */
  not_engaged_with?:
    | (
        | "this-unit"
        | "this-model"
        | "model-in-this-unit"
        | "attacker"
        | "defender"
        | "event-subject"
        | "event-object"
        | "stratagem-target"
        | "selected-unit"
        | "recipient"
        | "bearer-transport"
        | "ability-unit"
      )
    | UnitFilter
    | {
        event_var: string;
        /**
         * The bound event's object (the unit it was aimed at) instead of its actor.
         */
        role?: "object";
      }
    | {
        selection_var: string;
      }
    | {
        stratagem_target: EntityId;
      };
  /**
   * Units with every listed ability.
   *
   * @minItems 1
   */
  has_ability?: [EntityId, ...EntityId[]];
  /**
   * has_ability holds when every model in the unit, except models with any keyword in none_of, has each listed ability ("every model (excluding CHARACTER models) in that unit has this ability"). Without it, has_ability reads the unit.
   */
  has_ability_models?: {
    none_of: KeywordList3;
  };
  /**
   * Units with none of the listed abilities.
   *
   * @minItems 1
   */
  lacks_ability?: [EntityId, ...EntityId[]];
}
/**
 * [test] The target does not need to take this test again within the window (no further Battle-shock tests this phase).
 */
export interface TestExemptionEffect {
  type: "test-exemption";
  target: UnitRef;
  modifier: {
    test: "battle-shock" | "leadership" | "hazard" | "desperate-escape" | "psychic";
    window: "phase" | "turn" | "battle-round";
  };
  scaling?: Scaling;
}
/**
 * [identity] The target unit uses another datasheet from now on (its profile, keywords and abilities), keeping its wounds and position.
 */
export interface DatasheetSwapEffect {
  type: "datasheet-swap";
  target: UnitRef;
  modifier: {
    datasheet: EntityId;
  };
  scaling?: Scaling;
}
/**
 * [characteristic] How a characteristic that differs between the target's models is resolved: the value most models have (ties: the higher or lower), or the highest or lowest. applies_to: only for that purpose.
 */
export interface CharacteristicResolutionEffect {
  type: "characteristic-resolution";
  target: UnitRef;
  modifier: {
    stat: Stat;
    rule: "majority" | "highest" | "lowest";
    tie?: "highest" | "lowest";
    applies_to?: "wound-roll" | "all";
    incoming?: true;
  };
  scaling?: Scaling;
}
/**
 * [ability] The target (a Transport) uses one ranged weapon from each of up to max_models models embarked within it (Firing Deck); those models cannot shoot.
 */
export interface BorrowWeaponsEffect {
  type: "borrow-weapons";
  target: UnitRef;
  modifier: {
    from?: UnitRef;
    max_models: Quantity;
    until?: ScopeDuration;
    weapons?: WeaponScope;
  };
  scaling?: Scaling;
}
/**
 * [ability] Pick one of the target's weapons (count of them) and bind it; weapon-qualified effects refer to the bound weapon reference.
 */
export interface SelectWeaponEffect {
  type: "select-weapon";
  target: UnitRef;
  modifier: {
    count?: number;
    bind_as: string;
    weapons?: WeaponScope;
  };
  scaling?: Scaling;
}
/**
 * [ability] The named weapon ability's test applies out to the given range instead of its printed range: keyword benefit when the target is within weapon range.
 */
export interface WeaponAbilityRangeEffect {
  type: "weapon-ability-range";
  target: UnitRef;
  modifier: {
    keyword: WeaponKeywordSelector;
    range: RangeRef;
  };
}
/**
 * [orders] Changes how the target issues Orders without issuing one itself: only `only_options` of a menu, to the `recipients` units (made eligible with `adds_recipients`), any number of them (`count` any), regardless of range (`range` unlimited), to recipients within `range_proxy.inches` of a marker as if the issuer were within that distance of them, or while the issuer is not on the battlefield (`off_battlefield`).
 */
export interface OrdersModifierEffect {
  type: "orders-modifier";
  target: UnitRef;
  modifier: {
    /**
     * Only these Orders, each an option of an Orders menu.
     *
     * @minItems 1
     */
    only_options?: [
      {
        ability_id: EntityId;
        option_id: EntityId;
      },
      ...{
        ability_id: EntityId;
        option_id: EntityId;
      }[]
    ];
    recipients?: KeywordPredicate6;
    /**
     * The recipients become eligible to receive Orders from the target.
     */
    adds_recipients?: true;
    /**
     * To any number of eligible units.
     */
    count?: "any";
    /**
     * Regardless of range.
     */
    range?: "unlimited";
    /**
     * To recipients within this distance of the marker, as if the issuer were within this distance of them.
     */
    range_proxy?: {
      marker: EntityId;
      inches: number;
    };
    /**
     * Even while the target is not on the battlefield (embarked, in reserves).
     */
    off_battlefield?: true;
  };
}
/**
 * The friendly units the change reaches, by keyword.
 */
export interface KeywordPredicate6 {
  all_of?: KeywordList;
  any_of?: KeywordList;
  none_of?: KeywordList;
  not_all_of?: KeywordList;
}
/**
 * [orders] Orders affecting the target also affect `modifier.with`; `mutual`: and vice versa.
 */
export interface OrderShareEffect {
  type: "order-share";
  target: UnitRef;
  modifier: {
    with: UnitRef;
    mutual?: true;
  };
}
/**
 * [army] Each listed datasheet's units must start the battle in Strategic Reserves and cannot be set up on the battlefield before that entry's battle round (a Combat Patrol detachment's arrival schedule). `set_up` is where they must be set up when they arrive.
 */
export interface ReservesScheduleEffect {
  type: "reserves-schedule";
  target: UnitRef;
  modifier: {
    /**
     * @minItems 1
     */
    entries: [
      {
        /**
         * Kebab-case identifier
         */
        unit_id: string;
        /**
         * The first battle round in which those units can be set up on the battlefield.
         */
        battle_round: number;
      },
      ...{
        /**
         * Kebab-case identifier
         */
        unit_id: string;
        /**
         * The first battle round in which those units can be set up on the battlefield.
         */
        battle_round: number;
      }[]
    ];
    /**
     * Where the units must be set up when they arrive.
     */
    set_up?: "wholly-within-deployment-zone";
  };
}
/**
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "stratagem-target-restriction".
 */
export interface StratagemTargetRestriction {
  /**
   * Kebab-case identifier
   */
  name?: string;
  required_keywords?: KeywordList13;
  required_keywords_any?: KeywordList14;
  excluded_keywords?: KeywordList;
  /**
   * The target is your Warlord: the Warlord model when `selects` is model, the unit that contains it when `selects` is unit. Warlord is the model chosen at mustering, not a keyword, so it never appears in the keyword lists; those still apply to the Warlord ("your DEATH GUARD WARLORD" is warlord plus required_keywords DEATH GUARD). Absent when the target need not be the Warlord. An enemy target is never your Warlord (integrity rejects warlord with side enemy).
   */
  warlord?: true;
  /**
   * How many targets are selected: one, one or more, or up to `count_max`.
   */
  count?: "one" | "one-or-more" | "up-to";
  /**
   * Upper bound when `count` is up-to (1: an optional extra target, zero or one unit).
   */
  count_max?: number;
  /**
   * Whose units can be selected.
   */
  side?: "your-army" | "enemy";
  /**
   * Whether the target is a unit or a single model.
   */
  selects?: "unit" | "model";
  /**
   * The target is not freely chosen: it is the unit the WHEN moment names ("that unit"), or the unit the triggering enemy attacked.
   */
  bound_to?: "triggering-unit" | "attacked-unit";
  eligibility?: AbilityDSLCondition10;
  notes?: string;
  /**
   * The exclusive target mode this target belongs to. Targets with the same mode are chosen together; a and b are alternatives. Set on every target when the Stratagem has modes (see target_restrictions).
   */
  mode?: "a" | "b";
  /**
   * What choosing this mode costs ("spend 2YP and target ... instead"). Every target of one mode carries the same mode_cost.
   */
  mode_cost?: {
    /**
     * The resource pool or resource the mode spends, as the resource-spend effect names it.
     */
    label: string;
    /**
     * How many of that resource the mode spends to be chosen.
     */
    amount: number;
  };
}
/**
 * A CP-costed ability usable during specific game phases.
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "stratagem".
 */
export interface Stratagem {
  id: EntityId;
  external_refs?: ExternalReferenceList;
  name: string;
  /**
   * Whether this is a universal core stratagem or tied to a specific detachment
   */
  category: "core" | "detachment";
  /**
   * GW-printed stratagem category from the card. Optional: 11e faction packs omit it for newly introduced detachments, and the category has no in-game effect; absent when the source does not state one.
   */
  type?: "battle-tactic" | "strategic-ploy" | "epic-deed" | "wargear";
  /**
   * Null for core stratagems
   */
  detachment_id?: EntityId | null;
  cp_cost: number;
  /**
   * CP spent on top of cp_cost to use the Stratagem's secondary (alternate) effect instead of its main one. Absent when the Stratagem has no paid secondary effect.
   */
  secondary_effect_extra_cp?: number;
  phases: PhaseList;
  player_turn: PlayerTurn;
  timing: "once-per-phase" | "once-per-turn" | "once-per-battle" | "unlimited";
  target_restrictions?:
    | StratagemTargetRestriction
    | [
        StratagemTargetRestriction & {
          [k: string]: unknown;
        },
        StratagemTargetRestriction & {
          [k: string]: unknown;
        },
        ...(StratagemTargetRestriction & {
          [k: string]: unknown;
        })[]
      ]
    | null;
  ability_id?: EntityId | null;
  game_version: GameVersionReference;
  game_modes?: GameModes3;
}
/**
 * A named target archetype for damage comparison. References a real dataset unit (faction_id + unit_id) rather than copying its stat line, so the profile stays in sync with dataset updates. Stats, keywords, and defensive abilities are resolved from the referenced unit at use time.
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "target-profile".
 */
export interface TargetProfile {
  id: EntityId;
  name: string;
  description?: string;
  /**
   * Kebab-case identifier
   */
  faction_id: string;
  /**
   * Kebab-case identifier
   */
  unit_id: string;
  /**
   * Optional non-default squad size for the comparison. When null/absent, the referenced unit's model_count.min is used.
   */
  model_count_override?: number | null;
  game_version: GameVersionReference;
}
/**
 * One terrain piece placed on the board. Geometry comes from a catalog `template` or an inline `footprint` (if both are present, `footprint` is authoritative and `template` is provenance).
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "piece".
 */
export interface Piece {
  /**
   * Kebab-case identifier
   */
  id?: string;
  name?: string;
  /**
   * An `area` is a gameplay zone with extent (an 11e 'terrain area' by default; set `terrain: false` for an EMPTY area such as a bare objective marker); a `feature` is physical scenery (walls, containers, pipes) placed on an area.
   */
  piece_type?: "area" | "feature";
  /**
   * Whether this area is gameplay terrain — an 11e terrain area that confers cover / area-terrain rules. `false` marks an EMPTY area: it still has a footprint (extent, for measurement and control-range display) but is not terrain and grants no cover, e.g. a 10th-edition objective marker sitting on open ground. Only meaningful for `area` pieces; absent means true (a terrain area). This is the data signal that distinguishes a 10th-style bare objective marker from an 11th objective embedded in a terrain area.
   */
  terrain?: boolean;
  /**
   * Kebab-case identifier
   */
  template?: string;
  /**
   * Inline geometry, standing in for or overriding a template footprint. Authoritative when present.
   */
  footprint?:
    | {
        type: "rectangle";
        width: number;
        height: number;
      }
    | {
        type: "right-triangle";
        width: number;
        height: number;
      }
    | {
        type: "polygon";
        /**
         * @minItems 3
         */
        points: [Vec2, Vec2, Vec2, ...Vec2[]];
      };
  position: Vec21;
  /**
   * Clockwise rotation about the centroid in the y-down board frame. Absent or 0 means the template's natural orientation.
   */
  rotation_degrees?: number;
  /**
   * Reflection applied in the centroid-local frame before rotation: `horizontal` negates local x (left-right flip), `vertical` negates local y.
   */
  mirror?: "none" | "horizontal" | "vertical";
  /**
   * Kebab-case identifier
   */
  parent_area_id?: string;
  /**
   * Ruin floor this piece occupies (0 = ground level).
   */
  floor?: number;
  /**
   * Height of the piece in inches; overrides the template default. Gates Plunging Fire (a piece 3" or taller confers +1 BS on ground-level targets).
   */
  height_inches?: number;
  /**
   * Terrain-area keywords this piece's area carries; overrides the template default.
   */
  terrain_area_keywords?: TerrainAreaKeyword[];
  /**
   * Pieces sharing a `link_group` value are linked terrain — treated as a single terrain feature (and, where an objective sits among them, a single objective).
   */
  link_group?: string;
  /**
   * Designates this terrain area — or, when `link_group`'d, the union of linked areas (one objective for the set) — as carrying an objective of the given 11e role: `home` (inside a deployment zone), `center` (board middle), or `expansion` (no-man's-land). Implies `is_objective`.
   */
  objective_role?: "home" | "expansion" | "center";
  /**
   * Whether this piece carries an objective marker.
   */
  is_objective?: boolean;
  /**
   * Objective-marker metadata. Only meaningful when `is_objective` is true.
   */
  objective?: {
    position?: Vec22;
    /**
     * Range from the marker within which models contribute to control.
     */
    control_range_inches?: number;
  };
  /**
   * Measurement keystones: the author-selected dimension lines a reference card prints so a player can place this piece with a tape measure (board edge → a feature of the placed piece). Only the selection is stored — the distance is always DERIVED from the resolved geometry by the shared keystone resolver (pinned by the conformance corpus), so a keystone can never disagree with the layout. Vertex indices follow the resolver's pinned vertex order; re-authoring a template's footprint invalidates them, so review keystones when geometry changes.
   */
  keystones?: {
    /**
     * The board edge the measurement runs from, in the y-down board frame (left/right pin x against board width; top/bottom pin y against board height).
     */
    edge: "left" | "right" | "top" | "bottom";
    /**
     * Which feature of the placed piece the measurement reaches: a footprint vertex (by resolver vertex order) or an axis-aligned bounding face of the placed footprint.
     */
    ref:
      | {
          kind: "vertex";
          index: number;
        }
      | {
          kind: "face";
          side: "min-x" | "max-x" | "min-y" | "max-y";
        };
  }[];
}
/**
 * A 2D point in board inches. Origin at a board corner; JSON uses y-down (downstream renderers may flip to y-up).
 */
export interface Vec21 {
  x: number;
  y: number;
}
/**
 * A 2D point in board inches. Origin at a board corner; JSON uses y-down (downstream renderers may flip to y-up).
 */
export interface Vec22 {
  x: number;
  y: number;
}
/**
 * A recommended arrangement of terrain pieces on the board, independent of the deployment map (a deployment-pattern references the layouts it recommends via recommended_terrain_layout_ids). Each piece draws its geometry from a catalog `template` (a terrain-template entity) or an inline `footprint`; geometry is the source of truth. Placement is template-centroid-anchored: `position` is the piece's centroid, which is invariant under rotation and mirror, so orientation and location are decoupled. Resolved board-space vertices are derived by the shared terrain resolver (pinned by the conformance corpus), never stored here. No layout data is authored yet beyond migrated examples.
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "terrain-layout".
 */
export interface TerrainLayout {
  id: EntityId;
  name: string;
  /**
   * Mission pack or source the layout originates from.
   */
  source?: string;
  description?: string;
  /**
   * Kebab-case identifier
   */
  mission_matchup_id?: string;
  /**
   * The card's trailing variant number within its mission matchup (1–3 at launch, since three layouts share each pairing). No hard maximum, to avoid a breaking change if more variants ship.
   */
  variant?: number;
  /**
   * Kebab-case identifier
   */
  deployment_pattern_id?: string;
  /**
   * Board extents in inches (y-down). Absent means the 40kdc standard 60×44. A per-layout override for one-off boards (e.g. the 36×36 KOTC colosseum); resolver geometry is board-agnostic, so consumers use this only to size the table.
   */
  board?: {
    width: number;
    height: number;
  };
  /**
   * Terrain pieces composing the layout. May be empty while a layout is registered by name ahead of its confirmed geometry.
   */
  pieces?: Piece[];
  game_version: GameVersionReference;
}
/**
 * A feature placed on an area template, positioned in the area's centroid-local frame (y-down inches). When the area is placed, rotated, or mirrored, its composed features are carried along.
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "composed-feature".
 */
export interface ComposedFeature {
  /**
   * Kebab-case identifier
   */
  id?: string;
  /**
   * Kebab-case identifier
   */
  template: string;
  position: Vec23;
  /**
   * Clockwise rotation of the feature about its own centroid, within the area-local frame.
   */
  rotation_degrees?: number;
  mirror?: "none" | "horizontal" | "vertical";
  /**
   * Ruin floor this feature occupies (0 = ground level).
   */
  floor?: number;
}
/**
 * A 2D point in board inches. Origin at a board corner; JSON uses y-down (downstream renderers may flip to y-up).
 */
export interface Vec23 {
  x: number;
  y: number;
}
/**
 * A reusable terrain piece in the standard catalog: a gameplay area (the 11e terrain-area templates) or a scenery feature (walls, containers, pipes, floor segments). Footprints are authored in natural local inches; the terrain resolver derives each footprint's polygon area centroid and re-centers on it, so a layout piece that instances a template places its centroid via the layout's `position`. An `area` template may carry an embedded `features` list — scenery placed in the area's centroid-local frame — making the template a reusable composition (e.g. a ruin with its walls). Placing such a template places all of its features, transformed by the area's own placement.
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "terrain-template".
 */
export interface TerrainTemplate {
  id: EntityId;
  name: string;
  /**
   * `area` = a gameplay terrain zone; `feature` = physical scenery placed on an area.
   */
  kind: "area" | "feature";
  /**
   * Catalog or mission pack the template originates from.
   */
  source?: string;
  footprint: Footprint;
  /**
   * Default height in inches for pieces instancing this template. Gates Plunging Fire (>= 3").
   */
  default_height_inches?: number;
  /**
   * Whether the template blocks line of sight / movement by default.
   */
  default_blocking?: boolean;
  /**
   * Whether models may be placed on the ground footprint. `false` marks an elevated-only piece (a platform reachable only on its `upper_floor`, e.g. a gantry/catwalk) or a solid obstacle with no valid placement (e.g. a generator). Meaningful for `kind: "feature"`.
   */
  ground_accessible?: boolean;
  /**
   * An elevated platform carried by this feature (e.g. a ruin's second storey). Its footprint is authored in the SAME local frame as `footprint` and re-centered on the GROUND footprint's polygon area centroid, so the two floors stay registered when the piece is placed, rotated, or mirrored. Non-resolved metadata: the terrain resolver does not emit it; authoring/visualization tools render it as an overlay. Meaningful for `kind: "feature"`.
   */
  upper_floor?: {
    footprint: Footprint;
    /**
     * Ruin floor this platform occupies (1 = first floor above ground).
     */
    floor?: number;
  };
  /**
   * Terrain-area keywords areas of this template carry by default. Meaningful for `kind: "area"`.
   */
  default_terrain_area_keywords?: TerrainAreaKeyword[];
  /**
   * Composed scenery features, in the area's centroid-local frame. Only meaningful for `kind: "area"`.
   */
  features?: ComposedFeature[];
  /**
   * 11e terrain category (§13.02–13.05). Applies to kind: "feature". Dense features enable the Hidden rule; light features provide cover but not obscuring.
   */
  terrain_category?: "exposed" | "light" | "dense";
  /**
   * Wall polylines for this feature, in the same local frame as `footprint`. Meaningful for `kind: "feature"`.
   */
  walls?: Wall[];
  /**
   * Whether this feature has a roof. Meaningful for `kind: "feature"`.
   */
  has_roof?: boolean;
  /**
   * High-resolution boundary polygon for this template's base plate (the full die-cut nub outline). When present, rendering tools should prefer this over `footprint` for display; the resolver continues to use `footprint` for centroid and placement math. In the same local-inches frame as `footprint`.
   *
   * @minItems 3
   */
  outline?: [Vec2, Vec2, Vec2, ...Vec2[]];
  game_version: GameVersionReference;
}
/**
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "model-items".
 */
export interface ModelItems {
  model: string;
  items: Items;
}
/**
 * Describes the internal model-type breakdown of a unit.
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "unit-composition".
 */
export interface UnitComposition {
  unit_id: EntityId;
  /**
   * Kebab-case identifier
   */
  faction_id: string;
  /**
   * @minItems 1
   */
  models: [
    {
      name: string;
      profile_name?: string | null;
      min: number;
      max: number;
      /**
       * The model's no-choice equipment multiset, used by base_loadout. It must describe a legal default configuration even when whole-model variants are present; it does not implicitly add another selectable variant.
       */
      default_weapon_ids?: EntityId[];
      is_leader_model?: boolean;
      /**
       * True when this model cannot be given an Enhancement even though it is a CHARACTER (e.g. Ogryn Bodyguard, Transcendent C'tan). An Enhancement needs a model in the unit that is not excluded.
       */
      excluded_from_enhancements?: boolean;
      /**
       * True when this model cannot be the army's Warlord (e.g. the Eversor Assassin, Murderfang). A unit whose every model carries it cannot be the Warlord's unit unless a selected detachment names it for Warlord.
       */
      cannot_be_warlord?: boolean;
      /**
       * True when this model can be the army's Warlord although it is not a CHARACTER (e.g. a Warlord Titan). Without it, the Warlord must be a CHARACTER.
       */
      can_be_non_character_warlord?: boolean;
      /**
       * True when this model must be the army's Warlord if its unit is included (Supreme Commander, e.g. Roboute Guilliman). When an army includes several such units, one of them must be the Warlord.
       */
      is_supreme_commander?: boolean;
      base_size_mm?: BaseSize1;
      /**
       * Optional reference to a hull-shape entity giving this model's 2D collision polygon, used instead of the circular/oval base footprint. By convention a model carrying this should set `base_size_mm.shape` to "hull".
       */
      hull_shape_id?: EntityId | null;
      /**
       * Mutually exclusive whole-model loadout alternatives, expressed as named peers rather than deltas against default_weapon_ids. Each selected variant supplies one model's complete initial equipment multiset; repeated IDs preserve multiplicity. Compatible item-level wargear_options may transform that loadout but must satisfy the resulting variant's selection limits and all equipment budgets. When absent, models start with default_weapon_ids. When present, default_weapon_ids still governs base_loadout and is not replaced.
       *
       * @minItems 1
       */
      loadout_variants?: [
        {
          /**
           * The source peer's own model name (e.g. "Boy w/ Big shoota"). Unique within this model row.
           */
          name: string;
          /**
           * This variant's complete per-model equipment multiset. Every ID must be in the owning unit's weapon_ids or resolve to faction wargear. Repeated IDs mean multiple copies; an empty multiset is not a loadout.
           *
           * @minItems 1
           */
          weapon_ids: [EntityId, ...EntityId[]];
          /**
           * Ceiling on how many models of this row may take this variant, when the source states one on the variant itself. Shared and ratio-scaled ceilings live in `loadout_variant_budgets` instead.
           */
          max_count?: number;
        },
        ...{
          /**
           * The source peer's own model name (e.g. "Boy w/ Big shoota"). Unique within this model row.
           */
          name: string;
          /**
           * This variant's complete per-model equipment multiset. Every ID must be in the owning unit's weapon_ids or resolve to faction wargear. Repeated IDs mean multiple copies; an empty multiset is not a loadout.
           *
           * @minItems 1
           */
          weapon_ids: [EntityId, ...EntityId[]];
          /**
           * Ceiling on how many models of this row may take this variant, when the source states one on the variant itself. Shared and ratio-scaled ceilings live in `loadout_variant_budgets` instead.
           */
          max_count?: number;
        }[]
      ];
      /**
       * Caps over how many variant selections this model row may make, counting SELECTED VARIANTS rather than final weapon ids (two variants sharing a weapon must not charge each other's allowance). A singleton `variant_names` is an individual cap, several names a shared pool, and intersecting budgets a ratio plus a hard ceiling. The selected count across `variant_names` must not exceed `floor(scope_model_count * count / per_models)`, `count * floor(scope_model_count / per_models)` when `stepped`, or simply `count` when `per_models` is 0.
       *
       * @minItems 1
       */
      loadout_variant_budgets?: [
        {
          /**
           * The `loadout_variants[].name` values sharing this allowance. Every name must exist in this same model row.
           *
           * @minItems 1
           */
          variant_names: [string, ...string[]];
          count: number;
          /**
           * Models required per `count` selections. 0 means the flat limit `count`, independent of squad size.
           */
          per_models: number;
          /**
           * Which model count scales the allowance: the whole unit, or just this model row.
           */
          scope: "unit" | "model-row";
          /**
           * When true, the allowance grows only per full block of `per_models` models: `count * floor(scope_model_count / per_models)` ("for every 5 models, up to 2" is 2 at 5-9 models and 4 at 10). Absent or false, it is the proportional `floor(scope_model_count * count / per_models)`. Meaningless when `per_models` is 0.
           */
          stepped?: boolean;
        },
        ...{
          /**
           * The `loadout_variants[].name` values sharing this allowance. Every name must exist in this same model row.
           *
           * @minItems 1
           */
          variant_names: [string, ...string[]];
          count: number;
          /**
           * Models required per `count` selections. 0 means the flat limit `count`, independent of squad size.
           */
          per_models: number;
          /**
           * Which model count scales the allowance: the whole unit, or just this model row.
           */
          scope: "unit" | "model-row";
          /**
           * When true, the allowance grows only per full block of `per_models` models: `count * floor(scope_model_count / per_models)` ("for every 5 models, up to 2" is 2 at 5-9 models and 4 at 10). Absent or false, it is the proportional `floor(scope_model_count * count / per_models)`. Meaningless when `per_models` is 0.
           */
          stepped?: boolean;
        }[]
      ];
    },
    ...{
      name: string;
      profile_name?: string | null;
      min: number;
      max: number;
      /**
       * The model's no-choice equipment multiset, used by base_loadout. It must describe a legal default configuration even when whole-model variants are present; it does not implicitly add another selectable variant.
       */
      default_weapon_ids?: EntityId[];
      is_leader_model?: boolean;
      /**
       * True when this model cannot be given an Enhancement even though it is a CHARACTER (e.g. Ogryn Bodyguard, Transcendent C'tan). An Enhancement needs a model in the unit that is not excluded.
       */
      excluded_from_enhancements?: boolean;
      /**
       * True when this model cannot be the army's Warlord (e.g. the Eversor Assassin, Murderfang). A unit whose every model carries it cannot be the Warlord's unit unless a selected detachment names it for Warlord.
       */
      cannot_be_warlord?: boolean;
      /**
       * True when this model can be the army's Warlord although it is not a CHARACTER (e.g. a Warlord Titan). Without it, the Warlord must be a CHARACTER.
       */
      can_be_non_character_warlord?: boolean;
      /**
       * True when this model must be the army's Warlord if its unit is included (Supreme Commander, e.g. Roboute Guilliman). When an army includes several such units, one of them must be the Warlord.
       */
      is_supreme_commander?: boolean;
      base_size_mm?: BaseSize1;
      /**
       * Optional reference to a hull-shape entity giving this model's 2D collision polygon, used instead of the circular/oval base footprint. By convention a model carrying this should set `base_size_mm.shape` to "hull".
       */
      hull_shape_id?: EntityId | null;
      /**
       * Mutually exclusive whole-model loadout alternatives, expressed as named peers rather than deltas against default_weapon_ids. Each selected variant supplies one model's complete initial equipment multiset; repeated IDs preserve multiplicity. Compatible item-level wargear_options may transform that loadout but must satisfy the resulting variant's selection limits and all equipment budgets. When absent, models start with default_weapon_ids. When present, default_weapon_ids still governs base_loadout and is not replaced.
       *
       * @minItems 1
       */
      loadout_variants?: [
        {
          /**
           * The source peer's own model name (e.g. "Boy w/ Big shoota"). Unique within this model row.
           */
          name: string;
          /**
           * This variant's complete per-model equipment multiset. Every ID must be in the owning unit's weapon_ids or resolve to faction wargear. Repeated IDs mean multiple copies; an empty multiset is not a loadout.
           *
           * @minItems 1
           */
          weapon_ids: [EntityId, ...EntityId[]];
          /**
           * Ceiling on how many models of this row may take this variant, when the source states one on the variant itself. Shared and ratio-scaled ceilings live in `loadout_variant_budgets` instead.
           */
          max_count?: number;
        },
        ...{
          /**
           * The source peer's own model name (e.g. "Boy w/ Big shoota"). Unique within this model row.
           */
          name: string;
          /**
           * This variant's complete per-model equipment multiset. Every ID must be in the owning unit's weapon_ids or resolve to faction wargear. Repeated IDs mean multiple copies; an empty multiset is not a loadout.
           *
           * @minItems 1
           */
          weapon_ids: [EntityId, ...EntityId[]];
          /**
           * Ceiling on how many models of this row may take this variant, when the source states one on the variant itself. Shared and ratio-scaled ceilings live in `loadout_variant_budgets` instead.
           */
          max_count?: number;
        }[]
      ];
      /**
       * Caps over how many variant selections this model row may make, counting SELECTED VARIANTS rather than final weapon ids (two variants sharing a weapon must not charge each other's allowance). A singleton `variant_names` is an individual cap, several names a shared pool, and intersecting budgets a ratio plus a hard ceiling. The selected count across `variant_names` must not exceed `floor(scope_model_count * count / per_models)`, `count * floor(scope_model_count / per_models)` when `stepped`, or simply `count` when `per_models` is 0.
       *
       * @minItems 1
       */
      loadout_variant_budgets?: [
        {
          /**
           * The `loadout_variants[].name` values sharing this allowance. Every name must exist in this same model row.
           *
           * @minItems 1
           */
          variant_names: [string, ...string[]];
          count: number;
          /**
           * Models required per `count` selections. 0 means the flat limit `count`, independent of squad size.
           */
          per_models: number;
          /**
           * Which model count scales the allowance: the whole unit, or just this model row.
           */
          scope: "unit" | "model-row";
          /**
           * When true, the allowance grows only per full block of `per_models` models: `count * floor(scope_model_count / per_models)` ("for every 5 models, up to 2" is 2 at 5-9 models and 4 at 10). Absent or false, it is the proportional `floor(scope_model_count * count / per_models)`. Meaningless when `per_models` is 0.
           */
          stepped?: boolean;
        },
        ...{
          /**
           * The `loadout_variants[].name` values sharing this allowance. Every name must exist in this same model row.
           *
           * @minItems 1
           */
          variant_names: [string, ...string[]];
          count: number;
          /**
           * Models required per `count` selections. 0 means the flat limit `count`, independent of squad size.
           */
          per_models: number;
          /**
           * Which model count scales the allowance: the whole unit, or just this model row.
           */
          scope: "unit" | "model-row";
          /**
           * When true, the allowance grows only per full block of `per_models` models: `count * floor(scope_model_count / per_models)` ("for every 5 models, up to 2" is 2 at 5-9 models and 4 at 10). Absent or false, it is the proportional `floor(scope_model_count * count / per_models)`. Meaningless when `per_models` is 0.
           */
          stepped?: boolean;
        }[]
      ];
    }[]
  ];
  /**
   * The discrete buildable squad sizes (GW's per-datasheet unit-composition rows). Each tier gives a per-model count range; a legal squad must match exactly one tier. When absent, the squad is treated as a single implicit tier equal to `models[]`. The top-level `models[]` min/max are the aggregate envelope (min-of-mins / max-of-maxes) across the tiers, so consumers that read only `models[]` still see the full range.
   *
   * @minItems 1
   */
  tiers?: [
    {
      /**
       * One entry per top-level `models[]` row, matched by `name`, giving this tier's count range for that model type.
       *
       * @minItems 1
       */
      models: [
        {
          name: string;
          min: number;
          max: number;
        },
        ...{
          name: string;
          min: number;
          max: number;
        }[]
      ];
    },
    ...{
      /**
       * One entry per top-level `models[]` row, matched by `name`, giving this tier's count range for that model type.
       *
       * @minItems 1
       */
      models: [
        {
          name: string;
          min: number;
          max: number;
        },
        ...{
          name: string;
          min: number;
          max: number;
        }[]
      ];
    }[]
  ];
  /**
   * Model types a rule adds to the unit during the battle (Split adds Blue and Brimstone Horrors to Pink Horrors). A list never contains them, so they take no part in models, tiers or loadout; GW's data lists them as model rows capped at 0. Each carries the gear a newly added model of its type has.
   */
  added_models?: {
    name: string;
    /**
     * The unit profile holding this model type's characteristics, when the unit has one.
     */
    profile_name?: string;
    /**
     * The model type's keywords.
     */
    keywords: string[];
    /**
     * The equipment a newly added model of this type carries.
     */
    default_weapon_ids: EntityId[];
  }[];
  /**
   * The unit's wargear rules in the structure of GW's Munitorum Field Manual data, keyed by repo item ids and model names; a name several rows of `models` share is written `name#k` for the k-th of them. Each model makes `picks` choices from every slot on its model row (or takes its alternate slot instead of all of them); limits cap the unit's choices; uniform sets make every model on a row carry the same main option. Absent for units the MFM does not cover.
   */
  loadout?: {
    /**
     * The default unit: for each model row, its model count and the unit-wide copies of each item. A row without `model` holds wargear the unit takes once.
     */
    stock: {
      model?: string;
      models: number;
      items: Items;
      /**
       * The app lists this row's models one by one, each with its own widgets, so a checkbox on the row is one per model rather than one for the row.
       */
      individual?: true;
    }[];
    /**
     * What one model of a row carries when added beyond the default unit.
     */
    templates: ModelItems[];
    /**
     * Per-model choice menus. A model's wargear is the union of its picks across its row's slots.
     */
    slots: {
      /**
       * The model row the slot belongs to; absent for a slot the unit fills once.
       */
      model?: string;
      /**
       * Choices each model makes from this slot.
       */
      picks: number;
      /**
       * Whether one choice can be picked more than once.
       */
      repeats: boolean;
      /**
       * A model takes this slot instead of every non-alternate slot on its row.
       */
      alternate: boolean;
      /**
       * @minItems 1
       */
      choices: [Items, ...Items[]];
    }[];
    /**
     * Caps on how many of a set of choices the unit may take, counted on the unit's item copies.
     */
    limits: {
      /**
       * The model row whose copies count; absent to count the whole unit's.
       */
      model?: string;
      /**
       * The cap is the `choices` of the breakpoint with the largest `models` at or below the unit's model count, or 0 when none is.
       *
       * @minItems 1
       */
      breakpoints: [
        {
          models: number;
          choices: number;
          /**
           * How many times one choice may be taken; absent for no limit.
           */
          per_choice?: number;
        },
        ...{
          models: number;
          choices: number;
          /**
           * How many times one choice may be taken; absent for no limit.
           */
          per_choice?: number;
        }[]
      ];
      /**
       * @minItems 1
       */
      choices: [Items, ...Items[]];
    }[];
    /**
     * The app's wargear widgets: one entry per option it shows on a model row (or for the unit, when `model` is absent), with the item the option adds, its input and its default copies. A checkbox is taken at most once, so a row whose every option for an item is a checkbox carries at most that many copies of it (or its stock copies, when more). A row the default unit has at most one model of, whose stock options are all checkboxes, shows its widgets per model, so its caps scale with its model count.
     */
    options: {
      model?: string;
      id: EntityId;
      input: "checkbox" | "stepper";
      /**
       * Copies of the item the default unit's row takes through this option.
       */
      default: number;
    }[];
    /**
     * Every model on the row (or in the unit, when `model` is absent) that takes no substitute carries the same main option.
     */
    uniform: {
      model?: string;
      /**
       * @minItems 1
       */
      choices: [
        {
          items: Items;
          substitute: boolean;
        },
        ...{
          items: Items;
          substitute: boolean;
        }[]
      ];
    }[];
  };
  game_version: GameVersionReference;
  game_modes?: GameModes4;
}
/**
 * This model's base. Absent when no base could be resolved for the model.
 */
export interface BaseSize1 {
  shape: "round" | "oval" | "flying-base" | "hull" | "unique";
  diameter?: number;
  width?: number;
  length?: number;
  /**
   * Flying-base size class, when 'shape' is 'flying-base'.
   */
  size?: "small" | "large";
  /**
   * True when the entry is provisional/guessed (e.g. a category without authoritative dimensions) and should be revisited.
   */
  draft?: boolean;
}
/**
 * Catalog entry for a universal unit ability (a 'Core ability' in the rulebook: Deep Strike, Scouts X", Feel No Pain X+, Deadly Demise X, etc.). These are the unit-side counterpart of weapon-keyword.schema.json — community-authored mechanic labels, not reproduced rules text. A unit references a parameterised instance from its `ability_ids` (e.g. `scouts-6`); this catalog records the value-agnostic definition keyed by base id (e.g. `scouts`). The optional `effect` describes the mechanic in the Ability DSL; null when the behaviour is modelled per-faction in enrichment data rather than here.
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "unit-keyword".
 */
export interface UnitKeyword {
  id: EntityId;
  name: string;
  /**
   * Parameter keys that must be supplied at each reference site (e.g. Scouts 6" → ['value']). Empty for abilities that take no number (Deep Strike, Infiltrators, Stealth).
   *
   * @maxItems 1
   */
  required_parameters: [] | ["value"];
  /**
   * Mechanical effect of this ability. Null when the behaviour is authored per-faction in the enrichment Ability DSL rather than centrally here — engines resolve the per-faction record.
   */
  effect: AbilityEffect1 | null;
  game_version: GameVersionReference;
}
/**
 * A unit datasheet entry with stat profiles and point costs.
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "unit".
 */
export interface Unit {
  id: EntityId;
  external_refs?: ExternalReferenceList;
  name: string;
  /**
   * Alternate names this unit is known by (e.g. spelling variants in other tools' roster exports). Consulted by name lookup so an import matches despite a spelling difference; never displayed.
   */
  aliases?: string[];
  faction_id: EntityId;
  /**
   * Battlefield role from the datasheet header. Unit types (Infantry, Vehicle, etc.) belong in keywords.
   */
  role?: "character" | "battleline" | "dedicated-transport" | "fortification" | "allied" | "epic-hero";
  /**
   * Character attachment role (11e). 'support' implies the unit is only legal when attached to a host unit (cannot be taken solo); 'leader' is valid as a standalone list entry. null/absent for non-attaching units.
   */
  attachment_role?: ("leader" | "support") | null;
  /**
   * @minItems 1
   */
  profiles: [
    {
      /**
       * Profile name (e.g., 'Wounded' for degrading)
       */
      name?: string;
      /**
       * Move in inches. Null where the datasheet prints "-" (an aircraft, a fortification).
       */
      M: StatValue | null;
      T: number;
      W: number;
      Sv: number;
      invuln_sv?: number | null;
      /**
       * Attack-scoped invulnerable save that applies only to ranged attacks.
       */
      invuln_sv_ranged?: number | null;
      /**
       * Attack-scoped invulnerable save that applies only to melee attacks.
       */
      invuln_sv_melee?: number | null;
      Ld: number;
      /**
       * Objective Control. Null where the datasheet prints "-" (an aircraft, a fortification).
       */
      OC: number | null;
      [k: string]: unknown;
    },
    ...{
      /**
       * Profile name (e.g., 'Wounded' for degrading)
       */
      name?: string;
      /**
       * Move in inches. Null where the datasheet prints "-" (an aircraft, a fortification).
       */
      M: StatValue | null;
      T: number;
      W: number;
      Sv: number;
      invuln_sv?: number | null;
      /**
       * Attack-scoped invulnerable save that applies only to ranged attacks.
       */
      invuln_sv_ranged?: number | null;
      /**
       * Attack-scoped invulnerable save that applies only to melee attacks.
       */
      invuln_sv_melee?: number | null;
      Ld: number;
      /**
       * Objective Control. Null where the datasheet prints "-" (an aircraft, a fortification).
       */
      OC: number | null;
      [k: string]: unknown;
    }[]
  ];
  points?: {
    /**
     * Lowest model count this tier's cost applies to. For a single-size tier this is the only size; for a GW range-priced tier (block pricing) it is the range floor and `models_max` is the ceiling. `baseUnitPoints` prices a squad at the highest `models` threshold its count reaches.
     */
    models: number;
    cost: number;
    /**
     * Inclusive upper model count for a range-priced tier (GW block pricing, e.g. Venatari Custodians are 4–6 models for 320). `models` is the range floor; every size in [models, models_max] costs `cost`. Absent when the tier prices a single size (equivalent to models_max == models).
     */
    models_max?: number;
    /**
     * 11e per-army-ordinal pricing: the first army-copy count (1-based) this tier's cost applies to. Absent (together with unit_count_max) means the cost applies to every copy — the common case. Present only for datasheets the MFM prices by how many you have taken (e.g. 'your 1st-2nd units cost X, your 3rd+ unit costs Y').
     */
    unit_count_min?: number;
    /**
     * Inclusive upper army-copy count for this tier's band, or null for an open-ended top band ('3rd+ unit'). Absent when unit_count_min is absent.
     */
    unit_count_max?: number | null;
    [k: string]: unknown;
  }[];
  /**
   * 11e: alternate point costs that apply only when this unit is included in a host army of another faction (e.g. an Agents of the Imperium unit allied into any IMPERIUM army). Each entry mirrors a `points` tier but is scoped to a `host_faction`. Absent for the common case where the unit costs the same everywhere; consumers that don't model allied pricing read `points` (the native cost) and ignore this.
   */
  allied_points?: {
    /**
     * Kebab-case identifier
     */
    host_faction: string;
    models: number;
    cost: number;
    models_max?: number;
    unit_count_min?: number;
    unit_count_max?: number | null;
  }[];
  /**
   * 11e: point costs that replace the unit's other tiers while a named detachment is selected (e.g. a C'tan Shard costs more under Pantheon of Woe; an Officio Assassinorum unit under Veiled Blade Elimination Force). Each entry mirrors a `points` tier scoped to a `detachment_id`. When any entry names a selected detachment, those entries are the tier table; otherwise they are ignored. Absent for the common case.
   */
  detachment_pricing?: {
    /**
     * Kebab-case identifier
     */
    detachment_id: string;
    models: number;
    cost: number;
    models_max?: number;
    unit_count_min?: number;
    unit_count_max?: number | null;
  }[];
  /**
   * True when point costs are carried over provisionally (e.g. seeded from a prior edition during migration) and not yet confirmed against the current dataslate.
   */
  points_provisional?: boolean;
  /**
   * Per-item MFM wargear prices that the option-level `additional_cost` on wargear-option records cannot express: priced default-loadout items (e.g. a Terminator Assault Squad's thunder hammers, which are the default with only a swap-away option to hang a cost on) and heterogeneous choice groups where only some items in a group cost points. Each entry charges `cost` points for every copy of `item_id` in the unit's FINAL loadout (defaults included). Additive and optional — a consumer that ignores it prices this wargear as free, exactly as before. Sourced authoritatively from the MFM dump (`wargear_option.points`).
   */
  wargear_costs?: {
    /**
     * Kebab-case identifier
     */
    item_id: string;
    /**
     * Points charged per copy of `item_id` present in the final loadout.
     */
    cost: number;
  }[];
  keywords?: KeywordList;
  faction_keywords?: KeywordList;
  /**
   * Keywords granted to this unit only when roster construction satisfies the source condition. Conditions are conjunctive within an entry; entries are independent grants.
   */
  conditional_keywords?: {
    keyword: Keyword;
    required_detachment_id?: EntityId | null;
    required_faction_keyword?: Keyword | null;
    /**
     * Kebab-case identifier
     */
    choice_group?: string;
  }[];
  /**
   * Faction keywords whose armies are barred from taking this otherwise-generic unit. Used where the game removes a generic unit from a specific sub-faction without printing a replacement (e.g. Black Templars cannot field Librarians; Deathwatch cannot field the generic Tactical Squad). An army may take this unit only if none of its faction keywords appear here. Absent/empty = available to every keyword-eligible army. Distinct from `faction_keywords`, which is the positive access list; this is the negative one for the rare exclusions a flat shared pool cannot otherwise express.
   */
  excluded_faction_keywords?: KeywordList | null;
  /**
   * The unit's representative base (the most-numerous model's base). Mixed-model units carry the full per-model breakdown in unit-composition; this top-level value is a convenience for consumers that need a single base.
   */
  base_size_mm?: BaseSize | null;
  model_count?: {
    min: number;
    max: number;
    [k: string]: unknown;
  };
  /**
   * The most models the unit may contain, across all of its composition rows. It caps a composition whose row maxima sum higher (Corsair Voidscarred: 10 models although its rows allow 13).
   */
  max_model_count?: number;
  weapon_ids?: EntityId[];
  /**
   * The abilities the unit's datasheet prints: an ability id, or an object for a rated rule ({id, value}: Deadly Demise D3, Feel No Pain 5+, Scouts 9", Firing Deck 2, whose record reads the value through {rating: true}) or for the ability a wargear item prints ({id, wargear}: the unit's default wargear that carries it).
   */
  ability_ids?: (EntityId | UnitAbilityRef)[];
  /**
   * Limited-wargear squad allowances the per-weapon bounds cannot express: a GW `limited_wargear_choice_set` that is either (a) SHARED across several weapons (a 'for every N models, one model can take one of A/B/C' line) or (b) a FLAT per-unit cap ('up to 1 per unit'). A loadout is legal only if the summed count of a budget's items is at most the cap: `floor(model_count * count / per_models)` for a ratio, or just `count` when `per_models` is 0 (a flat per-unit cap). Single-weapon per-N allowances are NOT budgets — the per-weapon bounds already model them (they correctly sum a weapon's capacity across the model types that may take it).
   */
  wargear_budgets?: {
    /**
     * @minItems 1
     */
    items: [EntityId, ...EntityId[]];
    count: number;
    /**
     * Models per `count` allowance; 0 means a flat per-unit cap of `count` (independent of squad size).
     */
    per_models: number;
    /**
     * Optional per-item sub-cap: at most this many copies of any SINGLE item in the set — `floor(model_count * duplicate_limit / per_models)` for a ratio, or `duplicate_limit` when `per_models` is 0. Absent means the shared `count` cap is the only bound (any one item may fill the whole allowance).
     */
    duplicate_limit?: number;
  }[];
  transport_capacity?: {
    capacity: number;
    keyword_restrictions?: KeywordList | null;
    exclusion_keywords?: KeywordList | null;
    /**
     * Models that take up more than one space: a model with any of the keywords takes up `spaces` spaces of the capacity.
     *
     * @minItems 1
     */
    space_costs?: [
      {
        keywords: KeywordList;
        spaces: number;
      },
      ...{
        keywords: KeywordList;
        spaces: number;
      }[]
    ];
  } | null;
  game_version: GameVersionReference;
  is_legend?: boolean;
  game_modes?: GameModes5;
}
/**
 * An item-level weapon/wargear swap, addition, or choice available to models within a unit. An option transforms a model's default or selected whole-model loadout only when its model constraints and replacement prerequisites are satisfied. Whole-model alternatives belong in the composition's loadout_variants; applying an option must not bypass the resulting variant's selection limits or the unit's equipment budgets.
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "wargear-option".
 */
export interface WargearOption {
  id: EntityId;
  unit_id: EntityId;
  /**
   * Kebab-case identifier
   */
  faction_id: string;
  model_constraint?: {
    model_name?: string;
    per_n_models?: number;
    max_count?: number;
    /**
     * When true, every model in the unit may take the option ('Any number of models can each ...'). Mutually exclusive in spirit with `per_n_models`.
     */
    any_number?: boolean;
  } | null;
  /**
   * Weapon or wargear IDs removed from the model. Omit for a pure add-on (the option only equips new wargear).
   *
   * @minItems 1
   */
  replaces?: [EntityId, ...EntityId[]];
  /**
   * Weapon or wargear IDs added to the model — all of them. Exactly one of `replacement` / `replacement_choice` is present.
   *
   * @minItems 1
   */
  replacement?: [EntityId, ...EntityId[]];
  /**
   * A choice of replacements ('one of the following'): pick exactly one inner group; each group's IDs are all added together. Exactly one of `replacement` / `replacement_choice` is present.
   *
   * @minItems 2
   */
  replacement_choice?: [[EntityId, ...EntityId[]], [EntityId, ...EntityId[]], ...[EntityId, ...EntityId[]][]];
  is_free?: boolean;
  additional_cost?: number | null;
  game_version: GameVersionReference;
  game_modes?: GameModes6;
}
/**
 * A non-weapon item a model may carry — an icon, attachment, or other piece of equipment with no weapon profile. Weapons live in weapon.schema.json; this entity exists so wargear-option swaps and add-ons can reference equipment that is not a weapon.
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "wargear".
 */
export interface Wargear {
  id: EntityId;
  external_refs?: ExternalReferenceList;
  name: string;
  category?: string | null;
  game_version: GameVersionReference;
}
/**
 * Catalog entry for a weapon keyword (Lethal Hits, Sustained Hits N, Anti-X N+, etc.). Each weapon profile references entries here via {keyword_id, parameters?} instead of carrying free-text strings. The optional `effect` describes the keyword's game mechanic in the Ability DSL; null when the behaviour is faction-specific flavour not yet modelled.
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "weapon-keyword".
 */
export interface WeaponKeyword {
  id: EntityId;
  name: string;
  /**
   * Parameter keys that must be supplied at each reference site, in the order they would appear in a printed datasheet (e.g. Anti-INFANTRY 4+ → ['target_keyword', 'threshold']).
   *
   * @maxItems 3
   */
  required_parameters:
    | []
    | ["value" | "target_keyword" | "threshold"]
    | ["value" | "target_keyword" | "threshold", "value" | "target_keyword" | "threshold"]
    | [
        "value" | "target_keyword" | "threshold",
        "value" | "target_keyword" | "threshold",
        "value" | "target_keyword" | "threshold"
      ];
  /**
   * Additional parameter keys accepted when the granting rule supplies them. Omission never invents a rating.
   *
   * @maxItems 3
   */
  optional_parameters?:
    | []
    | ["value" | "target_keyword" | "threshold"]
    | ["value" | "target_keyword" | "threshold", "value" | "target_keyword" | "threshold"]
    | [
        "value" | "target_keyword" | "threshold",
        "value" | "target_keyword" | "threshold",
        "value" | "target_keyword" | "threshold"
      ];
  /**
   * Mechanical effect of this keyword. Null when the behaviour is faction-specific flavour not yet expressible in the DSL — engines treat such references as no-op buffs and may surface them as 'cannot auto-apply'.
   */
  effect: AbilityEffect1 | null;
  game_version: GameVersionReference;
}
/**
 * A weapon entry with one or more stat profiles (e.g., standard and overcharge modes).
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "weapon".
 */
export interface Weapon {
  id: EntityId;
  external_refs?: ExternalReferenceList;
  name: string;
  type: "ranged" | "melee";
  /**
   * Kebab-case identifier
   */
  faction_id?: string;
  /**
   * @minItems 1
   */
  profiles: [
    {
      name: string;
      range?: number | ("Melee" | "N/A");
      stats: {
        A: StatValue;
        BS?: number | null;
        WS?: number | null;
        S: StatValue;
        AP: number;
        D: StatValue;
        [k: string]: unknown;
      };
      /**
       * References into the weapon-keyword catalog. Each entry names the catalog id and supplies parameter values.
       */
      keywords?: WeaponKeywordRef[];
      /**
       * Target legality for this profile. Distinct from Anti and other effects that modify attacks after a legal target is selected.
       */
      target_restrictions?: {
        required_keywords_any?: KeywordList15;
        excluded_keywords?: KeywordList16;
      } | null;
    },
    ...{
      name: string;
      range?: number | ("Melee" | "N/A");
      stats: {
        A: StatValue;
        BS?: number | null;
        WS?: number | null;
        S: StatValue;
        AP: number;
        D: StatValue;
        [k: string]: unknown;
      };
      /**
       * References into the weapon-keyword catalog. Each entry names the catalog id and supplies parameter values.
       */
      keywords?: WeaponKeywordRef[];
      /**
       * Target legality for this profile. Distinct from Anti and other effects that modify attacks after a legal target is selected.
       */
      target_restrictions?: {
        required_keywords_any?: KeywordList15;
        excluded_keywords?: KeywordList16;
      } | null;
    }[]
  ];
  game_version: GameVersionReference;
  game_modes?: GameModes7;
}
/**
 * Community-authored structured representation of what a game ability does. NOT GW text.
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "ability".
 */
export interface AbilityDSLEntry {
  ability_id: EntityId;
  name: string;
  /**
   * The printed name of each option of the record's one choice effect, in option order ("Paragon of Hatred"). Present only on a record whose effect holds exactly one choice, with one name per option.
   *
   * @minItems 2
   */
  option_names?: [string, string, ...string[]];
  authored_by: ContributorRef;
  game_version: GameVersionReference;
  /**
   * SHA-256 of the NORMALISED printed rule this annotation was authored against — one-way, so the rule text itself stays outside this repository. Normalisation (defined once in tools/src/source-digest.ts) casefolds, folds Unicode, keeps the rule-significant operators + - = < > / % and replaces other punctuation with spaces, so reprint noise and quote style leave the digest unchanged while a changed value or an added condition changes it. Optional: absent means the source was never fingerprinted, which `npm run audit:source-digest` reports as untracked rather than current. Records source-content identity, not release history — consumers must not select, order or supersede abilities by it.
   */
  source_digest?: string;
  version?: DataslateVersion;
  /**
   * A seeded placeholder awaiting authoring: its effect is not the ability's mechanics. Removed when an authored effect replaces it.
   */
  stub?: true;
  supersedes?: DataslateVersion | null;
  unit_ids?: EntityId[];
  /**
   * Owning faction. Authored explicitly on faction/detachment-scoped abilities; otherwise stamped at bundle time from the ability's data/enrichment/<faction>/ directory (records in the shared _core pool stay null). Enables faction-scoped resolution of a unit's ability_ids so an ability_id shared across factions resolves to the unit's own faction's copy rather than whichever faction bundled first.
   */
  faction_id?: EntityId | null;
  /**
   * The detachment a detachment-, enhancement- or stratagem-type ability belongs to. On a faction-type ability it names the Combat Patrol detachment whose box prints this copy of an army rule: the copy applies only in that detachment, where `interactions` entries of type `replaces` name the codex army rules it stands in for. Null on a codex army rule, which applies in every detachment except a Combat Patrol detachment whose `detachment_rule_ids` omit it.
   */
  detachment_id?: EntityId | null;
  ability_type?: "core" | "faction" | "detachment" | "unit" | "enhancement" | "stratagem";
  /**
   * How this ability interacts with the game flow — not a runtime predicate
   */
  behavior?: "passive" | "activated" | "reactive" | "aura";
  /**
   * The player chooses whether to use this ability, which has no trigger. Absent when the ability always applies, when a trigger decides when it is used, or for a Stratagem, which is always the player's choice.
   */
  optional?: true;
  effect: AbilityEffect1;
  trigger?: AbilityTrigger;
  scope: AbilityScope;
  usage?: AbilityUsage;
  /**
   * Static, human-curated keyword predicate naming which datasheet units this ability benefits, for roster-side highlighting. Null or absence means no resolvable scope; {} matches every unit. This projection is distinct from runtime effect conditions.
   */
  applies_to?: KeywordPredicate | null;
  interactions?: {
    ability_ref: EntityId;
    type: "conflicts-with" | "combos-with" | "superseded-by" | "requires" | "replaces";
    notes?: string;
    [k: string]: unknown;
  }[];
  disputed?: boolean;
  dispute_notes?: string;
  community_notes?: string;
}
/**
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "scope".
 */
export interface AbilityScope {
  duration: ScopeDuration;
}
/**
 * A single reactive trigger: an event family (`event`), who acted (`subject`, default this-unit; clock events have none), what the action was aimed at (`object`), which one (`filter`: the move, roll, Stratagem or ability), a spatial gate (`proximity`), an extra gate (`condition`, where phase and turn go), `optional` for 'you can' reactions, a CP `cost`, and the `window` a granted reaction stays open.
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "resource-action-menu-trigger".
 */
export interface Trigger1 {
  event: GameEvent;
  subject?: UnitRef;
  object?: UnitRef;
  filter?: EventFilter;
  /**
   * The event happened within range of `of` (default this-unit).
   */
  proximity?: {
    of?: UnitRef;
    range: RangeRef;
  };
  condition?: AbilityDSLCondition1;
  optional?: boolean;
  cost?: {
    cp?: number;
  };
  window?: string;
  binds_event_variable?: string;
  /**
   * Binds the generated Miracle die identity from a resource-generation trigger; consumers refer only as {die_var: ID}.
   */
  binds_die_variable?: string;
  /**
   * Binds the total of the triggering roll (a Dark Pact's Leadership test) for a roll-total condition in the same reactive action. Internal only; never rendered.
   */
  binds_roll_variable?: string;
  /**
   * Binds the controller-selected Miracle die among those used in the triggering Act of Faith; consumers refer only as {die_var: ID}.
   */
  binds_selected_die_variable?: string;
  /**
   * The ability whose selection fired a `targets-selected {kind: ability}` trigger. Required there and allowed nowhere else.
   */
  source_ability?: {
    ability_id: EntityId;
    /**
     * A definite player: friendly or enemy (an owner other than any).
     */
    owner: "friendly" | "enemy" | "any";
    /**
     * All keywords required on the unit using the named source ability, not on the selected target.
     *
     * @minItems 1
     */
    keywords: [string, ...string[]];
  };
}
/**
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "named-region-source-gate".
 */
export interface NamedRegionSourceGate {
  filter: UnitFilter;
  range?: RangeRef;
}
/**
 * A named state carried by a specific objective marker: the state resolves when its ability-level trigger fires, and may clear itself. Distinct from `objective-tag`, which only marks the objective without carrying a resolution.
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "named-objective-state".
 */
export interface NamedObjectiveState {
  state_label: string;
  resolution: EffectNode;
  /**
   * How long an effect, a part or a designation lasts; resolution lasts only while resolving this activation; while-leading ends when the bearer stops leading; after-resolving ends after this activation resolves. The remaining values are phase, turn, battle-round, battle, explicit phase edges, attack-sequence, permanent, and domain-specific expiry windows.
   */
  clears?:
    | "phase"
    | "turn"
    | "battle-round"
    | "battle"
    | "until-next-command-phase"
    | "until-next-movement-phase"
    | "until-next-battle-round"
    | "until-start-next-turn"
    | "one-use"
    | "permanent"
    | "attack-sequence"
    | "resolution"
    | "while-leading"
    | "after-resolving"
    | "until-next-shooting-phase"
    | "until-end-of-your-next-turn"
    | "until-end-of-opponent-next-turn"
    | "until-end-of-next-turn"
    | "until-this-unit-has-shot"
    | "control-lost"
    | "until-end-of-your-next-fight-phase"
    | "until-end-of-your-next-shooting-phase"
    | "until-end-of-your-next-movement-phase"
    | "until-end-of-opponent-next-movement-phase"
    | "until-start-of-opponent-next-command-phase";
}
/**
 * A marker placed on the battlefield that persists after placement: matching units may set up near it, using it may consume it, and enemy proximity removes it. Distinct from `tracking-token`, which is a reminder co-located with a model rather than a placed battlefield object with its own lifecycle.
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "persistent-battlefield-marker-state".
 */
export interface PersistentBattlefieldMarkerState {
  marker_label: string;
  /**
   * Where the marker is placed at the moment the ability resolves.
   */
  placement: "bearer" | "bearer-unit" | "battlefield";
  setup_keywords?: KeywordList17;
  /**
   * Whether a single set-up use spends the marker.
   */
  consume?: "on-use" | "never";
  setup_within?: RangeRef;
  removed_by_enemy_within?: RangeRef;
}
/**
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "miracle-die-reference".
 */
export interface MiracleDieReference {
  die_var: string;
}
/**
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "interaction-flag".
 */
export interface InteractionFlag {
  ability_a: EntityId;
  ability_b: EntityId;
  interaction_type: "conflicts" | "combos" | "sequencing-dependent" | "stacks" | "does-not-stack" | "replaces";
  resolution?: string;
  faq_reference?: string;
  disputed?: boolean;
  game_version: GameVersionReference;
  authored_by?: ContributorRef;
  [k: string]: unknown;
}
/**
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "phase-mapping".
 */
export interface PhaseMapping {
  source_id: EntityId;
  source_type: SourceType;
  phases: PhaseList;
  game_version: GameVersionReference;
  authored_by?: ContributorRef;
  [k: string]: unknown;
}
/**
 * A faction's resource system (Miracle Dice, Pain tokens, Blessings dice pool, etc.).
 *
 * This interface was referenced by `0KdcBundledSchemas`'s JSON-Schema
 * via the `definition` "resource-pool".
 */
export interface ResourcePool {
  id: EntityId;
  name: string;
  faction_id: EntityId;
  pool_type: "token" | "dice-pool" | "counter";
  generation?: {
    condition: AbilityDSLCondition1;
    amount: StatValue;
    [k: string]: unknown;
  }[];
  max_size?: number | null;
  game_version: GameVersionReference;
}
