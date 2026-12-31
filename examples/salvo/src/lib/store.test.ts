import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import type { Roster } from "@alpaca-software/40kdc-data";

import { ds, salvo } from "./store.svelte.js";

/** Helbrecht leading Assault Intercessors in a Gladius Task Force, with a second detachment added. */
function list(): Roster {
  const roster = JSON.parse(readFileSync(new URL("../../../../conformance/roster/sm-leader-attached/expected.roster.json", import.meta.url), "utf8")) as Roster;
  const second = ds.detachments.all.find((d) => d.faction_id === "adeptus-astartes" && d.id !== "gladius-task-force" && d.detachment_points === 1)!;
  return { ...roster, detachments: [...roster.detachments, { ref: { id: second.id, raw_name: second.name, resolved: true, candidates: [] }, dp_cost: 1 }] };
}

describe("importing a list", () => {
  it("fields the attacker's detachments and its first unit with the unit the list attaches", () => {
    const roster = list();
    salvo.loadAttackerRoster(roster);
    expect(salvo.selectedFactionId).toBe("adeptus-astartes");
    expect(salvo.selectedDetachmentIds).toEqual(roster.detachments.map((d) => d.ref.id));
    expect(salvo.detachmentCap).toBe(3);
    // The list's leader joins its Bodyguard, which is the unit attacking.
    expect(salvo.selectedUnitId).toBe("assault-intercessor-squad");
    expect(salvo.attachedUnitIds).toEqual(["high-marshal-helbrecht"]);
    expect(salvo.memberModelCounts).toEqual({ "high-marshal-helbrecht": 1, "assault-intercessor-squad": 5 });
  });

  it("targets the defender's first unit, defended by its first detachment", () => {
    salvo.loadTargetRoster(list());
    expect(salvo.targetMode).toBe("roster");
    expect(salvo.targetUnitId).toBe("high-marshal-helbrecht");
    expect(salvo.defenderDetachmentId).toBe("gladius-task-force");
  });

  it("refuses a detachment past the detachment-point budget", () => {
    salvo.loadAttackerRoster(list());
    salvo.detachmentCap = salvo.detachmentPointsSpent + 1;
    const spare = ds.detachments.all.filter((d) => d.faction_id === "adeptus-astartes" && !salvo.selectedDetachmentIds.includes(d.id));
    const fits = spare.find((d) => salvo.detachmentPoints(d.id) === 1)!;
    salvo.setDetachment(fits.id, true);
    expect(salvo.selectedDetachmentIds).toContain(fits.id);
    const over = spare.find((d) => d.id !== fits.id)!;
    expect(salvo.canAddDetachment(over.id)).toBe(false);
    salvo.setDetachment(over.id, true);
    expect(salvo.selectedDetachmentIds).not.toContain(over.id);
  });
});
