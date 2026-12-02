<script lang="ts">
  import { untrack } from "svelte";
  import { salvo, ds, PHASE_CHOICES, type PhaseChoice } from "./store.svelte.js";
  import EmptyState from "./EmptyState.svelte";
  import ImportPane from "./import-pane.svelte";
  import {
    cellShare,
    describeListUnit,
    cellText,
    gridCell,
    gridContext,
    gridsToCsv,
    gridsToMarkdown,
    listNames,
    listUnits,
    type Grid,
    type GridCell,
    type GridFlags,
    type ListUnit,
  } from "./list-grid.js";

  const unitsA = $derived(salvo.attackerRoster ? listUnits(ds, salvo.attackerRoster) : []);
  const unitsB = $derived(salvo.targetRoster ? listUnits(ds, salvo.targetRoster) : []);
  const names = $derived(salvo.attackerRoster && salvo.targetRoster ? listNames(ds, salvo.attackerRoster, salvo.targetRoster) : ["List A", "List B"]);
  const nameA = $derived(names[0]);
  const nameB = $derived(names[1]);

  type Direction = "a-b" | "b-a";
  type GridKey = `${Direction}:${PhaseChoice}`;
  const DIRECTIONS: Direction[] = ["a-b", "b-a"];

  // The four grids, computed together in chunks that let the page paint between them, so the
  // progress bar counts real pairs and the page never freezes. A change of list or flag starts over.
  let cells = $state.raw<Partial<Record<GridKey, GridCell[][]>>>({});
  let progress = $state({ done: 0, total: 0 });
  $effect(() => {
    const a = unitsA;
    const b = unitsB;
    const flags: GridFlags = { ...salvo.listGrid.flags };
    const search = salvo.listGrid.searchStratagems;
    if (a.length === 0 || b.length === 0) return;
    const job = { cancelled: false };
    untrack(() => void build(job, a, b, flags, search));
    return () => {
      job.cancelled = true;
    };
  });

  async function build(job: { cancelled: boolean }, a: ListUnit[], b: ListUnit[], flags: GridFlags, search: boolean): Promise<void> {
    const total = 2 * PHASE_CHOICES.length * a.length * b.length;
    const out: Partial<Record<GridKey, GridCell[][]>> = {};
    cells = {};
    progress = { done: 0, total };
    let done = 0;
    let yielded = performance.now();
    for (const phase of PHASE_CHOICES) {
      for (const direction of DIRECTIONS) {
        const [attackers, defenders] = direction === "a-b" ? [a, b] : [b, a];
        const grid: GridCell[][] = [];
        for (const attacker of attackers) {
          const row: GridCell[] = [];
          for (const defender of defenders) {
            row.push(gridCell(ds, attacker, defender, gridContext(phase, flags, attacker), search));
            done += 1;
            if (performance.now() - yielded > 40) {
              progress = { done, total };
              await new Promise((resolve) => setTimeout(resolve, 0));
              if (job.cancelled) return;
              yielded = performance.now();
            }
          }
          grid.push(row);
        }
        out[`${direction}:${phase}`] = grid;
        cells = { ...out };
      }
    }
    progress = { done: total, total };
  }

  /** A grid with the lists it runs between, for its colours: `a` is the imported attacker list, `b` the target list. */
  type ShownGrid = Grid & { from: "a" | "b"; fromName: string; toName: string; phase: PhaseChoice };
  const grids = $derived.by<ShownGrid[]>(() => {
    const shown: GridKey[] = salvo.listGrid.view === "all"
      ? ["a-b:shooting", "a-b:fight", "b-a:shooting", "b-a:fight"]
      : [`${salvo.listGrid.view}:${salvo.listGrid.phase}`];
    return shown.flatMap((key) => {
      const grid = cells[key];
      if (!grid) return [];
      const [direction, phase] = key.split(":") as [Direction, PhaseChoice];
      const [attackers, defenders, from, to] = direction === "a-b" ? [unitsA, unitsB, nameA, nameB] : [unitsB, unitsA, nameB, nameA];
      return [{ title: `${from} → ${to}, ${phase}`, attackers, defenders, cells: grid, from: direction === "a-b" ? "a" as const : "b" as const, fromName: from, toName: to, phase }];
    });
  });

  const computing = $derived(progress.total > 0 && progress.done < progress.total);

  function cellTitle(cell: GridCell, attacker: ListUnit, defender: ListUnit): string {
    const lines = [`Attacker: ${describeListUnit(ds, attacker)}`, `Target: ${describeListUnit(ds, defender)}`];
    if (cell.error) lines.push(`Could not be crunched: ${cell.error}`);
    else if (!cell.reachable) lines.push("No weapon it uses reaches at this distance");
    else lines.push(`${cell.killed.toFixed(2)} of ${cell.models} models destroyed, ${cell.dealt.toFixed(2)} wounds dealt`);
    if (cell.needs > 0) lines.push(`${cell.needs} conditional ${cell.needs === 1 ? "ability" : "abilities"} left off; open the pairing to answer them`);
    lines.push(...cell.notes);
    lines.push("Click to open in the calculator");
    return lines.join("\n");
  }

  // Matplotlib's plasma colour map, sampled at nine even stops: perceptually even and readable with
  // the common colour-vision deficiencies, unlike red→green.
  const PLASMA = ["#0d0887", "#4c02a1", "#7e03a8", "#a92395", "#cc4778", "#e66c5c", "#f89540", "#fdc527", "#f0f921"];
  // The band starts 15% in, at violet: plasma's darkest navy is too heavy behind the many low cells.
  const PLASMA_FROM = 0.15;
  function plasma(share: number): string {
    const t = PLASMA_FROM + (1 - PLASMA_FROM) * Math.min(Math.max(share, 0), 1);
    const x = t * (PLASMA.length - 1);
    const i = Math.min(Math.floor(x), PLASMA.length - 2);
    return `color-mix(in srgb, ${PLASMA[i]}, ${PLASMA[i + 1]} ${Math.round((x - i) * 100)}%)`;
  }
  const PLASMA_GRADIENT = `linear-gradient(to right, ${[0, 0.25, 0.5, 0.75, 1].map(plasma).join(", ")})`;
  /** Where the band gets light enough that dark numbers read better than white: plasma's 45% point. */
  function bright(share: number): boolean {
    return PLASMA_FROM + (1 - PLASMA_FROM) * share >= 0.45;
  }

  function openCell(grid: ShownGrid, row: number, column: number): void {
    const attacker = grid.attackers[row]!;
    const defender = grid.defenders[column]!;
    salvo.listGrid.phase = grid.phase;
    salvo.openListPairing(attacker, defender, grid.attackers === unitsB);
  }

  let copyState = $state<"idle" | "copied" | "failed">("idle");
  async function copy(format: "csv" | "md"): Promise<void> {
    const text = format === "csv" ? gridsToCsv(grids, salvo.listGrid.metric) : gridsToMarkdown(grids, salvo.listGrid.metric);
    try {
      await navigator.clipboard.writeText(text);
      copyState = "copied";
    } catch {
      copyState = "failed";
    }
    setTimeout(() => (copyState = "idle"), 1500);
  }

  function setDistance(value: string): void {
    const n = Number(value);
    salvo.listGrid.flags = { ...salvo.listGrid.flags, distance: value === "" || !Number.isFinite(n) ? null : n };
  }
  function setFlag(key: "withinHalfRange" | "attackerStationary" | "attackerCharged", on: boolean): void {
    salvo.listGrid.flags = { ...salvo.listGrid.flags, [key]: on };
  }
