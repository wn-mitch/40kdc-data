import { describe, expect, it } from "vitest";

import { decodeMatchup, matchupFromHash, matchupLink } from "./share-link.js";
import { salvo } from "./store.svelte.js";

describe("a shared matchup", () => {
  it("reopens the matchup it was made from", () => {
    salvo.manualBuffsActive = new Set(["cover", "plus-one-hit"]);
    salvo.weaponCounts = { "allarus-custodians": { "castellan-axe": 2, "guardian-spear": 1 } };
    salvo.manualTarget = { ...salvo.manualTarget, modelCount: 7, fnp: 5 };
    salvo.scenario = { battleRound: 3 };
    const shared = salvo.toShared();
    const url = matchupLink("https://salvo.alpacasoft.dev/?x=1#old", shared);
    expect(url.startsWith("https://salvo.alpacasoft.dev/?x=1#m=")).toBe(true);

    const opened = matchupFromHash(new URL(url).hash)!;
    expect(opened).toEqual(shared);
    salvo.manualBuffsActive = new Set();
    salvo.weaponCounts = {};
    salvo.applyShared(opened);
    salvo.restoreTargetStats(opened);
    expect([...salvo.manualBuffsActive].sort()).toEqual(["cover", "plus-one-hit"]);
    expect(salvo.weaponCounts).toEqual({ "allarus-custodians": { "castellan-axe": 2, "guardian-spear": 1 } });
    expect(salvo.manualTarget).toMatchObject({ modelCount: 7, fnp: 5 });
    expect(salvo.scenario).toEqual({ battleRound: 3 });
  });

  it("ignores a fragment that is not a matchup", () => {
    expect(matchupFromHash("#projection")).toBeNull();
    expect(matchupFromHash("#m=not-a-token")).toBeNull();
    expect(decodeMatchup("")).toBeNull();
  });
});
