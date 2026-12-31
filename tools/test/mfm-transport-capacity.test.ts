/**
 * Contract tests for `parseTransportRule`: the closed set of transport sentences, keyword
 * segmentation against the dump vocabulary, and the sentences that must leave a unit unprojected.
 * The keywords and rule sentences are fabricated.
 */
import { describe, expect, it } from "vitest";
import { parseTransportRule } from "../src/mfm/transport-capacity.js";

const vocab = new Map(
  ["Iron Wardens", "Iron", "Infantry", "Jump Pack", "Brute", "Hulk Lord", "Stone Brother", "Character", "Walker"].map((label) => [
    label.toLowerCase(),
    label,
  ]),
);

describe("parseTransportRule — readable paragraphs", () => {
  it("segments a multi-word faction keyword by longest match and keeps markup out", () => {
    const p = parseTransportRule("This model has a <b>transport capacity</b> of 12 <k>IRON WARDENS INFANTRY</k> models.", vocab);
    expect(p).toEqual({ capacity: { capacity: 12, keyword_restrictions: ["Iron Wardens", "Infantry"] }, unparsed: [] });
  });

  it("unions the excluding list with every cannot-transport form", () => {
    const p = parseTransportRule(
      "This model has a transport capacity of 10 **IRON WARDENS INFANTRY** models (excluding **BRUTE** models). It cannot transport **Jump Pack/Walker** models or the **HULK LORD**.",
      vocab,
    );
    expect(p?.capacity).toEqual({ capacity: 10, keyword_restrictions: ["Iron Wardens", "Infantry"], exclusion_keywords: ["Brute", "Jump Pack", "Walker", "Hulk Lord"] });
  });

  it("reads a keyword printed in the other number", () => {
    const p = parseTransportRule("This model has a transport capacity of 6 Stone Brothers models. It cannot transport Brutes, Walker or Jump Pack models.", vocab);
    expect(p?.capacity).toEqual({ capacity: 6, keyword_restrictions: ["Stone Brother"], exclusion_keywords: ["Brute", "Walker", "Jump Pack"] });
  });

  it("reads each space-cost sentence, with or without 'up'", () => {
    const p = parseTransportRule(
      "This model has a transport capacity of 14 Iron Wardens Infantry models. Each Brute and Jump Pack model takes up the space of 2 models. Each Hulk Lord model takes the space of 4 models.",
      vocab,
    );
    expect(p?.capacity).toEqual({
      capacity: 14,
      keyword_restrictions: ["Iron Wardens", "Infantry"],
      space_costs: [
        { keywords: ["Brute", "Jump Pack"], spaces: 2 },
        { keywords: ["Hulk Lord"], spaces: 4 },
      ],
    });
  });

  it("reads only the paragraph that opens with the capacity sentence", () => {
    const p = parseTransportRule("This model has a transport capacity of 6 Iron Wardens Infantry models.\n\nAt the start of the battle, something unrelated happens.", vocab);
    expect(p?.capacity).toEqual({ capacity: 6, keyword_restrictions: ["Iron Wardens", "Infantry"] });
  });
});

describe("parseTransportRule — paragraphs left unprojected", () => {
  it("returns null when the rule has no transport paragraph", () => {
    expect(parseTransportRule("This model can do something else entirely.", vocab)).toBeNull();
  });

  it("refuses alternative keyword groups, which a flat all-of list cannot hold", () => {
    const p = parseTransportRule("This model has a transport capacity of 11 Iron Wardens Infantry or Hulk Lord models.", vocab);
    expect(p?.capacity).toBeNull();
    expect(p?.unparsed).toHaveLength(1);
  });

  it("refuses a compound capacity continued in another sentence", () => {
    const p = parseTransportRule("This model has a transport capacity of 12 Iron Wardens Infantry models.\rAnd 1 Walker models.", vocab);
    expect(p?.capacity).toBeNull();
  });

  it("refuses a capacity group with a word that is no keyword", () => {
    const p = parseTransportRule("This model has a transport capacity of 12 Iron Wardens Foot models.", vocab);
    expect(p?.capacity).toBeNull();
  });

  it("refuses an exclusion with a nested exception", () => {
    const p = parseTransportRule(
      "This model has a transport capacity of 12 Iron Wardens Infantry models. It cannot transport Brute models (excluding Hulk Lord models).",
      vocab,
    );
    expect(p?.capacity).toBeNull();
  });
});
