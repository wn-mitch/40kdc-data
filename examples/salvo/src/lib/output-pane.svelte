<script lang="ts">
  import { salvo, ds, MANUAL_BUFF_TOGGLES, PHASE_CHOICES } from "./store.svelte.js";
  import {
    crunch,
    DAMAGE_DEALT,
    resolveBuffs,
    type AttributedStage,
    type Buff,
    type BuffSource,
    type EngineContext,
    type EngineInput,
    type StackableBuff,
  } from "@alpaca-software/40kdc-data";
  import EmptyState from "./EmptyState.svelte";
  import WeaponCards from "./weapon-cards.svelte";
  import ShareBar from "./share-bar.svelte";
  import type { ShareCard } from "./share-card.js";
  import KillOddsPanel from "./kill-odds.svelte";
  import StageSpreadPanel from "./stage-spread.svelte";
  import { stageSpread, type LineResult, type StageSpread } from "./line-results.js";
  import { editedCounts, type WeaponLine } from "./weapon-lines.js";
  import { buildDebugSnapshot } from "./debug-export.js";
  import { mortalSourceStages, lineGroupLabel, type LineGroup } from "./output-model.js";
  import { matchupLines, matchupTotal, usedLine } from "./matchup.js";
  import {
    STAGE_COLUMNS,
    fmt,
    fmtSigned,
    labelForSource as labelForSourceIn,
    srcKey,
    stageOf,
  } from "./projection-model.js";

  const context = $derived<EngineContext>(salvo.projectionContext);

  const manualBuffs = $derived<Buff[]>(
    MANUAL_BUFF_TOGGLES.filter((t) => salvo.manualBuffsActive.has(t.id)).map((t) =>
      t.build(),
    ),
  );

  // Each member's equipment counts once the player edits one (the store's `weaponCounts`, cleared
  // with a new unit or size); a member absent there carries the list's wargear when picked from a
  // list, else its starting loadout.
  const memberCountsGiven = $derived.by(() => {
    const given: Record<string, Map<string, number>> = {};
    for (const [memberId, counts] of Object.entries(salvo.memberListCounts)) given[memberId] = new Map(Object.entries(counts));
    for (const [memberId, counts] of Object.entries(salvo.weaponCounts)) given[memberId] = new Map(Object.entries(counts));
    return given;
  });

  const matchup = $derived(matchupLines(
    ds,
    {
      unitId: salvo.selectedUnitId,
      factionId: salvo.selectedFactionId,
      detachmentIds: salvo.selectedDetachmentIds,
      attachedUnitIds: salvo.attachedUnitIds,
      supportUnitIds: salvo.supportUnitIds,
      modelCounts: salvo.memberModelCounts,
      keywordOverrides: salvo.memberKeywordOverrides,
      counts: memberCountsGiven,
      isEnabled: (b) => salvo.isBuffEnabled(b.id, b.enabled),
      manualBuffs,
      mortalSourcesActive: salvo.mortalSourcesActive,
    },
    {
      unitId: salvo.targetUnitId,
      stats: salvo.manualTarget,
      leaderId: salvo.targetMode !== "manual" ? salvo.targetLeaderId : null,
      build: {
        detachmentId: salvo.defenderDetachmentId,
        stratagemIds: salvo.defenderStratagemIds,
        enhancementId: salvo.defenderEnhancementId,
        wargear: salvo.targetWargear,
        modelCount: salvo.manualTarget.modelCount,
        leverOverrides: salvo.targetLeverOverrides,
        attachedUnitIds: salvo.targetMode !== "manual" && salvo.targetLeaderId ? [salvo.targetLeaderId] : [],
        leaderEnhancementId: salvo.defenderLeaderEnhancementId,
        keywordOverrides: salvo.targetKeywordOverrides,
      },
    },
    context,
  ));

  const leverSelection = $derived(matchup.levers);
  const stackable = $derived(leverSelection.buffs);
  const selectionValid = $derived(matchup.selectionValid);
  const defensive = $derived(matchup.defensive);
  const leader = $derived(matchup.leader);
  const targetModels = $derived(matchup.targetModels);
  const lineTarget = $derived(matchup.lineTarget);
  const attachedLeader = $derived(matchup.attachedLeader);
  const bearers = $derived(matchup.bearers);
  const mortalLine = $derived(matchup.mortalLine);
  const allBuffs = $derived(matchup.allBuffs);
  const memberUnits = $derived(matchup.members);
  const counts = $derived(matchup.counts);
  const wargear = $derived(matchup.wargear);
  const weaponLines = $derived(matchup.lines);
  const selection = $derived(matchup.selection);
  const lineResults = $derived(matchup.lineResults);

  const shownCount = (memberId: string, weaponId: string) => matchup.shownCount(memberId, weaponId);
  const carried = (line: WeaponLine) => shownCount(line.ownerMemberId, line.weaponId);
  // Setting one weapon's count moves the member to the nearest legal loadout carrying that many
  // (see editedCounts), so swapping spears for axes is one edit. A granted weapon's count follows
  // its wargear, so it is not edited.
  function setCarried(line: WeaponLine, n: number): void {
    const index = memberUnits.findIndex((member) => member.memberId === line.ownerMemberId);
    if (index < 0 || wargear[index].granted.some((weapon) => weapon.id === line.weaponId)) return;
    const edited = editedCounts(memberUnits[index].loadout, counts[index], line.weaponId, n);
    salvo.weaponCounts = { ...salvo.weaponCounts, [line.ownerMemberId]: Object.fromEntries(edited) };
  }

  // Manual include/exclude per line (the store's `lineInclusion`, cleared with a new unit or size);
  // without one, a line is in play exactly when the loadout scoring uses it and it reaches the target.
  function included(id: string): boolean {
    const line = weaponLines.find((item) => item.id === id);
    return salvo.lineInclusion[id] ?? (line ? usedLine(matchup, line) : false);
  }
  function toggleLine(id: string): void {
    salvo.lineInclusion = { ...salvo.lineInclusion, [id]: !included(id) };
  }

  /** Human label for a buff source, bound to this app's dataset. */
  function labelForSource(s: BuffSource): string {
    return labelForSourceIn(ds, s);
  }

  // The Combined row: the included lines and the counted mortal wounds (see matchupTotal).
  const total = $derived(matchupTotal(ds, matchup, (line) => included(line.id)));
  const odds = $derived(total.odds);
  const aggregate = $derived<AttributedStage[]>(total.aggregate);

  const projection = $derived.by(() => {
    if (!selectionValid) return { error: "Selected abilities exceed an allowance or lack a required provider." };
    if (!salvo.selectedUnitId || !salvo.selectedWeaponId) return null;
    const weapon =
      (salvo.selectedFactionId
        ? ds.weapons.getInFaction(salvo.selectedWeaponId, salvo.selectedFactionId)
        : undefined) ?? ds.weapons.getAny(salvo.selectedWeaponId);
    if (!weapon) return null;
    try {
      const input: EngineInput = {
        attacker: {
          weapon: weapon.raw,
          profileIndex: salvo.selectedProfileIndex,
        },
        target: {
          unit: lineTarget,
          profileIndex: 0,
          modelCount: salvo.manualTarget.modelCount,
        },
        modelsFiring: salvo.modelsFiring,
        buffs: allBuffs,
        context,
      };
      return crunch(input, ds);
    } catch (err) {
      return { error: (err as Error).message };
    }
  });

  const resolved = $derived.by<{ value: ReturnType<typeof resolveBuffs> | null; error?: string }>(() => {
    if (!projection || "error" in projection) return { value: null };
    try {
      return { value: resolveBuffs(allBuffs, context) };
    } catch (err) {
      return { value: null, error: (err as Error).message };
    }
  });

  // The cell whose exact spread is open, `rowId:stage`; one at a time.
  let openSpread = $state<string | null>(null);
  function toggleSpread(key: string, e: Event): void {
    // A click inside the open popover leaves it open.
    if ((e.target as Element | null)?.closest?.(".spread-pop")) return;
    e.stopPropagation();
    openSpread = openSpread === key ? null : key;
  }
  const COMBINED_ROW = "__combined__";
  /** The spread of one stage over `lines`; the Combined row's leaves out mortal wounds from abilities. */
  function spreadOf(rowId: string, s: AttributedStage): StageSpread {
    const combined = rowId === COMBINED_ROW;
    if (combined && mortalLine.damage > 0 && ["damage", "after-fnp", "damage-dealt", "models-killed"].includes(s.name)) {
      return { error: "mortal wounds from abilities are not in the exact spread" };
    }
    const lines: LineResult[] = combined
      ? lineResults.filter((r) => included(r.id) && !r.error)
      : lineResults.filter((r) => r.id === rowId && !r.error);
    const exactStage = s.name === "damage-dealt" || s.name === "models-killed";
    return stageSpread(ds, lines, s.name, exactStage ? undefined : s.expected, attachedLeader, bearers);
  }

  const exact = $derived(odds && !("error" in odds) ? odds : null);

  // The projection as a picture: who attacked whom, the combined result, each line in the total
  // and the buffs that shaped it.
  const shareCard = $derived.by<ShareCard>(() => {
    const t = salvo.manualTarget;
    const targetName = salvo.targetUnitId ? (ds.units.getAny(salvo.targetUnitId)?.name ?? salvo.targetUnitId) : "Manual target";
    const isEnabled = (b: StackableBuff) => salvo.isBuffEnabled(b.id, b.enabled);
    const buffs = [
      ...stackable.filter((b) => b.source.kind !== "weapon-keyword" && isEnabled(b)).map((b) => b.label),
      ...MANUAL_BUFF_TOGGLES.filter((m) => salvo.manualBuffsActive.has(m.id)).map((m) => m.label),
      ...(salvo.contextFlags.attackerCharged ? ["Charged"] : []),
      ...(salvo.contextFlags.attackerStationary ? ["Remained stationary"] : []),
      ...(salvo.contextFlags.withinHalfRange ? ["Within half range"] : []),
    ];
    const stage = (stages: AttributedStage[], name: AttributedStage["name"]) => stageOf(stages, name)?.expected ?? 0;
    return {
      attacker: memberUnits.map((m) => (m.loadout.modelCount > 1 ? `${m.unit.name} ×${m.loadout.modelCount}` : m.unit.name)).join(" + ") || "No attacker",
      attackerDetail: [
        salvo.selectedDetachmentIds.map((id) => ds.detachments.getAny(id)?.name ?? id).join(" + "),
        `${salvo.phase === "fight" ? "Fight" : "Shooting"} phase`,
      ].filter(Boolean).join(" · "),
      target: leader ? `${targetName} + ${leader.name}` : targetName,
      targetDetail: [
        `T${t.T}`,
        `Sv${t.Sv}+`,
        ...(t.invuln !== null ? [`${t.invuln}++`] : []),
        `W${t.W}`,
        ...(t.fnp !== null ? [`FNP ${t.fnp}+`] : []),
        `${targetModels} ${targetModels === 1 ? "model" : "models"}`,
      ].join(" · "),
      dealt: stage(aggregate, DAMAGE_DEALT),
      killed: stage(aggregate, "models-killed"),
      targetModels,
      lines: [
        ...lineResults.filter((r) => included(r.id) && !r.error).map((r) => ({
          label: r.label,
          models: r.models,
          dealt: stage(r.attributed, DAMAGE_DEALT),
          killed: stage(r.attributed, "models-killed"),
        })),
        ...(mortalLine.damage > 0 ? [{ label: "Mortal wounds from abilities", models: 0, dealt: mortalLine.afterFnp, killed: 0 }] : []),
      ],
      buffs: [...new Set(buffs)],
      site: location.host || "salvo.alpacasoft.dev",
    };
  });

  // The headline the phone result dock shows while the inputs are on screen.
  $effect(() => {
    const dealt = stageOf(aggregate, DAMAGE_DEALT)?.expected;
    salvo.result = selectionValid && weaponLines.length > 0 && dealt !== undefined
      ? {
        dealt,
        killed: stageOf(aggregate, "models-killed")?.expected ?? 0,
        ...(exact ? { wipe: exact.modelsDestroyed[targetModels] ?? 0 } : {}),
        ...(exact?.leaderKilled !== undefined ? { leader: exact.leaderKilled } : {}),
      }
      : null;
  });

  let showDebug = $state(false);
  let copied = $state(false);

  async function copySnapshot(): Promise<void> {
    const snapshot = buildDebugSnapshot({
      salvo,
      ds,
      context,
      stackable,
      allBuffs,
      projection,
      resolved: resolved.value,
    });
    try {
      await navigator.clipboard.writeText(JSON.stringify(snapshot, null, 2));
      copied = true;
      setTimeout(() => (copied = false), 1500);
    } catch {
      // Clipboard blocked (insecure context / permissions) — fall back to a
      // prompt so the snapshot is still recoverable by hand.
      window.prompt("Copy the debug snapshot:", JSON.stringify(snapshot));
    }
  }
