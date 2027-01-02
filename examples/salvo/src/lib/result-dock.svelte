<script lang="ts">
  // On a phone the calculator shows its inputs or its result, one at a time. While the inputs are
  // on screen this bar pins the combined answer to the bottom and switches to the result.
  import { salvo } from "./store.svelte.js";
  import { fmt } from "./projection-model.js";
  import { fmtChance } from "./line-results.js";

  const result = $derived(salvo.result);

  function show(): void {
    salvo.mobileView = "result";
    window.scrollTo({ top: 0 });
  }
</script>

{#if salvo.mobileView === "setup"}
  <button class="dock" class:four={result?.leader !== undefined} onclick={show}>
    <span class="metric">
      <span class="label">Damage</span>
      <span class="num">{result ? fmt(result.dealt) : "—"}</span>
    </span>
    <span class="metric">
      <span class="label">Killed</span>
      <span class="num">{result ? fmt(result.killed) : "—"}</span>
      <span class="of">of {salvo.manualTarget.modelCount}</span>
    </span>
    {#if result?.wipe !== undefined}
      <span class="metric" title="Exact chance to destroy the whole unit">
        <span class="label">Wipe</span>
        <span class="num">{fmtChance(result.wipe)}</span>
      </span>
    {/if}
    {#if result?.leader !== undefined}
      <span class="metric" title="Exact chance to destroy the CHARACTER leading the target">
        <span class="label">Leader</span>
        <span class="num">{fmtChance(result.leader)}</span>
      </span>
    {/if}
    <span class="go"><span class="go-text">Result &amp; buffs</span></span>
  </button>
{/if}

<style>
  .dock { display: none; }
  @media (max-width: 959px) {
    .dock {
      position: fixed;
      left: var(--space-4);
      right: var(--space-4);
      bottom: calc(var(--space-3) + env(safe-area-inset-bottom, 0px));
      z-index: 40;
      display: flex;
      align-items: center;
      gap: var(--space-4);
      padding: var(--space-2) var(--space-4);
      min-height: 52px;
      background: var(--panel);
      border: 1px solid var(--accent-dim);
      border-radius: var(--radius-lg);
      box-shadow: var(--shadow-xl);
      color: var(--text);
      text-align: left;
    }
  }
  .metric {
    white-space: nowrap;
    display: flex;
    align-items: baseline;
    gap: var(--space-1);
  }
  .label {
    font-family: var(--font-heading);
    font-size: var(--text-2xs);
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: var(--tracking-wider);
    color: var(--muted);
  }
  .num {
    font-family: var(--font-mono);
    font-variant-numeric: tabular-nums;
    font-size: var(--text-lg);
    font-weight: 600;
    color: var(--accent);
  }
  .of {
    font-size: var(--text-xs);
    color: var(--muted);
  }
  .go {
    margin-left: auto;
    font-size: var(--text-xs);
    color: var(--accent);
    white-space: nowrap;
  }
  .go::after {
    content: " →";
  }
  /* Three metrics leave a phone no room for the label; the arrow stays, the label stays readable to screen readers. */
  @media (max-width: 429px) {
    .dock {
      gap: var(--space-3);
    }
    /* A fourth metric fits only with each label over its number. */
    .dock.four .metric {
      flex-direction: column;
      align-items: flex-start;
      gap: 0;
    }
    .go-text {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip: rect(0 0 0 0);
      white-space: nowrap;
    }
  }
</style>