</script>

{#if !salvo.attackerRoster || !salvo.targetRoster}
  <EmptyState>Import two lists to see every unit of each against every unit of the other, shooting and fighting, both ways.</EmptyState>
  <div class="import"><ImportPane /></div>
{:else}
<div class="lists">
  <div class="controls">
    <div class="group">
      <span class="group-label">View</span>
      <div class="toggle" role="group" aria-label="Direction">
        <button class:active={salvo.listGrid.view === "a-b"} aria-pressed={salvo.listGrid.view === "a-b"} onclick={() => (salvo.listGrid.view = "a-b")}><span class="swatch side-a"></span>{nameA} attacks</button>
        <button class:active={salvo.listGrid.view === "b-a"} aria-pressed={salvo.listGrid.view === "b-a"} onclick={() => (salvo.listGrid.view = "b-a")}><span class="swatch side-b"></span>{nameB} attacks</button>
        <button class:active={salvo.listGrid.view === "all"} aria-pressed={salvo.listGrid.view === "all"} onclick={() => (salvo.listGrid.view = "all")}>All four</button>
      </div>
    </div>
    {#if salvo.listGrid.view !== "all"}
      <div class="group">
        <span class="group-label">Phase</span>
        <div class="toggle" role="group" aria-label="Phase">
          {#each PHASE_CHOICES as phase (phase)}
            <button class="cap" class:active={salvo.listGrid.phase === phase} aria-pressed={salvo.listGrid.phase === phase} onclick={() => (salvo.listGrid.phase = phase)}>{phase}</button>
          {/each}
        </div>
      </div>
    {/if}
    <div class="group">
      <span class="group-label">Show</span>
      <div class="toggle" role="group" aria-label="Value">
        <button class:active={salvo.listGrid.metric === "killed"} aria-pressed={salvo.listGrid.metric === "killed"} onclick={() => (salvo.listGrid.metric = "killed")}>Models destroyed</button>
        <button class:active={salvo.listGrid.metric === "dealt"} aria-pressed={salvo.listGrid.metric === "dealt"} onclick={() => (salvo.listGrid.metric = "dealt")}>Wounds dealt</button>
      </div>
    </div>
    <div class="group situation">
      <span class="group-label">Situation</span>
      <div class="flags">
        <label class="distance"><span>Distance</span><input id="grid-distance" type="number" min="0" max="72" value={salvo.listGrid.flags.distance ?? ""} placeholder="any" onchange={(e) => setDistance((e.currentTarget as HTMLInputElement).value)} /><span class="unit">″</span></label>
        <label class="chip" class:on={salvo.listGrid.flags.withinHalfRange}><input type="checkbox" checked={salvo.listGrid.flags.withinHalfRange} onchange={(e) => setFlag("withinHalfRange", (e.currentTarget as HTMLInputElement).checked)} /> Within half range</label>
        <label class="chip" class:on={salvo.listGrid.flags.attackerStationary}><input type="checkbox" checked={salvo.listGrid.flags.attackerStationary} onchange={(e) => setFlag("attackerStationary", (e.currentTarget as HTMLInputElement).checked)} /> Remained stationary</label>
        <label class="chip" class:on={salvo.listGrid.flags.attackerCharged}><input type="checkbox" checked={salvo.listGrid.flags.attackerCharged} onchange={(e) => setFlag("attackerCharged", (e.currentTarget as HTMLInputElement).checked)} /> Charged</label>
        <label class="chip" class:on={salvo.listGrid.searchStratagems} title="Try each of the attacker's Stratagems on its own and keep the one that destroys the most; the cell is then marked as estimated"><input type="checkbox" checked={salvo.listGrid.searchStratagems} onchange={(e) => (salvo.listGrid.searchStratagems = (e.currentTarget as HTMLInputElement).checked)} /> Best Stratagem per cell</label>
      </div>
    </div>
  </div>

  {#if computing}
    <div class="progress" role="progressbar" aria-label="Pairs crunched" aria-valuemin={0} aria-valuemax={progress.total} aria-valuenow={progress.done}>
      <div class="bar" style:width={`${(100 * progress.done) / progress.total}%`}></div>
      <span class="progress-label">{progress.done} of {progress.total} pairs</span>
    </div>
  {/if}

  <div class="actions">
    <div class="legend" aria-label="Legend">
      <span class="legend-item">
        <span class="scale" aria-hidden="true" style:background={PLASMA_GRADIENT}></span>
        <span>share of the target {salvo.listGrid.metric === "killed" ? "destroyed" : "wounded"}, 0 to 100%</span>
      </span>
      <span class="legend-item"><span class="mark">*</span> something filled in</span>
      <span class="legend-item"><span class="dash">—</span> out of range</span>
      <span class="legend-item hint">Hover a cell for details; click it to open the pairing in the calculator.</span>
    </div>
    <span class="buttons">
      <button onclick={() => copy("csv")} disabled={grids.length === 0}>Copy CSV</button>
      <button onclick={() => copy("md")} disabled={grids.length === 0}>Copy Markdown</button>
      <span class="visually-hidden" role="status">{copyState === "copied" ? "Copied" : copyState === "failed" ? "Copy blocked" : ""}</span>
      {#if copyState !== "idle"}<span class="hint">{copyState === "copied" ? "Copied" : "Copy blocked"}</span>{/if}
    </span>
  </div>

  <div class="grids" class:all={salvo.listGrid.view === "all"}>
    {#each grids as grid (grid.title)}
      <section class="grid" class:from-a={grid.from === "a"} class:from-b={grid.from === "b"}>
        <h3>
          <span class="pill attacker">{grid.fromName}</span>
          <span class="arrow" aria-label="attacks">→</span>
          <span class="pill defender">{grid.toName}</span>
          <span class="phase">{grid.phase}</span>
        </h3>
        <!-- A scrollable region must be keyboard-focusable so it can be scrolled without a mouse. -->
        <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
        <div class="table-wrap" role="region" aria-label={grid.title} tabindex="0">
          <table>
            <thead>
              <tr>
                <th class="unit-col corner"><span class="attacker-text">Attacker</span> ＼ <span class="defender-text">Target</span></th>
                {#each grid.defenders as defender (defender.key)}
                  <th class="target" title={describeListUnit(ds, defender)}><span>{defender.label}</span></th>
                {/each}
              </tr>
            </thead>
            <tbody>
              {#each grid.attackers as attacker, row (attacker.key)}
                <tr>
                  <th class="unit-col" scope="row" title={describeListUnit(ds, attacker)}>{attacker.label}</th>
                  {#each grid.cells[row] ?? [] as cell, column (grid.defenders[column]?.key)}
                    {@const heat = cellShare(cell, salvo.listGrid.metric)}
                    <td class:unreachable={!cell.reachable || !!cell.error} class:error={!!cell.error} class:strong={heat >= 0.5} class:bright={bright(heat)} style:--heat-bg={plasma(heat)}>
                      <button class="cell" title={cellTitle(cell, attacker, grid.defenders[column]!)} onclick={() => openCell(grid, row, column)}>
                        {cellText(cell, salvo.listGrid.metric)}{#if cell.notes.length > 0}<span class="mark" aria-label="estimated">*</span>{/if}
                      </button>
                    </td>
                  {/each}
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
      </section>
    {:else}
      {#if !computing}<EmptyState>Neither list has a unit Salvo could match.</EmptyState>{/if}
    {/each}
  </div>
</div>
{/if}

<style>
  /* Each list keeps one colour everywhere on this page: blue for the imported attacker list (A),
     violet for the target list (B). Teal stays Salvo's "selected", plasma the damage heat, amber "estimated". */
  .lists {
    --side-a: oklch(0.74 0.12 245);
    --side-a-ink: oklch(0.24 0.05 245);
    --side-b: oklch(0.74 0.14 318);
    --side-b-ink: oklch(0.24 0.05 318);
  }
  .import { margin-top: var(--space-3); max-width: 640px; }

  .controls { display: flex; flex-wrap: wrap; gap: var(--space-3) var(--space-4, 24px); align-items: flex-end; margin-bottom: var(--space-3); }
  .group { display: flex; flex-direction: column; gap: 6px; }
  .group-label { font-family: var(--font-heading); font-size: var(--text-xs); letter-spacing: var(--tracking-wider); text-transform: uppercase; color: var(--dim); }
  .toggle { display: flex; gap: 2px; }
  .toggle button { display: inline-flex; align-items: center; gap: 6px; }
  .toggle button.active { background: var(--accent); border-color: var(--accent); color: var(--accent-foreground); font-weight: 600; }
  .toggle button.active:has(.side-a) { background: var(--side-a); border-color: var(--side-a); color: var(--side-a-ink); }
  .toggle button.active:has(.side-b) { background: var(--side-b); border-color: var(--side-b); color: var(--side-b-ink); }
  .swatch { width: 9px; height: 9px; border-radius: 50%; flex: none; }
  .swatch.side-a { background: var(--side-a); }
  .swatch.side-b { background: var(--side-b); }
  .toggle button.active .swatch { background: currentColor; }
  .cap { text-transform: capitalize; }

  .flags { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
  .distance { display: inline-flex; align-items: center; gap: 6px; font-size: var(--text-xs); color: var(--muted); }
  .distance input { width: 56px; }
  .distance .unit { margin-left: -2px; }
  .chip {
    display: inline-flex; align-items: center; gap: 5px;
    padding: 3px 8px; font-size: var(--text-xs); color: var(--muted);
    font-family: inherit; font-weight: 400; text-transform: none; letter-spacing: normal;
    background: transparent; margin-right: 0;
    border: 1px solid var(--border); border-radius: 999px; cursor: pointer;
    transition: background-color 120ms ease-out, border-color 120ms ease-out, color 120ms ease-out;
  }
  .chip:hover { border-color: var(--border-strong); }
  .chip.on { color: var(--text); border-color: color-mix(in oklch, var(--accent) 70%, transparent); background: var(--accent-fill); }
  .chip input { accent-color: var(--accent); margin: 0; }

  .progress { position: relative; height: 20px; border: 1px solid var(--border); border-radius: 999px; margin-bottom: var(--space-2); overflow: hidden; }
  .bar { position: absolute; inset: 0 auto 0 0; background: linear-gradient(to right, color-mix(in oklch, var(--side-a) 55%, transparent), color-mix(in oklch, var(--side-b) 55%, transparent)); transition: width 80ms linear; }
  .progress-label { position: relative; display: block; text-align: center; font-size: var(--text-xs); line-height: 18px; font-variant-numeric: tabular-nums; }

  .actions { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: var(--space-2); margin-bottom: var(--space-3); }
  .legend { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 18px; font-size: var(--text-xs); color: var(--muted); }
  .legend-item { display: inline-flex; align-items: center; gap: 6px; }
  .scale {
    width: 96px; height: 10px; border-radius: 999px; border: 1px solid var(--border);
  }
  .dash { color: var(--dim); font-family: var(--font-mono); }
  .hint { color: var(--dim); }
  .buttons { display: flex; gap: 4px; align-items: center; flex-shrink: 0; }

  .grids { display: grid; gap: var(--space-3); }
  @media (min-width: 1400px) {
    .grids.all { grid-template-columns: 1fr 1fr; }
  }
  .grid {
    --atk: var(--side-a); --def: var(--side-b);
    min-width: 0;
    padding: 10px 10px 6px;
    border: 1px solid color-mix(in oklch, var(--atk) 22%, var(--border));
    border-radius: var(--radius-lg);
    background: color-mix(in oklch, var(--atk) 3%, transparent);
  }
  .grid.from-b { --atk: var(--side-b); --def: var(--side-a); }
  h3 { display: flex; align-items: center; gap: 8px; margin: 0 0 8px; font-size: var(--text-sm); font-weight: 600; }
  .pill { padding: 2px 10px; border-radius: 999px; border: 1px solid; line-height: 1.4; }
  .pill.attacker { color: var(--atk); border-color: color-mix(in oklch, var(--atk) 55%, transparent); background: color-mix(in oklch, var(--atk) 16%, transparent); }
  .pill.defender { color: var(--def); border-color: color-mix(in oklch, var(--def) 55%, transparent); background: color-mix(in oklch, var(--def) 16%, transparent); }
  .arrow { color: var(--dim); }
  .phase { margin-left: auto; font-family: var(--font-heading); font-size: var(--text-xs); letter-spacing: var(--tracking-wider); text-transform: uppercase; color: var(--muted); }

  .table-wrap { overflow-x: auto; }
  .table-wrap:focus-visible { outline: none; box-shadow: var(--shadow-focus); }
  table { border-collapse: collapse; font-size: var(--text-sm); }
  th, td { border-bottom: 1px solid var(--border); }
  th { color: var(--muted); font-weight: 500; font-size: var(--text-xs); padding: 4px 6px; }
  thead th { border-bottom: 2px solid color-mix(in oklch, var(--def) 60%, transparent); }
  th.target { vertical-align: bottom; max-width: 7.5em; min-width: 4.5em; white-space: normal; text-align: right; line-height: 1.2; color: color-mix(in oklch, var(--def) 55%, var(--text)); }
  th.target span { display: -webkit-box; -webkit-line-clamp: 3; line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
  .unit-col { text-align: left; position: sticky; left: 0; background: var(--panel); max-width: 16em; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; z-index: 1; }
  tbody .unit-col { color: color-mix(in oklch, var(--atk) 55%, var(--text)); background: color-mix(in oklch, var(--atk) 8%, var(--panel)); }
  .corner { vertical-align: bottom; }
  .attacker-text { color: var(--atk); }
  .defender-text { color: var(--def); }
  @media (max-width: 640px) {
    .unit-col { max-width: 8.5em; white-space: normal; }
  }
  /* A gap in the panel's colour between cells, so neighbouring colours don't run into each other. */
  td { padding: 0; background: var(--heat-bg); border: 2px solid var(--panel); }
  td.bright .cell { color: oklch(0.18 0.03 280); }
  td.unreachable { background: transparent; }
  td.strong .cell { font-weight: 700; }
  .cell {
    all: unset;
    box-sizing: border-box;
    display: block;
    width: 100%;
    padding: 4px 8px;
    text-align: right;
    font-family: var(--font-mono);
    font-variant-numeric: tabular-nums;
    cursor: pointer;
    color: var(--text);
    white-space: nowrap;
  }
  .cell:hover { outline: 1px solid var(--border-strong); outline-offset: -1px; }
  .cell:focus-visible { box-shadow: var(--shadow-focus); }
  td.unreachable .cell { color: var(--dim); }
  td.error .cell { color: var(--danger); }
  .mark { color: var(--warn); margin-left: 1px; }
</style>
