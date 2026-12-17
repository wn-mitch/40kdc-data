<script lang="ts">
  import type { ForceDispositionId } from "@alpaca-software/40kdc-data";
  import {
    armyDetachmentPoints,
    detachmentPointCost,
    autoArmyName,
    armyDispositions,
    detachmentDispositions,
    reconcileArmyName,
    detachmentName,
    detachmentsForFactions,
    effectivePlacement,
    factionOptions,
    findArmy,
    placementKey,
    playerCoverage,
    setPlacementTier,
    syncPreferences,
    type Army,
    type Placement,
    type Player,
    type PrefTier,
  } from "./coverage";
  import { DISPOSITION_ABBR, DISPOSITION_LABELS, DISPOSITIONS } from "../../../_shared/matchup-grid.js";
  import { DISPOSITION_COLORS, TIER_SYMBOL } from "./dispositions";
  import DispoPill from "./DispoPill.svelte";

  let {
    player,
    coverage,
    onchange,
    onremove,
  }: {
    player: Player;
    /** This player's covered dispositions, computed by the parent. */
    coverage: Set<ForceDispositionId>;
    onchange: (next: Player) => void;
    /** Omitted for an unfilled team-size slot, which has nothing to remove. */
    onremove?: () => void;
  } = $props();

  const allFactions = factionOptions();
  const addable = $derived(allFactions.filter((f) => !player.factionIds.includes(f.id)));
  const factionName = (id: string) => allFactions.find((f) => f.id === id)?.name ?? id;

  const DP_CAP = 3;

  /**
   * Merge a change, then re-derive the two things downstream state depends on:
   * `preferences` is reconciled against the (possibly changed) army pool, and any
   * lock that no longer resolves — disposition uncovered, army removed, or army
   * can no longer field it — is dropped. Centralized so every edit gets it free.
   */
  function patch(next: Partial<Player>) {
    const merged: Player = { ...player, ...next };
    merged.preferences = syncPreferences(merged);
    const cov = playerCoverage(merged);
    const locked: Partial<Record<ForceDispositionId, string>> = {};
    for (const d of DISPOSITIONS) {
      const armyId = merged.locked?.[d];
      if (!armyId || !cov.has(d)) continue;
      const army = findArmy(merged, armyId);
      if (army && armyDispositions(army).has(d)) locked[d] = armyId;
    }
    merged.locked = locked;
    onchange(merged);
  }

  function uid(seed: string): string {
    return crypto.randomUUID?.() ?? `${seed}-${player.armies.length}-${performance.now()}`;
  }

  // ── Factions ──────────────────────────────────────────────────────────────
  function addFaction(e: Event) {
    const sel = e.currentTarget as HTMLSelectElement;
    const id = sel.value;
    if (!id) return;
    sel.value = "";
    patch({ factionIds: [...player.factionIds, id] });
  }

  function removeFaction(id: string) {
    const factionIds = player.factionIds.filter((f) => f !== id);
    // An army belongs to one faction; drop any army built from the removed one.
    const armies = player.armies.filter((a) => factionIds.includes(a.factionId));
    patch({ factionIds, armies });
  }

  // ── Armies ────────────────────────────────────────────────────────────────
  // An army is built from a single faction. It starts on the player's first
  // faction (changeable) and unnamed — the name auto-fills from the detachment
  // combo (see `setDetachments`) and the player can append notes after it.
  function addArmy() {
    const factionId = player.factionIds[0];
    if (!factionId) return;
    const army: Army = { id: uid("army"), name: "", factionId, detachmentIds: [] };
    patch({ armies: [...player.armies, army] });
  }

  function updateArmy(id: string, next: Partial<Army>) {
    patch({ armies: player.armies.map((a) => (a.id === id ? { ...a, ...next } : a)) });
  }

  function removeArmy(id: string) {
    patch({ armies: player.armies.filter((a) => a.id !== id) });
  }

  /** Detachments of a single faction, name-sorted (the army's selectable pool). */
  function factionPool(factionId: string) {
    return detachmentsForFactions(factionId ? [factionId] : []);
  }

  /** Switch an army's faction, dropping detachments not in it (name re-synced). */
  function changeArmyFaction(armyId: string, e: Event) {
    const factionId = (e.currentTarget as HTMLSelectElement).value;
    const army = findArmy(player, armyId);
    if (!army || army.factionId === factionId) return;
    const valid = new Set(factionPool(factionId).map((d) => d.id));
    const detachmentIds = army.detachmentIds.filter((d) => valid.has(d));
    updateArmy(armyId, {
      factionId,
      detachmentIds,
      name: reconcileArmyName(army.name, army.detachmentIds, detachmentIds),
    });
  }

  /** Set an army's detachment combo, auto-syncing its name (notes preserved). */
  function setDetachments(armyId: string, newIds: string[]) {
    const army = findArmy(player, armyId);
    if (!army) return;
    updateArmy(armyId, {
      detachmentIds: newIds,
      name: reconcileArmyName(army.name, army.detachmentIds, newIds),
    });
  }

  function addDetachment(armyId: string, e: Event) {
    const sel = e.currentTarget as HTMLSelectElement;
    const detId = sel.value;
    if (!detId) return;
    sel.value = "";
    const army = findArmy(player, armyId);
    if (!army || !addableDetachments(army).some((d) => d.id === detId)) return;
    setDetachments(armyId, [...army.detachmentIds, detId]);
  }

  function removeDetachment(armyId: string, detId: string) {
    const army = findArmy(player, armyId);
    if (!army) return;
    setDetachments(armyId, army.detachmentIds.filter((d) => d !== detId));
  }

  /**
   * Detachments of the army's faction not yet in it that fit its remaining DP,
   * for its "+" picker. Empty at the cap, which hides the picker.
   */
  function addableDetachments(army: Army) {
    const room = DP_CAP - armyDetachmentPoints(army);
    return factionPool(army.factionId).filter(
      (d) => !army.detachmentIds.includes(d.id) && detachmentPointCost(d.id) <= room,
    );
  }

  // ── Preferences (three bands) ───────────────────────────────────────────────
  const BANDS: PrefTier[] = ["want", "pref", "could", "no"];
  const armyName = (id: string) => findArmy(player, id)?.name || "(army)";
  /**
   * A preference row's label: the army's name with its detachments after it,
   * "Test (Emperor's Chosen, Lions of the Emperor)". A name that already is the
   * detachment list (the auto name) shows as is.
   */
  const prefLabel = (id: string) => {
    const army = findArmy(player, id);
    const name = army?.name || "(army)";
    const ids = army?.detachmentIds ?? [];
    if (ids.length === 0 || name.startsWith(autoArmyName(ids))) return name;
    return `${name} (${ids.map(detachmentName).join(", ")})`;
  };

  // Placements grouped by band, preserving the global rank order within each.
  const banded = $derived(
    Object.fromEntries(
      BANDS.map((t) => [t, player.preferences.filter((pl) => pl.tier === t)]),
    ) as Record<PrefTier, Placement[]>,
  );

  // Drag-to-rank/retier: `dragKey` is the placement being dragged (null = idle).
  // Dropping onto a chip inserts before it in *that chip's* band; dropping on a
  // band's empty space appends to the end of that band.
  let dragKey = $state<string | null>(null);

  function onChipEnter(target: Placement) {
    if (dragKey == null || dragKey === placementKey(target)) return;
    patch({ preferences: setPlacementTier(player.preferences, dragKey, target.tier, placementKey(target)) });
  }

  function onBandDrop(tier: PrefTier) {
    if (dragKey == null) return;
    // `onChipEnter` already reorders live while dragging, so if the chip is
    // already in this band keep that position — appending to the end here would
    // clobber a within-band reorder. Only act when it landed in a *new* band's
    // whitespace (no chip to drop onto).
    const cur = player.preferences.find((pl) => placementKey(pl) === dragKey);
    if (cur && cur.tier !== tier) {
      patch({ preferences: setPlacementTier(player.preferences, dragKey, tier, null) });
    }
    dragKey = null;
  }

  // ── Collapsed summary ───────────────────────────────────────────────────────
  // Panels open collapsed (summary view) so a full roster stays scannable; the
  // builder expands on demand.
  let collapsed = $state(true);
  const coveredCount = $derived(coverage.size);
  const effTier = (d: ForceDispositionId): Exclude<PrefTier, "no"> | null => {
    const t = effectivePlacement(player, d)?.tier;
    return t && t !== "no" ? t : null;
  };

  // The player's three most-wanted armies, ranked by each army's best placement
  // (tier first, then its rank within the preference list). Shown collapsed.
  const TIER_SCORE: Record<PrefTier, number> = { want: 3, pref: 2, could: 1, no: 0 };
  const topArmies = $derived.by(() => {
    const best = new Map<string, { score: number; idx: number }>();
    player.preferences.forEach((pl, idx) => {
      if (pl.tier === "no") return;
      const score = TIER_SCORE[pl.tier];
      const cur = best.get(pl.armyId);
      if (!cur || score > cur.score || (score === cur.score && idx < cur.idx)) {
        best.set(pl.armyId, { score, idx });
      }
    });
    return [...best.entries()]
      .sort((a, b) => b[1].score - a[1].score || a[1].idx - b[1].idx)
      .slice(0, 3)
      .map(([id]) => armyName(id));
  });
