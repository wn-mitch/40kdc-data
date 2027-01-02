import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describeContribution, summarizeBuffs, type Buff } from "../src/cruncher/index.js";

const CONFORMANCE = join(dirname(fileURLToPath(import.meta.url)), "../../conformance/describe-buffs");

interface DescribeBuffsCase {
  caseId: string;
  buffs: Buff[];
  expected: { descriptions: string[]; summary: string };
}

describe("describe-buffs conformance golden", () => {
  const cases = JSON.parse(readFileSync(join(CONFORMANCE, "cases.json"), "utf-8")) as DescribeBuffsCase[];

  it("ships cases", () => {
    expect(cases.length).toBeGreaterThan(0);
  });

  for (const c of cases) {
    it(`describes ${c.caseId}`, () => {
      expect(c.buffs.map((b) => describeContribution(b.contribution))).toEqual(c.expected.descriptions);
      expect(summarizeBuffs(c.buffs)).toBe(c.expected.summary);
    });
  }
});
