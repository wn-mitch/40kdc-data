import { describe, expect, it } from "vitest";
import { Dataset } from "@alpaca-software/40kdc-data";
import {
  diagramModel,
  facingAngle,
  formatKeystoneDistance,
  pieceRenderKey,
} from "../../../_shared/layout-geometry.js";

// Real divider endpoints (board frame, 60×44) for the patterns whose facing
// behavior matters: the orthogonal pair locks in the unchanged baseline, the
// diagonal pair locks in the axis-snap (no more ~45° tilted labels).
const HAMMER = { from: { x: 30, y: 0 }, to: { x: 30, y: 44 } };
const DAWN = { from: { x: 0, y: 22 }, to: { x: 60, y: 22 } };
const CRUCIBLE = { from: { x: 15, y: 0 }, to: { x: 45, y: 44 } };
const SEARCH = { from: { x: 0, y: 0 }, to: { x: 60, y: 44 } };

describe("facingAngle", () => {
  it("hammer-and-anvil splits top/bottom in display (board left/right)", () => {
    expect(facingAngle(HAMMER, { x: 10, y: 22 })).toBe(180);
    expect(facingAngle(HAMMER, { x: 50, y: 22 })).toBe(0);
  });

  it("dawn-of-war splits left/right in display (board top/bottom)", () => {
    expect(facingAngle(DAWN, { x: 30, y: 10 })).toBe(-90);
    expect(facingAngle(DAWN, { x: 30, y: 34 })).toBe(90);
  });

  it("crucible-of-battle snaps its diagonal to a top/bottom split", () => {
    expect(facingAngle(CRUCIBLE, { x: 10, y: 22 })).toBe(180);
    expect(facingAngle(CRUCIBLE, { x: 50, y: 22 })).toBe(0);
  });

  it("search-and-destroy snaps its corner diagonal to a left/right split", () => {
    expect(facingAngle(SEARCH, { x: 30, y: 10 })).toBe(-90);
    expect(facingAngle(SEARCH, { x: 30, y: 34 })).toBe(90);
  });

  it("only ever returns the four axis-aligned angles", () => {
    const dividers = [HAMMER, DAWN, CRUCIBLE, SEARCH];
    for (const d of dividers) {
      for (let x = 5; x < 60; x += 10) {
        for (let y = 5; y < 44; y += 10) {
          expect([0, 90, -90, 180]).toContain(facingAngle(d, { x, y }));
        }
      }
    }
  });

  it("degenerate divider yields 0", () => {
    expect(
      facingAngle(
        { from: { x: 30, y: 22 }, to: { x: 30, y: 22 } },
        { x: 10, y: 10 },
      ),
    ).toBe(0);
  });
});

describe("formatKeystoneDistance", () => {
  it("rounds cardinally aligned pieces to the nearest quarter inch", () => {
    expect(formatKeystoneDistance(15.92, 0)).toBe("16″");
    expect(formatKeystoneDistance(16.13, 90)).toBe("16.25″");
    expect(formatKeystoneDistance(17.38, -90)).toBe("17.5″");
  });

  it("rounds rotated pieces to the nearest quarter inch for tape-measure readability", () => {
    expect(formatKeystoneDistance(15.92, 37)).toBe("16″");
    expect(formatKeystoneDistance(16.22, 153.01)).toBe("16.25″");
    expect(formatKeystoneDistance(21.33, 153.01)).toBe("21.25″");
  });
});

describe("diagramModel classifies empty areas", () => {
  const ds = Dataset.embedded();

  it("marks KOTC objectives (terrain:false) as empty, so they render as markers not terrain", () => {
    const kotc = ds.terrainLayouts.get("kotc-colosseum")!;
    const { pieceCategories } = diagramModel(ds, kotc);
    for (const id of [
      "obj-center",
      "obj-west",
      "obj-east",
      "obj-north",
      "obj-south",
    ]) {
      expect(pieceCategories.get(id)).toBe("empty");
    }
  });

  it("leaves 11e terrain-area objectives unclassified as empty", () => {
    const layout = ds.terrainLayouts.get("bm-take-vs-disrupt-02")!;
    const { pieceCategories } = diagramModel(ds, layout);
    const objectiveAreas = (layout.pieces ?? []).filter(
      (piece) => piece.is_objective,
    );

    expect(objectiveAreas.length).toBeGreaterThan(0);
    for (const piece of objectiveAreas) {
      expect(pieceCategories.get(piece.id!)).not.toBe("empty");
    }
  });
});

describe("resolved terrain piece render keys", () => {
  const ds = Dataset.embedded();

  it("remain unique when repeated templates reuse feature ids", () => {
    const layout = ds.terrainLayouts.get("bm-disrupt-vs-disrupt-01")!;
    const { pieces } = diagramModel(ds, layout);
    const rawIds = pieces.map((piece) => piece.id);
    const keys = pieces.map(pieceRenderKey);

    expect(rawIds.every((id) => id !== null)).toBe(true);
    expect(new Set(rawIds).size).toBe(rawIds.length);
    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe("diagramModel readability invariants across all Battlemaster layouts", () => {
  const ds = Dataset.embedded();
  const bmLayouts = ds.terrainLayouts.all.filter((l) => l.source === "battlemaster-11e");

  it("populates dense/light categories for composed features", () => {
    const layout = ds.terrainLayouts.get("bm-disrupt-vs-assets-01")!;
    const { pieces, pieceCategories } = diagramModel(ds, layout);
    const features = pieces.filter((p) => p.piece_type === "feature");
    expect(features.length).toBeGreaterThan(0);
    for (const f of features) {
      expect(["dense", "light"]).toContain(pieceCategories.get(f.id ?? ""));
    }
  });

  it("clamps all keystone labels inside the 44×60 display frame with zero overlaps", () => {
    for (const layout of bmLayouts) {
      const { guides } = diagramModel(ds, layout, { playerFacing: true });
      for (const g of guides) {
        expect(g.labelAt.x, `${layout.id} ${g.text}`).toBeGreaterThan(0);
        expect(g.labelAt.x, `${layout.id} ${g.text}`).toBeLessThan(44);
        expect(g.labelAt.y, `${layout.id} ${g.text}`).toBeGreaterThan(0);
        expect(g.labelAt.y, `${layout.id} ${g.text}`).toBeLessThan(60);
      }
      let overlaps = 0;
      for (let i = 0; i < guides.length; i += 1) {
        for (let j = i + 1; j < guides.length; j += 1) {
          const a = guides[i]!;
          const b = guides[j]!;
          const aw = Math.abs(a.facingAngle) === 90 ? 1.8 : a.text.length * 0.95;
          const ah = Math.abs(a.facingAngle) === 90 ? a.text.length * 0.95 : 1.8;
          const bw = Math.abs(b.facingAngle) === 90 ? 1.8 : b.text.length * 0.95;
          const bh = Math.abs(b.facingAngle) === 90 ? b.text.length * 0.95 : 1.8;
          if (
            Math.abs(a.labelAt.x - b.labelAt.x) < (aw + bw) / 2 &&
            Math.abs(a.labelAt.y - b.labelAt.y) < (ah + bh) / 2
          ) {
            overlaps += 1;
          }
        }
      }
      expect(overlaps, `${layout.id} has overlapping keystone labels`).toBe(0);
    }
  });
});
