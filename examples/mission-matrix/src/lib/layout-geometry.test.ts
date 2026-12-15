import { describe, expect, it } from "vitest";
import { Dataset } from "@alpaca-software/40kdc-data";
import {
  diagramModel,
  facingAngle,
  formatKeystoneDistance,
  pieceRenderKey,
  placeGuideLabels,
  type PlacedLabel,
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
  it("rounds every piece to the nearest quarter inch, angled ones included", () => {
    expect(formatKeystoneDistance(15.92)).toBe("16″");
    expect(formatKeystoneDistance(16.13)).toBe("16.25″");
    expect(formatKeystoneDistance(16.54)).toBe("16.5″"); // an angled Battlemaster ruin
    expect(formatKeystoneDistance(20.71)).toBe("20.75″");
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

describe("diagramModel composed feature categories", () => {
  const ds = Dataset.embedded();

  it("populates dense/light categories for composed features", () => {
    const layout = ds.terrainLayouts.get("bm-disrupt-vs-assets-01")!;
    const { pieces, pieceCategories } = diagramModel(ds, layout);
    const features = pieces.filter((p) => p.piece_type === "feature");
    expect(features.length).toBeGreaterThan(0);
    for (const f of features) {
      expect(["dense", "light"]).toContain(pieceCategories.get(f.id ?? ""));
    }
  });
});

describe("placeGuideLabels", () => {
  const disjoint = (a: PlacedLabel, b: PlacedLabel): boolean =>
    Math.abs(a.x - b.x) >= (a.w + b.w) / 2 || Math.abs(a.y - b.y) >= (a.h + b.h) / 2;
  const inside = (l: PlacedLabel): boolean =>
    l.x - l.w / 2 >= 0 && l.x + l.w / 2 <= 44 && l.y - l.h / 2 >= 0 && l.y + l.h / 2 <= 60;

  it("separates labels whose lines share a midpoint", () => {
    // Two collinear 10" lines (a mirror layout's twins) → display x=22, y 0..10.
    const g = { from: { x: 0, y: 22 }, to: { x: 10, y: 22 }, text: "10\u2033", facingAngle: 0 };
    const [a, b] = placeGuideLabels([g, { ...g, text: "9\u2033" }]);
    expect(disjoint(a, b)).toBe(true);
    expect(inside(a) && inside(b)).toBe(true);
  });

  it("keeps a label on a short edge line inside the board", () => {
    // Board y 0..1 at x=30 → display x 44..43: the midpoint label would overhang the edge.
    const [l] = placeGuideLabels([{ from: { x: 30, y: 0 }, to: { x: 30, y: 1 }, text: "1\u2033", facingAngle: 0 }]);
    expect(inside(l)).toBe(true);
  });

  it("steps clear of an objective ring on its midpoint", () => {
    // Display line x 4..24 at y=30, objective ring (r 1.5) centred at its midpoint (14, 30).
    const [l] = placeGuideLabels(
      [{ from: { x: 30, y: 40 }, to: { x: 30, y: 20 }, text: "20\u2033", facingAngle: 0 }],
      [{ at: { x: 14, y: 30 }, r: 1.5 }],
    );
    expect(disjoint(l, { x: 14, y: 30, w: 3, h: 3 })).toBe(true);
    expect(Math.abs(l.y - 30)).toBeLessThan(0.01); // slid along its line, not off it
  });
});
