<script lang="ts">
  import { sanitizeTeamSize, TEAM_SIZES, type Player, type TeamCoverage, type TeamPlan } from "./coverage";
  import CoverageMatrix from "./CoverageMatrix.svelte";
  import PlayerRow from "./PlayerRow.svelte";

  /**
   * The coverage-planning body, extracted from App.svelte so the shell can
   * switch between it and the pairings simulator. All state stays in App —
   * this renders the plan and forwards edits.
   */
  let {
    plan,
    coverage,
    showGoLive,
    onPlanChange,
    onUpdatePlayer,
    onAddPlayer,
    onRemovePlayer,
    onCopyShare,
    onReset,
    onGoLive,
    onLoadExample,
  }: {
    plan: TeamPlan;
    coverage: TeamCoverage;
    /** "Go live" renders only while no session is active. */
    showGoLive: boolean;
    onPlanChange: (next: TeamPlan) => void;
    onUpdatePlayer: (next: Player) => void;
    onAddPlayer: () => void;
    onRemovePlayer: (id: string) => void;
    onCopyShare: () => void;
    onReset: () => void;
    onGoLive: () => void;
    onLoadExample: () => void;
  } = $props();

  // The team size pre-holds its slots: unfilled ones render as draft rows that
  // join the plan on their first edit. Drafts stay out of the plan itself, so
  // two live editors never each pad the shared doc with their own blanks. Ids
  // are cached (plain array, not state) so a draft keeps its id, and so its
  // row, when it is promoted; a promoted id leaves the cache.
  const draftIds: string[] = [];
  const drafts = $derived.by((): Player[] => {
    const used = new Set(plan.players.map((p) => p.id));
    for (let i = draftIds.length - 1; i >= 0; i--) if (used.has(draftIds[i])) draftIds.splice(i, 1);
    const n = Math.max(0, plan.size - plan.players.length);
    while (draftIds.length < n) draftIds.push(crypto.randomUUID?.() ?? `p-${Date.now()}-${draftIds.length}`);
    return draftIds
      .slice(0, n)
      .map((id) => ({ id, name: "", factionIds: [], armies: [], preferences: [], locked: {} }));
  });

  function promoteDraft(next: Player) {
    onPlanChange({ ...plan, players: [...plan.players, next] });
  }
</script>

<!-- Team controls -->
<div class="mb-4 flex flex-wrap items-end gap-3">
  <label class="flex flex-col gap-1">
    <span class="font-heading text-[10px] font-bold uppercase tracking-wider text-text-dim">Team name</span>
    <input
      class="focus-ring rounded border border-border-strong bg-panel px-2 py-1.5 text-sm text-text placeholder:text-text-dim"
      placeholder="Team name"
      value={plan.teamName}
      oninput={(e) => onPlanChange({ ...plan, teamName: (e.currentTarget as HTMLInputElement).value })}
    />
  </label>
  <label class="flex flex-col gap-1" data-tour="size">
    <span class="font-heading text-[10px] font-bold uppercase tracking-wider text-text-dim">Team size</span>
    <select
      class="focus-ring rounded border border-border-strong bg-panel px-2 py-1.5 text-sm text-text"
      value={String(plan.size)}
      onchange={(e) => {
        const v = Number((e.currentTarget as HTMLSelectElement).value);
        onPlanChange({ ...plan, size: sanitizeTeamSize(v) });
      }}
    >
      {#each TEAM_SIZES as n (n)}
        <option value={String(n)}>{n} players</option>
      {/each}
    </select>
  </label>
  <div class="ml-auto flex gap-2">
    <button
      type="button"
      class="focus-ring rounded border border-border-strong px-3 py-1.5 text-xs uppercase tracking-wide text-text-muted hover:border-accent hover:text-accent"
      onclick={onLoadExample}
      title="Fill the planner with a demo team and walk through the features"
    >
      Load example plan
    </button>
    {#if showGoLive}
      <button
        type="button"
        class="focus-ring rounded bg-accent px-3 py-1.5 text-xs font-semibold uppercase tracking-wide text-accent-foreground hover:bg-accent-hover"
        onclick={onGoLive}
        title="Share a live link — everyone edits this plan together and changes save to the cloud"
      >
        ⦿ Go live
      </button>
    {/if}
    <button
      type="button"
      data-tour="share"
      class="focus-ring rounded border border-border-strong px-3 py-1.5 text-xs uppercase tracking-wide text-text-muted hover:border-accent hover:text-accent"
      onclick={onCopyShare}
    >
      Share
    </button>
    <button
      type="button"
      class="focus-ring rounded border border-border-strong px-3 py-1.5 text-xs uppercase tracking-wide text-text-muted hover:border-danger hover:text-danger"
      onclick={onReset}
    >
      Reset
    </button>
  </div>
</div>

<!-- Stacked on narrow screens (coverage above the roster). From lg — landscape
     iPad and laptops — the roster and coverage sit side by side and coverage
     sticks in view, so editing a player shows its effect without scrolling. -->
<div class="grid gap-4 lg:grid-cols-[minmax(22rem,1fr)_minmax(36rem,1.3fr)] lg:items-start">
  <!-- Coverage summary -->
  <div
    class="lg:sticky lg:top-3 lg:col-start-2 lg:row-start-1 lg:max-h-[calc(100dvh-1.5rem)] lg:overflow-y-auto"
  >
    <CoverageMatrix {plan} {coverage} onchange={onUpdatePlayer} />
  </div>

  <!-- Players -->
  <div class="lg:col-start-1 lg:row-start-1">
    <div class="flex flex-col gap-2" data-tour="player">
      <!-- One keyed list, so a promoted draft keeps its row (and the input
           being typed in keeps focus). -->
      {#each [...plan.players, ...drafts] as p, i (p.id)}
        {@const real = i < plan.players.length}
        <PlayerRow
          player={p}
          coverage={coverage.perPlayer.get(p.id) ?? new Set()}
          onchange={real ? onUpdatePlayer : promoteDraft}
          onremove={real ? () => onRemovePlayer(p.id) : undefined}
        />
      {/each}
    </div>

    <!-- Only past the team size: until then every slot is already on screen. -->
    {#if drafts.length === 0}
      <button
        type="button"
        class="focus-ring mt-3 w-full rounded border border-dashed border-border-strong px-3 py-2 text-sm uppercase tracking-wide text-text-muted hover:border-accent hover:text-accent"
        onclick={onAddPlayer}
      >
        + Add player
      </button>
    {/if}
  </div>
</div>
