import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";
import { compileLeaves, type CompileLeaf } from "../../src/semantic-authoring/compile.js";
import { currentFamilyVersion, normalizeFingerprintParameters } from "../../src/semantic-authoring/contracts.js";
import { checkEntry, entryWithMechanics } from "../../src/semantic-authoring/entries.js";
import { expectMutationCaught, forall, type Rng } from "./pbt.js";

const dataRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../../data/enrichment");

function loadBaseEntry(): Record<string, unknown> {
  const entries = JSON.parse(
    readFileSync(join(dataRoot, "adeptus-mechanicus", "abilities.json"), "utf8"),
  ) as Array<Record<string, unknown>>;
  const entry = entries.find((item) => item.ability_id === "control-edict-adeptus-mechanicus");
  if (!entry) throw new Error("Missing base ability fixture control-edict-adeptus-mechanicus");
  return entry;
}

const BASE_ENTRY = loadBaseEntry();

function makeLeaf(
  offset: number,
  role: string,
  familyId: string,
  parameters: Record<string, unknown>,
): CompileLeaf {
  const familyVersion = currentFamilyVersion(familyId);
  return {
    role,
    family_id: familyId,
    family_version: familyVersion,
    parameters: normalizeFingerprintParameters(familyId, parameters, familyVersion),
    start_byte: offset,
  };
}

function collectNodes(root: unknown, predicate: (node: Record<string, unknown>) => boolean): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  const walk = (v: unknown) => {
    if (!v || typeof v !== "object") return;
    if (Array.isArray(v)) {
      for (const item of v) walk(item);
      return;
    }
    const obj = v as Record<string, unknown>;
    if (predicate(obj)) out.push(obj);
    for (const child of Object.values(obj)) walk(child);
  };
  walk(root);
  return out;
}

