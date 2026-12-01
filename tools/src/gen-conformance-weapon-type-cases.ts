import { dslExpectation, withGates, type DslInput } from "./gen-conformance-cruncher-cases.js";

export const WEAPON_TYPE_GATE_CASE_PREFIX = "canonical/weapon-type-gate/";

/**
 * Fabricated re-rolls and roll modifiers scoped by `weapons.type`: each is gated to the phase its
 * weapons attack in, so a melee-only re-roll or a ranged-only modifier does not apply in the other.
 */
export function canonicalWeaponTypeGateCases() {
  const source = { kind: "ability", abilityId: "weapon-type-gate-example", abilityKind: "unit" } as const;
  const inputs: Array<{ id: string; effect: unknown; phase: "shooting" | "fight" }> = [
    { id: "reroll-melee", phase: "shooting", effect: { type: "re-roll", target: "this-unit", modifier: { roll: "hit", subset: "ones", weapons: { type: "melee" } } } },
    { id: "hit-mod-ranged", phase: "fight", effect: { type: "roll-modifier", target: "this-unit", modifier: { roll: "hit", operation: "add", value: 1, weapons: { type: "ranged" } } } },
    { id: "wound-mod-melee", phase: "shooting", effect: { type: "roll-modifier", target: "this-unit", modifier: { roll: "wound", operation: "add", value: 1, weapons: { type: "melee" } } } },
  ];
  return inputs.map((input) => withGates(dslExpectation({
    caseId: `${WEAPON_TYPE_GATE_CASE_PREFIX}${input.id}`,
    abilityId: source.abilityId,
    source,
    effect: input.effect,
    context: { phase: input.phase },
    perspective: "attacker",
  } satisfies DslInput)));
}