</script>

{#snippet numCell(s: AttributedStage | undefined, dimmed: boolean, openLeft: boolean, headline = false, rowId: string | null = null)}
  {@const key = rowId !== null && s ? `${rowId}:${s.name}` : null}
  {@const open = key !== null && openSpread === key}
  <td
    class="value numcell"
    class:dim-cell={dimmed}
    class:headline
    class:spreadable={key !== null && !dimmed}
    class:open
    tabindex={s && !dimmed ? 0 : -1}
    aria-expanded={key !== null && !dimmed ? open : undefined}
    onclick={key !== null && !dimmed ? (e) => toggleSpread(key, e) : undefined}
    onkeydown={key !== null && !dimmed ? (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggleSpread(key, e); } } : undefined}
  >
    {s ? fmt(s.expected) : "—"}
    {#if s && open}
      <span class="lift-pop spread-pop" class:left={openLeft} class:up={rowId === COMBINED_ROW} {@attach (node) => node.scrollIntoView({ block: "nearest" })}>
        <StageSpreadPanel spread={spreadOf(rowId!, s)} label={STAGE_COLUMNS.find((col) => col.name === s.name)?.full ?? s.name} />
        {#if s.name === "damage-dealt" && rowId !== COMBINED_ROW}
          <span class="pop-intrinsics">Exact, with damage past a model's last wound lost; the cell is the expected-value estimate the loadout ranks by.</span>
        {/if}
      </span>
    {:else if s && !dimmed}
      <span class="lift-pop" class:left={openLeft}>
        <span class="pop-head">{s.name}</span>
        {#if s.detail}<span class="pop-detail">{s.detail}</span>{/if}
        <span class="pop-row pop-baseline"><span>baseline</span><span class="num">{fmt(s.baseline)}</span></span>
        {#each s.lifts as l (srcKey(l.source))}
          <span class="pop-row"><span>{labelForSource(l.source)}</span><span class="num delta">{fmtSigned(l.delta)}</span></span>
        {/each}
        {#if s.residual}
          <span class="pop-row overlap"><span>overlap (capped)</span><span class="num delta">{fmtSigned(s.residual)}</span></span>
        {/if}
        {#if s.intrinsics.length}
          <span class="pop-intrinsics">weapon: {s.intrinsics.join(", ")}</span>
        {/if}
        {#if key !== null}<span class="pop-intrinsics">Click for the exact spread.</span>{/if}
      </span>
    {/if}
  </td>
{/snippet}

<svelte:window onclick={() => (openSpread = null)} onkeydown={(e) => { if (e.key === "Escape") openSpread = null; }} />

{#snippet usage(r: { id: string; models: number; ownerMemberId: string; weaponId: string; groups?: LineGroup[] })}
  {#if !selection.value?.firing.has(r.id)}
    <span class="usage dim" title="The loadout scoring uses another profile or weapon for these models">not used</span>
  {:else if r.models !== shownCount(r.ownerMemberId, r.weaponId)}
    <span class="usage dim" title="Models that use this line; the rest use another weapon">{r.models} fire</span>
  {/if}
  {#if r.groups}
    <span class="usage dim" title="Models whose wargear rules or re-rolls differ, each scored with its own buffs">
      {r.groups.map((group) => `${group.models} ${lineGroupLabel(ds, group)}`).join(" · ")}
    </span>
  {/if}
{/snippet}

<div class="proj-head">
  <h2 id="projection-title">Projection</h2>
  <div class="tabs phase" role="group" aria-label="Phase">
    {#each PHASE_CHOICES as p (p)}
      <button class:active={salvo.phase === p} aria-pressed={salvo.phase === p} onclick={() => (salvo.phase = p)}>{p}</button>
    {/each}
  </div>
  <ShareBar card={shareCard} />
</div>

{#if !selectionValid}
  <EmptyState>Selected abilities exceed an allowance or lack a required provider. Adjust the ability toggles to see a projection.</EmptyState>
{:else if weaponLines.length === 0}
  {#if salvo.selectedUnitId}
    <EmptyState>This unit has no {salvo.phase}-phase weapons. Switch the phase above.</EmptyState>
  {:else}
    <EmptyState>Pick an attacking unit and a target to see expected hits, wounds, damage and models killed.</EmptyState>
  {/if}
{:else}
  {#if leverSelection.error}
    <p class="error" role="alert">Abilities could not be read: {leverSelection.error}</p>
  {/if}
  {#if defensive.error}
    <p class="error" role="alert">Target abilities could not be read: {defensive.error}</p>
  {/if}
  {#each wargear.filter((item) => item.error) as item, index (index)}
    <p class="error" role="alert">Wargear could not be read: {item.error}</p>
  {/each}
  {#if projection && "error" in projection}
    <p class="error" role="alert">Projection failed: {projection.error}</p>
  {/if}
  {#if selection.error}
    <p class="error" role="alert">Loadout scoring failed: {selection.error}</p>
  {/if}
  {#each [...(selection.value?.violations ?? [])] as [memberId, messages] (memberId)}
    <p class="error" role="alert">Illegal wargear: {messages.join("; ")}</p>
  {/each}
  <div class="hero" aria-live="polite">
    <div class="hero-metric">
      <span class="hero-label">Expected damage</span>
      <span class="hero-num">{fmt(shareCard.dealt)}</span>
    </div>
    <div class="hero-metric">
      <span class="hero-label">Models killed</span>
      <span class="hero-num">{fmt(shareCard.killed)}</span>
      <span class="hero-of">of {shareCard.targetModels}</span>
    </div>
    <div class="hero-vs dim">{shareCard.attacker} <span class="vs">vs</span> {shareCard.target} · {shareCard.targetDetail}</div>
  </div>

  <!-- Below 640px the table becomes stacked weapon cards. -->
  <WeaponCards
    lines={lineResults}
    {aggregate}
    {included}
    {toggleLine}
    {carried}
    {setCarried}
    {labelForSource}
    {usage}
    {spreadOf}
  />

  <div class="proj-table-wrap">
  <p class="hint dim">Hover or focus a value to see which abilities changed it.</p>
  <table class="stages proj">
    <thead>
      <tr>
        <th></th>
        <th>Weapon</th>
        <th class="r">Models</th>
        {#each STAGE_COLUMNS as col (col.name)}
          <th class="r" title={col.full}>{col.short}</th>
        {/each}
      </tr>
    </thead>
    <tbody>
      {#each lineResults as r (r.id)}
        <tr class:excluded={!included(r.id)}>
          <td>
            <input
              type="checkbox"
              checked={included(r.id)}
              onchange={() => toggleLine(r.id)}
              aria-label={`Include ${r.label} in combined total`}
            />
          </td>
          <td class="wname">
            {r.label}
            <!-- A line no model carries is dimmed, not an error. -->
            {#if r.error && r.models > 0}<span class="usage line-error" role="alert">{r.error}</span>{/if}
          </td>
          <td class="value">
            <input
              type="number"
              min="0"
              class="models-input"
              value={shownCount(r.ownerMemberId, r.weaponId)}
              oninput={(e) => setCarried(r, Number((e.currentTarget as HTMLInputElement).value))}
              aria-label={`Models carrying ${r.label}`}
            />
            {@render usage(r)}
          </td>
          {#each STAGE_COLUMNS as col, idx (col.name)}
            {@render numCell(
              r.error ? undefined : stageOf(r.attributed, col.name),
              !included(r.id) || !!r.error,
              idx >= 4,
              false,
              r.id,
            )}
          {/each}
        </tr>
      {/each}
      {#if mortalLine.damage > 0}
        <tr>
          <td></td>
          <td class="wname">Mortal wounds from abilities</td>
          <td></td>
          {#each STAGE_COLUMNS as col, idx (col.name)}
            {@render numCell(
              col.name === "damage" || col.name === "after-fnp" || col.name === "damage-dealt" ? stageOf(mortalSourceStages(mortalLine), col.name) : undefined,
              false,
              idx >= 4,
            )}
          {/each}
        </tr>
      {/if}
      <tr class="total">
        <td></td>
        <td>Combined</td>
        <td></td>
        {#each STAGE_COLUMNS as col, idx (col.name)}
          {@render numCell(stageOf(aggregate, col.name), false, idx >= 4, col.name === "damage-dealt" || col.name === "models-killed", COMBINED_ROW)}
        {/each}
      </tr>
    </tbody>
  </table>
  </div>

  <KillOddsPanel {odds} modelCount={targetModels} leaderName={leader?.name ?? null} mortalsLeftOut={mortalLine.damage > 0} />

  <details class="debug-row">
    <summary>Debug · {allBuffs.length} {allBuffs.length === 1 ? "modifier" : "modifiers"} in play</summary>
    <div class="row">
      <button aria-expanded={showDebug} onclick={() => (showDebug = !showDebug)}>
        {showDebug ? "Hide" : "Show"} resolved modifiers
      </button>
      <button onclick={copySnapshot}>
        {copied ? "Copied" : "Copy debug snapshot"}
      </button>
      <span class="visually-hidden" role="status">{copied ? "Debug snapshot copied" : ""}</span>
    </div>
  </details>

  {#if showDebug && resolved.error}
    <p class="error" role="alert">Resolving modifiers failed: {resolved.error}</p>
  {:else if showDebug && resolved.value}
    <pre class="debug-dump">{JSON.stringify(resolved.value, null, 2)}</pre>
  {/if}
{/if}

<style>
  .proj-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2) var(--space-3);
    margin-bottom: var(--space-3);
  }
  .proj-head h2 { margin: 0; }
  .proj-head .phase { margin: 0; min-width: 180px; }
  .proj-head :global(.share-bar) { margin-left: auto; }
  .hero {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--space-2) var(--space-4);
    padding: var(--space-3) var(--space-4);
    margin-bottom: var(--space-3);
    background: var(--panel-2);
    border: 1px solid var(--accent-dim);
    border-radius: var(--radius-md);
  }
  .hero-metric { display: flex; flex-direction: column; }
  .hero-label {
    font-family: var(--font-heading);
    font-size: var(--text-2xs);
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: var(--tracking-wider);
    color: var(--muted);
  }
  .hero-num {
    font-family: var(--font-mono);
    font-variant-numeric: tabular-nums;
    font-size: 2.25rem;
    line-height: 1.1;
    font-weight: 600;
    color: var(--accent);
  }
  .hero-of { font-size: var(--text-xs); color: var(--muted); }
  .hero-vs { grid-column: 1 / -1; font-size: var(--text-xs); }
  .hero-vs .vs { text-transform: uppercase; font-family: var(--font-heading); font-weight: 700; }
  .hint {
    margin: 0 0 var(--space-2);
    font-size: var(--text-xs);
  }

  /* Below the width its nine stage columns need, the table gives way to the weapon cards. */
  @container projection (max-width: 800px) {
    .proj-table-wrap { display: none; }
  }

  .num {
    font-family: var(--font-mono);
    font-variant-numeric: tabular-nums;
  }
  .proj { margin-bottom: var(--space-3); width: 100%; }
  .proj th.r,
  .proj td.numcell { text-align: right; }
  .proj th.r { cursor: help; }
  /* Names wrap so a long combined-unit label can't push the stage columns past the card. */
  .proj .wname { min-width: 10em; overflow-wrap: anywhere; }
  .proj tr.excluded td { opacity: 0.45; }
  .proj input[type="checkbox"] { cursor: pointer; }
  .proj tr.total td { font-weight: 600; }
  .models-input {
    width: 52px;
    text-align: right;
    font-family: var(--font-mono);
  }
  .line-error { color: var(--danger); white-space: normal; }
  .usage {
    display: block;
    font-size: var(--text-xs);
  }

  /* Per-cell buff-lift popover. The cell is the positioning context; the
     popover is revealed purely on hover / keyboard focus, content precomputed. */
  .numcell { position: relative; }
  .numcell[tabindex="0"] { cursor: help; }
  .numcell.dim-cell { opacity: 0.45; }
  .lift-pop {
    display: none;
    position: absolute;
    top: 100%;
    left: 0;
    z-index: 50;
    min-width: 180px;
    max-width: 280px;
    margin-top: 2px;
    padding: var(--space-2);
    text-align: left;
    background: var(--panel-2);
    border: 1px solid var(--border-subtle);
    border-radius: var(--radius-md);
    box-shadow: 0 6px 20px rgba(0, 0, 0, 0.35);
    font-size: var(--text-2xs);
    white-space: normal;
  }
  .lift-pop.left { left: auto; right: 0; }
  .numcell:hover .lift-pop,
  .numcell:focus-within .lift-pop,
  .numcell.open .spread-pop { display: block; }
  .numcell.spreadable { cursor: pointer; }
  .numcell.spreadable:hover,
  .numcell.open { text-decoration: underline dotted; text-underline-offset: 3px; }
  .spread-pop {
    min-width: 240px;
    max-width: 320px;
    max-height: 320px;
    overflow-y: auto;
    cursor: default;
    color: var(--text);
    font-weight: 400;
    text-decoration: none;
  }
  /* The Combined row is the table's last: its spread opens above it. */
  .spread-pop.up { top: auto; bottom: 100%; margin: 0 0 2px; }
  .pop-head {
    display: block;
    font-weight: 600;
    text-transform: capitalize;
    margin-bottom: 2px;
  }
  .pop-detail {
    display: block;
    color: var(--dim);
    margin-bottom: var(--space-1);
    font-family: var(--font-mono);
  }
  .pop-row {
    display: flex;
    justify-content: space-between;
    gap: var(--space-2);
  }
  .pop-baseline { color: var(--dim); }
  .pop-row.overlap { color: var(--dim); font-style: italic; }
  .pop-row .num { font-family: var(--font-mono); }
  .pop-row .delta { color: var(--accent, inherit); }
  .pop-intrinsics {
    display: block;
    margin-top: var(--space-1);
    color: var(--dim);
  }
  .debug-row { margin-top: var(--space-3); }
  .debug-row .row { margin-top: var(--space-2); }
  .debug-dump {
    background: var(--panel-2);
    padding: var(--space-2);
    border: 1px solid var(--border-subtle);
    border-radius: var(--radius-md);
    font-family: var(--font-mono);
    font-size: var(--text-2xs);
    color: var(--dim);
    overflow-x: auto;
    max-height: 240px;
  }
</style>