</script>

<div class="rounded-md border border-panel-border bg-panel-surface p-3 shadow-sm">
  <div class="flex items-start gap-2">
    <button
      type="button"
      class="focus-ring rounded border border-border-strong px-2 py-1.5 leading-none text-text-muted hover:border-accent hover:text-accent"
      aria-expanded={!collapsed}
      aria-label={collapsed ? `Expand ${player.name || "player"}` : `Collapse ${player.name || "player"}`}
      onclick={() => (collapsed = !collapsed)}
    >
      <span class="inline-block transition-transform {collapsed ? '' : 'rotate-90'}">▶</span>
    </button>
    <input
      class="focus-ring min-w-0 flex-1 rounded border border-border-strong bg-panel px-2 py-1.5 text-sm text-text placeholder:text-text-dim"
      placeholder="Player name"
      value={player.name}
      oninput={(e) => patch({ name: (e.currentTarget as HTMLInputElement).value })}
    />
    {#if onremove}
      <button
        type="button"
        class="focus-ring rounded border border-border-strong px-2 py-1.5 text-xs uppercase tracking-wide text-text-muted hover:border-danger hover:text-danger"
        onclick={onremove}
        aria-label="Remove player"
      >
        Remove
      </button>
    {/if}
  </div>

  {#if collapsed}
    <!-- Collapsed: effective per-disposition desire so the row stays scannable. -->
    <div class="mt-2 flex flex-wrap items-center gap-1.5">
      {#each DISPOSITIONS as d (d)}
        {@const t = effTier(d)}
        {#if t}
          <DispoPill disposition={d} tier={t} />
        {:else}
          <DispoPill disposition={d} tier="uncovered" />
        {/if}
      {/each}
      <span class="ml-1 text-xs text-text-dim">{coveredCount}/{DISPOSITIONS.length} covered</span>
    </div>
    {#if topArmies.length > 0}
      <!-- Top three most-wanted armies, for a roster-level glance. -->
      <div class="mt-1 flex flex-wrap items-center gap-1">
        <span class="font-heading text-[10px] font-bold uppercase tracking-wider text-text-dim">Top armies</span>
        {#each topArmies as name, i (i)}
          <span class="rounded bg-panel px-1.5 py-0.5 text-xs text-text-muted">{i + 1}. {name}</span>
        {/each}
      </div>
    {/if}
  {:else}
    <!-- Factions -->
    <div class="mt-2 flex flex-wrap items-center gap-1.5">
      {#each player.factionIds as id (id)}
        <span class="inline-flex items-center gap-1 rounded bg-accent-dim px-2 py-0.5 text-xs text-text">
          {factionName(id)}
          <button
            type="button"
            class="focus-ring rounded px-1 text-sm leading-none text-text-muted hover:text-danger pointer-coarse:px-2 pointer-coarse:py-1"
            onclick={() => removeFaction(id)}
            aria-label={`Remove ${factionName(id)}`}>×</button
          >
        </span>
      {/each}
      {#if addable.length > 0}
        <select
          class="focus-ring max-w-full rounded border border-border-strong bg-panel px-2 py-0.5 text-xs text-text-muted pointer-coarse:py-1.5"
          onchange={addFaction}
        >
          <option value="">+ Add faction…</option>
          {#each addable as f (f.id)}
            <option value={f.id}>{f.name}</option>
          {/each}
        </select>
      {/if}
    </div>

    <!-- Armies: prospective ≤3-DP combos. -->
    {#if player.factionIds.length > 0}
      <details class="group mt-2" open>
        <summary
          class="focus-ring flex cursor-pointer list-none items-center gap-1 font-heading text-xs font-bold uppercase tracking-wider text-text-muted hover:text-accent"
        >
          <span class="inline-block transition-transform group-open:rotate-90">▶</span>
          Armies
        </summary>
        <div class="mt-1.5 flex flex-col gap-2">
          {#each player.armies as army (army.id)}
            {@const dp = armyDetachmentPoints(army)}
            {@const over = dp > DP_CAP}
            <div class="rounded border border-border-strong bg-panel p-2">
              <div class="flex items-center gap-2">
                <select
                  class="focus-ring max-w-[8rem] shrink-0 rounded border border-border-strong bg-panel-surface px-1.5 py-1 text-xs text-text-muted"
                  value={army.factionId}
                  onchange={(e) => changeArmyFaction(army.id, e)}
                  aria-label="Army faction"
                  title="Faction this army is built from"
                >
                  {#each player.factionIds as fid (fid)}
                    <option value={fid}>{factionName(fid)}</option>
                  {/each}
                </select>
                <input
                  class="focus-ring min-w-0 flex-1 rounded border border-border-strong bg-panel-surface px-2 py-1 text-sm text-text placeholder:text-text-dim"
                  placeholder="Army name (auto-fills from detachments)"
                  value={army.name}
                  oninput={(e) => updateArmy(army.id, { name: (e.currentTarget as HTMLInputElement).value })}
                />
                <span
                  class="rounded px-1.5 py-0.5 font-mono text-[11px] font-bold {over
                    ? 'bg-danger/20 text-danger'
                    : 'bg-accent-dim text-text-muted'}"
                  title={over ? `Over the ${DP_CAP} DP budget` : `${dp} of ${DP_CAP} detachment points`}
                >
                  {dp} DP
                </span>
                <button
                  type="button"
                  class="focus-ring rounded border border-border-strong px-1.5 py-0.5 text-xs text-text-muted hover:border-danger hover:text-danger pointer-coarse:px-2.5 pointer-coarse:py-1.5"
                  onclick={() => removeArmy(army.id)}
                  aria-label={`Remove ${army.name || "army"}`}>×</button
                >
              </div>
              {#if over}
                <p class="mt-1 text-[11px] text-danger">Over budget — Strike Force allows {DP_CAP} DP.</p>
              {/if}
              <!-- Detachment chips: each carries its own disposition pills + a
                   roomy remove button. -->
              <div class="mt-1.5 flex flex-wrap items-center gap-1">
                {#each army.detachmentIds as detId (detId)}
                  <span class="inline-flex items-center gap-1.5 rounded bg-panel-surface py-0.5 pl-2 pr-1 text-xs text-text">
                    {detachmentName(detId)}
                    {#each detachmentDispositions(detId) as fd}
                      <DispoPill disposition={fd} tier="tag" />
                    {/each}
                    <button
                      type="button"
                      class="focus-ring rounded px-1.5 py-0.5 text-sm leading-none text-text-muted hover:bg-danger/15 hover:text-danger pointer-coarse:px-2 pointer-coarse:py-1"
                      onclick={() => removeDetachment(army.id, detId)}
                      aria-label={`Remove ${detachmentName(detId)}`}>×</button
                    >
                  </span>
                {/each}
                {#if addableDetachments(army).length > 0}
                  <select
                    class="focus-ring max-w-full rounded border border-border-strong bg-panel-surface px-1.5 py-0.5 text-xs text-text-muted pointer-coarse:py-1.5"
                    onchange={(e) => addDetachment(army.id, e)}
                  >
                    <option value="">+ detachment…</option>
                    {#each addableDetachments(army) as d (d.id)}
                      <option value={d.id}
                        >{d.name} ({d.detachment_points ?? "?"} DP{(d.force_dispositions ?? []).length
                          ? " — " + (d.force_dispositions ?? []).map((fd) => DISPOSITION_LABELS[fd as ForceDispositionId]).join("/")
                          : ""})</option
                      >
                    {/each}
                  </select>
                {/if}
              </div>
            </div>
          {/each}
          <button
            type="button"
            class="focus-ring rounded border border-dashed border-border-strong px-2 py-1 text-xs uppercase tracking-wide text-text-muted hover:border-accent hover:text-accent"
            onclick={addArmy}
          >
            + Add army
          </button>
        </div>
      </details>
    {/if}

    <!-- Preferences: drag each (army × disposition) into a Want / Pref / Could / No band. -->
    {#if player.preferences.length > 0}
      <details class="group mt-2" open>
        <summary
          class="focus-ring flex cursor-pointer list-none items-center gap-1 font-heading text-xs font-bold uppercase tracking-wider text-text-muted hover:text-accent"
        >
          <span class="inline-block transition-transform group-open:rotate-90">▶</span>
          Preferences
          <span class="font-body font-normal normal-case tracking-normal text-text-dim">(drag into a band)</span>
        </summary>
        <div class="mt-1.5 flex flex-col gap-1.5">
          {#each BANDS as tier (tier)}
            <div
              class="rounded border border-border-strong bg-panel p-1.5"
              role="list"
              ondragover={(e) => e.preventDefault()}
              ondrop={() => onBandDrop(tier)}
            >
              <div class="mb-1 flex items-center gap-1 font-heading text-[11px] font-bold uppercase tracking-wider text-text-dim">
                <span aria-hidden="true">{TIER_SYMBOL[tier]}</span>
                {tier}
              </div>
              {#if banded[tier].length === 0}
                <p class="px-1 py-0.5 text-[11px] text-text-dim">Drop here</p>
              {:else}
                <ol class="flex flex-col gap-1">
                  {#each banded[tier] as pl (placementKey(pl))}
                    <li
                      draggable="true"
                      role="listitem"
                      ondragstart={() => (dragKey = placementKey(pl))}
                      ondragenter={() => onChipEnter(pl)}
                      ondragover={(e) => e.preventDefault()}
                      ondragend={() => (dragKey = null)}
                      class="flex cursor-grab items-center gap-1.5 rounded bg-panel-surface px-2 py-1 text-sm text-text active:cursor-grabbing {dragKey ===
                      placementKey(pl)
                        ? 'opacity-50'
                        : ''}"
                    >
                      <span class="select-none text-text-dim" aria-hidden="true">⠿</span>
                      <span class="min-w-0 flex-1 truncate" title={prefLabel(pl.armyId)}>{prefLabel(pl.armyId)}</span>
                      <span
                        class="rounded px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide"
                        style="color:{DISPOSITION_COLORS[pl.disposition]}"
                      >
                        {DISPOSITION_ABBR[pl.disposition]}
                      </span>
                    </li>
                  {/each}
                </ol>
              {/if}
            </div>
          {/each}
        </div>
      </details>
    {/if}
  {/if}
</div>
