<script lang="ts">
  // One stage's exact spread, opened by clicking its number: how likely each count is, and how
  // likely at least that many. A low average can hide a real chance of a big result.
  import { fmtChance as pct, type StageSpread } from "./line-results.js";
  import { fmt } from "./projection-model.js";

  let { spread, label }: { spread: StageSpread; label: string } = $props();

  const shown = $derived.by(() => {
    if ("error" in spread) return null;
    const { distribution } = spread;
    let tail = 1;
    let sum = 0;
    let low = -1;
    let median = -1;
    let high = -1;
    const rows: Array<{ k: number; p: number; atLeast: number }> = [];
    distribution.forEach((p, k) => {
      if (p >= 0.005) rows.push({ k, p, atLeast: Math.min(1, tail) });
      tail -= p;
      sum += p;
      if (low < 0 && sum >= 0.1 - 1e-12) low = k;
      if (median < 0 && sum >= 0.5 - 1e-12) median = k;
      if (high < 0 && sum >= 0.9 - 1e-12) high = k;
    });
    const most = Math.max(...rows.map((row) => row.p), 0);
    return { rows, most, low, median, high };
  });
</script>

<span class="spread" role="dialog" aria-label={`${label} spread`}>
  <span class="head">{label}</span>
  {#if "error" in spread}
    <span class="dim note">No exact spread: {spread.error}.</span>
  {:else if shown}
    <span class="summary">
      <span><span class="lbl">mean</span> <span class="num">{fmt(spread.mean)}</span></span>
      <span><span class="lbl">median</span> <span class="num">{shown.median}</span></span>
      <span title="Between the 10th and 90th percentile">
        <span class="lbl">80%</span>
        <span class="num">{shown.low === shown.high ? shown.low : `${shown.low}–${shown.high}`}</span>
      </span>
    </span>
    <span class="cols dim"><span></span><span></span><span>=</span><span>≥</span></span>
    {#each shown.rows as row (row.k)}
      <span class="row">
        <span class="k num">{row.k}</span>
        <span class="track" role="img" aria-label={`${pct(row.p)} chance of exactly ${row.k}`}>
          <span class="fill" style:width={`${shown.most > 0 ? (row.p / shown.most) * 100 : 0}%`}></span>
        </span>
        <span class="num p">{pct(row.p)}</span>
        <span class="num p dim">{pct(row.atLeast)}</span>
      </span>
    {/each}
    <span class="dim note">Counts under 0.5% are hidden.</span>
  {/if}
</span>

<style>
  .spread {
    display: grid;
    gap: 2px;
    text-align: left;
    font-size: var(--text-2xs);
    white-space: nowrap;
  }
  .head {
    font-weight: 600;
    margin-bottom: 2px;
  }
  .summary {
    display: flex;
    gap: var(--space-3);
    margin-bottom: var(--space-1);
  }
  .lbl {
    text-transform: uppercase;
    letter-spacing: var(--tracking-wider);
    color: var(--muted);
  }
  .num {
    font-family: var(--font-mono);
    font-variant-numeric: tabular-nums;
  }
  .row,
  .cols {
    display: grid;
    grid-template-columns: 2.5em minmax(80px, 1fr) 3em 3em;
    align-items: center;
    gap: var(--space-2);
  }
  .cols span:nth-child(n + 3) {
    text-align: right;
  }
  .k,
  .p {
    text-align: right;
  }
  .track {
    height: 8px;
    border-radius: var(--radius-sm);
    background: var(--border-subtle);
    overflow: hidden;
  }
  .fill {
    display: block;
    height: 100%;
    background: var(--accent);
  }
  .note {
    margin-top: var(--space-1);
    white-space: normal;
  }
</style>
