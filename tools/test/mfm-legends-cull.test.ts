import { describe, expect, it } from "vitest";

import { isShadowedLegend } from "../src/mfm/chapter-reprints.js";
import { dumpSlugSets, liveInDir } from "../src/mfm/legends-cull.js";
import { MfmDump } from "../src/mfm/loader.js";

// Fabricated datasheets; faction keywords are real so they route to real repo dirs.
const loc = (name: string) => ({ localisations: { en: { name } } });
function dump(): MfmDump {
  return new MfmDump({
    data: {
      faction_keyword: [
        { id: "fk-sm", parentFactionKeywordId: null, ...loc("Adeptus Astartes") },
        { id: "fk-sw", parentFactionKeywordId: "fk-sm", ...loc("Space Wolves") },
        { id: "fk-gk", parentFactionKeywordId: null, ...loc("Grey Knights") },
      ],
      publication: [
        { id: "p-sm-leg", factionKeywordId: "fk-sm", isLegends: true, isCombatPatrol: false, isCoreRules: false, ...loc("Legends SM") },
        { id: "p-sw", factionKeywordId: "fk-sw", isLegends: false, isCombatPatrol: false, isCoreRules: false, ...loc("Supplement SW") },
        { id: "p-gk", factionKeywordId: "fk-gk", isLegends: false, isCombatPatrol: false, isCoreRules: false, ...loc("Codex GK") },
      ],
      datasheet: [
        { id: "ds-tank-leg", publicationId: "p-sm-leg", isLegends: true, ...loc("Siege Tank") },
        { id: "ds-tank-gk", publicationId: "p-gk", isLegends: false, ...loc("Siege Tank") },
        { id: "ds-walker-sw", publicationId: "p-sw", isLegends: false, ...loc("Old Walker") },
        { id: "ds-walker-leg", publicationId: "p-sm-leg", isLegends: true, ...loc("Old Walker") },
      ],
    } as never,
  });
}

describe("Legends cull liveness", () => {
  const sets = dumpSlugSets(dump());
  it("keeps a Legends unit, apart from another faction's live datasheet of the same name", () => {
    expect(liveInDir({ id: "siege-tank", external_refs: [{ namespace: "mfm", id: "ds-tank-leg" }] }, "adeptus-astartes", sets)).toBe(true);
    expect(liveInDir({ id: "siege-tank" }, "adeptus-astartes", sets)).toBe(true);
    expect(liveInDir({ id: "siege-tank" }, "grey-knights", sets)).toBe(true);
  });

  it("drops a unit the dump prints in no book of its dir, even when another faction prints the name", () => {
    expect(liveInDir({ id: "siege-tank" }, "space-wolves", sets)).toBe(false);
    expect(liveInDir({ id: "gone-tank", external_refs: [{ namespace: "mfm", id: "ds-gone" }] }, "adeptus-astartes", sets)).toBe(false);
  });

  it("leaves out a Legends datasheet a live one in the same roster shadows", () => {
    const d = dump();
    expect(isShadowedLegend(d, d.byId("datasheet").get("ds-walker-leg")!)).toBe(true);
    expect(isShadowedLegend(d, d.byId("datasheet").get("ds-tank-leg")!)).toBe(false);
    expect(isShadowedLegend(d, d.byId("datasheet").get("ds-walker-sw")!)).toBe(false);
    expect(liveInDir({ id: "renamed-walker", external_refs: [{ namespace: "mfm", id: "ds-walker-leg" }] }, "adeptus-astartes", sets)).toBe(false);
  });

  it("keeps a supplement's unit filed under its parent roster's dir, by name or by live ref", () => {
    expect(liveInDir({ id: "old-walker" }, "adeptus-astartes", sets)).toBe(true);
    expect(liveInDir({ id: "renamed-walker", external_refs: [{ namespace: "mfm", id: "ds-walker-sw" }] }, "adeptus-astartes", sets)).toBe(true);
  });
});