describe("Property tests: ability semantics compilation", () => {
  it("preserves reviewed target, scope, range, and effect constraints for move-distance and reroll rules", () => {
    forall(
      "compile-preserves-effect-and-condition-facts",
      (rng: Rng) => ({
        kind: rng.pick(["move-distance", "reroll"] as const),
        moveTypes: rng.sample(["normal", "advance", "fall-back", "charge", "pile-in", "consolidation"] as const, rng.int(1, 2)),
        bonus: rng.int(1, 4),
        roll: rng.pick(["hit", "wound", "charge", "advance"] as const),
        subset: rng.pick(["ones", "all"] as const),
        leading: rng.bool(0.5),
      }),
      (c) => {
        const leaves: CompileLeaf[] = [];
        let off = 10;
        if (c.leading) {
          leaves.push(makeLeaf(off, "CONDITION", "leading-unit", { subject: "this-model", attachment: "leading" }));
          off += 10;
        }
        if (c.kind === "move-distance") {
          leaves.push(
            makeLeaf(off, "EFFECT", "move-distance", {
              subject: "this-unit",
              move_types: [...c.moveTypes],
              bonus: c.bonus,
            }),
          );
        } else {
          leaves.push(
            makeLeaf(off, "EFFECT", "reroll", {
              roll: c.roll,
              subset: c.subset,
              weapon_type: "all",
            }),
          );
        }

        const compiled = compileLeaves(leaves);
        expect(compiled.ok, compiled.ok ? "" : compiled.errors.join("; ")).toBe(true);
        if (!compiled.ok) return;

        const entry = entryWithMechanics(BASE_ENTRY, compiled.mechanics);
        const checked = checkEntry(entry);
        expect(checked.errors).toEqual([]);
        expect(checked.rendered_text?.length ?? 0).toBeGreaterThan(0);

        if (c.leading) {
          const attachConds = collectNodes(
            compiled.mechanics.effect,
            (n) => n.type === "attachment" && (n.parameters as Record<string, unknown>)?.role === "leading",
          );
          expect(attachConds.length).toBeGreaterThanOrEqual(1);
        }

        if (c.kind === "move-distance") {
          const mods = collectNodes(compiled.mechanics.effect, (n) => n.type === "move-modifier");
          expect(mods).toHaveLength(1);
          expect(mods[0]!.target).toBe("this-unit");
          expect((mods[0]!.modifier as Record<string, unknown>).distance_bonus).toBe(c.bonus);
          expect(checked.rendered_text).toContain(String(c.bonus));
        } else {
          const rerolls = collectNodes(compiled.mechanics.effect, (n) => n.type === "re-roll");
          expect(rerolls).toHaveLength(1);
          const mod = rerolls[0]!.modifier as Record<string, unknown>;
          expect(mod.roll).toBe(c.roll);
          expect(mod.subset ?? "all").toBe(c.subset);
        }
      },
      { trials: 80, seed: 0x248301 },
    );
  });

  it("preserves reviewed trigger timing, selection scope, range, and mortal-wound counts", () => {
    forall(
      "compile-preserves-timing-and-selection-range",
      (rng: Rng) => ({
        moveType: rng.pick(["normal", "advance", "charge"] as const),
        scope: rng.pick(["enemy", "friendly"] as const),
        distance: rng.pick([3, 6, 9, 12, 18, 24] as const),
        visible: rng.bool(0.5),
        count: rng.pick(["1", "D3", "D6"] as const),
      }),
      (c) => {
        const leaves: CompileLeaf[] = [
          makeLeaf(10, "EVENT", "event", {
            kind: "move-ended",
            owner: "friendly",
            move_types: [c.moveType],
          }),
          makeLeaf(20, "EVENT", "select-unit", {
            scope: c.scope,
            distance: "within",
            inches: c.distance,
            visible: c.visible,
          }),
          makeLeaf(30, "EFFECT", "mortal-wounds", {
            recipient: "that-unit",
            count: c.count,
          }),
        ];

        const compiled = compileLeaves(leaves);
        expect(compiled.ok, compiled.ok ? "" : compiled.errors.join("; ")).toBe(true);
        if (!compiled.ok) return;

        const entry = entryWithMechanics(BASE_ENTRY, compiled.mechanics);
        const checked = checkEntry(entry);
        expect(checked.errors).toEqual([]);
        expect(checked.rendered_text?.length ?? 0).toBeGreaterThan(0);

        // Trigger timing preserved
        const trigger = compiled.mechanics.trigger as Record<string, unknown> | undefined;
        expect(trigger?.event).toBe("move-ended");
        const filter = trigger?.filter as Record<string, unknown> | undefined;
        expect(filter?.move_types).toEqual([c.moveType]);

        // Selection scope, range, and visibility preserved
        const selectors = collectNodes(compiled.mechanics.effect, (n) => n.type === "select-units");
        expect(selectors).toHaveLength(1);
        const selFilter = (selectors[0]!.selector as Record<string, unknown>).filter as Record<string, unknown>;
        expect(selFilter.owner).toBe(c.scope);
        expect((selFilter.within as Record<string, unknown>)?.range).toEqual({ inches: c.distance });
        if (c.visible) {
          expect(selFilter.visible).toBeDefined();
        } else {
          expect(selFilter.visible).toBeUndefined();
        }

        // Mortal wound target and count preserved
        const mw = collectNodes(compiled.mechanics.effect, (n) => n.type === "mortal-wounds");
        expect(mw).toHaveLength(1);
        expect(mw[0]!.target).toBe("selected-unit");
        expect(String((mw[0]!.modifier as Record<string, unknown>).count)).toBe(c.count);
        expect(checked.rendered_text).toContain(`${c.distance}"`);
      },
      { trials: 60, seed: 0x248302 },
    );
  });

  it("catches deliberate mutations (changing compiled range by 1 inch)", () => {
    expectMutationCaught("mutate-compiled-range", () => {
      const expectedDistance = 12;
      const leaves: CompileLeaf[] = [
        makeLeaf(10, "EVENT", "event", { kind: "move-ended", owner: "friendly", move_types: ["charge"] }),
        makeLeaf(20, "EVENT", "select-unit", { scope: "enemy", distance: "within", inches: expectedDistance, visible: false }),
        makeLeaf(30, "EFFECT", "mortal-wounds", { recipient: "that-unit", count: "D3" }),
      ];
      const compiled = compileLeaves(leaves);
      expect(compiled.ok).toBe(true);
      if (!compiled.ok) return;
      const cloned = structuredClone(compiled.mechanics);
      const selectors = collectNodes(cloned.effect, (n) => n.type === "select-units");
      const selFilter = (selectors[0]!.selector as Record<string, unknown>).filter as Record<string, unknown>;
      // Mutate: shift range from 12" to 13"
      selFilter.within = { ...(selFilter.within as Record<string, unknown>), range: { inches: expectedDistance + 1 } };
      expect((selFilter.within as Record<string, unknown>).range).toEqual({ inches: expectedDistance });
    });
  });
});
