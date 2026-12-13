<script lang="ts">
  import type {
    DiagramDivider,
    DiagramGuide,
    DiagramMarker,
    DiagramZone,
    ResolvedPiece,
    Vec2,
  } from "./layout-geometry.js";
  import { pieceRenderKey, rendersAsWallsOnly } from "./layout-geometry.js";

  // Read-only GW-style terrain card: the resolved layout drawn portrait
  // (board rotated 90° CW, like the printed cards and the layout editor) with
  // deployment zones, the territory divider, composed walls, objective rings
  // with role indicators, authored keystone dimension lines, and a compact
  // legend. Pure presentation — derive props with `diagramModel` from
  // ./layout-geometry.
  let {
    pieces,
    pieceCategories = new Map(),
    zones = [],
    divider = null,
    markers = [],
    guides = [],
    showLegend = true,
  }: {
    pieces: ResolvedPiece[];
    pieceCategories?: Map<string, string>;
    zones?: DiagramZone[];
    divider?: DiagramDivider | null;
    markers?: DiagramMarker[];
    guides?: DiagramGuide[];
    showLegend?: boolean;
  } = $props();

  const BOARD = { width: 60, height: 44 };

  const pts = (vs: Vec2[]): string => vs.map((v) => `${v.x},${v.y}`).join(" ");
  /** Board (x,y) → display, matching translate(44,0) rotate(90), for upright labels. */
  const toDisplay = (b: Vec2): Vec2 => ({ x: BOARD.height - b.y, y: b.x });
  const categoryOf = (p: ResolvedPiece): string =>
    pieceCategories.get(p.id ?? "") ?? p.terrain_category ?? "";
  const roleLabel = (role?: string): string =>
    role === "center" ? "C" : role === "expansion" ? "N" : role === "home" ? "H" : "";
</script>

<div class="diagram-wrap">
  <svg class="diagram" viewBox="0 0 44 60" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Terrain layout card, 60 by 44 inch board shown portrait">
    <g transform="translate(44,0) rotate(90)">
      <rect x="0" y="0" width={BOARD.width} height={BOARD.height} class="bg" />

      {#each zones as z, i (z.player + i)}
        <polygon points={pts(z.points)} class="zone" style:fill={z.color ?? "#14b8a6"} style:stroke={z.color ?? "#14b8a6"} />
      {/each}

      <!-- 5" honor lines only: card-weight, not editor-weight -->
      {#each Array(BOARD.width / 5 + 1) as _, i (i)}
        <line x1={i * 5} y1="0" x2={i * 5} y2={BOARD.height} class="grid" />
      {/each}
      {#each Array(Math.floor(BOARD.height / 5) + 1) as _, i (i)}
        <line x1="0" y1={i * 5} x2={BOARD.width} y2={i * 5} class="grid" />
      {/each}

      {#if divider}
        <line x1={divider.from.x} y1={divider.from.y} x2={divider.to.x} y2={divider.to.y} class="divider" />
      {/if}

      {#each pieces as p, i (pieceRenderKey(p, i))}
        {#if !rendersAsWallsOnly(p)}
          <polygon points={pts(p.vertices)} class="piece {p.piece_type} {categoryOf(p)}" />
        {/if}
      {/each}

      {#each pieces as p, i (`walls:${pieceRenderKey(p, i)}`)}
        {#if p.walls && p.walls.length > 0}
          {@const cat = categoryOf(p)}
          {#each p.walls as w, wi (`${i}:${wi}`)}
            <polyline
              points={pts(w.points)}
              class="wall {cat}"
              stroke-width={Math.max(w.thickness ?? 0.28, 0.34)}
            />
          {/each}
        {/if}
      {/each}

      {#each markers as m, i (i)}
        <circle cx={m.at.x} cy={m.at.y} r="1.5" class="obj-ring {m.role ?? ''}" />
        {#if !roleLabel(m.role)}
          <circle cx={m.at.x} cy={m.at.y} r="0.25" class="obj-dot {m.role ?? ''}" />
        {/if}
      {/each}

      {#each guides as g, i (i)}
        <line x1={g.from.x} y1={g.from.y} x2={g.to.x} y2={g.to.y} class="keystone" />
        <circle cx={g.to.x} cy={g.to.y} r="0.32" class="keystone-dot" />
      {/each}
    </g>

    <!-- upright labels (the svg itself is not rotated) -->
    <g>
      {#if divider}
        {#each divider.badges as b, i (i)}
          {@const d = toDisplay(b.at)}
          <circle cx={d.x} cy={d.y} r="1.4" class="badge" style:fill={b.color} />
          <text x={d.x} y={d.y} class="badge-text">{b.player}</text>
        {/each}
      {/if}
      {#each markers as m, i (`ml:${i}`)}
        {@const label = roleLabel(m.role)}
        {#if label}
          {@const d = toDisplay(m.at)}
          <text x={d.x} y={d.y} class="obj-label {m.role ?? ''}">{label}</text>
        {/if}
      {/each}
      {#each guides as g, i (i)}
        {@const d = g.labelAt ?? toDisplay(g.mid)}
        <!-- facingAngle turns the label toward its owning player (0 = upright) -->
        <text x={d.x} y={d.y} transform="rotate({g.facingAngle}, {d.x}, {d.y})" class="keystone-label">{g.text}</text>
      {/each}
    </g>
  </svg>

  {#if showLegend}
    <div class="legend" aria-label="Terrain legend">
      <span class="legend-item"><span class="swatch swatch-area"></span>Area</span>
      <span class="legend-item"><span class="swatch swatch-dense"></span>Dense wall</span>
      <span class="legend-item"><span class="swatch swatch-light"></span>Light / low</span>
      <span class="legend-item"><span class="swatch swatch-obj"></span>Obj (C/N/H)</span>
      <span class="legend-item"><span class="swatch swatch-dim"></span>Dim (¼″)</span>
    </div>
  {/if}
</div>

<style>
  .diagram-wrap {
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
    width: 100%;
  }
  .diagram {
    display: block;
    width: 100%;
    height: auto;
    border: 1px solid #66666f; /* --color-border-strong */
    border-radius: 4px;
    background: oklch(0.87 0.008 220);
  }
  .bg {
    fill: oklch(0.87 0.008 220);
  }
  .zone {
    fill-opacity: 0.14;
    stroke-opacity: 0.45;
    stroke-width: 0.18;
  }
  .grid {
    stroke: oklch(0.79 0.01 220);
    stroke-width: 0.07;
  }
  .divider {
    stroke: oklch(0.45 0.02 235);
    stroke-width: 0.16;
    stroke-dasharray: 0.9 0.6;
  }
  .piece {
    stroke-width: 0.18;
  }
  .piece.area {
    fill: oklch(0.62 0.13 250 / 0.24);
    stroke: oklch(0.56 0.15 250);
  }
  .piece.feature {
    fill: oklch(0.74 0.14 75 / 0.48);
    stroke: oklch(0.62 0.15 75);
  }
  .piece.feature.dense {
    fill: oklch(0.66 0.14 150 / 0.44);
    stroke: oklch(0.45 0.16 150);
  }
  .piece.feature.light {
    fill: oklch(0.75 0.14 75 / 0.48);
    stroke: oklch(0.58 0.15 70);
  }
  .wall {
    fill: none;
    stroke: oklch(0.32 0.04 250);
    stroke-linecap: round;
    stroke-linejoin: round;
    pointer-events: none;
  }
  .wall.dense {
    stroke: oklch(0.36 0.15 152);
  }
  .wall.light {
    stroke: oklch(0.54 0.16 68);
    stroke-dasharray: 0.55 0.3;
  }
  /* Empty area (terrain: false) — e.g. a 10th-ed objective marker on open
     ground: a dashed ring in the objective colour, never a terrain fill.
     Placed after .piece.area so it wins the equal-specificity override. */
  .piece.empty {
    fill: none;
    stroke: oklch(0.4 0.02 235);
    stroke-width: 0.16;
    stroke-dasharray: 0.45 0.3;
  }
  .obj-ring {
    fill: oklch(0.96 0.004 220 / 0.55);
    stroke: oklch(0.36 0.03 245);
    stroke-width: 0.18;
    stroke-dasharray: 0.45 0.3;
  }
  .obj-ring.center {
    stroke: oklch(0.48 0.16 55);
    stroke-dasharray: none;
  }
  .obj-ring.expansion {
    stroke: oklch(0.44 0.14 210);
  }
  .obj-ring.home {
    stroke: oklch(0.38 0.04 255);
  }
  .obj-dot {
    fill: oklch(0.36 0.03 245);
  }
  .obj-label {
    fill: oklch(0.28 0.04 250);
    font-size: 1.45px;
    font-weight: 700;
    text-anchor: middle;
    dominant-baseline: central;
    font-family: ui-monospace, monospace;
    pointer-events: none;
  }
  .obj-label.center {
    fill: oklch(0.42 0.16 50);
  }
  .obj-label.expansion {
    fill: oklch(0.36 0.14 210);
  }
  .keystone {
    stroke: oklch(0.36 0.14 22);
    stroke-width: 0.14;
    stroke-opacity: 0.85;
  }
  .keystone-dot {
    fill: oklch(0.36 0.14 22);
  }
  .badge {
    stroke: oklch(0.95 0.005 220);
    stroke-width: 0.18;
  }
  .badge-text {
    fill: oklch(0.98 0 0);
    font-size: 1.6px;
    font-weight: 700;
    text-anchor: middle;
    dominant-baseline: central;
    font-family: ui-monospace, monospace;
  }
  .keystone-label {
    fill: oklch(0.28 0.13 22);
    font-size: 1.65px;
    font-weight: 700;
    text-anchor: middle;
    /* Centre the glyph box on the anchor so facing rotation pivots cleanly. */
    dominant-baseline: central;
    font-family: ui-monospace, monospace;
    paint-order: stroke;
    stroke: oklch(0.93 0.006 220);
    stroke-width: 0.45px;
    stroke-linejoin: round;
  }
  .legend {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    gap: 0.4rem 0.75rem;
    font-size: 10px;
    line-height: 1.2;
    color: #9ca3af;
  }
  .legend-item {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
    white-space: nowrap;
  }
  .swatch {
    display: inline-block;
    width: 11px;
    height: 7px;
    border-radius: 1.5px;
    box-sizing: border-box;
  }
  .swatch-area {
    background: oklch(0.62 0.13 250 / 0.3);
    border: 1px solid oklch(0.56 0.15 250);
  }
  .swatch-dense {
    height: 3px;
    background: oklch(0.36 0.15 152);
  }
  .swatch-light {
    height: 0;
    border-top: 2.5px dashed oklch(0.54 0.16 68);
  }
  .swatch-obj {
    width: 8px;
    height: 8px;
    border-radius: 999px;
    border: 1.5px solid oklch(0.48 0.16 55);
  }
  .swatch-dim {
    height: 0;
    border-top: 2px solid oklch(0.36 0.14 22);
  }
</style>
